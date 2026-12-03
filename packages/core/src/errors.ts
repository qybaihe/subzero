export class ModelCallError extends Error {
  readonly status?: number;
  readonly code?: string;
  readonly body?: string;

  constructor(message: string, options: { status?: number; code?: string; body?: string; cause?: unknown } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "ModelCallError";
    this.status = options.status;
    this.code = options.code;
    this.body = options.body;
  }
}
