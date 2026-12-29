import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateToolCall, findMatchingApproval, isToolVisible, policyFor } from "./evaluate.js";
import type { AgentRecord, ApprovalRecord, Limits, ToolPolicy } from "./types.js";
import { DEFAULT_LIMITS } from "./types.js";

const agent: AgentRecord = { id: "research", name: "Research agent", revoked: false };
const limits: Limits = DEFAULT_LIMITS;
const usage = { callsLastMinute: 0, spentToday: 0 };

const policies: ToolPolicy[] = [
  { tool: "read_file", action: "allow" },
  { tool: "search_web", action: "allow" },
  { tool: "send_email", action: "ask" },
  { tool: "delete_file", action: "deny" },
  { tool: "make_payment", action: "ask", maxAmount: 20 },
];

function evaluate(
  tool: string,
  args: Record<string, unknown> = {},
  extras: Partial<Parameters<typeof evaluateToolCall>[0]> = {},
) {
  return evaluateToolCall({
    agent,
    tool,
    args,
    policy: policyFor(policies, tool),
    usage,
    limits,
    ...extras,
  });
}

describe("default deny", () => {
  it("denies tools with no policy", () => {
    const result = evaluate("unknown_tool");
    assert.equal(result.decision, "deny");
    assert.equal(result.result, "denied");
    assert.match(result.reason, /default deny/i);
  });

  it("hides tools with no policy or deny", () => {
    assert.equal(isToolVisible(agent, undefined), false);
    assert.equal(isToolVisible(agent, { tool: "delete_file", action: "deny" }), false);
    assert.equal(isToolVisible(agent, { tool: "read_file", action: "allow" }), true);
    assert.equal(isToolVisible(agent, { tool: "send_email", action: "ask" }), true);
  });
});

describe("allowed calls", () => {
  it("allows a permitted read", () => {
    const result = evaluate("read_file", { path: "notes.txt" });
    assert.equal(result.decision, "execute");
    assert.equal(result.result, "allowed");
  });
});

describe("approval and rejection", () => {
  it("returns pending when a tool requires approval", () => {
    const result = evaluate("send_email", { to: "a@example.com", subject: "Hi", body: "Hello" });
    assert.equal(result.decision, "pending");
    assert.equal(result.result, "pending");
  });

  it("denies a rejected approval", () => {
    const approval: ApprovalRecord = {
      id: "appr_1",
      agentId: agent.id,
      tool: "send_email",
      arguments: { to: "a@example.com", subject: "Hi", body: "Hello" },
      status: "rejected",
      createdAt: new Date().toISOString(),
    };
    const result = evaluate(
      "send_email",
      { to: "a@example.com", subject: "Hi", body: "Hello" },
      { matchingApproval: approval },
    );
    assert.equal(result.decision, "deny");
    assert.equal(result.result, "rejected");
  });

  it("executes an approved exact call", () => {
    const approval: ApprovalRecord = {
      id: "appr_2",
      agentId: agent.id,
      tool: "send_email",
      arguments: { body: "Hello", subject: "Hi", to: "a@example.com" },
      status: "approved",
      createdAt: new Date().toISOString(),
    };
    const result = evaluate(
      "send_email",
      { to: "a@example.com", subject: "Hi", body: "Hello" },
      { matchingApproval: approval },
    );
    assert.equal(result.decision, "execute");
    assert.equal(result.consumeApprovalId, "appr_2");
  });
});

describe("single-use approval", () => {
  it("does not reuse a consumed approval", () => {
    const approval: ApprovalRecord = {
      id: "appr_3",
      agentId: agent.id,
      tool: "send_email",
      arguments: { to: "a@example.com", subject: "Hi", body: "Hello" },
      status: "consumed",
      createdAt: new Date().toISOString(),
    };
    const result = evaluate(
      "send_email",
      { to: "a@example.com", subject: "Hi", body: "Hello" },
      { matchingApproval: approval },
    );
    assert.equal(result.decision, "pending");
    assert.match(result.reason, /already used/i);
  });

  it("matches approvals by exact arguments", () => {
    const approvals: ApprovalRecord[] = [
      {
        id: "appr_4",
        agentId: agent.id,
        tool: "send_email",
        arguments: { to: "a@example.com", subject: "Hi", body: "Hello" },
        status: "approved",
        createdAt: new Date().toISOString(),
      },
    ];
    assert.equal(
      findMatchingApproval(approvals, agent.id, "send_email", {
        to: "other@example.com",
        subject: "Hi",
        body: "Hello",
      }),
      undefined,
    );
  });
});

describe("revocation", () => {
  it("blocks calls after revoke", () => {
    const result = evaluate("read_file", { path: "notes.txt" }, { agent: { ...agent, revoked: true } });
    assert.equal(result.decision, "deny");
    assert.equal(result.result, "revoked");
  });
});

describe("limits", () => {
  it("blocks calls over the rate limit", () => {
    const result = evaluate("read_file", { path: "notes.txt" }, { usage: { callsLastMinute: 8, spentToday: 0 } });
    assert.equal(result.result, "rate_limited");
  });

  it("blocks payments over the daily spending limit", () => {
    const result = evaluate(
      "make_payment",
      { amount: 10, currency: "USD", recipient: "Acme" },
      { usage: { callsLastMinute: 0, spentToday: 20 } },
    );
    assert.equal(result.result, "spend_limited");
  });

  it("blocks payments over the per-call spending limit", () => {
    const result = evaluate("make_payment", { amount: 50, currency: "USD", recipient: "Acme" });
    assert.equal(result.result, "spend_limited");
  });

  it("denies when the policy store is unavailable", () => {
    const result = evaluate("read_file", { path: "notes.txt" }, { databaseAvailable: false });
    assert.equal(result.decision, "deny");
    assert.equal(result.result, "error");
  });

  it("rejects payment amounts that are not finite and greater than zero", () => {
    for (const amount of [0, -5, Number.NaN, Number.POSITIVE_INFINITY, "nope"]) {
      const result = evaluate("make_payment", { amount, currency: "USD", recipient: "Acme" });
      assert.equal(result.decision, "deny");
      assert.match(result.reason, /finite number greater than 0/i);
    }
  });
});
