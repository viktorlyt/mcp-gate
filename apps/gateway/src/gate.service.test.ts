import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hashToken } from "./crypto.js";
import { GateService } from "./gate.service.js";
import { MemoryStore } from "./store/memory-store.js";

function setup() {
  const store = new MemoryStore();
  store.agents.set("research", {
    id: "research",
    name: "Research agent",
    revoked: false,
    tokenHash: hashToken("research-token"),
  });
  store.policies.set("research", [
    { tool: "read_file", action: "allow" },
    { tool: "search_web", action: "allow" },
    { tool: "send_email", action: "ask" },
    { tool: "delete_file", action: "deny" },
    { tool: "make_payment", action: "ask", maxAmount: 20 },
  ]);
  const upstream = {
    listTools: async () => [
      { name: "read_file" },
      { name: "search_web" },
      { name: "send_email" },
      { name: "delete_file" },
      { name: "make_payment" },
    ],
    callTool: async (name: string, args: Record<string, unknown>) => ({
      content: [{ type: "text", text: `ran ${name} ${JSON.stringify(args)}` }],
    }),
  };
  const gate = new GateService(store, upstream, { rateLimitPerMinute: 8, dailySpendLimit: 25 });
  return { store, gate };
}

describe("GateService", () => {
  it("defaults to deny when no rule exists", async () => {
    const { gate } = setup();
    const result = await gate.callTool("research", "unknown_tool", {});
    assert.equal(result.isError, true);
    assert.match(result.content[0]?.text ?? "", /default deny/i);
  });

  it("forwards allowed calls", async () => {
    const { gate, store } = setup();
    const result = await gate.callTool("research", "read_file", { path: "notes.txt" });
    assert.notEqual(result.isError, true);
    assert.match(result.content[0]?.text ?? "", /ran read_file/);
    assert.equal(store.audit[0]?.result, "allowed");
  });

  it("filters denied tools from the list", async () => {
    const { gate } = setup();
    const tools = await gate.listVisibleTools("research");
    assert.deepEqual(
      tools.map((tool) => tool.name),
      ["read_file", "search_web", "send_email", "make_payment"],
    );
  });

  it("creates a pending approval and runs only after approve + retry", async () => {
    const { gate, store } = setup();
    const args = { to: "a@example.com", subject: "Hi", body: "Hello" };
    const pending = await gate.callTool("research", "send_email", args);
    assert.equal(pending.isError, true);
    assert.equal(store.approvals[0]?.status, "pending");

    await gate.approve(store.approvals[0]!.id);
    const executed = await gate.callTool("research", "send_email", args);
    assert.match(executed.content[0]?.text ?? "", /ran send_email/);
    assert.equal(store.approvals[0]?.status, "consumed");

    const reused = await gate.callTool("research", "send_email", args);
    assert.equal(reused.isError, true);
    assert.equal(
      store.approvals.some((approval) => approval.status === "consumed"),
      true,
    );
    assert.equal(
      store.approvals.some((approval) => approval.status === "pending"),
      true,
    );
  });

  it("does not execute a rejected call", async () => {
    const { gate, store } = setup();
    const args = { to: "a@example.com", subject: "Hi", body: "Hello" };
    await gate.callTool("research", "send_email", args);
    await gate.reject(store.approvals[0]!.id);
    const result = await gate.callTool("research", "send_email", args);
    assert.equal(result.isError, true);
    assert.match(result.content[0]?.text ?? "", /rejected/i);
  });

  it("revokes access and cancels pending approvals", async () => {
    const { gate, store } = setup();
    await gate.callTool("research", "send_email", {
      to: "a@example.com",
      subject: "Hi",
      body: "Hello",
    });
    await gate.revoke("research");
    assert.equal(store.approvals[0]?.status, "cancelled");
    const result = await gate.callTool("research", "read_file", { path: "notes.txt" });
    assert.match(result.content[0]?.text ?? "", /revoked/i);
    assert.deepEqual(await gate.listVisibleTools("research"), []);
  });

  it("does not revive approved unused approvals after revoke and restore", async () => {
    const { gate, store } = setup();
    const args = { to: "a@example.com", subject: "Hi", body: "Hello" };
    await gate.callTool("research", "send_email", args);
    const approvalId = store.approvals[0]!.id;
    await gate.approve(approvalId);
    assert.equal(store.approvals.find((approval) => approval.id === approvalId)?.status, "approved");
    await gate.revoke("research");
    assert.equal(store.approvals.find((approval) => approval.id === approvalId)?.status, "cancelled");
    await gate.restore("research");
    const retry = await gate.callTool("research", "send_email", args);
    assert.equal(retry.isError, true);
    assert.equal(store.approvals.find((approval) => approval.id === approvalId)?.status, "cancelled");
    assert.equal(
      store.approvals.some((approval) => approval.status === "pending"),
      true,
    );
    assert.equal(
      store.audit.some((event) => event.result === "approved"),
      false,
    );
  });

  it("rejects invalid payment amounts", async () => {
    const { gate, store } = setup();
    store.policies.set("research", [{ tool: "make_payment", action: "allow", maxAmount: 20 }]);
    const result = await gate.callTool("research", "make_payment", {
      amount: -1,
      currency: "USD",
      recipient: "Acme",
    });
    assert.equal(result.isError, true);
    assert.match(result.content[0]?.text ?? "", /finite number greater than 0/i);
  });

  it("lets only one concurrent retry consume an approval", async () => {
    const { gate, store } = setup();
    const args = { to: "a@example.com", subject: "Hi", body: "Hello" };
    await gate.callTool("research", "send_email", args);
    await gate.approve(store.approvals[0]!.id);
    const results = await Promise.all(
      Array.from({ length: 8 }, () => gate.callTool("research", "send_email", args)),
    );
    const executed = results.filter((result) => result.isError !== true);
    assert.equal(executed.length, 1);
    assert.equal(store.approvals.filter((approval) => approval.status === "consumed").length, 1);
  });

  it("enforces rate and spending limits", async () => {
    const { gate, store } = setup();
    for (let i = 0; i < 8; i += 1) {
      await gate.callTool("research", "read_file", { path: `n${i}.txt` });
    }
    const limited = await gate.callTool("research", "read_file", { path: "more.txt" });
    assert.match(limited.content[0]?.text ?? "", /rate limit/i);

    store.audit = [];
    store.policies.set("research", [{ tool: "make_payment", action: "allow", maxAmount: 20 }]);
    const over = await gate.callTool("research", "make_payment", {
      amount: 30,
      currency: "USD",
      recipient: "Acme",
    });
    assert.match(over.content[0]?.text ?? "", /spending limit/i);
  });

  it("denies calls when the database is unavailable", async () => {
    const { gate, store } = setup();
    store.fail = true;
    const result = await gate.callTool("research", "read_file", { path: "notes.txt" });
    assert.equal(result.isError, true);
    assert.match(result.content[0]?.text ?? "", /failed closed/i);
  });
});
