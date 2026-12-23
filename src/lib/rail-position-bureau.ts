import {buildBureauIndex,buildBureauReferences,bureauKey,GUANGZHOU_METRO,isGuangdongIntercity,requiresBureauAliasRoute,resolveNationalRailOperator,type BureauRouteStop} from "./rail-bureau";
import {isScheduledMtrService} from "./nonbureau-operator";
import {positionEndpoint} from "./rail-national-position";
import type {TrainJourney} from "./train-position";
type Payload={rows?:unknown;snapshot?:{references?:unknown}};
export type PositionBureau=ReturnType<typeof resolveNationalRailOperator>;
const name=(v:string)=>v.normalize("NFKC").replace(/\s+/g,"");
export function journeyBureauFromPayload(journey:TrainJourney,payload?:Payload|null,now=Date.now()):PositionBureau{
 const identity={code:journey.train,date:journey.date,trainNo:journey.trainNo,from:name(journey.stops[0]?.station??""),to:name(journey.stops.at(-1)?.station??""),fromCode:journey.stops[0]?.telecode,toCode:journey.stops.at(-1)?.telecode,guangdongIntercity:Boolean(journey.trainNo&&isGuangdongIntercity(journey.train,journey.stops.map(stop=>name(stop.station)),journey.stops.map(stop=>stop.telecode)))};
 const midnight=Date.parse(journey.date+"T00:00:00+08:00");
 const bureauRoute:readonly BureauRouteStop[]|undefined=requiresBureauAliasRoute(identity)?journey.stops.map(stop=>[stop.telecode,name(stop.station),(stop.arrivalAt-midnight)/1000,(stop.departureAt-midnight)/1000] as BureauRouteStop):undefined;
 const daily=buildBureauIndex(payload?.rows,now),references=buildBureauReferences(payload?.snapshot?.references);
 return resolveNationalRailOperator({...identity,bureauRoute},daily,references,isScheduledMtrService({...identity,from:name(journey.stops[0].station),to:name(journey.stops.at(-1)!.station)}));
}
let cached:{until:number;payload:Payload}|null=null,pending:Promise<Payload>|null=null;
async function loadPayload():Promise<Payload>{
 if(cached&&cached.until>Date.now())return cached.payload;if(pending)return pending;
 pending=(async()=>{const response=await fetch(positionEndpoint("rail-bureaus"),{signal:AbortSignal.timeout(10000)});if(!response.ok)throw Error("担当资料暂不可用");const payload=await response.json() as Payload;cached={until:Date.now()+60000,payload};return payload;})();
 try{return await pending;}finally{pending=null;}
}
export async function loadJourneyBureau(journey:TrainJourney):Promise<PositionBureau>{try{return journeyBureauFromPayload(journey,await loadPayload());}catch{return journeyBureauFromPayload(journey);}}
export function positionBureauLabel(value:PositionBureau|null):string{
 if(!value)return "担当局：正在核对";
 if(value.operatorEvidence==="independent-schedule"){
  const label="运营方："+(value.operator===GUANGZHOU_METRO?"广东城际（广州地铁）":value.operator);
  return value.official?label+" · 12306 始发日确认："+(value.officialRawBureau||value.official):label;
 }
 if(value.official)return "担当局："+(value.officialRawBureau||value.official)+"（12306 始发日确认）";
 if(value.operatorEvidence==="official-line-operator")return "运营方："+value.operator;
 if(value.operatorEvidence==="railway-operator-publication")return "担当局："+value.operator;
 if(value.operatorEvidence==="cached-reference"||value.operatorEvidence==="same-service-alias")return "担当局："+value.operator;
 return "担当局：未确认";
}
