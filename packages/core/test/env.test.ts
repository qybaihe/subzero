import { describe, expect, it } from "vitest";
import { scrubSecretEnv } from "../src/index.js";

describe("scrubSecretEnv", () => {
  it("removes API keys, custom auth variables, and database credentials while keeping PATH", () => {
    const clean = scrubSecretEnv({
      PATH: "/usr/bin:/bin",
      SUBZERO_API_KEY: "sk-subzero",
      OPENAI_API_KEY: "sk-openai",
      CUSTOM_LLM_AUTH: "sk-custom",
      DATABASE_URL: "postgres://admin:pw@db/prod",
      SUBZERO_MODEL: "gpt-6-astra",
    });
    expect(clean).toEqual({ PATH: "/usr/bin:/bin", SUBZERO_MODEL: "gpt-6-astra" });
  });

  it("denies extra names and honors the explicit allowSecrets opt-in", () => {
    const env = { PATH: "/bin", MY_ENDPOINT: "https://ok", CUSTOM_CRED: "1", SUBZERO_API_KEY: "sk" };
    expect(scrubSecretEnv(env, { extraDeniedNames: ["CUSTOM_CRED"] })).toEqual({
      PATH: "/bin",
      MY_ENDPOINT: "https://ok",
    });
    expect(scrubSecretEnv(env, { allowSecrets: true }).SUBZERO_API_KEY).toBe("sk");
  });
});
