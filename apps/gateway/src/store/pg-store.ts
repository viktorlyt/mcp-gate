import type { AgentRecord, ApprovalRecord, ApprovalStatus, ToolPolicy } from "@mcp-gate/core";
import type { Pool, PoolClient } from "pg";
import type { AuditEventRecord, GatewayStore } from "./types.js";

type Queryable = Pick<Pool, "query">;

export class PgStore implements GatewayStore {
  private closed = false;

  constructor(
    readonly pool: Pool,
    private readonly db: Queryable = pool,
    private readonly transactional = false,
  ) {}

  async close(): Promise<void> {
    if (this.closed || this.transactional) return;
    this.closed = true;
    await this.pool.end();
  }

  async ping(): Promise<void> {
    await this.db.query("SELECT 1");
  }

  async findAgentByTokenHash(tokenHash: string): Promise<AgentRecord | undefined> {
    const result = await this.db.query<{
      id: string;
      name: string;
      revoked_at: Date | null;
    }>("SELECT id, name, revoked_at FROM agents WHERE token_hash = $1", [tokenHash]);
    const row = result.rows[0];
    return row ? { id: row.id, name: row.name, revoked: Boolean(row.revoked_at) } : undefined;
  }

  async getAgent(id: string): Promise<AgentRecord | undefined> {
    const result = await this.db.query<{
      id: string;
      name: string;
      revoked_at: Date | null;
    }>("SELECT id, name, revoked_at FROM agents WHERE id = $1", [id]);
    const row = result.rows[0];
    return row ? { id: row.id, name: row.name, revoked: Boolean(row.revoked_at) } : undefined;
  }

