"use client";

import { DEFAULT_LIMITS, type AuditResult } from "@mcp-gate/core";
import { useEffect, useMemo, useState } from "react";
import {
  DEMO_TOOLS,
  GUIDE_STEPS,
  POLICY_OPTIONS,
  STORAGE_KEY,
  type AgentId,
} from "@/demo/catalog";
import {
  createInitialState,
  decideApproval,
  filterAudit,
  isDemoState,
  restoreAgent,
  revokeAgent,
  setPolicy,
  setSelectedAgent,
  simulateCall,
  usageSummary,
  type DemoState,
} from "@/demo/engine";

const RESULT_FILTERS: Array<AuditResult | "all"> = [
  "all",
  "allowed",
  "approved",
  "pending",
  "denied",
  "rejected",
  "revoked",
  "rate_limited",
  "spend_limited",
];

function loadState(): DemoState {
  if (typeof window === "undefined") {
    return createInitialState();
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createInitialState();
    const parsed = JSON.parse(raw) as unknown;
    if (!isDemoState(parsed)) return createInitialState();
    return parsed;
  } catch {
    return createInitialState();
  }
}

function resultClass(result: string): string {
  switch (result) {
    case "allowed":
    case "approved":
      return "bg-emerald-500/15 text-emerald-300";
    case "pending":
      return "bg-amber-500/15 text-amber-200";
    case "denied":
    case "rejected":
    case "revoked":
    case "rate_limited":
    case "spend_limited":
    case "error":
      return "bg-rose-500/15 text-rose-200";
    default:
      return "bg-slate-500/15 text-slate-200";
  }
}

