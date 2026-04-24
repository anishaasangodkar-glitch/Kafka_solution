import { getKafkaClient, TOPIC_USER_EVENTS, Event, Partitioners } from '@streamforge/shared';
import yargs from 'yargs';
import { hideBin } from 'yargs/helpers';

const argv = yargs(hideBin(process.argv))
  .option('count', {
    alias: 'c',
    type: 'number',
    description: 'Number of events to produce',
    default: 1000,
  })
  .option('rate', {
    alias: 'r',
    type: 'number',
    description: 'Events per second',
    default: 500,
  })
  .option('duplicates', {
    alias: 'd',
    type: 'boolean',
    description: 'Produce duplicate events (20% chance)',
    default: false,
  })
  .parseSync();

const kafka = getKafkaClient('producer-service');
const producer = kafka.producer({ createPartitioner: Partitioners.LegacyPartitioner });

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

async function run() {
  await producer.connect();
  console.log(`Connected to Kafka. Producing ${argv.count} events at ${argv.rate}/sec...`);

  const batchSize = Math.min(argv.rate, 100);
  const delayMs = 1000 / (argv.rate / batchSize);
  
  let produced = 0;
  let lastEventId = '';

  while (produced < argv.count) {
    const messages = [];
    const currentBatchSize = Math.min(batchSize, argv.count - produced);

    for (let i = 0; i < currentBatchSize; i++) {
      const isDuplicate = argv.duplicates && lastEventId && Math.random() < 0.2;
      const eventId = isDuplicate ? lastEventId : `evt_${Date.now()}_${Math.random().toString(36).substring(7)}`;
      lastEventId = eventId;

      const userId = Math.floor(Math.random() * 1000) + 1; // 1 to 1000
      
      const event: Event = {
        eventId,
        userId,
        timestamp: Date.now(),
      };

      messages.push({
        key: event.userId.toString(),
        value: JSON.stringify(event),
      });
    }

    await producer.send({
      topic: TOPIC_USER_EVENTS,
      messages,
    });

    produced += currentBatchSize;
    process.stdout.write(`\rProduced: ${produced} / ${argv.count}`);

    if (produced < argv.count) {
      await sleep(delayMs);
    }
  }

  console.log('\nDone producing.');
  await producer.disconnect();
}

run().catch(console.error);
