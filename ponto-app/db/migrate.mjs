import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { pool } from "../src/db.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, "schema.sql"), "utf8");

const run = async () => {
  await pool.query(sql);
  console.log("schema applied");
  await pool.end();
};
run().catch((e) => {
  console.error(e);
  process.exit(1);
});
