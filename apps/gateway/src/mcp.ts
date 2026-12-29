import { toNodeHandler } from "@modelcontextprotocol/node";
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { SAMPLE_TOOLS } from "@mcp-gate/core";
import * as z from "zod/v4";
import type { GateService } from "./gate.service.js";

const TOOL_SCHEMAS: Record<string, z.ZodObject<z.ZodRawShape>> = {
  read_file: z.object({ path: z.string() }),
  search_web: z.object({ query: z.string() }),
  send_email: z.object({ to: z.string(), subject: z.string(), body: z.string() }),
  delete_file: z.object({ path: z.string() }),
  make_payment: z.object({
    amount: z.number(),
    currency: z.string(),
    recipient: z.string(),
  }),
};

export function createGatewayMcp(gate: GateService) {
  const handler = createMcpHandler(
    async ({ authInfo }) => {
      const server = new McpServer({ name: "mcp-gate", version: "0.1.0" });
      const agentId = authInfo?.clientId;
      if (!agentId) {
        return server;
      }

      const upstreamTools = await gate.listUpstreamTools();
      const tools =
        upstreamTools.length > 0
          ? upstreamTools
          : SAMPLE_TOOLS.map((name) => ({ name, description: name }));

      for (const tool of tools) {
        const schema = TOOL_SCHEMAS[tool.name] ?? z.record(z.string(), z.unknown());
        server.registerTool(
          tool.name,
          {
            description: tool.description ?? tool.name,
            inputSchema: schema,
          },
          async (args) => {
            const outcome = await gate.callTool(agentId, tool.name, (args ?? {}) as Record<string, unknown>);
            return outcome;
          },
        );
      }

      server.server.setRequestHandler("tools/list", async () => {
        const visible = await gate.listVisibleTools(agentId);
        const visibleNames = new Set(visible.map((tool) => tool.name));
        return {
          tools: tools
            .filter((tool) => visibleNames.has(tool.name))
            .map((tool) => ({
              name: tool.name,
              description: tool.description ?? tool.name,
              inputSchema: {
                type: "object" as const,
                ...(z.toJSONSchema(TOOL_SCHEMAS[tool.name] ?? z.record(z.string(), z.unknown())) as Record<
                  string,
                  unknown
                >),
              },
            })),
        };
      });

      server.server.setRequestHandler("tools/call", async (request) => {
        const name = request.params.name;
        const args = (request.params.arguments ?? {}) as Record<string, unknown>;
        return gate.callTool(agentId, name, args);
      });

      return server;
    },
    { responseMode: "json" },
  );

  return { handler, node: toNodeHandler(handler) };
}
