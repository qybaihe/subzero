export const loggingConfig = {
  level: 'debug',
  format: 'kv',
  includeRequestId: true,
  sampleDebugRate: 0.25,
  slowRequestThresholdMs: 750,
  redactHeaders: ['authorization', 'cookie', 'x-acme-signature'],
};
