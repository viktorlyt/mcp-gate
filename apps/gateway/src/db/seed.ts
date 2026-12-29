import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { hashToken } from "../crypto.js";

const RESEARCH_POLICIES = [
  ["read_file", "allow", null],
  ["search_web", "allow", null],
  ["send_email", "ask", null],
  ["delete_file", "deny", null],
  ["make_payment", "deny", null],
] as const;

const OFFICE_POLICIES = [
  ["read_file", "allow", null],
  ["search_web", "allow", null],
  ["send_email", "ask", null],
  ["delete_file", "ask", null],
  ["make_payment", "ask", 20],
] as const;

export async function seed(databaseUrl = process.env.DATABASE_URL): Promise<void> {
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is required");
  }
  const researchToken = process.env.RESEARCH_AGENT_TOKEN;
  const officeToken = process.env.OFFICE_AGENT_TOKEN;
  if (!researchToken || !officeToken) {
    throw new Error("RESEARCH_AGENT_TOKEN and OFFICE_AGENT_TOKEN are required to seed");
  }

  const pool = new pg.Pool({ connectionString: databaseUrl });
  pool.on("error", () => {
    console.error("PostgreSQL pool error");
  });
  try {
    await upsertAgent(pool, "research", "Research agent", researchToken, RESEARCH_POLICIES);
    await upsertAgent(pool, "office", "Office agent", officeToken, OFFICE_POLICIES);
  } finally {
    await pool.end();
  }
}

async function upsertAgent(
  pool: pg.Pool,
  id: string,
  name: string,
  token: string,
  policies: ReadonlyArray<readonly [string, string, number | null]>,
): Promise<void> {
  const existing = await pool.query("SELECT id FROM agents WHERE id = $1", [id]);
  if (existing.rowCount) {
    await pool.query("UPDATE agents SET name = $2, token_hash = $3 WHERE id = $1", [
      id,
      name,
      hashToken(token),
    ]);
    return;
  }

  await pool.query(`INSERT INTO agents (id, name, token_hash) VALUES ($1, $2, $3)`, [
    id,
    name,
    hashToken(token),
  ]);
  for (const [tool, action, maxAmount] of policies) {
    await pool.query(
      `INSERT INTO policies (agent_id, tool_name, action, max_amount)
       VALUES ($1, $2, $3, $4)`,
      [id, tool, action, maxAmount],
    );
  }
}

const isDirectRun = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isDirectRun) {
  seed()
    .then(() => {
      console.error("seed complete");
    })
    .catch((error) => {
      console.error("seed failed");
      console.error(error instanceof Error ? error.message : "unknown error");
      process.exit(1);
    });
}
