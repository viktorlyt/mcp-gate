import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { AppModule } from "./app.module.js";
import { loadConfig } from "./config.js";
import { migrate } from "./db/migrate.js";
import { seed } from "./db/seed.js";

async function bootstrap() {
  const config = loadConfig();
  await migrate(config.databaseUrl);
  if (process.env.RESEARCH_AGENT_TOKEN && process.env.OFFICE_AGENT_TOKEN) {
    await seed(config.databaseUrl);
  }
  const app = await NestFactory.create(AppModule, { logger: ["error", "warn", "log"] });
  await app.listen(config.port, "0.0.0.0");
}

bootstrap().catch((error) => {
  console.error("gateway failed to start");
  console.error(error instanceof Error ? error.message : "unknown error");
  process.exit(1);
});
