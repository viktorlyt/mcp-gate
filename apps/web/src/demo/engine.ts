import {
  DEFAULT_LIMITS,
  evaluateToolCall,
  findMatchingApproval,
  policyFor,
  type ApprovalRecord,
  type AuditResult,
  type PolicyAction,
  type ToolPolicy,
} from "@mcp-gate/core";
import {
  DEFAULT_POLICIES,
  DEMO_AGENTS,
  type AgentId,
  type DemoAgent,
  type GuideStepId,
} from "./catalog";
import { simulateTool } from "./simulate";

export interface AuditEvent {
  id: string;
  time: string;
  agentId: AgentId;
  agentName: string;
  tool: string;
  arguments: Record<string, unknown>;
  result: AuditResult;
  detail: string;
}

export interface DemoState {
  selectedAgentId: AgentId;
  agents: DemoAgent[];
  policies: Record<AgentId, ToolPolicy[]>;
  approvals: ApprovalRecord[];
  audit: AuditEvent[];
  guide: Record<GuideStepId, boolean>;
}

export function createInitialState(): DemoState {
  return {
    selectedAgentId: "research",
    agents: DEMO_AGENTS.map((agent) => ({ ...agent })),
    policies: {
      research: DEFAULT_POLICIES.research.map((policy) => ({ ...policy })),
      office: DEFAULT_POLICIES.office.map((policy) => ({ ...policy })),
    },
    approvals: [],
    audit: [],
    guide: {
      read: false,
      delete: false,
      decide: false,
      revoke: false,
      retry: false,
    },
  };
}

function nowIso(): string {
  return new Date().toISOString();
}

