import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import path from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { migrate } from "./db/migrate.js";
import { seed } from "./db/seed.js";

const databaseUrl = process.env.DATABASE_URL;
const gatewayRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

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
  let sample: ChildProcess;
  let gateway: ChildProcess;
  const samplePort = 3101;
  const gatewayPort = 3100;

  before(async () => {
    process.env.ADMIN_TOKEN = process.env.ADMIN_TOKEN ?? "test-admin-token";
    process.env.RESEARCH_AGENT_TOKEN = process.env.RESEARCH_AGENT_TOKEN ?? "test-research-token";
    process.env.OFFICE_AGENT_TOKEN = process.env.OFFICE_AGENT_TOKEN ?? "test-office-token";
    await migrate(databaseUrl);
    await seed(databaseUrl);

    sample = spawn("npx", ["tsx", "src/sample-mcp/main.ts"], {
      cwd: gatewayRoot,
      env: { ...process.env, SAMPLE_MCP_PORT: String(samplePort) },
      stdio: "pipe",
    });
    gateway = spawn("npx", ["tsx", "src/main.ts"], {
      cwd: gatewayRoot,
      env: {
        ...process.env,
        PORT: String(gatewayPort),
        SAMPLE_MCP_URL: `http://127.0.0.1:${samplePort}/mcp`,
        DATABASE_URL: databaseUrl,
      },
      stdio: "pipe",
    });

    await waitFor(`http://127.0.0.1:${samplePort}/health`);
    await waitFor(`http://127.0.0.1:${gatewayPort}/health`);
  });

  after(async () => {
    sample?.kill("SIGTERM");
    gateway?.kill("SIGTERM");
    await Promise.race([once(sample, "exit"), new Promise((resolve) => setTimeout(resolve, 1000))]);
    await Promise.race([once(gateway, "exit"), new Promise((resolve) => setTimeout(resolve, 1000))]);
  });

  it("lists and calls a sample tool through the gateway", async () => {
    const client = new Client({ name: "integration-test", version: "0.1.0" });
    const transport = new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${gatewayPort}/mcp`), {
      requestInit: {
        headers: { Authorization: `Bearer ${process.env.RESEARCH_AGENT_TOKEN}` },
      },
    });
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
    await client.close();
  });
});
