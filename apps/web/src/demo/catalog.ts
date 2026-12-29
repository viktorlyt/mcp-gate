import type { PolicyAction, ToolPolicy } from "@mcp-gate/core";

export const STORAGE_KEY = "mcp-gate-demo-v1";

export type AgentId = "research" | "office";

export interface DemoAgent {
  id: AgentId;
  name: string;
  summary: string;
  revoked: boolean;
}

export interface DemoTool {
  name: string;
  title: string;
  description: string;
  sampleArgs: Record<string, unknown>;
}

export const DEMO_AGENTS: DemoAgent[] = [
  {
    id: "research",
    name: "Research agent",
    summary: "Reads files and searches the web. Destructive tools start denied.",
    revoked: false,
  },
  {
    id: "office",
    name: "Office agent",
    summary: "Handles mail, files, and small payments with owner approval.",
    revoked: false,
  },
];

export const DEMO_TOOLS: DemoTool[] = [
  {
    name: "read_file",
    title: "Read file",
    description: "Returns sample document text. No real files are opened.",
    sampleArgs: { path: "notes/briefing.md" },
  },
  {
    name: "search_web",
    title: "Search web",
    description: "Returns canned search hits and adds a small simulated cost.",
    sampleArgs: { query: "MCP gateway permissions" },
  },
  {
    name: "send_email",
    title: "Send email",
    description: "Asks for approval. No email is sent.",
    sampleArgs: {
      to: "alex@example.com",
      subject: "Weekly summary",
      body: "Here is the simulated weekly summary.",
    },
  },
  {
    name: "delete_file",
    title: "Delete file",
    description: "Sensitive. Research agent starts denied; office agent asks.",
    sampleArgs: { path: "notes/old-draft.md" },
  },
  {
    name: "make_payment",
    title: "Make payment",
    description: "Asks for approval and enforces a spending limit. No money moves.",
    sampleArgs: { amount: 12.5, currency: "USD", recipient: "Sample Vendor" },
  },
];

export const DEFAULT_POLICIES: Record<AgentId, ToolPolicy[]> = {
  research: [
    { tool: "read_file", action: "allow" },
    { tool: "search_web", action: "allow" },
    { tool: "send_email", action: "ask" },
    { tool: "delete_file", action: "deny" },
    { tool: "make_payment", action: "deny" },
  ],
  office: [
    { tool: "read_file", action: "allow" },
    { tool: "search_web", action: "allow" },
    { tool: "send_email", action: "ask" },
    { tool: "delete_file", action: "ask" },
    { tool: "make_payment", action: "ask", maxAmount: 20 },
  ],
};

export const POLICY_OPTIONS: Array<PolicyAction | "none"> = ["allow", "ask", "deny", "none"];

export const GUIDE_STEPS = [
  { id: "read", label: "Read a file", detail: "Switch to Research agent and call read_file." },
  { id: "delete", label: "Request a deletion", detail: "Switch to Office agent and call delete_file." },
  { id: "decide", label: "Approve or reject", detail: "Use the approval queue for that exact call." },
  { id: "revoke", label: "Revoke access", detail: "Revoke the Office agent." },
  { id: "retry", label: "Try again", detail: "Call any Office agent tool and confirm it is blocked." },
] as const;

export type GuideStepId = (typeof GUIDE_STEPS)[number]["id"];