  async listAgents(): Promise<AgentRecord[]> {
    const result = await this.db.query<{
      id: string;
      name: string;
      revoked_at: Date | null;
    }>("SELECT id, name, revoked_at FROM agents ORDER BY name");
    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      revoked: Boolean(row.revoked_at),
    }));
  }

  async setRevoked(agentId: string, revoked: boolean): Promise<void> {
    await this.db.query("UPDATE agents SET revoked_at = $2 WHERE id = $1", [
      agentId,
      revoked ? new Date() : null,
    ]);
  }

  async listPolicies(agentId: string): Promise<ToolPolicy[]> {
    const result = await this.db.query<{
      tool_name: string;
      action: ToolPolicy["action"];
      max_amount: string | null;
    }>("SELECT tool_name, action, max_amount FROM policies WHERE agent_id = $1", [agentId]);
    return result.rows.map((row) => ({
      tool: row.tool_name,
      action: row.action,
      maxAmount: row.max_amount === null ? undefined : Number(row.max_amount),
    }));
  }

  async setPolicy(agentId: string, policy: ToolPolicy): Promise<void> {
    await this.db.query(
      `INSERT INTO policies (agent_id, tool_name, action, max_amount)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (agent_id, tool_name)
       DO UPDATE SET action = EXCLUDED.action, max_amount = EXCLUDED.max_amount`,
      [agentId, policy.tool, policy.action, policy.maxAmount ?? null],
    );
  }

  async listApprovals(status?: ApprovalStatus): Promise<ApprovalRecord[]> {
    const result = status
      ? await this.db.query("SELECT * FROM approvals WHERE status = $1 ORDER BY created_at DESC", [status])
      : await this.db.query("SELECT * FROM approvals ORDER BY created_at DESC");
    return result.rows.map(mapApproval);
  }

  async getApproval(id: string): Promise<ApprovalRecord | undefined> {
    const result = await this.db.query("SELECT * FROM approvals WHERE id = $1", [id]);
    return result.rows[0] ? mapApproval(result.rows[0]) : undefined;
  }

  async insertApproval(approval: ApprovalRecord): Promise<void> {
    await this.db.query(
      `INSERT INTO approvals (id, agent_id, tool_name, arguments, status, created_at)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6)`,
      [
        approval.id,
        approval.agentId,
        approval.tool,
        JSON.stringify(approval.arguments),
        approval.status,
        approval.createdAt,
      ],
    );
  }

  async updateApprovalStatus(id: string, status: ApprovalStatus): Promise<void> {
    await this.db.query("UPDATE approvals SET status = $2, decided_at = now() WHERE id = $1", [
      id,
      status,
    ]);
  }

  async decideApproval(id: string, status: "approved" | "rejected"): Promise<boolean> {
    const result = await this.db.query(
      "UPDATE approvals SET status = $2, decided_at = now() WHERE id = $1 AND status = 'pending'",
      [id, status],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async consumeApproval(id: string): Promise<boolean> {
    const result = await this.db.query(
      "UPDATE approvals SET status = 'consumed', decided_at = now() WHERE id = $1 AND status = 'approved'",
      [id],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async cancelPendingApprovals(agentId: string): Promise<void> {
    await this.db.query(
      "UPDATE approvals SET status = 'cancelled', decided_at = now() WHERE agent_id = $1 AND status = 'pending'",
      [agentId],
    );
  }

  async cancelUnusedApprovals(agentId: string): Promise<void> {
    await this.db.query(
      "UPDATE approvals SET status = 'cancelled', decided_at = now() WHERE agent_id = $1 AND status IN ('pending', 'approved')",
      [agentId],
    );
  }

  async insertAudit(event: AuditEventRecord): Promise<void> {
    await this.db.query(
      `INSERT INTO audit_events (id, agent_id, agent_name, tool_name, arguments, result, detail, cost, created_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)`,
      [
        event.id,
        event.agentId,
        event.agentName,
        event.tool,
        JSON.stringify(event.arguments),
        event.result,
        event.detail,
        event.cost,
        event.time,
      ],
    );
  }

  async updateAudit(id: string, patch: { result?: string; detail?: string; cost?: number }): Promise<void> {
    await this.db.query(
      `UPDATE audit_events
       SET result = COALESCE($2, result),
           detail = COALESCE($3, detail),
           cost = COALESCE($4, cost)
       WHERE id = $1`,
      [id, patch.result ?? null, patch.detail ?? null, patch.cost ?? null],
    );
  }

  async listAudit(limit = 200): Promise<AuditEventRecord[]> {
    const result = await this.db.query(
      "SELECT * FROM audit_events ORDER BY created_at DESC LIMIT $1",
      [limit],
    );
    return result.rows.map((row) => ({
      id: row.id,
      time: new Date(row.created_at).toISOString(),
      agentId: row.agent_id,
      agentName: row.agent_name,
      tool: row.tool_name,
      arguments: row.arguments ?? {},
      result: row.result,
      detail: row.detail,
      cost: Number(row.cost ?? 0),
    }));
  }

  async usageFor(agentId: string): Promise<{ callsLastMinute: number; spentToday: number }> {
    const calls = await this.db.query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM audit_events
       WHERE agent_id = $1
         AND created_at >= now() - interval '1 minute'
         AND tool_name NOT IN ('revoke', 'restore')`,
      [agentId],
    );
    const spend = await this.db.query<{ sum: string | null }>(
      `SELECT COALESCE(SUM(cost), 0)::text AS sum FROM audit_events
       WHERE agent_id = $1
         AND created_at >= date_trunc('day', now())
         AND result IN ('allowed', 'approved')`,
      [agentId],
    );
    return {
      callsLastMinute: Number(calls.rows[0]?.count ?? 0),
      spentToday: Number(spend.rows[0]?.sum ?? 0),
    };
  }

  async withAgentLock<T>(agentId: string, fn: (store: GatewayStore) => Promise<T>): Promise<T> {
    if (this.transactional) {
      await this.db.query("SELECT id FROM agents WHERE id = $1 FOR UPDATE", [agentId]);
      return fn(this);
    }

    const client: PoolClient = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM agents WHERE id = $1 FOR UPDATE", [agentId]);
      const tx = new PgStore(this.pool, client, true);
      const result = await fn(tx);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await client.query("ROLLBACK");
      } catch {
        // Connection may already be broken.
      }
      throw error;
    } finally {
      client.release();
    }
  }
}

function mapApproval(row: {
  id: string;
  agent_id: string;
  tool_name: string;
  arguments: Record<string, unknown>;
  status: ApprovalStatus;
  created_at: Date | string;
}): ApprovalRecord {
  return {
    id: row.id,
    agentId: row.agent_id,
    tool: row.tool_name,
    arguments: row.arguments ?? {},
    status: row.status,
    createdAt: new Date(row.created_at).toISOString(),
  };
}
