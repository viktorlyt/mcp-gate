import "reflect-metadata";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NestFactory } from "@nestjs/core";
import type { INestApplication } from "@nestjs/common";
import { AppModule } from "./app.module.js";
import { loadConfig } from "./config.js";
import { migrate } from "./db/migrate.js";
import { seed } from "./db/seed.js";
import type { PgStore } from "./store/pg-store.js";
import { MCP, STORE } from "./tokens.js";

export interface GatewayHandle {
  app: INestApplication;
  store: PgStore;
  close: () => Promise<void>;
}

export async function startGateway(): Promise<GatewayHandle> {
  const config = loadConfig();
  await migrate(config.databaseUrl);
  if (process.env.RESEARCH_AGENT_TOKEN && process.env.OFFICE_AGENT_TOKEN) {
    await seed(config.databaseUrl);
  }
  const app = await NestFactory.create(AppModule, { logger: ["error", "warn", "log"] });
  app.enableShutdownHooks();
  await app.listen(config.port, "0.0.0.0");
  const store = app.get<PgStore>(STORE);
  const mcp = app.get<{ handler: { close: () => Promise<void> } }>(MCP);
  let closed = false;

  return {
    app,
    store,
    close: async () => {
      if (closed) return;
      closed = true;
      await mcp.handler.close();
      await app.close();
      await store.close();
    },
  };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectRun) {
  startGateway().catch((error) => {
    console.error("gateway failed to start");
    console.error(error instanceof Error ? error.message : "unknown error");
    process.exit(1);
  });
}
