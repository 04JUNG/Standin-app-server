import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import type { PoolClient } from "pg";
import { config } from "../config.js";
import { transaction } from "../db.js";
import { balance, KRW_PER_TOKEN, LedgerError, lockCode, PENDING, periodNow, UNIT } from "./ledger.js";

// Standard text/image inputs, in USD per million provider tokens, cached input included in input.
// https://developers.openai.com/api/docs/pricing  |  https://ai.google.dev/gemini-api/docs/pricing
function rates(model:string, input:number) {
  switch (model) {
    case "gpt-6-luna": return input > 272000 ? [0.20,0.02,0.75] : [0.10,0.01,0.50];
    case "gemini-2.5-flash":
    case "gemini-3.5-flash-lite": return [0.30,0.03,2.50];
    case "gemini-3.5-flash": return [1.50,0.15,9];
    default: throw new LedgerError("unpriced model");
  }
}
const count = z.number().int().nonnegative().max(10_000_000);
const usage = z.object({input:count,cached:count,output:count}).strict().refine(v=>v.cached<=v.input);
const schema = z.discriminatedUnion("action",[
  z.object({action:z.literal("reserve"),id:z.uuid(),installation:z.string().min(1).max(120),
    code:z.uuid().nullable(), operation:z.enum(["analysis","semantic","refine","scene"]),model:z.string().max(96)}).strict(),
  z.object({action:z.literal("finish"),id:z.uuid(),usage:usage.nullable()}).strict(),
]);
export function price(model:string, u:z.infer<typeof usage>, fx=config.usdKrw) {
  if (!Number.isFinite(fx) || fx < 1 || fx > 10000) throw new LedgerError("invalid exchange rate");
  const [input,cached,output] = rates(model,u.input);
  return Math.round(((u.input-u.cached)*input+u.cached*cached+u.output*output)*fx/KRW_PER_TOKEN);
}

export async function recordCall(db:PoolClient, event:z.infer<typeof schema>) {
  if (event.action==="reserve") {
    const period = periodNow();
    price(event.model,{input:0,cached:0,output:0});
    const developer = config.accessOperatorInstallations.has(event.installation);
    let held = 0;
    if (!developer) {
      if (!event.code || !config.supporterAccessEnabled) throw new LedgerError("no access");
      const code = await lockCode(db,event.code);
      if (code.installation_id!==event.installation || code.revoked_at) throw new LedgerError("no access");
      const funds = await balance(code.id,period,db);
      held = Math.min(UNIT,funds.available);
      if (held<=0) throw new LedgerError("insufficient tokens");
    }
    const result = await db.query(`INSERT INTO access_calls(id,code_id,installation_id,period,model,operation,held)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(id) DO NOTHING RETURNING id`,
      [event.id,developer?null:event.code,event.installation,period,event.model,event.operation,held]);
    if (!result.rows.length) throw new LedgerError("duplicate reservation");
    return;
  }
  const call = (await db.query("SELECT * FROM access_calls WHERE id=$1 FOR UPDATE",[event.id])).rows[0];
  if (!call) throw new LedgerError("unknown reservation");
  if (call.finished_at) return; // Safe retry when a reply was lost.
  const u=event.usage;
  const cost=u ? price(call.model,u) : 0;
  let charged=0;
  if (call.code_id && cost) {
    await lockCode(db,call.code_id);
    const funds=await balance(call.code_id,call.period,db);
    // A provider can exceed its hold. The last call can only spend the remaining balance.
    const live=await db.query(`SELECT 1 FROM access_calls WHERE id=$1 AND ${PENDING}`,[event.id]);
    const ownHold=live.rows.length ? Number(call.held) : 0;
    charged=Math.max(0,Math.min(cost,funds.available+ownHold));
  }
  await db.query(`UPDATE access_calls SET finished_at=now(),held=0,cost=$2,charged=$3,
     input_tokens=$4,cached_tokens=$5,output_tokens=$6 WHERE id=$1`,
     [event.id,cost,charged,u?.input??null,u?.cached??null,u?.output??null]);
}

// Served only on a private, unpublished port, never mounted on the public application.
export function meterRoutes() {
  const app=new Hono();
  app.post("/calls",bodyLimit({maxSize:2048}),async c=>{
    const auth=Buffer.from(c.req.header("Authorization")??"");
    const expected=Buffer.from("Bearer "+config.meterSecret);
    if (config.meterSecret.length<32 || auth.length!==expected.length || !timingSafeEqual(auth,expected))
      return c.body(null,404);
    const body=schema.safeParse(await c.req.json().catch(()=>null));
    if (!body.success) return c.body(null,400);
    try {
      await transaction(db=>recordCall(db,body.data));
      return c.body(null,204);
    } catch (error) {
      if (error instanceof LedgerError) return c.text(error.message,409);
      return c.body(null,503);
    }
  });
  return app;
}
