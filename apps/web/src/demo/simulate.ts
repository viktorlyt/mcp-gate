export function simulateTool(tool: string, args: Record<string, unknown>): string {
  switch (tool) {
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
      return `Simulated result for ${tool}.`;
  }
}
