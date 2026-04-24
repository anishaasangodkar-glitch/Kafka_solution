import Fastify from 'fastify';
import axios from 'axios';
import axiosRetry from 'axios-retry';
import * as promClient from 'prom-client';
import {
  getKafkaClient,
  getRedisClient,
  TOPIC_USER_EVENTS,
  TOPIC_ENRICHED_EVENTS,
  TOPIC_FAILED_EVENTS,
  EventSchema,
  UserSchema,
  EnrichedEvent,
  DLQEvent,
  Partitioners
} from '@streamforge/shared';
import pino from 'pino';

const logger = pino({ transport: { target: 'pino-pretty' } });

// Metrics Setup
const register = new promClient.Registry();
promClient.collectDefaultMetrics({ register });

const processedTotal = new promClient.Counter({
  name: 'streamforge_processed_total',
  help: 'Total events processed successfully',
});
const failedTotal = new promClient.Counter({
  name: 'streamforge_failed_total',
  help: 'Total events failed and sent to DLQ',
  labelNames: ['reason']
});
const duplicatesTotal = new promClient.Counter({
  name: 'streamforge_duplicates_total',
  help: 'Total duplicate events ignored',
});
const cacheHitTotal = new promClient.Counter({
  name: 'streamforge_cache_hit_total',
  help: 'Total user cache hits',
});
const cacheMissTotal = new promClient.Counter({
  name: 'streamforge_cache_miss_total',
  help: 'Total user cache misses',
});
const retriesTotal = new promClient.Counter({
  name: 'streamforge_retries_total',
  help: 'Total API retries',
});
const latencyHistogram = new promClient.Histogram({
  name: 'streamforge_processing_latency_ms',
  help: 'Event processing latency in ms',
  buckets: [10, 50, 100, 250, 500, 1000, 2000, 5000]
});

register.registerMetric(processedTotal);
register.registerMetric(failedTotal);
register.registerMetric(duplicatesTotal);
register.registerMetric(cacheHitTotal);
register.registerMetric(cacheMissTotal);
register.registerMetric(retriesTotal);
register.registerMetric(latencyHistogram);

// Axios setup with retries (1s, 2s, 4s)
const USER_SERVICE_URL = process.env.USER_SERVICE_URL || 'http://localhost:3001';
const apiClient = axios.create({ baseURL: USER_SERVICE_URL });

axiosRetry(apiClient, {
  retries: 3,
  retryDelay: (retryCount) => {
    retriesTotal.inc();
    return Math.pow(2, retryCount - 1) * 1000; // 1s, 2s, 4s
  },
  retryCondition: (error) => {
    return axiosRetry.isNetworkOrIdempotentRequestError(error) || error.response?.status === 500;
  }
});

const redis = getRedisClient();
const kafka = getKafkaClient('enrichment-service');
const consumer = kafka.consumer({ groupId: 'enrichment-group' });
const producer = kafka.producer({ createPartitioner: Partitioners.LegacyPartitioner });

async function processMessage(message: any) {
  const startTimer = Date.now();
  
  if (!message.value) return;

  const rawEvent = JSON.parse(message.value.toString());
  const parseResult = EventSchema.safeParse(rawEvent);
  
  if (!parseResult.success) {
    logger.error({ err: parseResult.error }, 'Invalid event payload');
    failedTotal.labels('invalid_payload').inc();
    return;
  }

  const event = parseResult.data;
  const idempotencyKey = `event:${event.eventId}`;

  // 1. Check Idempotency
  const exists = await redis.exists(idempotencyKey);
  if (exists) {
    logger.debug(`Duplicate event ${event.eventId} ignored`);
    duplicatesTotal.inc();
    return;
  }

  const cacheKey = `user:${event.userId}`;
  let user = null;
  let source: 'api' | 'cache' = 'api';
  let reason = '';
  let attempts = 0;

  // 2. Fetch User
  try {
    const cachedUser = await redis.get(cacheKey);
    if (cachedUser) {
      user = JSON.parse(cachedUser);
      source = 'cache';
      cacheHitTotal.inc();
    } else {
      cacheMissTotal.inc();
    }
  } catch (err) {
    logger.warn('Redis cache get failed, falling back to API');
  }

  if (!user) {
    try {
      attempts = 1;
      const response = await apiClient.get(`/user/${event.userId}`);
      user = UserSchema.parse(response.data);
      
      // Adaptive TTL: If successful, cache it for 60s
      await redis.setex(cacheKey, 60, JSON.stringify(user));
    } catch (err: any) {
      attempts = err.config?.['axios-retry']?.retryCount || 3;
      logger.error(`API failed for user ${event.userId}: ${err.message}`);
      
      // Offline-first enrichment check: if we had a stale cache, we could use it here.
      // But we already checked cache above. If it's empty, we must fail.
      if (err.response?.status === 404) {
         reason = 'not_found';
      } else {
         reason = 'api_error';
      }
    }
  }

  if (!user) {
    // 3. Send to DLQ
    const dlqEvent: DLQEvent = { event, reason: reason || 'unknown', attempts };
    await producer.send({
      topic: TOPIC_FAILED_EVENTS,
      messages: [{ key: event.eventId, value: JSON.stringify(dlqEvent) }]
    });
    failedTotal.labels(reason || 'unknown').inc();
    logger.warn(`Event ${event.eventId} sent to DLQ (reason: ${reason})`);
    return;
  }

  // 4. Produce Enriched Event
  const latency = Date.now() - startTimer;
  const enrichedEvent: EnrichedEvent = {
    ...event,
    name: user.name,
    email: user.email,
    source,
    received_at: event.timestamp,
    processed_at: Date.now(),
    latency_ms: latency,
    attempts,
  };

  await producer.send({
    topic: TOPIC_ENRICHED_EVENTS,
    messages: [{ key: event.eventId, value: JSON.stringify(enrichedEvent) }]
  });

  // 5. Mark Idempotency (24h TTL)
  await redis.setex(idempotencyKey, 86400, '1');

  processedTotal.inc();
  latencyHistogram.observe(latency);
  logger.info(`Enriched event ${event.eventId} (source: ${source})`);
}

async function start() {
  await producer.connect();
  await consumer.connect();
  await consumer.subscribe({ topic: TOPIC_USER_EVENTS, fromBeginning: false });

  await consumer.run({
    eachBatchAutoResolve: true,
    eachBatch: async ({ batch, resolveOffset, heartbeat, commitOffsetsIfNecessary }) => {
      for (let message of batch.messages) {
        await processMessage(message);
        resolveOffset(message.offset);
        await heartbeat();
      }
      await commitOffsetsIfNecessary();
    },
  });

  // Health/Metrics Server
  const app = Fastify();
  app.get('/metrics', async (req, reply) => {
    reply.header('Content-Type', register.contentType);
    return register.metrics();
  });
  app.get('/health', async () => ({ status: 'ok' }));

  const port = parseInt(process.env.PORT || '3002', 10);
  await app.listen({ port, host: '0.0.0.0' });
  logger.info(`Enrichment service metrics at http://localhost:${port}/metrics`);
}

start().catch(err => {
  logger.error(err);
  process.exit(1);
});

// Graceful shutdown
const shutdown = async () => {
  logger.info('Shutting down...');
  await consumer.disconnect();
  await producer.disconnect();
  await redis.quit();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