export function DemoApp() {
  const [state, setState] = useState<DemoState>(createInitialState);
  const [ready, setReady] = useState(false);
  const [query, setQuery] = useState("");
  const [agentFilter, setAgentFilter] = useState("all");
  const [resultFilter, setResultFilter] = useState("all");

  useEffect(() => {
    setState(loadState());
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }, [ready, state]);

  const selected = state.agents.find((agent) => agent.id === state.selectedAgentId)!;
  const usage = usageSummary(state, selected.id);
  const pending = state.approvals.filter((approval) => approval.status === "pending");
  const visibleAudit = useMemo(
    () => filterAudit(state.audit, query, agentFilter, resultFilter),
    [state.audit, query, agentFilter, resultFilter],
  );

  function update(next: DemoState) {
    setState(next);
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-7xl flex-col px-4 py-6 sm:px-6 lg:px-8">
      <div className="rounded-2xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm text-amber-100">
        Interactive demo with sample data. No real files, emails, or payments are used.
      </div>

      <header className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-sky-300">mcp-gate</p>
          <h1 className="mt-2 text-3xl font-semibold tracking-tight sm:text-4xl">
            Permission gateway for AI agents
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-300">
            Set a policy for each tool, approve sensitive calls, revoke an agent immediately, and
            watch the audit log update. Demo state stays in this browser.
          </p>
        </div>
        <button
          type="button"
          className="whitespace-nowrap rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm hover:bg-white/10"
          onClick={() => {
            update(createInitialState());
            setQuery("");
            setAgentFilter("all");
            setResultFilter("all");
          }}
        >
          Reset demo
        </button>
      </header>

      <section className="mt-6 rounded-2xl border border-white/10 bg-white/5 p-4">
        <h2 className="text-sm font-medium text-slate-200">Guided sequence</h2>
        <ol className="mt-3 grid gap-2 md:grid-cols-5">
          {GUIDE_STEPS.map((step, index) => {
            const done = state.guide[step.id];
            return (
              <li
                key={step.id}
                className={`rounded-xl border px-3 py-3 text-sm ${
                  done
                    ? "border-emerald-400/30 bg-emerald-400/10"
                    : "border-white/10 bg-black/20"
                }`}
              >
                <p className="text-xs text-slate-400">Step {index + 1}</p>
                <p className="mt-1 font-medium">{step.label}</p>
                <p className="mt-1 text-xs leading-5 text-slate-400">{step.detail}</p>
              </li>
            );
          })}
        </ol>
      </section>

      <div className="mt-6 grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <section className="min-w-0 space-y-6">
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-lg font-medium">Agents</h2>
              <div className="flex flex-wrap gap-2">
                {state.agents.map((agent) => (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => update(setSelectedAgent(state, agent.id))}
                    className={`rounded-full px-3 py-1.5 text-sm ${
                      agent.id === selected.id
                        ? "bg-sky-400 text-slate-950"
                        : "bg-white/5 text-slate-200 hover:bg-white/10"
                    }`}
                  >
                    {agent.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <p className="font-medium">{selected.name}</p>
                  <p className="mt-1 text-sm text-slate-400">{selected.summary}</p>
                  <p
                    className={`mt-2 text-xs uppercase tracking-wide ${
                      selected.revoked ? "text-rose-300" : "text-emerald-300"
                    }`}
                  >
                    {selected.revoked ? "Revoked" : "Active"}
                  </p>
                </div>
                <div className="flex gap-2">
                  {selected.revoked ? (
                    <button
                      type="button"
                      className="shrink-0 whitespace-nowrap rounded-xl bg-emerald-400 px-3 py-2 text-sm font-medium text-slate-950"
                      onClick={() => update(restoreAgent(state, selected.id))}
                    >
                      Restore access
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="shrink-0 whitespace-nowrap rounded-xl bg-rose-400 px-3 py-2 text-sm font-medium text-slate-950"
                      onClick={() => update(revokeAgent(state, selected.id))}
                    >
                      Revoke access
                    </button>
                  )}
                </div>
              </div>
              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-lg bg-white/5 p-3">
                  <dt className="text-slate-400">Calls this minute</dt>
                  <dd className="mt-1 whitespace-nowrap text-lg">
                    {usage.callsLastMinute} / {DEFAULT_LIMITS.rateLimitPerMinute}
                  </dd>
                </div>
                <div className="rounded-lg bg-white/5 p-3">
                  <dt className="text-slate-400">Spent today</dt>
                  <dd className="mt-1 whitespace-nowrap text-lg">
                    ${usage.spentToday.toFixed(2)} / ${DEFAULT_LIMITS.dailySpendLimit.toFixed(2)}
                  </dd>
                </div>
              </dl>
            </div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <h2 className="text-lg font-medium">Tools and policies</h2>
            <p className="mt-1 text-sm text-slate-400">
              Missing rules default to deny. Simulate a call with the buttons on each tool.
            </p>
            <div className="mt-4 space-y-3">
              {DEMO_TOOLS.map((tool) => {
                const policy = state.policies[selected.id].find((item) => item.tool === tool.name);
                const action = policy?.action ?? "none";
                return (
                  <article
                    key={tool.name}
                    className="rounded-xl border border-white/10 bg-black/20 p-4"
                  >
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div className="min-w-0 flex-1">
                        <p className="font-medium">
                          {tool.title}{" "}
                          <span className="font-mono text-xs text-slate-400">{tool.name}</span>
                        </p>
                        <p className="mt-1 text-sm text-slate-400">{tool.description}</p>
                        <pre className="mt-2 max-w-full overflow-x-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-lg bg-black/40 p-2 text-xs text-slate-300">
                          {JSON.stringify(tool.sampleArgs)}
                        </pre>
                        {tool.name === "make_payment" && policy?.maxAmount !== undefined ? (
                          <p className="mt-2 text-xs text-slate-400">
                            Per-call spending limit: ${policy.maxAmount.toFixed(2)}
                          </p>
                        ) : null}
                      </div>
                      <div className="flex w-full shrink-0 flex-col gap-2 sm:w-auto sm:items-end">
                        <label className="text-xs text-slate-400">
                          Policy
                          <select
                            className="mt-1 block w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm sm:w-36"
                            value={action}
                            onChange={(event) =>
                              update(
                                setPolicy(
                                  state,
                                  selected.id,
                                  tool.name,
                                  event.target.value as "allow" | "ask" | "deny" | "none",
                                ),
                              )
                            }
                          >
                            {POLICY_OPTIONS.map((option) => (
                              <option key={option} value={option}>
                                {option === "allow"
                                  ? "Allow"
                                  : option === "ask"
                                    ? "Ask"
                                    : option === "deny"
                                      ? "Deny"
                                      : "No rule"}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button
                          type="button"
                          className="w-full rounded-xl bg-sky-400 px-3 py-2 text-sm font-medium text-slate-950 sm:w-36"
                          onClick={() =>
                            update(simulateCall(state, selected.id as AgentId, tool.name, tool.sampleArgs))
                          }
                        >
                          Simulate call
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </section>

        <section className="min-w-0 space-y-6">
          <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <h2 className="text-lg font-medium">
              Approval queue{pending.length > 0 ? ` (${pending.length})` : ""}
            </h2>
            {pending.length === 0 ? (
              <p className="mt-3 text-sm text-slate-400">No calls are waiting for approval.</p>
            ) : (
              <ul className="mt-3 max-h-80 space-y-3 overflow-y-auto">
                {pending.map((approval) => {
                  const agent = state.agents.find((item) => item.id === approval.agentId);
                  return (
                    <li key={approval.id} className="rounded-xl border border-amber-400/20 bg-amber-400/5 p-3">
                      <p className="text-sm font-medium">
                        {agent?.name} → {approval.tool}
                      </p>
                      <pre className="mt-2 max-w-full whitespace-pre-wrap [overflow-wrap:anywhere] rounded-lg bg-black/40 p-2 text-xs text-slate-300">
                        {JSON.stringify(approval.arguments, null, 2)}
                      </pre>
                      <div className="mt-3 flex gap-2">
                        <button
                          type="button"
                          className="rounded-lg bg-emerald-400 px-3 py-1.5 text-sm font-medium text-slate-950"
                          onClick={() => update(decideApproval(state, approval.id, "approved"))}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="rounded-lg bg-rose-400 px-3 py-1.5 text-sm font-medium text-slate-950"
                          onClick={() => update(decideApproval(state, approval.id, "rejected"))}
                        >
                          Reject
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <h2 className="text-lg font-medium">Audit log</h2>
            <div className="mt-3 grid gap-2 sm:grid-cols-3">
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search log"
                className="rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm"
              />
              <select
                value={agentFilter}
                onChange={(event) => setAgentFilter(event.target.value)}
                className="rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm"
              >
                <option value="all">All agents</option>
                {state.agents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
              <select
                value={resultFilter}
                onChange={(event) => setResultFilter(event.target.value)}
                className="rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm"
              >
                {RESULT_FILTERS.map((result) => (
                  <option key={result} value={result}>
                    {result === "all" ? "All results" : result}
                  </option>
                ))}
              </select>
            </div>
            <ul className="mt-4 max-h-[36rem] space-y-3 overflow-y-auto">
              {visibleAudit.length === 0 ? (
                <li className="text-sm text-slate-400">No matching events yet.</li>
              ) : (
                visibleAudit.map((event) => (
                  <li key={event.id} className="rounded-xl border border-white/10 bg-black/20 p-3">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <time>{new Date(event.time).toLocaleTimeString()}</time>
                      <span>{event.agentName}</span>
                      <span className="font-mono">{event.tool}</span>
                      <span className={`rounded-full px-2 py-0.5 ${resultClass(event.result)}`}>
                        {event.result}
                      </span>
                    </div>
                    <pre className="mt-2 max-w-full whitespace-pre-wrap [overflow-wrap:anywhere] text-xs text-slate-300">
                      {JSON.stringify(event.arguments)}
                    </pre>
                    <p className="mt-2 max-w-full text-sm text-slate-200 [overflow-wrap:anywhere]">{event.detail}</p>
                  </li>
                ))
              )}
            </ul>
          </div>
        </section>
      </div>

      <footer className="mt-10 border-t border-white/10 py-6 text-sm text-slate-400">
        <a
          className="text-sky-300 hover:underline"
          href="https://github.com/viktorlyt/mcp-gate"
          target="_blank"
          rel="noreferrer"
        >
          github.com/viktorlyt/mcp-gate
        </a>
        <p className="mt-2">MIT licensed. The Vercel demo is fully simulated in the browser.</p>
      </footer>
    </div>
  );
}
