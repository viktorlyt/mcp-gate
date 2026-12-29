export interface GatewayConfig {
  port: number;
  databaseUrl: string;
  adminToken: string;
  sampleMcpUrl: string;
  rateLimitPerMinute: number;
  dailySpendLimit: number;
}

function requireSecret(name: string, value: string | undefined): string {
  if (!value) {
    throw new Error(`${name} is required`);
  }
  if (value.startsWith("replace-with-")) {
    throw new Error(`${name} is a placeholder; generate a token with openssl rand -hex 32`);
  }
  return value;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required");
  }

  const adminToken = requireSecret("ADMIN_TOKEN", env.ADMIN_TOKEN);
  const researchToken = requireSecret("RESEARCH_AGENT_TOKEN", env.RESEARCH_AGENT_TOKEN);
  const officeToken = requireSecret("OFFICE_AGENT_TOKEN", env.OFFICE_AGENT_TOKEN);

  if (adminToken === researchToken || adminToken === officeToken || researchToken === officeToken) {
    throw new Error("ADMIN_TOKEN and agent tokens must be unique");
  }

  const rateLimitPerMinute = Number(env.RATE_LIMIT_PER_MINUTE ?? 8);
  const dailySpendLimit = Number(env.DAILY_SPEND_LIMIT ?? 25);
  if (!Number.isFinite(rateLimitPerMinute) || rateLimitPerMinute <= 0) {
    throw new Error("RATE_LIMIT_PER_MINUTE must be a finite number greater than 0");
  }
  if (!Number.isFinite(dailySpendLimit) || dailySpendLimit <= 0) {
    throw new Error("DAILY_SPEND_LIMIT must be a finite number greater than 0");
  }

  return {
    port: Number(env.PORT ?? env.GATEWAY_PORT ?? 3000),
    databaseUrl,
    adminToken,
    sampleMcpUrl: env.SAMPLE_MCP_URL ?? "http://127.0.0.1:3001/mcp",
    rateLimitPerMinute,
    dailySpendLimit,
  };
}
