import pg from "pg";
import "dotenv/config";

const { Pool } = pg;
export const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL || "postgres://ponto:ponto@127.0.0.1:5432/ponto",
  max: Number(process.env.PG_POOL_MAX || 10),
});

export const q = (text, params) => pool.query(text, params);

export async function tx(fn) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    await c.query("ROLLBACK");
    throw e;
  } finally {
    c.release();
  }
}
