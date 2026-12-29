import { Controller, Get, HttpException, Inject } from "@nestjs/common";
import type { GatewayStore } from "./store/types.js";
import { STORE } from "./tokens.js";

@Controller()
export class HealthController {
  constructor(@Inject(STORE) private readonly store: GatewayStore) {}

  @Get("health")
  async health() {
    try {
      await this.store.ping();
      return { ok: true };
    } catch {
      throw new HttpException({ ok: false }, 503);
    }
  }
}
