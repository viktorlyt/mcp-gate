import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadConfig } from "./config.js";

const valid = {
  DATABASE_URL: "postgres://localhost/mcpgate",
  ADMIN_TOKEN: "admin-token-value",
  RESEARCH_AGENT_TOKEN: "research-token-value",
  OFFICE_AGENT_TOKEN: "office-token-value",
};

describe("loadConfig", () => {
  it("accepts distinct real tokens and default limits", () => {
    const config = loadConfig(valid);
    assert.equal(config.rateLimitPerMinute, 8);
    assert.equal(config.dailySpendLimit, 25);
  });

  it("reads rate and spend limits from the environment", () => {
    const config = loadConfig({
      ...valid,
      RATE_LIMIT_PER_MINUTE: "3",
      DAILY_SPEND_LIMIT: "10",
    });
    assert.equal(config.rateLimitPerMinute, 3);
    assert.equal(config.dailySpendLimit, 10);
  });

  it("refuses missing tokens", () => {
    assert.throws(() => loadConfig({ DATABASE_URL: valid.DATABASE_URL }), /ADMIN_TOKEN is required/);
  });

  it("refuses placeholder tokens without printing values", () => {
    assert.throws(
      () =>
        loadConfig({
          ...valid,
          ADMIN_TOKEN: "replace-with-a-long-admin-token",
        }),
      (error: unknown) => {
        assert.equal(error instanceof Error, true);
        assert.match((error as Error).message, /ADMIN_TOKEN is a placeholder/);
        assert.equal((error as Error).message.includes("replace-with-a-long-admin-token"), false);
        return true;
      },
    );
  });

  it("refuses identical admin and agent tokens without printing values", () => {
    assert.throws(
      () =>
        loadConfig({
          ...valid,
          OFFICE_AGENT_TOKEN: valid.ADMIN_TOKEN,
        }),
      (error: unknown) => {
        assert.equal(error instanceof Error, true);
        assert.match((error as Error).message, /must be unique/);
        assert.equal((error as Error).message.includes(valid.ADMIN_TOKEN), false);
        return true;
      },
    );
  });
});
