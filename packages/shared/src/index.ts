import { z } from 'zod';
import { Kafka, Partitioners } from 'kafkajs';
export { Partitioners };

import Redis from 'ioredis';

// --- Zod Schemas ---

export const EventSchema = z.object({
  eventId: z.string(),
  userId: z.number(),
  timestamp: z.number(),
});

export type Event = z.infer<typeof EventSchema>;

export const UserSchema = z.object({
  userId: z.number(),
  name: z.string(),
  email: z.string().email(),
});

export type User = z.infer<typeof UserSchema>;

export const EnrichedEventSchema = EventSchema.extend({
  name: z.string(),
  email: z.string(),
  source: z.enum(['api', 'cache']),
  received_at: z.number(),
  processed_at: z.number(),
  latency_ms: z.number(),
  attempts: z.number(),
});

export type EnrichedEvent = z.infer<typeof EnrichedEventSchema>;

export const DLQEventSchema = z.object({
  event: EventSchema,
  reason: z.string(),
  attempts: z.number(),
});

export type DLQEvent = z.infer<typeof DLQEventSchema>;

// --- Kafka Constants & Client ---
export const KAFKA_BROKERS = (process.env.KAFKA_BROKERS || 'localhost:9092').split(',');
export const TOPIC_USER_EVENTS = 'user-events';
export const TOPIC_ENRICHED_EVENTS = 'enriched-events';
export const TOPIC_FAILED_EVENTS = 'failed-events';

export const getKafkaClient = (clientId: string) => {
  return new Kafka({
    clientId,
    brokers: KAFKA_BROKERS,
    requestTimeout: 30000,
    retry: {

      initialRetryTime: 100,
      retries: 8
    }
  });
};

// --- Redis Client ---
export const getRedisClient = () => {
  return new Redis(process.env.REDIS_URL || 'redis://localhost:6379');
};
