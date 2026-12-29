import { createServer, type Server } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { runSampleTool } from "./tools.js";

export interface SampleMcpHandle {
  server: Server;
  close: () => Promise<void>;
}

function closeHttpServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
    server.closeAllConnections();
  });
}

export async function startSampleMcp(port = Number(process.env.SAMPLE_MCP_PORT ?? 3001)): Promise<SampleMcpHandle> {
  const handler = createMcpHandler(
    () => {
      const server = new McpServer({ name: "mcp-gate-sample", version: "0.1.0" });

      server.registerTool(
        "read_file",
        {
          description: "Read a sample file. No real filesystem access.",
          inputSchema: z.object({ path: z.string() }),
        },
        async ({ path: filePath }) => ({
          content: [{ type: "text", text: runSampleTool("read_file", { path: filePath }) }],
        }),
      );

      server.registerTool(
        "search_web",
        {
          description: "Return canned search results.",
          inputSchema: z.object({ query: z.string() }),
        },
        async ({ query }) => ({
          content: [{ type: "text", text: runSampleTool("search_web", { query }) }],
        }),
      );

      server.registerTool(
        "send_email",
        {
          description: "Pretend to send an email.",
          inputSchema: z.object({
            to: z.string(),
            subject: z.string(),
            body: z.string(),
          }),
        },
        async (args) => ({ content: [{ type: "text", text: runSampleTool("send_email", args) }] }),
      );

      server.registerTool(
        "delete_file",
        {
          description: "Pretend to delete a sample file.",
          inputSchema: z.object({ path: z.string() }),
        },
        async ({ path: filePath }) => ({
          content: [{ type: "text", text: runSampleTool("delete_file", { path: filePath }) }],
        }),
      );

      server.registerTool(
        "make_payment",
        {
          description: "Pretend to make a payment.",
          inputSchema: z.object({
            amount: z.number(),
            currency: z.string(),
            recipient: z.string(),
          }),
        },
        async (args) => ({ content: [{ type: "text", text: runSampleTool("make_payment", args) }] }),
      );

      return server;
    },
    { responseMode: "json" },
  );

  const node = toNodeHandler(handler);
  const server = createServer((req, res) => {
    if (req.url === "/health") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.url?.startsWith("/mcp")) {
      void node(req, res);
      return;
    }
    res.writeHead(404);
    res.end("Not found");
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "0.0.0.0", () => resolve());
  });

  return {
    server,
    close: async () => {
      await handler.close();
      await closeHttpServer(server);
    },
  };
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectRun) {
  const port = Number(process.env.SAMPLE_MCP_PORT ?? 3001);
  startSampleMcp(port)
    .then(() => {
      console.error(`sample MCP server listening on ${port}`);
    })
    .catch((error) => {
      console.error("sample MCP server failed to start");
      console.error(error instanceof Error ? error.message : "unknown error");
      process.exit(1);
    });
}
