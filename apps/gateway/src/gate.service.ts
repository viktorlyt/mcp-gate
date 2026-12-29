import {
  evaluateToolCall,
  findMatchingApproval,
  isToolVisible,
  policyFor,
  type AgentRecord,
  type ApprovalRecord,
} from "@mcp-gate/core";
import { newId } from "./crypto.js";
import { conflict, notFound } from "./errors.js";
import type { GatewayStore } from "./store/types.js";
import type { UpstreamMcp, UpstreamTool } from "./upstream.js";

export interface GateLimits {
  rateLimitPerMinute: number;
  dailySpendLimit: number;
}

export interface ToolCallOutcome {
  [key: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
  structuredContent?: Record<string, unknown>;
}

export class GateService {
  constructor(
    private readonly store: GatewayStore,
    private readonly upstream: Pick<UpstreamMcp, "listTools" | "callTool">,
    private readonly limits: GateLimits,
  ) {}

  async authenticate(tokenHash: string): Promise<AgentRecord | undefined> {
    try {
      await this.store.ping();
      return await this.store.findAgentByTokenHash(tokenHash);
    } catch {
      return undefined;
    }
  }

  async listUpstreamTools(): Promise<UpstreamTool[]> {
    try {
      return await this.upstream.listTools();
    } catch {
      return [];
    }
  }

  async listVisibleTools(agentId: string): Promise<UpstreamTool[]> {
    try {
      await this.store.ping();
      const agent = await this.store.getAgent(agentId);
      if (!agent) return [];
      const policies = await this.store.listPolicies(agentId);
      const tools = await this.upstream.listTools();
      return tools.filter((tool) => isToolVisible(agent, policyFor(policies, tool.name)));
    } catch {
      return [];
    }
  }

  async callTool(
    agentId: string,
    tool: string,
    args: Record<string, unknown>,
  ): Promise<ToolCallOutcome> {
    let agent: AgentRecord | undefined;
    try {
      await this.store.ping();
      return await this.store.withAgentLock(agentId, (store) =>
        this.evaluateAndRun(store, agentId, tool, args, (found) => {
          agent = found;
        }),
      );
    } catch {
      if (agent) {
        try {
          await this.audit(this.store, agent, tool, args, "error", "Gateway failed closed.", 0);
        } catch {
          // Database is unavailable; still deny.
        }
      }
      return errorResult("Gateway failed closed.");
    }
  }

  async approve(approvalId: string): Promise<ApprovalRecord> {
    const approval = await this.store.getApproval(approvalId);
    if (!approval) {
      throw notFound("Approval not found");
    }
    return this.store.withAgentLock(approval.agentId, async (store) => {
      const current = await store.getApproval(approvalId);
      if (!current) {
        throw notFound("Approval not found");
      }
      if (current.status !== "pending") {
        throw conflict("Approval is not pending");
      }
      const updated = await store.decideApproval(approvalId, "approved");
      if (!updated) {
        throw conflict("Approval is not pending");
      }
      return { ...current, status: "approved" };
    });
  }

  async reject(approvalId: string): Promise<ApprovalRecord> {
    const approval = await this.store.getApproval(approvalId);
    if (!approval) {
      throw notFound("Approval not found");
    }
    return this.store.withAgentLock(approval.agentId, async (store) => {
      const current = await store.getApproval(approvalId);
      if (!current) {
        throw notFound("Approval not found");
      }
      if (current.status !== "pending") {
        throw conflict("Approval is not pending");
      }
      const updated = await store.decideApproval(approvalId, "rejected");
      if (!updated) {
        throw conflict("Approval is not pending");
      }
      const agent = await store.getAgent(current.agentId);
      if (agent) {
        await this.audit(
          store,
          agent,
          current.tool,
          current.arguments,
          "rejected",
          "Owner rejected the pending call.",
          0,
        );
      }
      return { ...current, status: "rejected" };
    });
  }

  async revoke(agentId: string): Promise<void> {
    await this.store.withAgentLock(agentId, async (store) => {
      const agent = await store.getAgent(agentId);
      if (!agent) {
        throw notFound("Unknown agent");
      }
      await store.setRevoked(agentId, true);
      await store.cancelUnusedApprovals(agentId);
      await this.audit(store, agent, "revoke", {}, "revoked", "Access revoked.", 0);
    });
  }

  async restore(agentId: string): Promise<void> {
    await this.store.withAgentLock(agentId, async (store) => {
      const agent = await store.getAgent(agentId);
      if (!agent) {
        throw notFound("Unknown agent");
      }
      await store.setRevoked(agentId, false);
      await this.audit(store, { ...agent, revoked: false }, "restore", {}, "allowed", "Access restored.", 0);
    });
  }

