import {fireEvent,render,screen,waitFor} from "@testing-library/react";
import {describe,expect,it} from "vitest";
import raw from "../data/rail-notice-evidence.json";
import {buildNoticeIndex,findRailNotices,noticeIdentityForJourney,noticeIdentityForNational} from "../lib/rail-notice-evidence";
import type {TrainJourney} from "../lib/train-position";
import type {NationalTimetable,NationalTrain} from "../lib/rail-national";
import {RailNoticeEvidence} from "../components/RailNoticeEvidence";
const fixture=raw.rows.find(r=>r.date==="2026-12-23"&&r.code==="C9701")!;
const {proofs,notOfficialDuty,...identity}=fixture;
const data=buildNoticeIndex(raw);
describe("official publication reference distinct from train duty",()=>{
 it("accepts all independently matched published records, with no second operator inference",()=>{
  expect(raw.rows).toHaveLength(396);expect(data.rows.size).toBe(396);expect(raw.sources).toHaveLength(13);
  for(const row of raw.rows){expect(findRailNotices(data,row).length).toBeGreaterThan(0);expect(row.notOfficialDuty).toBe(true);}
  expect(findRailNotices(data,identity)[0].source.publisher).toBe("中国铁路上海局集团有限公司");
  const unusual=raw.rows.find(r=>r.fromCode==="UUH/")!;expect(findRailNotices(data,unusual)).not.toHaveLength(0);expect(findRailNotices(data,{...unusual,fromCode:"UUH"})).toEqual([]);expect(findRailNotices(data,{...unusual,from:"徐州"})).toEqual([]);
 });
 it("rejects wrong date, code, identity, terminal code/name, clock and day rather than inheriting history",()=>{
  for(const wrong of [{...identity,date:"2027-01-11"},{...identity,code:"C9702"},{...identity,trainNo:"000000C9701"},{...identity,fromCode:"ZZQ"},{...identity,from:"江都北"},{...identity,toCode:"ZZQ"},{...identity,departure:"00:00"},{...identity,arrival:"00:00"},{...identity,arrivalDay:1}])expect(findRailNotices(data,wrong)).toEqual([]);
 });
 it("rejects non-official URLs, wrong proof semantics and conflicting identity rows",()=>{
  const source={...raw.sources[0],url:"https://www.12306.cn.evil.example/mormhweb/zxdt_news/202612/t20261202_46697.html"};
  const first=raw.rows[0];
  const fake={schema:1,kind:"additional-service-announcement",notOfficialDuty:true,sources:[source],rows:[{...first,proofs:[{...first.proofs[0],source:0}]}]};
  expect(buildNoticeIndex(fake).rows.size).toBe(0);
  expect(buildNoticeIndex({...raw,notOfficialDuty:false}).rows.size).toBe(0);
  expect(findRailNotices(buildNoticeIndex({...raw,rows:[...raw.rows,{...identity,toCode:"ZZZ",notOfficialDuty:true,proofs:raw.rows.find(r=>r.trainNo===identity.trainNo)!.proofs}]}),identity)).toEqual([]);
 });
 it("derives exact identities consistently from date-specific national and official journeys",()=>{
  const d=Date.parse(identity.date+"T00:00:00+08:00"),sec=(v:string)=>Number(v.slice(0,2))*3600+Number(v.slice(3))*60;
  const depart=sec(identity.departure),arrive=sec(identity.arrival)+identity.arrivalDay*86400;
  const train={date:identity.date,code:identity.code,trainNo:identity.trainNo,from:identity.from,to:identity.to} as NationalTrain;
  const table={schema:1,feedDate:identity.date,feedUrl:"https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-2026-12-23",days:[[identity.date,1,1]],stations:[[identity.fromCode,identity.from,119,32],[identity.toCode,identity.to,120,30]],trains:[[identity.code,1,[[0,depart,depart],[1,arrive,arrive]],[-1],identity.trainNo]],paths:[]} as NationalTimetable;
  expect(noticeIdentityForNational(table,train)).toEqual(identity);
  expect(noticeIdentityForNational({...table,trains:[...table.trains,...table.trains]},train)).toBeNull();
  const journey={train:identity.code,trainNo:identity.trainNo,date:identity.date,codes:[identity.code],model:null,owner:null,checkedAt:d,source:"12306",stops:[{station:identity.from,telecode:identity.fromCode,trainCode:identity.code,arrival:"",departure:"",arrivalAt:d+depart*1000,departureAt:d+depart*1000,day:0},{station:identity.to,telecode:identity.toCode,trainCode:identity.code,arrival:"",departure:"",arrivalAt:d+arrive*1000,departureAt:d+arrive*1000,day:identity.arrivalDay}]} as TrainJourney;
  expect(noticeIdentityForJourney(journey)).toEqual(identity);
 });
 it("keeps the compact foldout initially closed, cites source, hides on a different identity",async()=>{
  const {rerender}=render(<RailNoticeEvidence identity={identity}/>);
  const summary=await screen.findByText(/官方加开公告/);
  const details=summary.closest("details")!;
  expect(details.open).toBe(false);fireEvent.click(summary);
  expect(screen.getByText("中国铁路上海局集团有限公司")).toBeInTheDocument();
  expect(screen.getByText(/发布方不等同实际担当局/)).toBeInTheDocument();
  const source=screen.getByRole("link",{name:"查看12306原公告"});expect(source).toHaveAttribute("href",expect.stringContaining("https://kyfw.12306.cn/"));
  rerender(<RailNoticeEvidence identity={{...identity,trainNo:"ZZ00001122"}}/>);
  await waitFor(()=>expect(screen.queryByText(/官方加开公告/)).not.toBeInTheDocument());
 });
});
