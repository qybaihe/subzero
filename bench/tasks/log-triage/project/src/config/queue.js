export const queueConfig = {
  driver: 'redis-stream',
  streamName: 'jobs:staging',
  consumerGroup: 'edge-workers',
  concurrency: 8,
  visibilityTimeoutMs: 60000,
  deadLetterAfterAttempts: 5,
};
