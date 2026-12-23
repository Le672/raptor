import {expect,it} from "vitest";
import {journeyBureauFromPayload,positionBureauLabel} from "../lib/rail-position-bureau";
import {OFFICIAL_BUREAU_ENDPOINT} from "../lib/rail-bureau";
import type {TrainJourney} from "../lib/train-position";
const date="2026-12-23",now=Date.parse(date+"T08:00:00Z");
function journey(train="S4776",trainNo="6t000S477602"):TrainJourney{return {train,trainNo,date,codes:[train],model:null,owner:"成都局",checkedAt:now,source:"12306",stops:[["惠州  北","KBA"],["云山","KZQ"],["佛山  西","FXA"],["肇  庆","ZQA"]].map(([station,telecode])=>({station,telecode,trainCode:train,arrival:"",departure:"",arrivalAt:now,departureAt:now,day:0}))}}
const ref={references:[["S4776","6t000S477602","广州局",now-1000]]};
it("never labels S4776 historical Guangzhou Railway as current official, and preserves Guangdong intercity identity",()=>{
 const value=journeyBureauFromPayload(journey(),{rows:[],snapshot:ref},now),label=positionBureauLabel(value);
 expect(value.official).toBeUndefined();expect(label).toBe("运营方：广东城际（广州地铁）");expect(label).not.toContain("广州局");
});
it("labels genuine exact-date official raw name and ignores other dates, train numbers and stripped proof",()=>{
 const row={date,queryDate:date,code:"S4776",trainNo:"6t000S477602",bureau:"广州地铁",rawBureau:"广东城际",source:"12306",endpoint:OFFICIAL_BUREAU_ENDPOINT,observedAt:now-1000};
 expect(positionBureauLabel(journeyBureauFromPayload(journey(),{rows:[row]},now))).toContain("12306 始发日确认：广东城际");
 for(const bad of [{...row,queryDate:"2026-12-22"},{...row,trainNo:"6t000S477601"},{...row,endpoint:undefined}])expect(journeyBureauFromPayload(journey(),{rows:[bad]},now).official).toBeUndefined();
});
it("historical reference is explicit and equipment owner never becomes official assignment",()=>{
 const trip=journey("G6003","6t000G600301"),r=journeyBureauFromPayload(trip,{snapshot:{references:[["G6003","6t000G600301","广州局",now-1000]]}},now);
 expect(positionBureauLabel(r)).toBe("担当局：广州局");expect(r.historicalEvidence).toBe("legacy");expect(positionBureauLabel(r)).not.toContain("成都局");
 const wrong=journey();wrong.stops[0].telecode="HUA";expect(positionBureauLabel(journeyBureauFromPayload(wrong,{snapshot:ref},now))).not.toContain("广东城际（广州地铁）");
});

it("regular train receives exact prior-date stable bureau while MTR ignores legacy national bureau",()=>{
 const train="G1",trainNo="24000000G10A",regular=journey(train,trainNo);
 expect(positionBureauLabel(journeyBureauFromPayload(regular,{snapshot:{references:[[train,trainNo,"北京局",now-86400000,"legacy"]]}},now))).toBe("担当局：北京局");
 expect(positionBureauLabel(journeyBureauFromPayload({...regular,trainNo:"24000000G10B"},{snapshot:{references:[[train,trainNo,"北京局",now-86400000,"legacy"]]}},now))).toBe("担当局：未确认");
 const mtr=journey("G5624","12000G562400");mtr.stops=mtr.stops.slice(0,2);mtr.stops[0].station="香港西九龙";mtr.stops[1].station="深圳北";
 const r=journeyBureauFromPayload(mtr,{snapshot:{references:[[mtr.train,mtr.trainNo,"广州局",now-86400000,"legacy"]]}},now);
 expect(r.operator).toBe("港铁");expect(positionBureauLabel(r)).not.toContain("广州局");expect(r.official).toBeUndefined();
});

it("live train requires the audited full alias timetable, exact seconds and donor reference",async()=>{
 const {default:aliasData}=await import("../data/rail-bureau-service-aliases.json");
 const a=aliasData.rows.find(row=>row.date==="2026-12-21"&&row.code==="V6517")!;
 const trip={...journey(a.code,a.trainNo),date:a.date};
 const midnight=Date.parse(a.date+"T00:00:00+08:00");
 trip.stops=a.route.map(([telecode,station,arrival,departure])=>({telecode:String(telecode),station:String(station),trainCode:a.code,arrival:"",departure:"",arrivalAt:midnight+Number(arrival)*1000,departureAt:midnight+Number(departure)*1000,day:0}));
 const payload={snapshot:{references:[[a.donors[0].code,a.trainNo,a.bureau,a.donors[0].observedAt]]}};
 const value=journeyBureauFromPayload(trip,payload,now);
 expect(value).toMatchObject({operator:"沈阳局",operatorEvidence:"same-service-alias",official:undefined});
 expect(positionBureauLabel(value)).toBe("担当局：沈阳局");
 trip.stops[1].arrivalAt+=1000;
 expect(positionBureauLabel(journeyBureauFromPayload(trip,payload,now))).toBe("担当局：未确认");
});
