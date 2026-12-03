export const databaseConfig = {
  primary: {
    host: 'pg-primary.internal',
    port: 5432,
    database: 'acme_staging',
    maxPoolSize: 20,
    idleTimeoutMs: 30000,
    statementTimeoutMs: 8000,
  },
  replica: {
    host: 'pg-replica.internal',
    port: 5432,
    database: 'acme_staging',
    maxPoolSize: 30,
    readOnly: true,
  },
};