  private async evaluateAndRun(
    store: GatewayStore,
    agentId: string,
    tool: string,
    args: Record<string, unknown>,
    onAgent: (agent: AgentRecord) => void,
  ): Promise<ToolCallOutcome> {
    const agent = await store.getAgent(agentId);
    if (!agent) {
      return errorResult("Unknown agent.");
    }
    onAgent(agent);

    const policies = await store.listPolicies(agentId);
    const approvals = await store.listApprovals();
    const usage = await store.usageFor(agentId);
    const matchingApproval = findMatchingApproval(approvals, agentId, tool, args);
    const evaluation = evaluateToolCall({
      agent,
      tool,
      args,
      policy: policyFor(policies, tool),
      usage,
      limits: this.limits,
      matchingApproval,
      databaseAvailable: true,
    });

    if (evaluation.decision === "pending") {
      if (matchingApproval?.status !== "pending") {
        const approval: ApprovalRecord = {
          id: newId("appr"),
          agentId,
          tool,
          arguments: args,
          status: "pending",
          createdAt: new Date().toISOString(),
        };
        await store.insertApproval(approval);
        await this.audit(store, agent, tool, args, "pending", evaluation.reason, 0);
        return pendingResult(approval.id, evaluation.reason);
      }
      await this.audit(store, agent, tool, args, "pending", evaluation.reason, 0);
      return pendingResult(matchingApproval.id, evaluation.reason);
    }

    if (evaluation.decision === "deny") {
      await this.audit(store, agent, tool, args, evaluation.result, evaluation.reason, 0);
      return errorResult(evaluation.reason);
    }

    const freshAgent = await store.getAgent(agentId);
    const freshPolicies = await store.listPolicies(agentId);
    if (!freshAgent || freshAgent.revoked) {
      await this.audit(store, agent, tool, args, "revoked", "Agent access has been revoked.", 0);
      return errorResult("Agent access has been revoked.");
    }
    const freshPolicy = policyFor(freshPolicies, tool);
    if (!freshPolicy || freshPolicy.action === "deny") {
      await this.audit(store, agent, tool, args, "denied", "Permission recheck failed.", 0);
      return errorResult("Permission recheck failed.");
    }

    if (evaluation.consumeApprovalId) {
      const consumed = await store.consumeApproval(evaluation.consumeApprovalId);
      if (!consumed) {
        await this.audit(store, agent, tool, args, "denied", "Approval is no longer valid.", 0);
        return errorResult("Approval is no longer valid.");
      }
    }

    const reservationId = newId("evt");
    await store.insertAudit({
      id: reservationId,
      time: new Date().toISOString(),
      agentId: agent.id,
      agentName: agent.name,
      tool,
      arguments: args,
      result: evaluation.result,
      detail: "Reserved before forwarding.",
      cost: evaluation.cost,
    });

    const upstream = await this.upstream.callTool(tool, args);
    const text = textFromContent(upstream.content);
    await store.updateAudit(reservationId, {
      result: evaluation.result,
      detail: text,
      cost: evaluation.cost,
    });
    return {
      content: Array.isArray(upstream.content)
        ? (upstream.content as Array<{ type: "text"; text: string }>)
        : [{ type: "text", text }],
      ...(upstream.isError ? { isError: true } : {}),
    };
  }

  private async audit(
    store: GatewayStore,
    agent: AgentRecord,
    tool: string,
    args: Record<string, unknown>,
    result: string,
    detail: string,
    cost: number,
  ): Promise<void> {
    await store.insertAudit({
      id: newId("evt"),
      time: new Date().toISOString(),
      agentId: agent.id,
      agentName: agent.name,
      tool,
      arguments: args,
      result,
      detail,
      cost,
    });
  }
}

function pendingResult(approvalId: string, reason: string): ToolCallOutcome {
  return {
    isError: true,
    content: [
      {
        type: "text",
        text: JSON.stringify({
          status: "pending",
          approvalId,
          message: `${reason} Retry this exact call after an owner approves it.`,
        }),
      },
    ],
    structuredContent: { status: "pending", approvalId },
  };
}

function errorResult(message: string): ToolCallOutcome {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  };
}

function textFromContent(content: unknown): string {
  if (!Array.isArray(content)) return "Tool completed.";
  return content
    .map((block) => (block && typeof block === "object" && "text" in block ? String(block.text) : ""))
    .filter(Boolean)
    .join("\n");
}
