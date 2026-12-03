const SECRET_NAME_PATTERN = /(KEY|SECRET|TOKEN|PASSWORD|CREDENTIAL|AUTH)/i;
const SENSITIVE_URL_NAMES = new Set(["DATABASE_URL", "REDIS_URL", "AMQP_URL", "MONGODB_URI", "PGPASSWORD"]);

export interface ScrubEnvOptions {
  readonly allowSecrets?: boolean;
  readonly extraDeniedNames?: readonly string[];
}

export function scrubSecretEnv(
  env: NodeJS.ProcessEnv,
  options: ScrubEnvOptions = {},
): Record<string, string> {
  const clean: Record<string, string> = {};
  const denied = new Set(options.extraDeniedNames ?? []);
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) {
      continue;
    }
    if (
      !options.allowSecrets &&
      (SECRET_NAME_PATTERN.test(name) || SENSITIVE_URL_NAMES.has(name) || denied.has(name))
    ) {
      continue;
    }
    clean[name] = value;
  }
  return clean;
}

export function isTruthyFlag(value: string | undefined): boolean {
  return value === "1" || value === "true" || value === "yes" || value === "on";
}
