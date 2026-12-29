import type { AgentRecord, ApprovalRecord, ApprovalStatus, AuditResult, ToolPolicy } from "@mcp-gate/core";

export interface AuditEventRecord {
  id: string;
  time: string;
  agentId: string | null;
  agentName: string | null;
  tool: string;
  arguments: Record<string, unknown>;
  result: AuditResult | string;
  detail: string;
  cost: number;
}

export interface GatewayStore {
  ping(): Promise<void>;
  findAgentByTokenHash(tokenHash: string): Promise<AgentRecord | undefined>;
  getAgent(id: string): Promise<AgentRecord | undefined>;
  listAgents(): Promise<AgentRecord[]>;
  setRevoked(agentId: string, revoked: boolean): Promise<void>;
  listPolicies(agentId: string): Promise<ToolPolicy[]>;
  setPolicy(agentId: string, policy: ToolPolicy): Promise<void>;
  listApprovals(status?: ApprovalStatus): Promise<ApprovalRecord[]>;
  getApproval(id: string): Promise<ApprovalRecord | undefined>;
  insertApproval(approval: ApprovalRecord): Promise<void>;
  updateApprovalStatus(id: string, status: ApprovalStatus): Promise<void>;
  decideApproval(id: string, status: "approved" | "rejected"): Promise<boolean>;
  consumeApproval(id: string): Promise<boolean>;
  cancelPendingApprovals(agentId: string): Promise<void>;
  cancelUnusedApprovals(agentId: string): Promise<void>;
  insertAudit(event: AuditEventRecord): Promise<void>;
  updateAudit(id: string, patch: { result?: string; detail?: string; cost?: number }): Promise<void>;
  listAudit(limit?: number): Promise<AuditEventRecord[]>;
  usageFor(agentId: string): Promise<{ callsLastMinute: number; spentToday: number }>;
  withAgentLock<T>(agentId: string, fn: (store: GatewayStore) => Promise<T>): Promise<T>;
}
