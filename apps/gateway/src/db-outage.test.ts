import assert from "node:assert/strict";
import { describe, it } from "node:test";
import pg from "pg";
import { attachPoolErrorHandler } from "./app.module.js";
import { GateService } from "./gate.service.js";
import { PgStore } from "./store/pg-store.js";

describe("PostgreSQL outage", () => {
  it("logs pool errors safely and keeps tool calls failing closed", async () => {
    const pool = new pg.Pool({
      connectionString: "postgres://127.0.0.1:1/mcpgate",
      connectionTimeoutMillis: 200,
    });
    attachPoolErrorHandler(pool);

    const messages: string[] = [];
    const original = console.error;
    console.error = (...args: unknown[]) => {
      messages.push(args.map(String).join(" "));
    };

    let unhandled: unknown;
    const onUnhandled = (error: unknown) => {
      unhandled = error;
    };
    process.on("uncaughtException", onUnhandled);

    try {
      pool.emit("error", new Error("connect ECONNREFUSED 127.0.0.1:5432"));
      const store = new PgStore(pool);
      const gate = new GateService(
        store,
        {
          listTools: async () => [{ name: "read_file" }],
          callTool: async () => ({ content: [{ type: "text", text: "should not run" }] }),
        },
        { rateLimitPerMinute: 8, dailySpendLimit: 25 },
      );

      const result = await gate.callTool("research", "read_file", { path: "notes.txt" });
      assert.equal(result.isError, true);
      assert.match(result.content[0]?.text ?? "", /failed closed/i);
      assert.equal(unhandled, undefined);
      assert.equal(messages.includes("PostgreSQL pool error"), true);
      assert.equal(
        messages.some((message) => message.includes("ECONNREFUSED") || message.includes("5432")),
        false,
      );
    } finally {
      console.error = original;
      process.off("uncaughtException", onUnhandled);
      await pool.end().catch(() => undefined);
    }
  });
});
