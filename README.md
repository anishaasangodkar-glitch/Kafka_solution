# StreamForge - Resilient Kafka Event Enrichment Pipeline

StreamForge is a production-style full-stack demonstration of a high-throughput, highly resilient event processing architecture. It consumes events, enriches them with an external HTTP API (with retries and circuit breaking), stores them in a Redis cache for offline-first processing, manages idempotency, handles Dead Letter Queues (DLQ), and provides real-time observability through a Next.js dashboard.

## Architecture

![Architecture](https://raw.githubusercontent.com/shadcn-ui/ui/main/apps/www/public/og.jpg)

- **Producer**: Generates high-throughput mock events.
- **User Service**: Mock HTTP API that provides user details. It has a "Chaos" mode to simulate failures and high latency.
- **Enrichment Service**: The core Kafka consumer. It processes batches of events, checks for idempotency, attempts cache-first enrichment, and falls back to the HTTP API (with exponential backoff). If all fail, it routes messages to a DLQ.
- **API Service**: Consumes the enriched events, stores recent events in Redis, and serves metrics and DLQ replay endpoints to the dashboard.
- **Dashboard**: A Next.js frontend to monitor throughput, latency, and manage the system (chaos toggling, DLQ replay).

## Prerequisites

- [Docker](https://docs.docker.com/get-docker/) & Docker Compose
- [Node.js v20+](https://nodejs.org/en/)

## Getting Started

1. **Start Infrastructure (Kafka, Zookeeper, Redis):**
   ```bash
   docker-compose up -d
   ```
   Wait about 20-30 seconds for Kafka to fully start and initialize the topics.

2. **Install Dependencies:**
   ```bash
   npm install
   ```

3. **Start the Services:**
   You can start all Node.js services concurrently:
   ```bash
   npm run dev
   ```
   *(Or run them individually in separate terminals using `npm run dev --workspace=<app-name>`)*

4. **Open the Dashboard:**
   Navigate to `http://localhost:3000` to view the real-time StreamForge dashboard.

## Demo Script

Follow these steps to see the pipeline in action:

1. **Generate Load:**
   Open a new terminal and produce 2000 events:
   ```bash
   npm run produce --count=2000 --rate=200
   ```
   *Watch the dashboard:* You will see throughput increase, events processed successfully (Source: API initially, then Cache), and low p95 latency.

2. **Enable Chaos Engineering:**
   In the Dashboard, click **"Toggle Chaos"**.
   Produce more events:
   ```bash
   npm run produce --count=2000 --rate=100
   ```
   *Watch the dashboard:*
   - The User API will start returning 500 errors.
   - The Enrichment Service will retry (1s, 2s, 4s backoff).
   - Latency will spike due to retries.
   - The system will fall back to Redis Cache.
   - For cache misses, events will be routed to the DLQ (Failed Events counter increases).

3. **Recover & Replay DLQ:**
   - Turn OFF Chaos in the Dashboard.
   - Click **"Replay DLQ"**.
   - The failed events are pushed back to the `user-events` topic and successfully enriched.

4. **Idempotency:**
   Produce events with a high chance of duplicates:
   ```bash
   npm run produce --count=500 --rate=50 --duplicates
   ```
   *Watch the dashboard:* The "Duplicates Ignored" metric will increase, but the events won't be processed twice.
