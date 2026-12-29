# mcp-gate

mcp-gate is a self-hosted gateway between AI agents and MCP tool servers. The owner sets per-agent permissions, approves sensitive actions, can revoke access immediately, and reviews an audit log.

This repository is a small proof of concept with two independent surfaces:

1. An interactive browser demo you can deploy to Vercel.
2. A NestJS MCP gateway skeleton with PostgreSQL, bearer tokens, and a bundled sample MCP server.

## What is simulated vs real

| Surface | What it does |
| --- | --- |
| Vercel / `apps/web` demo | Fully simulated in the browser. Sample agents, tools, approvals, limits, and the audit log live in `localStorage`. No database, API keys, or environment variables are required. No real files, emails, or payments are used. |
| `apps/gateway` | Real NestJS process. Agents authenticate with bearer tokens. The gateway speaks MCP Streamable HTTP with the official TypeScript SDK, forwards `tools/list` and `tools/call` to the sample MCP server, checks policy on the server, and stores agents, policies, approvals, and audit events in PostgreSQL. |
| Sample MCP server | Real MCP server with the same sample tools. The tools themselves are simulations: they return canned text and never touch real files, mail, or payment systems. |

The Vercel demo does not call the gateway.

## Repository layout

```
apps/web        Next.js App Router demo
apps/gateway    NestJS gateway + sample MCP server
packages/core   Shared default-deny policy engine
```

npm workspaces are used from the repository root. Commit `package-lock.json` and install with `npm ci`.

## Interactive demo

```bash
npm ci
npm run dev:web
```

Open [http://localhost:3002](http://localhost:3002).

The home page includes:

- Research agent and Office agent
- Sample tools: `read_file`, `search_web`, `send_email`, `delete_file`, `make_payment`
- Allow / Ask / Deny policies, defaulting to deny when no rule exists
- An approval queue with the exact arguments
- Revoke, restore, and reset
- Rate limits, a daily spending limit, and a searchable audit log

## Deploy the demo to Vercel

1. Import the GitHub repository.
2. Set **Root Directory** to `apps/web`.
3. Set **Framework Preset** to Next.js.
4. Enable access to files outside the Root Directory so the workspace package `@mcp-gate/core` can be built.
5. Leave environment variables empty. The demo does not need any.

If the install step runs inside `apps/web` only, set the install command to `cd ../.. && npm ci` and the build command to `cd ../.. && npm run build -w @mcp-gate/web`.

## Run the real gateway locally

Copy the example env file and replace the placeholder tokens:

```bash
cp .env.example .env
```

Start PostgreSQL, the sample MCP server, and the gateway:

```bash
docker compose up --build
```

The gateway listens on [http://localhost:3000](http://localhost:3000).

- MCP endpoint: `POST /mcp` with `Authorization: Bearer <agent token>`
- Admin endpoints: `/admin/*` with `Authorization: Bearer <admin token>`
- Health: `GET /health`

Admin routes:

- `GET /admin/agents`
- `GET /admin/approvals?status=pending`
- `POST /admin/approvals/:id/approve`
- `POST /admin/approvals/:id/reject`
- `POST /admin/agents/:id/revoke`
- `POST /admin/agents/:id/restore`
- `GET /admin/audit`
- `POST /admin/policies` with `{ "agentId", "tool", "action", "maxAmount?" }`

If the database is unavailable, tool calls are denied. Tokens are stored as SHA-256 hashes and are not written to logs.

### Gateway without Docker

```bash
npm ci
cp .env.example .env
# start PostgreSQL and export the values from .env
npm run build -w @mcp-gate/core
npm run migrate -w @mcp-gate/gateway
npm run seed -w @mcp-gate/gateway
npm run start:sample -w @mcp-gate/gateway
npm run start -w @mcp-gate/gateway
```

`start:sample` and `start` expect a prior `npm run build -w @mcp-gate/gateway`. For TypeScript watch mode, use `npx tsx apps/gateway/src/sample-mcp/main.ts` and `npm run start:dev -w @mcp-gate/gateway`.

## Approval flow

When a tool policy is **Ask**, the gateway stores the exact agent, tool, and arguments, returns a pending result to the agent, and waits. An admin approves or rejects that stored call. The agent may retry once. The gateway rechecks revocation and permissions before executing, then marks the approval consumed.

## Tests

```bash
npm ci
npm test
DATABASE_URL=postgres://mcpgate:mcpgate@localhost:5432/mcpgate npm run test:integration
npm run build
```

Unit tests cover default deny, allowed calls, approval and rejection, single-use approval, revocation, and limits. The integration test starts the sample MCP server and calls it through the gateway. It is skipped when `DATABASE_URL` is unset.

## License

MIT