function uid(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function agentById(state: DemoState, id: AgentId): DemoAgent {
  const agent = state.agents.find((item) => item.id === id);
  if (!agent) {
    throw new Error(`Unknown agent ${id}`);
  }
  return agent;
}

function usageFor(state: DemoState, agentId: AgentId) {
  const minuteAgo = Date.now() - 60_000;
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const events = state.audit.filter((event) => event.agentId === agentId);
  const callsLastMinute = events.filter((event) => Date.parse(event.time) >= minuteAgo).length;
  const spentToday = events
    .filter((event) => Date.parse(event.time) >= startOfDay.getTime())
    .filter((event) => event.result === "allowed" || event.result === "approved")
    .reduce((sum, event) => {
      if (event.tool === "search_web") return sum + 0.02;
      if (event.tool === "make_payment") {
        const amount = Number(event.arguments.amount ?? 0);
        return sum + (Number.isFinite(amount) ? amount : 0);
      }
      return sum;
    }, 0);
  return { callsLastMinute, spentToday };
}

function pushAudit(state: DemoState, event: Omit<AuditEvent, "id" | "time">): DemoState {
  return {
    ...state,
    audit: [{ id: uid("evt"), time: nowIso(), ...event }, ...state.audit],
  };
}

export function setSelectedAgent(state: DemoState, agentId: AgentId): DemoState {
  return { ...state, selectedAgentId: agentId };
}

export function setPolicy(
  state: DemoState,
  agentId: AgentId,
  tool: string,
  action: PolicyAction | "none",
): DemoState {
  const current = state.policies[agentId];
  if (action === "none") {
    return {
      ...state,
      policies: {
        ...state.policies,
        [agentId]: current.filter((policy) => policy.tool !== tool),
      },
    };
  }
  const existing = current.find((policy) => policy.tool === tool);
  const nextPolicy: ToolPolicy = {
    tool,
    action,
    maxAmount: tool === "make_payment" ? (existing?.maxAmount ?? 20) : existing?.maxAmount,
  };
  const next = existing
    ? current.map((policy) => (policy.tool === tool ? nextPolicy : policy))
    : [...current, nextPolicy];
  return {
    ...state,
    policies: { ...state.policies, [agentId]: next },
  };
}

export function simulateCall(
  state: DemoState,
  agentId: AgentId,
  tool: string,
  args: Record<string, unknown>,
): DemoState {
  const agent = agentById(state, agentId);
  const matchingApproval = findMatchingApproval(state.approvals, agentId, tool, args);
  const evaluation = evaluateToolCall({
    agent: { id: agent.id, name: agent.name, revoked: agent.revoked },
    tool,
    args,
    policy: policyFor(state.policies[agentId], tool),
    usage: usageFor(state, agentId),
    limits: DEFAULT_LIMITS,
    matchingApproval,
  });

  let next = state;

  if (evaluation.decision === "pending") {
    const alreadyPending = matchingApproval?.status === "pending";
    if (!alreadyPending) {
      const approval: ApprovalRecord = {
        id: uid("appr"),
        agentId,
        tool,
        arguments: args,
        status: "pending",
        createdAt: nowIso(),
      };
      next = { ...next, approvals: [approval, ...next.approvals] };
    }
    next = pushAudit(next, {
      agentId,
      agentName: agent.name,
      tool,
      arguments: args,
      result: "pending",
      detail: evaluation.reason,
    });
  } else if (evaluation.decision === "execute") {
    if (evaluation.consumeApprovalId) {
      next = {
        ...next,
        approvals: next.approvals.map((approval) =>
          approval.id === evaluation.consumeApprovalId
            ? { ...approval, status: "consumed" }
            : approval,
        ),
      };
    }
    next = pushAudit(next, {
      agentId,
      agentName: agent.name,
      tool,
      arguments: args,
      result: evaluation.result,
      detail: simulateTool(tool, args),
    });
  } else {
    next = pushAudit(next, {
      agentId,
      agentName: agent.name,
      tool,
      arguments: args,
      result: evaluation.result,
      detail: evaluation.reason,
    });
  }

  return advanceGuide(next, agentId, tool, evaluation.result);
}

export function decideApproval(
  state: DemoState,
  approvalId: string,
  decision: "approved" | "rejected",
): DemoState {
  const approval = state.approvals.find((item) => item.id === approvalId);
  if (!approval || approval.status !== "pending") {
    return state;
  }
  const agent = agentById(state, approval.agentId as AgentId);
  let next: DemoState = {
    ...state,
    approvals: state.approvals.map((item) =>
      item.id === approvalId ? { ...item, status: decision } : item,
    ),
  };

  if (decision === "rejected") {
    next = pushAudit(next, {
      agentId: agent.id,
      agentName: agent.name,
      tool: approval.tool,
      arguments: approval.arguments,
      result: "rejected",
      detail: "Owner rejected the pending call.",
    });
    return { ...next, guide: { ...next.guide, decide: true } };
  }

  next = simulateCall(next, agent.id, approval.tool, approval.arguments);
  return { ...next, guide: { ...next.guide, decide: true } };
}

export function revokeAgent(state: DemoState, agentId: AgentId): DemoState {
  const agent = agentById(state, agentId);
  const next: DemoState = {
    ...state,
    agents: state.agents.map((item) => (item.id === agentId ? { ...item, revoked: true } : item)),
    approvals: state.approvals.map((approval) =>
      approval.agentId === agentId && (approval.status === "pending" || approval.status === "approved")
        ? { ...approval, status: "cancelled" }
        : approval,
    ),
  };
  const audited = pushAudit(next, {
    agentId,
    agentName: agent.name,
    tool: "revoke",
    arguments: {},
    result: "revoked",
    detail: "Access revoked. Pending approvals for this agent were cancelled.",
  });
  return {
    ...audited,
    guide: { ...audited.guide, revoke: agentId === "office" ? true : audited.guide.revoke },
  };
}

export function restoreAgent(state: DemoState, agentId: AgentId): DemoState {
  const agent = agentById(state, agentId);
  const next: DemoState = {
    ...state,
    agents: state.agents.map((item) => (item.id === agentId ? { ...item, revoked: false } : item)),
  };
  return pushAudit(next, {
    agentId,
    agentName: agent.name,
    tool: "restore",
    arguments: {},
    result: "allowed",
    detail: "Access restored.",
  });
}

export function usageSummary(state: DemoState, agentId: AgentId) {
  return usageFor(state, agentId);
}

function advanceGuide(
  state: DemoState,
  agentId: AgentId,
  tool: string,
  result: AuditResult,
): DemoState {
  const guide = { ...state.guide };
  if (agentId === "research" && tool === "read_file" && (result === "allowed" || result === "approved")) {
    guide.read = true;
  }
  if (agentId === "office" && tool === "delete_file" && result === "pending") {
    guide.delete = true;
  }
  if (guide.revoke && agentId === "office" && result === "revoked") {
    guide.retry = true;
  }
  return { ...state, guide };
}

const AGENT_IDS = new Set(["research", "office"]);
const POLICY_ACTIONS = new Set(["allow", "ask", "deny"]);
const APPROVAL_STATUSES = new Set(["pending", "approved", "rejected", "consumed", "cancelled"]);
const AUDIT_RESULTS = new Set([
  "allowed",
  "denied",
  "pending",
  "approved",
  "rejected",
  "revoked",
  "rate_limited",
  "spend_limited",
  "error",
]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function isDemoState(value: unknown): value is DemoState {
  if (!isRecord(value)) return false;
  if (value.selectedAgentId !== "research" && value.selectedAgentId !== "office") return false;
  if (!Array.isArray(value.agents) || value.agents.length !== 2) return false;
  if (
    !value.agents.every(
      (agent) =>
        isRecord(agent) &&
        AGENT_IDS.has(String(agent.id)) &&
        typeof agent.name === "string" &&
        typeof agent.summary === "string" &&
        typeof agent.revoked === "boolean",
    )
  ) {
    return false;
  }
  if (!isRecord(value.policies) || !Array.isArray(value.policies.research) || !Array.isArray(value.policies.office)) {
    return false;
  }
  const policiesValid = [...value.policies.research, ...value.policies.office].every(
    (policy) =>
      isRecord(policy) &&
      typeof policy.tool === "string" &&
      POLICY_ACTIONS.has(String(policy.action)) &&
      (policy.maxAmount === undefined || typeof policy.maxAmount === "number"),
  );
  if (!policiesValid) return false;
  if (!Array.isArray(value.approvals)) return false;
  if (
    !value.approvals.every(
      (approval) =>
        isRecord(approval) &&
        typeof approval.id === "string" &&
        AGENT_IDS.has(String(approval.agentId)) &&
        typeof approval.tool === "string" &&
        isRecord(approval.arguments) &&
        APPROVAL_STATUSES.has(String(approval.status)) &&
        typeof approval.createdAt === "string",
    )
  ) {
    return false;
  }
  if (!Array.isArray(value.audit)) return false;
  if (
    !value.audit.every(
      (event) =>
        isRecord(event) &&
        typeof event.id === "string" &&
        typeof event.time === "string" &&
        AGENT_IDS.has(String(event.agentId)) &&
        typeof event.agentName === "string" &&
        typeof event.tool === "string" &&
        isRecord(event.arguments) &&
        AUDIT_RESULTS.has(String(event.result)) &&
        typeof event.detail === "string",
    )
  ) {
    return false;
  }
  if (!isRecord(value.guide)) return false;
  const guide = value.guide;
  return ["read", "delete", "decide", "revoke", "retry"].every(
    (step) => typeof guide[step] === "boolean",
  );
}

export function filterAudit(
  events: AuditEvent[],
  query: string,
  agentId: string,
  result: string,
): AuditEvent[] {
  const needle = query.trim().toLowerCase();
  return events.filter((event) => {
    if (agentId !== "all" && event.agentId !== agentId) return false;
    if (result !== "all" && event.result !== result) return false;
    if (!needle) return true;
    const haystack = [
      event.agentName,
      event.tool,
      event.result,
      event.detail,
      JSON.stringify(event.arguments),
    ]
      .join(" ")
      .toLowerCase();
    return haystack.includes(needle);
  });
}
