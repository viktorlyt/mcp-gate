import type { AgentRecord, ApprovalRecord, ApprovalStatus, ToolPolicy } from "@mcp-gate/core";
import type { AuditEventRecord, GatewayStore } from "./types.js";

export class MemoryStore implements GatewayStore {
  agents = new Map<string, AgentRecord & { tokenHash: string }>();
  policies = new Map<string, ToolPolicy[]>();
  approvals: ApprovalRecord[] = [];
  audit: AuditEventRecord[] = [];
  fail = false;
  private locks = new Map<string, Promise<void>>();

  async ping(): Promise<void> {
    this.assertUp();
  }

  async findAgentByTokenHash(tokenHash: string): Promise<AgentRecord | undefined> {
    this.assertUp();
    for (const agent of this.agents.values()) {
      if (agent.tokenHash === tokenHash) {
        return { id: agent.id, name: agent.name, revoked: agent.revoked };
      }
    }
    return undefined;
  }

  async getAgent(id: string): Promise<AgentRecord | undefined> {
    this.assertUp();
    const agent = this.agents.get(id);
    return agent ? { id: agent.id, name: agent.name, revoked: agent.revoked } : undefined;
  }

  async listAgents(): Promise<AgentRecord[]> {
    this.assertUp();
    return [...this.agents.values()].map((agent) => ({
      id: agent.id,
      name: agent.name,
      revoked: agent.revoked,
    }));
  }

  async setRevoked(agentId: string, revoked: boolean): Promise<void> {
    this.assertUp();
    const agent = this.agents.get(agentId);
    if (agent) agent.revoked = revoked;
  }

  async listPolicies(agentId: string): Promise<ToolPolicy[]> {
    this.assertUp();
    return this.policies.get(agentId) ?? [];
  }

  async setPolicy(agentId: string, policy: ToolPolicy): Promise<void> {
    this.assertUp();
    const current = this.policies.get(agentId) ?? [];
    const next = current.some((item) => item.tool === policy.tool)
      ? current.map((item) => (item.tool === policy.tool ? policy : item))
      : [...current, policy];
    this.policies.set(agentId, next);
  }

  async listApprovals(status?: ApprovalStatus): Promise<ApprovalRecord[]> {
    this.assertUp();
    return this.approvals.filter((approval) => (status ? approval.status === status : true));
  }

  async getApproval(id: string): Promise<ApprovalRecord | undefined> {
    this.assertUp();
    return this.approvals.find((approval) => approval.id === id);
  }

  async insertApproval(approval: ApprovalRecord): Promise<void> {
    this.assertUp();
    this.approvals.unshift(approval);
  }

  async updateApprovalStatus(id: string, status: ApprovalStatus): Promise<void> {
    this.assertUp();
    const approval = this.approvals.find((item) => item.id === id);
    if (approval) approval.status = status;
  }

  async decideApproval(id: string, status: "approved" | "rejected"): Promise<boolean> {
    this.assertUp();
    const approval = this.approvals.find((item) => item.id === id);
    if (!approval || approval.status !== "pending") {
      return false;
    }
    approval.status = status;
    return true;
  }

  async consumeApproval(id: string): Promise<boolean> {
    this.assertUp();
    const approval = this.approvals.find((item) => item.id === id);
    if (!approval || approval.status !== "approved") {
      return false;
    }
    approval.status = "consumed";
    return true;
  }

  async cancelPendingApprovals(agentId: string): Promise<void> {
    this.assertUp();
    for (const approval of this.approvals) {
      if (approval.agentId === agentId && approval.status === "pending") {
        approval.status = "cancelled";
      }
    }
  }

  async cancelUnusedApprovals(agentId: string): Promise<void> {
    this.assertUp();
    for (const approval of this.approvals) {
      if (approval.agentId === agentId && (approval.status === "pending" || approval.status === "approved")) {
        approval.status = "cancelled";
      }
    }
  }

  async insertAudit(event: AuditEventRecord): Promise<void> {
    this.assertUp();
    this.audit.unshift(event);
  }

  async updateAudit(id: string, patch: { result?: string; detail?: string; cost?: number }): Promise<void> {
    this.assertUp();
    const event = this.audit.find((item) => item.id === id);
    if (!event) return;
    if (patch.result !== undefined) event.result = patch.result;
    if (patch.detail !== undefined) event.detail = patch.detail;
    if (patch.cost !== undefined) event.cost = patch.cost;
  }

  async listAudit(limit = 200): Promise<AuditEventRecord[]> {
    this.assertUp();
    return this.audit.slice(0, limit);
  }

  async usageFor(agentId: string): Promise<{ callsLastMinute: number; spentToday: number }> {
    this.assertUp();
    const minuteAgo = Date.now() - 60_000;
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const events = this.audit.filter((event) => event.agentId === agentId);
    const callsLastMinute = events.filter(
      (event) => Date.parse(event.time) >= minuteAgo && event.tool !== "revoke" && event.tool !== "restore",
    ).length;
    const spentToday = events
      .filter((event) => Date.parse(event.time) >= startOfDay.getTime())
      .filter((event) => event.result === "allowed" || event.result === "approved")
      .reduce((sum, event) => sum + event.cost, 0);
    return { callsLastMinute, spentToday };
  }

  async withAgentLock<T>(agentId: string, fn: (store: GatewayStore) => Promise<T>): Promise<T> {
    this.assertUp();
    const previous = this.locks.get(agentId) ?? Promise.resolve();
    let release: () => void = () => undefined;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.locks.set(
      agentId,
      previous.then(() => current),
    );
    await previous;
    try {
      return await fn(this);
    } finally {
      release();
    }
  }

  private assertUp(): void {
    if (this.fail) {
      throw new Error("database unavailable");
    }
  }
}
