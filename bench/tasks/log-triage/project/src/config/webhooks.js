// Webhook receiver signature verification settings.
export const webhookConfig = {
  // Forces the legacy v1 (SHA-1) HMAC verifier for incoming partner webhooks.
  // Partner endpoints now sign payloads with v2 (SHA-256) unless told otherwise.
  LEGACY_HMAC_V1: true,
  signatureHeader: 'x-acme-signature',
  timestampHeader: 'x-acme-timestamp',
  toleranceSeconds: 300,
  verifiers: {
    legacyV1: { algorithm: 'sha1', encoding: 'hex' },
    v2: { algorithm: 'sha256', encoding: 'base64' },
  },
  maxBodyBytes: 262144,
};
