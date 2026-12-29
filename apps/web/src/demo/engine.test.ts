import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  createInitialState,
  decideApproval,
  restoreAgent,
  revokeAgent,
  setPolicy,
  simulateCall,
} from "./engine";

describe("demo engine", () => {
  it("allows research read_file by default", () => {
    const state = simulateCall(createInitialState(), "research", "read_file", {
      path: "notes/briefing.md",
    });
    assert.equal(state.audit[0]?.result, "allowed");
    assert.equal(state.guide.read, true);
  });

  it("defaults unknown tools to deny", () => {
    const state = simulateCall(createInitialState(), "research", "launch_missiles", {});
    assert.equal(state.audit[0]?.result, "denied");
  });

  it("queues approval, then runs only after approve", () => {
    let state = simulateCall(createInitialState(), "office", "delete_file", {
      path: "notes/old-draft.md",
    });
    assert.equal(state.approvals.length, 1);
    assert.equal(state.audit[0]?.result, "pending");
    const approvalId = state.approvals[0]!.id;
    state = decideApproval(state, approvalId, "approved");
    assert.equal(state.approvals[0]?.status, "consumed");
    assert.equal(state.audit[0]?.result, "approved");
  });

  it("rejects without executing", () => {
    let state = simulateCall(createInitialState(), "office", "send_email", {
      to: "alex@example.com",
      subject: "Weekly summary",
      body: "Here is the simulated weekly summary.",
    });
    state = decideApproval(state, state.approvals[0]!.id, "rejected");
    assert.equal(state.audit[0]?.result, "rejected");
    assert.equal(
      state.audit.some((event) => event.result === "approved"),
      false,
    );
  });

  it("revokes access and cancels pending approvals", () => {
    let state = simulateCall(createInitialState(), "office", "delete_file", {
      path: "notes/old-draft.md",
    });
    state = revokeAgent(state, "office");
    assert.equal(state.agents.find((agent) => agent.id === "office")?.revoked, true);
    assert.equal(state.approvals[0]?.status, "cancelled");
    state = simulateCall(state, "office", "read_file", { path: "notes/briefing.md" });
    assert.equal(state.audit[0]?.result, "revoked");
    state = restoreAgent(state, "office");
    state = simulateCall(state, "office", "read_file", { path: "notes/briefing.md" });
    assert.equal(state.audit[0]?.result, "allowed");
  });

  it("honors a policy change to deny", () => {
    let state = setPolicy(createInitialState(), "research", "read_file", "deny");
    state = simulateCall(state, "research", "read_file", { path: "notes/briefing.md" });
    assert.equal(state.audit[0]?.result, "denied");
  });

  it("treats a removed policy as default deny", () => {
    let state = setPolicy(createInitialState(), "research", "read_file", "none");
    state = simulateCall(state, "research", "read_file", { path: "notes/briefing.md" });
    assert.equal(state.audit[0]?.result, "denied");
    assert.match(state.audit[0]?.detail ?? "", /default deny/i);
  });
});
