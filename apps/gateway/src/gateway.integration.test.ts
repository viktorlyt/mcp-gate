import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { INestApplication } from "@nestjs/common";
import type { Server } from "node:http";
import pg from "pg";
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

function textOf(result: { content: Array<{ type: string; text?: string }> }): string {
  const block = result.content.find((item) => item.type === "text");
  return block && "text" in block ? String(block.text ?? "") : "";
}

describe("gateway integration", { skip: !databaseUrl }, () => {
  const samplePort = 3101;
  const gatewayPort = 3100;
  const gatewayUrl = `http://127.0.0.1:${gatewayPort}`;

  let sample: SampleMcpHandle | undefined;
  let gateway: GatewayHandle | undefined;
  let app: INestApplication | undefined;
  let sampleServer: Server | undefined;
  let pool: Pool | undefined;
  let client: Client | undefined;
  let transport: StreamableHTTPClientTransport | undefined;

  async function closeClient() {
    await client?.close().catch(() => undefined);
    await transport?.close().catch(() => undefined);
    client = undefined;
    transport = undefined;
  }

  async function closeGateway() {
    await closeClient();
    await gateway?.close().catch(() => undefined);
    await app?.close().catch(() => undefined);
    await pool?.end().catch(() => undefined);
    gateway = undefined;
    app = undefined;
    pool = undefined;
  }

  async function closeAll() {
    await closeGateway();
    await sample?.close().catch(() => undefined);
    if (sampleServer?.listening) {
      sampleServer.closeAllConnections();
      await new Promise<void>((resolve) => sampleServer?.close(() => resolve()));
    }
    sample = undefined;
    sampleServer = undefined;
  }

  async function startGatewayProcess() {
    gateway = await startGateway();
    app = gateway.app;
    pool = gateway.store.pool;
    await waitFor(`${gatewayUrl}/health`);
  }

  async function resetDatabase() {
    const resetPool = new pg.Pool({ connectionString: databaseUrl });
    try {
      await resetPool.query("TRUNCATE audit_events, approvals, policies, agents CASCADE");
    } finally {
      await resetPool.end();
    }
    await seed(databaseUrl);
  }

  async function connectAgent(token: string | undefined) {
    await closeClient();
    client = new Client({ name: "integration-test", version: "0.1.0" });
    transport = new StreamableHTTPClientTransport(new URL(`${gatewayUrl}/mcp`), {
      requestInit: {
        headers: { Authorization: `Bearer ${token}` },
      },
    });
    await client.connect(transport);
    return client;
  }

  async function admin(path: string, init: RequestInit = {}) {
    const response = await fetch(`${gatewayUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${process.env.ADMIN_TOKEN}`,
        "content-type": "application/json",
        ...(init.headers ?? {}),
      },
    });
    const body = await response.json().catch(() => ({}));
    return { response, body };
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
    await resetDatabase();

    sample = await startSampleMcp(samplePort);
    sampleServer = sample.server;
    await startGatewayProcess();
    await waitFor(`http://127.0.0.1:${samplePort}/health`);
  });

  after(async () => {
    await closeAll();
  });

  it("lists and calls a sample tool through the gateway", async () => {
    const mcp = await connectAgent(process.env.RESEARCH_AGENT_TOKEN);
    const tools = await mcp.listTools();
    assert.equal(tools.tools.map((tool) => tool.name).includes("read_file"), true);
    assert.equal(tools.tools.map((tool) => tool.name).includes("delete_file"), false);

    const result = await mcp.callTool({
      name: "read_file",
      arguments: { path: "notes/briefing.md" },
    });
    assert.match(textOf(result), /Sample contents/);
    await closeClient();
  });

  it("keeps a deny policy after gateway restart", async () => {
    const set = await admin("/admin/policies", {
      method: "POST",
      body: JSON.stringify({ agentId: "research", tool: "read_file", action: "deny" }),
    });
    assert.equal(set.response.status, 201);

    await closeGateway();
    await startGatewayProcess();

    const mcp = await connectAgent(process.env.RESEARCH_AGENT_TOKEN);
    const tools = await mcp.listTools();
    assert.equal(tools.tools.map((tool) => tool.name).includes("read_file"), false);
    const result = await mcp.callTool({
      name: "read_file",
      arguments: { path: "notes/briefing.md" },
    });
    assert.equal(result.isError, true);
    assert.match(textOf(result), /denied by policy/i);
    await closeClient();

    await admin("/admin/policies", {
      method: "POST",
      body: JSON.stringify({ agentId: "research", tool: "read_file", action: "allow" }),
    });
  });

  it("audits denied, unlisted, and revoked tool calls", async () => {
    const research = await connectAgent(process.env.RESEARCH_AGENT_TOKEN);

    const denied = await research.callTool({
      name: "delete_file",
      arguments: { path: "notes/old-draft.md" },
    });
    assert.equal(denied.isError, true);
    assert.match(textOf(denied), /denied by policy/i);

    const unlisted = await research.callTool({
      name: "launch_missiles",
      arguments: {},
    });
    assert.equal(unlisted.isError, true);
    assert.match(textOf(unlisted), /default deny/i);
    await closeClient();

    const revoke = await admin("/admin/agents/research/revoke", { method: "POST" });
    assert.equal(revoke.response.ok, true);
    const revokedClient = await connectAgent(process.env.RESEARCH_AGENT_TOKEN);
    const revoked = await revokedClient.callTool({
      name: "read_file",
      arguments: { path: "notes/briefing.md" },
    });
    assert.equal(revoked.isError, true);
    assert.match(textOf(revoked), /revoked/i);
    await closeClient();

    const audit = await admin("/admin/audit?limit=50");
    const events = audit.body as Array<{ tool: string; result: string; detail: string }>;
    assert.equal(
      events.some((event) => event.tool === "delete_file" && event.result === "denied"),
      true,
    );
    assert.equal(
      events.some((event) => event.tool === "launch_missiles" && event.result === "denied"),
      true,
    );
    assert.equal(
      events.some((event) => event.tool === "read_file" && event.result === "revoked"),
      true,
    );

    await admin("/admin/agents/research/restore", { method: "POST" });
  });

  it("requires a new approval after revoke and restore", async () => {
    const args = { path: `notes/revoke-${Date.now()}.md` };
    const office = await connectAgent(process.env.OFFICE_AGENT_TOKEN);
    const pending = await office.callTool({ name: "delete_file", arguments: args });
    assert.equal(pending.isError, true);
    const pendingBody = JSON.parse(textOf(pending)) as { approvalId: string };
    await closeClient();

    const approved = await admin(`/admin/approvals/${pendingBody.approvalId}/approve`, { method: "POST" });
    assert.equal(approved.response.ok, true);

    await admin("/admin/agents/office/revoke", { method: "POST" });
    await admin("/admin/agents/office/restore", { method: "POST" });

    const retryClient = await connectAgent(process.env.OFFICE_AGENT_TOKEN);
    const retry = await retryClient.callTool({ name: "delete_file", arguments: args });
    assert.equal(retry.isError, true);
    assert.match(textOf(retry), /pending|approval/i);
    await closeClient();
  });

  it("executes a concurrent approval retry only once", async () => {
    const args = {
      to: "ops@example.com",
      subject: `concurrent-${Date.now()}`,
      body: "Please review",
    };
    const office = await connectAgent(process.env.OFFICE_AGENT_TOKEN);
    const pending = await office.callTool({ name: "send_email", arguments: args });
    const pendingBody = JSON.parse(textOf(pending)) as { approvalId: string };
    await closeClient();
    await admin(`/admin/approvals/${pendingBody.approvalId}/approve`, { method: "POST" });

    const results = await Promise.all(
      Array.from({ length: 8 }, async () => {
        const retryClient = new Client({ name: "concurrent-approval", version: "0.1.0" });
        const retryTransport = new StreamableHTTPClientTransport(new URL(`${gatewayUrl}/mcp`), {
          requestInit: {
            headers: { Authorization: `Bearer ${process.env.OFFICE_AGENT_TOKEN}` },
          },
        });
        try {
          await retryClient.connect(retryTransport);
          return await retryClient.callTool({ name: "send_email", arguments: args });
        } finally {
          await retryClient.close().catch(() => undefined);
          await retryTransport.close().catch(() => undefined);
        }
      }),
    );

    const executed = results.filter((result) => result.isError !== true);
    assert.equal(executed.length, 1);
  });

  it("enforces the daily spending limit under concurrent payments", async () => {
    await admin("/admin/policies", {
      method: "POST",
      body: JSON.stringify({
        agentId: "office",
        tool: "make_payment",
        action: "allow",
        maxAmount: 20,
      }),
    });
    await pool?.query("DELETE FROM audit_events WHERE agent_id = $1", ["office"]);

    const results = await Promise.all(
      Array.from({ length: 8 }, async (_, index) => {
        const payClient = new Client({ name: `concurrent-pay-${index}`, version: "0.1.0" });
        const payTransport = new StreamableHTTPClientTransport(new URL(`${gatewayUrl}/mcp`), {
          requestInit: {
            headers: { Authorization: `Bearer ${process.env.OFFICE_AGENT_TOKEN}` },
          },
        });
        try {
          await payClient.connect(payTransport);
          return await payClient.callTool({
            name: "make_payment",
            arguments: { amount: 20, currency: "USD", recipient: `Vendor ${index}` },
          });
        } finally {
          await payClient.close().catch(() => undefined);
          await payTransport.close().catch(() => undefined);
        }
      }),
    );

    const executed = results.filter((result) => result.isError !== true);
    assert.equal(executed.length, 1);

    await admin("/admin/policies", {
      method: "POST",
      body: JSON.stringify({
        agentId: "office",
        tool: "make_payment",
        action: "ask",
        maxAmount: 20,
      }),
    });
  });

  it("enforces the rate limit under concurrent calls", async () => {
    await pool?.query("DELETE FROM audit_events WHERE agent_id = $1 AND created_at >= now() - interval '1 minute'", [
      "research",
    ]);

    const results = await Promise.all(
      Array.from({ length: 16 }, async (_, index) => {
        const rateClient = new Client({ name: `concurrent-rate-${index}`, version: "0.1.0" });
        const rateTransport = new StreamableHTTPClientTransport(new URL(`${gatewayUrl}/mcp`), {
          requestInit: {
            headers: { Authorization: `Bearer ${process.env.RESEARCH_AGENT_TOKEN}` },
          },
        });
        try {
          await rateClient.connect(rateTransport);
          return await rateClient.callTool({
            name: "read_file",
            arguments: { path: `notes/rate-${index}.md` },
          });
        } finally {
          await rateClient.close().catch(() => undefined);
          await rateTransport.close().catch(() => undefined);
        }
      }),
    );

    const executed = results.filter((result) => result.isError !== true);
    assert.equal(executed.length <= 8, true);
    assert.equal(executed.length >= 1, true);
    const limited = results.filter((result) => /rate limit/i.test(textOf(result)));
    assert.equal(limited.length >= 1, true);
  });

  it("returns 409 when approving an already decided request", async () => {
    await pool?.query("DELETE FROM audit_events WHERE agent_id = $1 AND created_at >= now() - interval '1 minute'", [
      "office",
    ]);
    const args = { path: `notes/conflict-${Date.now()}.md` };
    const office = await connectAgent(process.env.OFFICE_AGENT_TOKEN);
    const pending = await office.callTool({ name: "delete_file", arguments: args });
    const pendingBody = JSON.parse(textOf(pending)) as { approvalId: string };
    await closeClient();

    const first = await admin(`/admin/approvals/${pendingBody.approvalId}/approve`, { method: "POST" });
    assert.equal(first.response.ok, true);
    const second = await admin(`/admin/approvals/${pendingBody.approvalId}/approve`, { method: "POST" });
    assert.equal(second.response.status, 409);

    const missing = await admin("/admin/approvals/does-not-exist/approve", { method: "POST" });
    assert.equal(missing.response.status, 404);

    const invalid = await admin("/admin/policies", {
      method: "POST",
      body: JSON.stringify({ agentId: "office", tool: "read_file", action: "maybe" }),
    });
    assert.equal(invalid.response.status, 400);
  });
});
