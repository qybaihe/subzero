// Redis session cache topology used by session-store.
export const cacheConfig = {
  keyPrefix: 'sess:',
  ttlSeconds: 3600,
  commandTimeoutMs: 2000,
  connectTimeoutMs: 1000,
  maxRetriesPerRequest: 2,
  shards: [
    { id: 'cache-us-1', host: '10.20.1.11', port: 6379, region: 'us-east-1', weight: 40 },
    { id: 'cache-eu-1', host: '10.30.1.11', port: 6379, region: 'eu-west-1', weight: 30 },
    { id: 'cache-eu-2', host: '10.30.2.14', port: 6379, region: 'eu-west-1', weight: 30 },
  ],
};
