// Upstream client settings for billing-svc.
export const billingConfig = {
  baseUrl: 'http://billing-svc.internal:8080',
  timeoutMs: 5000,
  maxRetries: 2,
  backoffMs: 500,
  rateLimit: {
    requestsPerMinute: 600,
    burst: 80,
    respectRetryAfterHeader: true,
  },
  circuitBreaker: {
    failureThreshold: 10,
    cooldownSeconds: 30,
  },
};
