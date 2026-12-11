import { readRailBureaus } from "../_utils/rail-bureaus";
import type { PortalDatabase } from "../_utils/db";
import { beijingDay } from "../../src/lib/rail-national";
export async function onRequestGet({env}:{env:{DB?:PortalDatabase}}){
  try {
    if(!env.DB)throw Error();
    const rows=await readRailBureaus(env.DB,beijingDay(Date.now()));
    return Response.json({source:"12306",rows},{headers:{"Cache-Control":"public, max-age=30","X-Content-Type-Options":"nosniff"}});
  }catch{
    return Response.json({error:"担当铁路局资料暂不可用"},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
