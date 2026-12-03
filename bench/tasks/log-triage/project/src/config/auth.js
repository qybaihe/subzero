export const authConfig = {
  issuer: 'https://auth.staging.acme.example',
  audience: 'acme-edge',
  jwtTtlSeconds: 900,
  refreshTokenTtlSeconds: 604800,
  bcryptRounds: 12,
  mfaRequiredForAdmins: true,
};
