import { createHmac, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { config } from "../config.js";
import { pool } from "../db.js";
import { accessCodeHash } from "./store.js";

export const UNIT = 1_000_000;
export const MONTHLY = 150 * UNIT;
export const KRW_PER_TOKEN = 20;
export const periodNow = (date = new Date()) =>
  new Date(date.getTime() + 9 * 3600_000).toISOString().slice(0, 7);

export class LedgerError extends Error {}
export interface CodeRow {
  id: string;
  label: string;
  installation_id: string | null;
  revoked_at: Date | null;
  code_hash: string;
  managed: boolean;
}

// Derive a distributable value only on an explicit, audited admin request.
// Store the digest only. The dedicated high-entropy key lives outside PostgreSQL.
export function managedCode(id: string) {
  if (!/^[a-f0-9]{64}$/i.test(config.accessCodeKey))
    throw new LedgerError("발급 키 설정을 확인해 주세요.");
  const hex = createHmac("sha256", Buffer.from(config.accessCodeKey, "hex"))
    .update("standin/access/v1/" + id).digest("hex").slice(0,32).toUpperCase();
  return "STDN-" + hex.match(/.{8}/g)!.join("-");
}

export async function issue(db: PoolClient, label: string, reviewer: string) {
  const id = randomUUID();
  await db.query("INSERT INTO supporter_access_codes(id,code_hash,label,managed) VALUES($1,$2,$3,true)",
    [id, accessCodeHash(managedCode(id)), label]);
  await changeEvent(db, id, null, reviewer, "issue");
  return id;
}

export async function changeEvent(db: PoolClient, code: string, installation: string | null,
    reviewer: string, action: string, delta = 0, period = periodNow(), key = randomUUID() as string) {
  await db.query(`INSERT INTO access_changes(id,code_id,installation_id,period,reviewer,action,delta)
    VALUES($1,$2,$3,$4,$5,$6,$7)`, [key,code,installation,period,reviewer,action,delta]);
}

export async function lockCode(db: PoolClient, id: string) {
  const code = (await db.query<CodeRow>("SELECT * FROM supporter_access_codes WHERE id=$1 FOR UPDATE",[id])).rows[0];
  if (!code) throw new LedgerError("코드를 찾을 수 없습니다.");
  return code;
}

// Monthly grant is implicit. No cron, grant races or carry-over. Both writes and
// provider reservations lock the parent code first, then read a fresh snapshot.
export const PENDING = "finished_at IS NULL AND started_at > now() - interval '6 minutes'";
export async function balance(id: string, period = periodNow(), db: Pick<PoolClient,"query"> = pool) {
  const { rows: [r] } = await db.query(`SELECT
    (SELECT coalesce(sum(delta),0) FROM access_changes WHERE code_id=$1 AND period=$2) AS adjustment,
    coalesce(sum(charged),0) AS used, coalesce(sum(held) FILTER (WHERE ${PENDING}),0) AS held
    FROM access_calls WHERE code_id=$1 AND period=$2`, [id,period]);
  const total = MONTHLY + Number(r.adjustment) - Number(r.used);
  return { total, available: total - Number(r.held), used: Number(r.used), held: Number(r.held) };
}

export async function listCodes(period: string) {
  const now = periodNow();
  const {rows} = await pool.query(`
    WITH spent AS (
      SELECT code_id,installation_id, count(*) FILTER(WHERE cost>0)::int AS calls,
        sum(charged)::bigint AS used,sum(cost)::bigint AS cost,
        coalesce(sum(held) FILTER(WHERE ${PENDING}),0)::bigint AS held
      FROM access_calls WHERE period=$1 GROUP BY code_id,installation_id
    ), changes AS (
      SELECT code_id,sum(delta)::bigint AS adjustment FROM access_changes WHERE period=$1 GROUP BY code_id
    )
    SELECT c.id,c.label,c.managed,c.installation_id,c.redeemed_at,c.revoked_at,c.created_at,
      i.os_name,i.app_version,i.last_seen_at,coalesce(a.adjustment,0) AS adjustment,
      coalesce(sum(s.used),0) AS used,coalesce(sum(s.held),0) AS held,coalesce(sum(s.cost),0) AS cost,
      coalesce(json_agg(json_build_object('device',s.installation_id,'calls',s.calls,
        'used',s.used,'cost',s.cost,'os',d.os_name) ORDER BY s.used DESC)
        FILTER(WHERE s.calls>0),'[]') AS devices
    FROM supporter_access_codes c LEFT JOIN installations i ON c.installation_id=i.id
    LEFT JOIN changes a ON c.id=a.code_id LEFT JOIN spent s ON c.id=s.code_id
    LEFT JOIN installations d ON d.id=s.installation_id
    WHERE to_char(c.created_at AT TIME ZONE 'Asia/Seoul','YYYY-MM') <= $1
    GROUP BY c.id,i.id,a.adjustment ORDER BY c.created_at,c.label,c.id`, [period]);
  return { period, current:now, monthly:MONTHLY/UNIT, krwPerToken:KRW_PER_TOKEN, usdKrw:config.usdKrw,
    codes: rows.map(row => ({
      id:row.id, label:row.label, managed:row.managed, installation:row.installation_id,
      os:row.os_name, version:row.app_version, lastSeen:row.last_seen_at,
      redeemedAt:row.redeemed_at, revoked:!!row.revoked_at, createdAt:row.created_at,
      adjustment:Number(row.adjustment)/UNIT, used:Number(row.used)/UNIT,
      held:Number(row.held)/UNIT, costKrw:Number(row.cost)*KRW_PER_TOKEN/UNIT,
      remaining:(MONTHLY+Number(row.adjustment)-Number(row.used))/UNIT,
      devices:row.devices.map((d: {device:string|null; calls:number; used:number; cost:number; os:string|null}) =>
        ({...d, used:d.used/UNIT, costKrw:d.cost*KRW_PER_TOKEN/UNIT})),
    })) };
}
