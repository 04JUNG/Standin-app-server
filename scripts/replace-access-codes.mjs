/** One-shot guarded rotation. Does not write secrets to stdout or to disk. */
import { pool, transaction } from "../dist/db.js";
import { issue, managedCode } from "../dist/access/ledger.js";
import { config } from "../dist/config.js";
import { randomUUID } from "node:crypto";

const [expected, count] = process.argv.slice(2).map(Number);
try {
  if (!Number.isSafeInteger(expected) || expected < 0 || !Number.isSafeInteger(count) || count < 1 || count > 100)
    throw Error("usage: node scripts/replace-access-codes.mjs <expected-legacy-count> <count>");
  if (!config.accessGateEnabled || !config.supporterAccessEnabled || !config.accessOperatorInstallations.size ||
      config.meterSecret.length < 32 || config.accessCodeKey===config.meterSecret) throw Error("invalid configuration");
  managedCode(randomUUID());
  await transaction(async db=>{
    await db.query("LOCK TABLE supporter_access_codes IN ACCESS EXCLUSIVE MODE");
    const {rows:[state]}=await db.query(`SELECT count(*)::int AS total,count(*) FILTER(WHERE managed)::int AS managed
      FROM supporter_access_codes`);
    if (state.total!==expected || state.managed!==0) throw Error("inventory changed or rotation already completed");
    const { rows }=await db.query("SELECT 1 FROM access_calls WHERE finished_at IS NULL AND started_at>now()-interval '6 minutes' LIMIT 1");
    if(rows.length) throw Error("provider call in progress");
    await db.query("DELETE FROM supporter_access_codes WHERE NOT managed");
    for(let i=1;i<=count;i++)
      await issue(db,"Standin "+String(i).padStart(2,"0"),"migration");
    const {rows:[check]}=await db.query("SELECT count(distinct code_hash)::int AS total FROM supporter_access_codes WHERE managed AND installation_id IS NULL");
    if(check.total!==count) throw Error("rotation validation failed");
  });
  console.log(JSON.stringify({removed:expected,issued:count}));
} catch (error) {
  console.error("Rotation failed.",error.code ?? error.message);
  process.exitCode=1;
} finally {await pool.end();}
