import { createServer } from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import * as z from "zod/v4";
import { runSampleTool } from "./tools.js";

const port = Number(process.env.SAMPLE_MCP_PORT ?? 3001);

const handler = createMcpHandler(
  () => {
    const server = new McpServer({ name: "mcp-gate-sample", version: "0.1.0" });

    server.registerTool(
      "read_file",
      {
        description: "Read a sample file. No real filesystem access.",
        inputSchema: z.object({ path: z.string() }),
      },
      async ({ path }) => ({ content: [{ type: "text", text: runSampleTool("read_file", { path }) }] }),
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
      async ({ path }) => ({
        content: [{ type: "text", text: runSampleTool("delete_file", { path }) }],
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

createServer((req, res) => {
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
}).listen(port, "0.0.0.0", () => {
  console.error(`sample MCP server listening on ${port}`);
});
