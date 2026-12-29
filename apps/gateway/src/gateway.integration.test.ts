import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { INestApplication } from "@nestjs/common";
import type { Server } from "node:http";
import type { Pool } from "pg";
import { migrate } from "./db/migrate.js";
import { seed } from "./db/seed.js";
import { startGateway, type GatewayHandle } from "./main.js";
import { startSampleMcp, type SampleMcpHandle } from "./sample-mcp/main.js";

const databaseUrl = process.env.DATABASE_URL;

async function waitFor(url: string, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // retry
    }
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

describe("gateway integration", { skip: !databaseUrl }, () => {
  const samplePort = 3101;
  const gatewayPort = 3100;

  let sample: SampleMcpHandle | undefined;
  let gateway: GatewayHandle | undefined;
  let app: INestApplication | undefined;
  let sampleServer: Server | undefined;
  let pool: Pool | undefined;
  let client: Client | undefined;
  let transport: StreamableHTTPClientTransport | undefined;

  async function closeAll() {
    await client?.close().catch(() => undefined);
    await transport?.close().catch(() => undefined);
    client = undefined;
    transport = undefined;

    await gateway?.close().catch(() => undefined);
    await app?.close().catch(() => undefined);
    await pool?.end().catch(() => undefined);
    gateway = undefined;
    app = undefined;
    pool = undefined;

    await sample?.close().catch(() => undefined);
    if (sampleServer?.listening) {
      sampleServer.closeAllConnections();
      await new Promise<void>((resolve) => sampleServer?.close(() => resolve()));
    }
    sample = undefined;
    sampleServer = undefined;
  }

  before(async () => {
    process.env.ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? "test-admin-token";
    process.env.RESEARCH_AGENT_TOKEN = process.env.RESEARCH_AGENT_TOKEN ?? "test-research-token";
    process.env.OFFICE_AGENT_TOKEN = process.env.OFFICE_AGENT_TOKEN ?? "test-office-token";
    process.env.SAMPLE_MCP_PORT = String(samplePort);
    process.env.PORT = String(gatewayPort);
    process.env.SAMPLE_MCP_URL = `http://127.0.0.1:${samplePort}/mcp`;
    process.env.DATABASE_URL = databaseUrl;

    await migrate(databaseUrl);
    await seed(databaseUrl);

    sample = await startSampleMcp(samplePort);
    sampleServer = sample.server;
    gateway = await startGateway();
    app = gateway.app;
    pool = gateway.store.pool;

    await waitFor(`http://127.0.0.1:${samplePort}/health`);
    await waitFor(`http://127.0.0.1:${gatewayPort}/health`);
  });

  after(async () => {
    await closeAll();
  });

  it("lists and calls a sample tool through the gateway", async () => {
    client = new Client({ name: "integration-test", version: "0.1.0" });
    transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${gatewayPort}/mcp`), {
      requestInit: {
        headers: { Authorization: `Bearer ${process.env.RESEARCH_AGENT_TOKEN}` },
      },
    });

    try {
      await client.connect(transport);
      const tools = await client.listTools();
      assert.equal(tools.tools.map((tool) => tool.name).includes("read_file"), true);
      assert.equal(tools.tools.map((tool) => tool.name).includes("delete_file"), false);

      const result = await client.callTool({
        name: "read_file",
        arguments: { path: "notes/briefing.md" },
      });
      const text = result.content.find((block) => block.type === "text");
      assert.match(text && "text" in text ? text.text : "", /Sample contents/);
    } finally {
      await client.close().catch(() => undefined);
      await transport.close().catch(() => undefined);
      client = undefined;
      transport = undefined;
    }
  });
});
