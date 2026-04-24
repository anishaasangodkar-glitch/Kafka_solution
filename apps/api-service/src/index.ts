import Fastify from 'fastify';
import cors from '@fastify/cors';
import {
  getKafkaClient,
  getRedisClient,
  TOPIC_ENRICHED_EVENTS,
  TOPIC_FAILED_EVENTS,
  TOPIC_USER_EVENTS,
  EnrichedEvent,
  DLQEvent,
  Partitioners
} from '@streamforge/shared';
import pino from 'pino';
import axios from 'axios';

const logger = pino({ transport: { target: 'pino-pretty' } });
const fastify = Fastify();
fastify.register(cors);

const redis = getRedisClient();
const kafka = getKafkaClient('api-service');
const consumer = kafka.consumer({ groupId: 'api-service-group' });
const dlqConsumer = kafka.consumer({ groupId: 'dlq-replay-group' });
const producer = kafka.producer({ createPartitioner: Partitioners.LegacyPartitioner });

// In-memory metrics for demo dashboard
let metrics = {
  processed: 0,
  failed: 0,
  duplicates: 0,
  cacheHits: 0,
  cacheMisses: 0,
  retries: 0,
  latencies: [] as number[],
  history: [] as { time: string, throughput: number }[],
};
let currentSecondCount = 0;

setInterval(() => {
  const time = new Date().toLocaleTimeString();
  metrics.history.push({ time, throughput: currentSecondCount });
  if (metrics.history.length > 60) metrics.history.shift(); // Keep last 60s
  currentSecondCount = 0;
}, 1000);

async function startConsumer() {
  await consumer.connect();
  await consumer.subscribe({ topic: TOPIC_ENRICHED_EVENTS, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ message }) => {
      if (!message.value) return;
      const event: EnrichedEvent = JSON.parse(message.value.toString());
      
      // Store latest 100 events
      await redis.lpush('latest_events', JSON.stringify(event));
      await redis.ltrim('latest_events', 0, 99);

      // Update metrics
      metrics.processed++;
      currentSecondCount++;
      metrics.latencies.push(event.latency_ms);
      if (metrics.latencies.length > 1000) metrics.latencies.shift();
      
      if (event.source === 'cache') metrics.cacheHits++;
      if (event.source === 'api') metrics.cacheMisses++;
      metrics.retries += event.attempts - 1;
    }
  });
}

// Endpoints
fastify.get('/events', async () => {
  const events = await redis.lrange('latest_events', 0, 49);
  return events.map(e => JSON.parse(e));
});

fastify.post('/replay', async () => {
  logger.info('Starting DLQ Replay...');
  await producer.connect();
  await dlqConsumer.connect();
  await dlqConsumer.subscribe({ topic: TOPIC_FAILED_EVENTS, fromBeginning: true });

  let replayed = 0;

  return new Promise((resolve) => {
    dlqConsumer.run({
      eachBatchAutoResolve: true,
      eachBatch: async ({ batch, resolveOffset, heartbeat, commitOffsetsIfNecessary }) => {
        for (let message of batch.messages) {
          if (!message.value) continue;
          const dlqEvent: DLQEvent = JSON.parse(message.value.toString());
          
          await producer.send({
            topic: TOPIC_USER_EVENTS,
            messages: [{ key: dlqEvent.event.eventId, value: JSON.stringify(dlqEvent.event) }]
          });
          
          replayed++;
          resolveOffset(message.offset);
          await heartbeat();
        }
        await commitOffsetsIfNecessary();
      }
    });

    // Stop consuming after 3 seconds to avoid blocking forever (demo purposes)
    setTimeout(async () => {
      await dlqConsumer.disconnect();
      metrics.failed = Math.max(0, metrics.failed - replayed); // rough adjustment
      logger.info(`Replayed ${replayed} events from DLQ`);
      resolve({ success: true, replayed });
    }, 3000);
  });
});

fastify.get('/metrics', async () => {
  const p95 = metrics.latencies.length > 0 
    ? [...metrics.latencies].sort((a, b) => a - b)[Math.floor(metrics.latencies.length * 0.95)] 
    : 0;
    
  return {
    ...metrics,
    p95Latency: p95,
    cacheHitRatio: metrics.cacheHits / (metrics.cacheHits + metrics.cacheMisses) || 0
  };
});

// Proxy Prometheus metrics from enrichment service
fastify.get('/metrics/prometheus', async (request, reply) => {
  try {
    const res = await axios.get('http://enrichment-service:3002/metrics');
    reply.header('Content-Type', res.headers['content-type']);
    return res.data;
  } catch (err) {
    logger.error('Failed to proxy prometheus metrics');
    return reply.status(500).send('Failed to fetch prometheus metrics');
  }
});

const start = async () => {
  try {
    await startConsumer();
    const port = parseInt(process.env.PORT || '3003', 10);
    await fastify.listen({ port, host: '0.0.0.0' });
    logger.info(`API Service running on port ${port}`);
  } catch (err) {
    logger.error(err);
    process.exit(1);
  }
};

start();

// Graceful shutdown
const shutdown = async () => {
  logger.info('Shutting down API Service...');
  try {
    await consumer.disconnect();
    await producer.disconnect();
    await redis.quit();
    await fastify.close();
  } catch (err) {
    logger.error({ err }, 'Error during shutdown');
  }
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
