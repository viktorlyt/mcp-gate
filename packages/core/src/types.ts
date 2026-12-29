export type PolicyAction = "allow" | "ask" | "deny";

export type ApprovalStatus = "pending" | "approved" | "rejected" | "consumed" | "cancelled";

export type AuditResult =
  | "allowed"
  | "denied"
  | "pending"
  | "approved"
  | "rejected"
  | "revoked"
  | "rate_limited"
  | "spend_limited"
  | "error";

export interface ToolPolicy {
  tool: string;
  action: PolicyAction;
  /** Optional per-call cap for payment-like tools. */
  maxAmount?: number;
}

export interface AgentRecord {
  id: string;
  name: string;
  revoked: boolean;
}

export interface ApprovalRecord {
  id: string;
  agentId: string;
  tool: string;
  arguments: Record<string, unknown>;
  status: ApprovalStatus;
  createdAt: string;
}

export interface Limits {
  rateLimitPerMinute: number;
  dailySpendLimit: number;
}

export interface UsageSnapshot {
  callsLastMinute: number;
  spentToday: number;
}

export interface EvaluateInput {
  agent: AgentRecord;
  tool: string;
  args: Record<string, unknown>;
  policy: ToolPolicy | undefined;
  usage: UsageSnapshot;
  limits: Limits;
  matchingApproval?: ApprovalRecord;
  databaseAvailable?: boolean;
}

export interface EvaluateResult {
  decision: "execute" | "pending" | "deny";
  result: AuditResult;
  reason: string;
  cost: number;
  consumeApprovalId?: string;
}

export const SAMPLE_TOOLS = [
  "read_file",
  "search_web",
  "send_email",
  "delete_file",
  "make_payment",
] as const;

export type SampleTool = (typeof SAMPLE_TOOLS)[number];

export const DEFAULT_LIMITS: Limits = {
  rateLimitPerMinute: 8,
  dailySpendLimit: 25,
};

export const SEARCH_WEB_COST = 0.02;
