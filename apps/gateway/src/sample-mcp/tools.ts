export const SAMPLE_TOOL_DEFS = [
  {
    name: "read_file",
    description: "Read a sample file. No real filesystem access.",
    schema: {
      path: "string",
    },
  },
  {
    name: "search_web",
    description: "Return canned search results.",
    schema: {
      query: "string",
    },
  },
  {
    name: "send_email",
    description: "Pretend to send an email.",
    schema: {
      to: "string",
      subject: "string",
      body: "string",
    },
  },
  {
    name: "delete_file",
    description: "Pretend to delete a sample file.",
    schema: {
      path: "string",
    },
  },
  {
    name: "make_payment",
    description: "Pretend to make a payment.",
    schema: {
      amount: "number",
      currency: "string",
      recipient: "string",
    },
  },
] as const;

export function runSampleTool(name: string, args: Record<string, unknown>): string {
  switch (name) {
    case "read_file":
      return `Sample contents of ${String(args.path ?? "unknown")}: quarterly notes, no real files.`;
    case "search_web":
      return `Simulated results for "${String(args.query ?? "")}": MCP gateways, tool permissions, audit logs.`;
    case "send_email":
      return `Simulated send to ${String(args.to ?? "unknown")} with subject "${String(args.subject ?? "")}".`;
    case "delete_file":
      return `Simulated deletion of ${String(args.path ?? "unknown")}.`;
    case "make_payment":
      return `Simulated payment of ${String(args.amount ?? 0)} ${String(args.currency ?? "USD")} to ${String(args.recipient ?? "unknown")}.`;
    default:
      throw new Error(`Unknown tool ${name}`);
  }
}
