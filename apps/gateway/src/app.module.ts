import { Module } from "@nestjs/common";
import pg from "pg";
import { AdminController } from "./admin.controller.js";
import { AdminGuard } from "./admin.guard.js";
import { loadConfig } from "./config.js";
import { GateService } from "./gate.service.js";
import { HealthController } from "./health.controller.js";
import { createGatewayMcp } from "./mcp.js";
import { McpController } from "./mcp.controller.js";
import { PgStore } from "./store/pg-store.js";
import { CONFIG, GATE, MCP, STORE } from "./tokens.js";
import { UpstreamMcp } from "./upstream.js";

export function attachPoolErrorHandler(pool: pg.Pool): void {
  pool.on("error", () => {
    console.error("PostgreSQL pool error");
  });
}

@Module({
  controllers: [HealthController, AdminController, McpController],
  providers: [
    AdminGuard,
    {
      provide: CONFIG,
      useFactory: () => loadConfig(),
    },
    {
      provide: STORE,
      inject: [CONFIG],
      useFactory: (config: ReturnType<typeof loadConfig>) => {
        const pool = new pg.Pool({ connectionString: config.databaseUrl });
        attachPoolErrorHandler(pool);
        return new PgStore(pool);
      },
    },
    {
      provide: GATE,
      inject: [STORE, CONFIG],
      useFactory: (store: PgStore, config: ReturnType<typeof loadConfig>) =>
        new GateService(store, new UpstreamMcp(config.sampleMcpUrl), {
          rateLimitPerMinute: config.rateLimitPerMinute,
          dailySpendLimit: config.dailySpendLimit,
        }),
    },
    {
      provide: MCP,
      inject: [GATE],
      useFactory: (gate: GateService) => createGatewayMcp(gate),
    },
  ],
})
export class AppModule {}
