import { argsEqual, isPositiveFiniteAmount, paymentAmount } from "./args.js";
import { estimateCost } from "./cost.js";
import type {
  AgentRecord,
  ApprovalRecord,
  EvaluateInput,
  EvaluateResult,
  ToolPolicy,
} from "./types.js";

export function policyFor(policies: ToolPolicy[], tool: string): ToolPolicy | undefined {
  return policies.find((policy) => policy.tool === tool);
}

export function isToolVisible(agent: AgentRecord, policy: ToolPolicy | undefined): boolean {
  if (agent.revoked) {
    return false;
  }
  if (!policy) {
    return false;
  }
  return policy.action !== "deny";
}

export function findMatchingApproval(
  approvals: ApprovalRecord[],
  agentId: string,
  tool: string,
  args: Record<string, unknown>,
): ApprovalRecord | undefined {
  const matches = approvals.filter(
    (approval) =>
      approval.agentId === agentId &&
      approval.tool === tool &&
      argsEqual(approval.arguments, args) &&
      approval.status !== "cancelled",
  );
  const approved = matches.find((approval) => approval.status === "approved");
  if (approved) {
    return approved;
  }
  const pending = matches.find((approval) => approval.status === "pending");
  if (pending) {
    return pending;
  }
  return matches.find((approval) => approval.status === "rejected" || approval.status === "consumed");
}

export function evaluateToolCall(input: EvaluateInput): EvaluateResult {
  const cost = estimateCost(input.tool, input.args);

  if (input.databaseAvailable === false) {
    return deny("error", "Policy store unavailable; call denied.", cost);
  }

  if (input.agent.revoked) {
    return deny("revoked", "Agent access has been revoked.", cost);
  }

  if (!input.policy) {
    return deny("denied", "No policy is set for this tool; default deny.", cost);
  }

  if (input.policy.action === "deny") {
    return deny("denied", "Tool is denied by policy.", cost);
  }

  if (input.tool === "make_payment" && !isPositiveFiniteAmount(input.args)) {
    return deny("denied", "Payment amount must be a finite number greater than 0.", 0);
  }

  if (input.usage.callsLastMinute >= input.limits.rateLimitPerMinute) {
    return deny("rate_limited", "Rate limit exceeded for this agent.", cost);
  }

  if (cost > 0 && input.usage.spentToday + cost > input.limits.dailySpendLimit) {
    return deny("spend_limited", "Daily spending limit would be exceeded.", cost);
  }

  if (input.tool === "make_payment" && input.policy.maxAmount !== undefined) {
    const amount = paymentAmount(input.args);
    if (amount > input.policy.maxAmount) {
      return deny(
        "spend_limited",
        `Payment of ${amount} exceeds the per-call spending limit of ${input.policy.maxAmount}.`,
        cost,
      );
    }
  }

  if (input.policy.action === "allow") {
    return {
      decision: "execute",
      result: "allowed",
      reason: "Allowed by policy.",
      cost,
    };
  }

  const approval = input.matchingApproval;
  if (approval?.status === "approved") {
    return {
      decision: "execute",
      result: "approved",
      reason: "Approved for this exact call.",
      cost,
      consumeApprovalId: approval.id,
    };
  }

  if (approval?.status === "pending") {
    return {
      decision: "pending",
      result: "pending",
      reason: "Waiting for owner approval.",
      cost,
    };
  }

  if (approval?.status === "rejected") {
    return deny("rejected", "The owner rejected this call.", cost);
  }

  if (approval?.status === "consumed") {
    return {
      decision: "pending",
      result: "pending",
      reason: "Previous approval was already used. A new approval is required.",
      cost,
    };
  }

  return {
    decision: "pending",
    result: "pending",
    reason: "This tool requires owner approval.",
    cost,
  };
}

function deny(result: EvaluateResult["result"], reason: string, cost: number): EvaluateResult {
  return { decision: "deny", result, reason, cost };
}
