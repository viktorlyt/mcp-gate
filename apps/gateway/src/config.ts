export interface GatewayConfig {
  port: number;
  databaseUrl: string;
  adminToken: string;
  sampleMcpUrl: string;
  rateLimitPerMinute: number;
  dailySpendLimit: number;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): GatewayConfig {
  const databaseUrl = env.DATABASE_URL;
  const adminToken = env.ADMIN_TOKEN;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required");
  }
  if (!adminToken) {
    throw new Error("ADMIN_TOKEN is required");
  }
  return {
    port: Number(env.PORT ?? env.GATEWAY_PORT ?? 3000),
    databaseUrl,
    adminToken,
    sampleMcpUrl: env.SAMPLE_MCP_URL ?? "http://127.0.0.1:3001/mcp",
    rateLimitPerMinute: Number(env.RATE_LIMIT_PER_MINUTE ?? 8),
    dailySpendLimit: Number(env.DAILY_SPEND_LIMIT ?? 25),
  };
}
