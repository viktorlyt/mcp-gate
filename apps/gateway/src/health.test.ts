import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { HttpException } from "@nestjs/common";
import { HealthController } from "./health.controller.js";
import { MemoryStore } from "./store/memory-store.js";

describe("health", () => {
  it("returns 503 when the database is unavailable", async () => {
    const store = new MemoryStore();
    store.fail = true;
    const controller = new HealthController(store);
    await assert.rejects(
      () => controller.health(),
      (error: unknown) => {
        assert.equal(error instanceof HttpException, true);
        assert.equal((error as HttpException).getStatus(), 503);
        return true;
      },
    );
  });

  it("returns ok when the database is available", async () => {
    const controller = new HealthController(new MemoryStore());
    assert.deepEqual(await controller.health(), { ok: true });
  });
});
