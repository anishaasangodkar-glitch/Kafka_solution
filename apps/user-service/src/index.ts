import Fastify from 'fastify';
import cors from '@fastify/cors';

const fastify = Fastify({
  logger: {
    transport: {
      target: 'pino-pretty'
    }
  }
});

let chaosEnabled = false;

fastify.register(cors);

// Mock data generator
const generateUser = (id: number) => ({
  userId: id,
  name: `User_${id}`,
  email: `user${id}@example.com`,
});

fastify.get('/user/:id', async (request, reply) => {
  if (chaosEnabled) {
    // 80% chance to fail when chaos is enabled
    if (Math.random() < 0.8) {
      return reply.status(500).send({ error: 'Internal Server Error (Chaos)' });
    }
    // Artificial latency (100ms - 2000ms)
    await new Promise(r => setTimeout(r, 100 + Math.random() * 1900));
  } else {
    // Small artificial latency (10ms - 50ms)
    await new Promise(r => setTimeout(r, 10 + Math.random() * 40));
  }

  const { id } = request.params as { id: string };
  const userId = parseInt(id, 10);

  if (isNaN(userId)) {
    return reply.status(400).send({ error: 'Invalid user ID' });
  }

  // Simulate user not found (e.g. > 1000)
  if (userId > 1000) {
    return reply.status(404).send({ error: 'User not found' });
  }

  return generateUser(userId);
});

fastify.post('/toggle-chaos', async (request, reply) => {
  chaosEnabled = !chaosEnabled;
  fastify.log.info(`Chaos mode toggled: ${chaosEnabled}`);
  return { chaosEnabled };
});

fastify.get('/chaos', async () => {
  return { chaosEnabled };
});

const start = async () => {
  try {
    const port = parseInt(process.env.PORT || '3001', 10);
    await fastify.listen({ port, host: '0.0.0.0' });
  } catch (err) {
    fastify.log.error(err);
    process.exit(1);
  }
};

start();

// Graceful shutdown
const shutdown = async () => {
  fastify.log.info('Shutting down User Service...');
  await fastify.close();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
