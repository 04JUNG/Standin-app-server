import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { z } from "zod";
import { pool, transaction } from "../db.js";
import type { AppEnv } from "../env.js";
import { accessCodeHash } from "./store.js";
import {
  balance, changeEvent, issue, LedgerError, listCodes, lockCode,
  managedCode, PENDING, periodNow, UNIT,
} from "./ledger.js";

const month=z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/);
const label=z.string().trim().min(1).max(64).regex(/^[^\x00-\x1f]+$/);
const schema=z.discriminatedUnion("action",[
  z.object({action:z.literal("issue"),label}),
  z.object({action:z.literal("label"),id:z.uuid(),label}),
  z.object({action:z.literal("adjust"),id:z.uuid(),period:month,key:z.uuid(),
    delta:z.number().finite().min(-100000).max(100000).refine(v=>Math.abs(v)>=0.000001)}),
  z.object({action:z.enum(["unbind","revoke","enable","reveal"]),id:z.uuid(),installation:z.string().nullable()}),
]);

export async function manageCode(body:z.infer<typeof schema>,reviewer:string) {
  return transaction(async db=>{
    if(body.action==="issue") return { id:await issue(db,body.label,reviewer) };
    const code=await lockCode(db,body.id);
    const device=code.installation_id;
    if ("installation" in body && body.installation!==device)
      throw new LedgerError("연결 기기가 변경됐습니다. 새로고침해 주세요.");
    if(body.action==="reveal"){
      if (!code.managed || code.revoked_at) throw new LedgerError("이 코드는 표시할 수 없습니다.");
      const value=managedCode(code.id);
      if (accessCodeHash(value)!==code.code_hash) throw new LedgerError("발급 키가 일치하지 않습니다.");
      await changeEvent(db,code.id,device,reviewer,body.action);
      return {code:value};
    }
    if(body.action==="adjust"){
      if (body.period!==periodNow()) throw new LedgerError("이번 달 잔액만 조정할 수 있습니다.");
      const delta=Math.round(body.delta*UNIT);
      const previous=(await db.query("SELECT * FROM access_changes WHERE id=$1",[body.key])).rows[0];
      if (previous){
        if(previous.code_id===code.id && previous.period===body.period && Number(previous.delta)===delta &&
           previous.reviewer===reviewer && previous.action==="adjust") return {ok:true};
        throw new LedgerError("이미 처리된 요청입니다.");
      }
      const funds=await balance(code.id,body.period,db);
      if (delta<0 && -delta>funds.available) throw new LedgerError("회수 가능한 잔액을 초과했습니다.");
      await changeEvent(db,code.id,device,reviewer,body.action,delta,body.period,body.key);
      return {ok:true};
    }
    if(body.action==="label") {
      await db.query("UPDATE supporter_access_codes SET label=$2 WHERE id=$1",[code.id,body.label]);
    } else if(body.action==="enable") {
      if(!code.revoked_at) throw new LedgerError("이미 활성화된 코드입니다.");
      await db.query("UPDATE supporter_access_codes SET revoked_at=NULL,installation_id=NULL,redeemed_at=NULL WHERE id=$1",[code.id]);
    } else {
      if(code.revoked_at || (body.action==="unbind" && !device)) throw new LedgerError("이미 처리된 코드입니다.");
      if (body.action==="unbind" && (await db.query(`SELECT 1 FROM access_calls WHERE code_id=$1 AND ${PENDING} LIMIT 1`,[code.id])).rows.length)
        throw new LedgerError("AI 호출이 진행 중입니다. 완료 후 다시 시도해 주세요.");
      await db.query(`UPDATE supporter_access_codes SET installation_id=NULL,redeemed_at=NULL,
        revoked_at=CASE WHEN $2 THEN now() ELSE NULL END WHERE id=$1`,[code.id,body.action==="revoke"]);
    }
    await changeEvent(db,code.id,device,reviewer,body.action);
    return {ok:true};
  });
}

export function accessAdminRoutes(){
  const routes=new Hono<AppEnv>();
  routes.use("*", async(c,next)=>{
    c.header("Cache-Control","private, no-store");
    await next();
  });
  routes.get("/",async c=>{
    const period=month.safeParse(c.req.query("month")??periodNow());
    if(!period.success || period.data>periodNow()) return c.json({message:"조회할 월을 확인해 주세요."},400);
    return c.json(await listCodes(period.data));
  });
  routes.get("/:id/history",async c=>{
    const id=z.uuid().safeParse(c.req.param("id"));
    if(!id.success) return c.json({message:"코드를 확인해 주세요."},400);
    const {rows}=await pool.query(`SELECT occurred_at,reviewer,action,delta,installation_id FROM access_changes
      WHERE code_id=$1 ORDER BY occurred_at DESC LIMIT 50`,[id.data]);
    return c.json(rows.map(r=>({...r,delta:Number(r.delta)/UNIT})));
  });
  routes.post("/",bodyLimit({maxSize:2048}),async c=>{
    const data=schema.safeParse(await c.req.json().catch(()=>null));
    if(!data.success) return c.json({message:"입력값을 확인해 주세요."},400);
    try {
      return c.json(await manageCode(data.data,c.get("reviewer")!));
    } catch(error) {
      if(error instanceof LedgerError) return c.json({message:error.message},409);
      throw error;
    }
  });
  return routes;
}
