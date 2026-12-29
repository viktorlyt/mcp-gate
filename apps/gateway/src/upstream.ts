import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

export interface UpstreamTool {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
}

export class UpstreamMcp {
  constructor(private readonly url: string) {}

  async listTools(): Promise<UpstreamTool[]> {
    return this.withClient(async (client) => {
      const result = await client.listTools();
      return result.tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        inputSchema: tool.inputSchema as Record<string, unknown> | undefined,
      }));
    });
  }

  async callTool(name: string, args: Record<string, unknown>) {
    return this.withClient(async (client) => client.callTool({ name, arguments: args }));
  }

  private async withClient<T>(fn: (client: Client) => Promise<T>): Promise<T> {
    const client = new Client({ name: "mcp-gate", version: "0.1.0" });
    const transport = new StreamableHTTPClientTransport(new URL(this.url));
    try {
      await client.connect(transport);
      return await fn(client);
    } finally {
      await client.close().catch(() => undefined);
    }
  }
}
