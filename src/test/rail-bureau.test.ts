import {expect,it} from "vitest";
import {bureauFromOperator, buildBureauIndex, buildBureauReferences, bureauKey, matchesRailwayPublicationDate, isGuangdongIntercity, resolveNationalRailOperator, OFFICIAL_BUREAU_ENDPOINT} from "../lib/rail-bureau";
const now=Date.parse("2026-12-23T08:00:00Z");
const trip={date:"2026-12-23",code:"S4776",trainNo:"6t000S477602",guangdongIntercity:true};
function evidence(overrides: Record<string, unknown> = {}) {
 return {...trip,bureau:"广州局",rawBureau:"广州",queryDate:trip.date,observedAt:now-1000,source:"12306",endpoint:OFFICIAL_BUREAU_ENDPOINT,...overrides};
}
it("accepts explicit official operating company names and rejects depot/route guesses",()=>{
 expect(bureauFromOperator("上海局 · 上海客运段")).toBe("上海局");
 expect(bureauFromOperator("中国铁路广州局集团有限公司")).toBe("广州局");
 expect(bureauFromOperator("广东城际铁路运营有限公司")).toBe("广州地铁");
 expect(bureauFromOperator("香港铁路有限公司")).toBe("港铁");
 expect(bureauFromOperator("青藏公司")).toBe("青藏局");
 expect(bureauFromOperator("上海客运段")).toBeNull();
});
it("legacy, wrong-date, mismatched raw and source/endpoint missing cannot establish dated assignment",()=>{
 const good=evidence();
 const index=buildBureauIndex([good,{...good,date:"2026-12-22",queryDate:"2026-12-22"},{...good,trainNo:"6t000S477605"}],now);
 expect(index.get(bureauKey(trip))?.bureau).toBe("广州局");
 expect(index.size).toBe(3);
 for(const bad of [{...trip,bureau:"广州局"},evidence({queryDate:"2026-12-22"}),evidence({rawBureau:"上海"}),evidence({source:"unknown"}),evidence({endpoint:"https://example.com"}),evidence({observedAt:now+1})]) expect(buildBureauIndex([bad],now).size).toBe(0);
 expect(buildBureauIndex([good,evidence({bureau:"上海局",rawBureau:"上海"})],now).size).toBe(0);
});
it("S4776 dated assignment cannot be inherited from an older four-field cache",()=>{
 const old=buildBureauReferences([["S4776","6t000S477602","广州局",now-86400000]]);
 const r=resolveNationalRailOperator(trip,new Map(),old);
 expect(r).toMatchObject({operator:"广州地铁",operatorEvidence:"independent-schedule",historical:"广州局",historicalObservedAt:now-86400000});
 expect(r.official).toBeUndefined();
 const non=resolveNationalRailOperator({...trip,guangdongIntercity:false},new Map(),old);
 expect(non.operator).toBe("广州局");
 expect(non.operatorEvidence).toBe("cached-reference");
 expect(non.official).toBeUndefined();
 expect(non.historical).toBe("广州局");
 const proof=buildBureauIndex([evidence({bureau:"上海局",rawBureau:"上海"})],now);
 expect(resolveNationalRailOperator(trip,proof,old)).toMatchObject({operator:"广州地铁",official:"上海局",officialQueryDate:trip.date});
 expect(resolveNationalRailOperator({...trip,guangdongIntercity:false},proof,old,true)).toMatchObject({operator:"港铁",official:"上海局",operatorEvidence:"independent-schedule"});
});
it("distinguishes same-name national rail and intercity station codes",()=>{
 const route=["惠州北","云山","佛山西","肇庆"];
 expect(isGuangdongIntercity("S4776",route,["KBA","KZQ","FXA","ZQA"])).toBe(true);
 expect(isGuangdongIntercity("S4776",route,["HUA","KZQ","FOQ","ZVQ"])).toBe(false);
 expect(isGuangdongIntercity("G6502",route,["KBA","KZQ","FXA","ZQA"])).toBe(false);
 expect(isGuangdongIntercity("S4776",route,["KBA","KZQ"])).toBe(false);
});

it("stable legacy exact identities distribute across 18 regular bureau filters and independent operators take precedence",()=>{
 const bureaus=["哈尔滨","沈阳","北京","太原","呼和浩特","郑州","武汉","西安","济南","上海","南昌","广州","南宁","成都","昆明","兰州","乌鲁木齐","青藏"].map(x=>x+"局");
 // Synthetic reproduction of the reported 2671-train snapshot composition.
 const date="2026-12-22", regular=Array.from({length:2549},(_,i)=>({date,code:"G"+(i+1),trainNo:"2400000G"+(i+1).toString().padStart(4,"0")}));
 const old=regular.map((t,i)=>[t.code,t.trainNo,bureaus[i%bureaus.length],now-3*86400000,"legacy"]);
 const independent=Array.from({length:44},(_,i)=>({date,code:"S"+(4700+i),trainNo:"6t000S"+(4700+i)+"02",guangdongIntercity:true}));
 const refs=buildBureauReferences([...old,...independent.map(t=>[t.code,t.trainNo,"广州局",now-3*86400000,"legacy"])]);
 const regularOperators=regular.map(t=>resolveNationalRailOperator(t,new Map(),refs));
 expect(regularOperators.every(t=>t.operatorEvidence==="cached-reference"&&!t.official)).toBe(true);
 expect(new Set(regularOperators.map(t=>t.operator)).size).toBe(18);
 expect(independent.every(t=>resolveNationalRailOperator(t,new Map(),refs).operator==="广州地铁")).toBe(true);
 const verified=Array.from({length:5},(_,i)=>({date,code:"Z"+(100+i),trainNo:"2400000Z"+(100+i)}));
 const verifiedIndex=buildBureauIndex(verified.map(t=>evidence({...t,queryDate:date,bureau:"北京局",rawBureau:"北京"})),now);
 const unknown=Array.from({length:73},(_,i)=>({date,code:"K"+(900+i),trainNo:"2400000K"+(900+i)}));
 const all=[...regular,...independent,...verified,...unknown].map(t=>resolveNationalRailOperator(t,verifiedIndex,refs));
 expect(all).toHaveLength(2671);
 expect(all.filter(t=>t.operatorEvidence==="cached-reference")).toHaveLength(2549);
 expect(all.filter(t=>t.operatorEvidence==="independent-schedule")).toHaveLength(44);
 expect(all.filter(t=>t.operatorEvidence==="official-dated")).toHaveLength(5);
 expect(all.filter(t=>!t.operator)).toHaveLength(73);
 const mtr={date,code:"G5624",trainNo:"12000G562400"};
 expect(resolveNationalRailOperator(mtr,new Map(),buildBureauReferences([[mtr.code,mtr.trainNo,"上海局",now-1000]]),true)).toMatchObject({operator:"港铁",operatorEvidence:"independent-schedule",official:undefined});
 expect(resolveNationalRailOperator({...regular[0],trainNo:"999999999999"},new Map(),refs).operator).toBeUndefined();
 const dates=buildBureauIndex([evidence({date,queryDate:date,code:regular[0].code,trainNo:regular[0].trainNo,bureau:"北京局",rawBureau:"北京"})],now);
 expect(resolveNationalRailOperator(regular[0],dates,refs)).toMatchObject({official:"北京局",operator:"北京局",operatorEvidence:"official-dated"});
});

it("separates exact route-mapped railway publication from dated 12306 observations and rejects stale/ambiguous routes",()=>{
 const candidate={date:"2026-12-23",code:"G2693",trainNo:"38000G269305",fromCode:"EGF",from:"新乡东",toCode:"CBQ",to:"潮汕"};
 const r=resolveNationalRailOperator(candidate,new Map(),new Map());
 expect(r).toMatchObject({operator:"郑州局",operatorEvidence:"railway-operator-publication",official:undefined,publication:{source:"railway-operator-publication"}});
 expect(resolveNationalRailOperator({...candidate,date:"2026-12-28"},new Map(),new Map()).operator).toBe("郑州局");
 for(const mismatch of [{date:"2026-02-30"},{date:"2026-12-18"},{trainNo:"38000G269399"},{fromCode:"ABC"},{from:"新乡"},{toCode:"ABC"},{to:"潮汕东"}]) expect(resolveNationalRailOperator({...candidate,...mismatch},new Map(),new Map()).operator).toBeUndefined();
 expect(resolveNationalRailOperator({...candidate,guangdongIntercity:true},new Map(),new Map()).operator).toBe("广州地铁");
 expect(resolveNationalRailOperator(candidate,new Map(),new Map(),true).operator).toBe("港铁");
 const proof=buildBureauIndex([evidence({...candidate,queryDate:candidate.date,bureau:"上海局",rawBureau:"上海"})],now);
 expect(resolveNationalRailOperator(candidate,proof,new Map())).toMatchObject({official:"上海局",operator:"上海局",operatorEvidence:"official-dated"});
 const g2092={date:"2026-12-23",code:"G2092",trainNo:"7b000G209201",fromCode:"ABN",from:"宜昌北",toCode:"ZAF",to:"郑州东"};
 expect(resolveNationalRailOperator(g2092,new Map(),new Map())).toMatchObject({operator:"郑州局",operatorEvidence:"railway-operator-publication",official:undefined});
 const d1082={date:"2026-12-23",code:"D1082",trainNo:"88000D108201",fromCode:"XNO",from:"西宁",toCode:"VAP",to:"北京北"};
 expect(resolveNationalRailOperator(d1082,new Map(),new Map())).toMatchObject({operator:"青藏局",operatorEvidence:"railway-operator-publication",official:undefined});
});

it("adds only exact dated railway-publication identities, including explicitly renumbered services",()=>{
 const date="2026-12-23";
 const records=[
  ["G1991","38000G19910F","ZAF","郑州东","VRH","温州南","郑州局"],
  ["G1992","5j000G199280","VRH","温州南","ZAF","郑州东","郑州局"],
  ["G1481","5l000G148109","NKH","南京南","KQW","贵阳北","上海局"],
  ["G2748","6i000G274806","IOQ","深圳北","NUG","南昌东","郑州局"],
  ["G2344","71000G23440Q","NFZ","南宁东","NGH","宁波","南宁局"],
  ["V7007","41000V700600","BJY","宝鸡","PIJ","平凉","西安局"],
  ["V42","4300000V4200","HOY","汉中","FTP","北京丰台","西安局"],
 ];
 for(const [code,trainNo,fromCode,from,toCode,to,bureau] of records){
  const candidate={date,code,trainNo,fromCode,from,toCode,to};
  expect(resolveNationalRailOperator(candidate,new Map(),new Map())).toMatchObject({operator:bureau,official:undefined,operatorEvidence:"railway-operator-publication"});
  expect(resolveNationalRailOperator({...candidate,date:"2027-01-03"},new Map(),new Map())).toMatchObject({operator:bureau,official:undefined});
  for(const mismatch of [{date:"2026-02-30"},{date:"2026-12-18"},{trainNo:trainNo+"0"},{code:code+"0"},{fromCode:"BAD"},{from:"错误"},{toCode:"BAD"},{to:"错误"}]) expect(resolveNationalRailOperator({...candidate,...mismatch},new Map(),new Map()).operator).toBeUndefined();
  const old=buildBureauReferences([[code,trainNo,"北京局",now-86400000]]);
  expect(resolveNationalRailOperator(candidate,new Map(),old)).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference",official:undefined});
  const proof=buildBureauIndex([evidence({...candidate,queryDate:date,bureau:"上海局",rawBureau:"上海"})],now);
  expect(resolveNationalRailOperator(candidate,proof,old)).toMatchObject({operator:"上海局",operatorEvidence:"official-dated",official:"上海局"});
  if(code.startsWith("V")) expect(resolveNationalRailOperator({...candidate,date:"2026-12-22"},new Map(),new Map()).operator).toBeUndefined();
 }
 const alias={date,code:"V7006",trainNo:"41000V700600",fromCode:"BJY",from:"宝鸡",toCode:"PIJ",to:"平凉"};
 expect(resolveNationalRailOperator(alias,new Map(),new Map()).operator).toBeUndefined();
 expect(resolveNationalRailOperator(alias,new Map(),buildBureauReferences([[alias.code,alias.trainNo,"西安局",now-86400000]]))).toMatchObject({operator:"西安局",operatorEvidence:"cached-reference"});
});

it("date-limited publication evidence does not extend to any unobserved date",()=>{
 const row={dates:["2026-12-20","2026-12-22"]};
 expect(matchesRailwayPublicationDate(row,"2026-12-22")).toBe(true);
 expect(matchesRailwayPublicationDate(row,"2026-12-23")).toBe(false);
 expect(matchesRailwayPublicationDate({...row,stableIdentity:false},"2026-12-23")).toBe(false);
 expect(matchesRailwayPublicationDate({...row,stableIdentity:true},"2026-12-21")).toBe(false);
 expect(matchesRailwayPublicationDate({...row,stableIdentity:true},"2026-12-23")).toBe(true);
 expect(matchesRailwayPublicationDate({...row,stableIdentity:true},"2027-02-29")).toBe(false);
});

it("adds third-batch direct crew assignments only to complete matched stable train identities",()=>{
 const date="2026-12-23";
 const records=[
  ["V4055", "39000V405400", "XUN", "信阳", "PEN", "平顶山", "武汉局"],
  ["D3235", "5l000D323508", "NKH", "南京南", "FYS", "福州南", "南昌局"],
  ["D3239", "5l000D323905", "NKH", "南京南", "XKS", "厦门北", "南昌局"],
  ["D3204", "5f000D320403", "NUH", "南通", "XKS", "厦门北", "上海局"],
  ["D3211", "56000D321102", "VZH", "湖州", "XKS", "厦门北", "上海局"],
 ];
 for(const [code,trainNo,fromCode,from,toCode,to,bureau] of records){
  const candidate={date,code,trainNo,fromCode,from,toCode,to};
  expect(resolveNationalRailOperator(candidate,new Map(),new Map())).toMatchObject({operator:bureau,operatorEvidence:"railway-operator-publication",official:undefined});
  expect(resolveNationalRailOperator({...candidate,date:"2027-01-03"},new Map(),new Map())).toMatchObject({operator:bureau,official:undefined});
  for(const mismatch of [{date:"2026-12-18"},{date:"2027-02-29"},{code:code+"0"},{trainNo:trainNo+"0"},{fromCode:"BAD"},{from:"错误"},{toCode:"BAD"},{to:"错误"}])expect(resolveNationalRailOperator({...candidate,...mismatch},new Map(),new Map()).operator).toBeUndefined();
  const old=buildBureauReferences([[code,trainNo,"北京局",now-86400000]]);
  expect(resolveNationalRailOperator(candidate,new Map(),old)).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference",official:undefined});
  const proof=buildBureauIndex([evidence({...candidate,queryDate:date,bureau:"上海局",rawBureau:"上海"})],now);
  expect(resolveNationalRailOperator(candidate,proof,old)).toMatchObject({operator:"上海局",operatorEvidence:"official-dated",official:"上海局"});
  expect(resolveNationalRailOperator(candidate,proof,old,true)).toMatchObject({operator:"港铁",operatorEvidence:"independent-schedule"});
 }
 const v4055={date,code:"V4055",trainNo:"39000V405400",fromCode:"XUN",from:"信阳",toCode:"PEN",to:"平顶山"};
 expect(resolveNationalRailOperator({...v4055,date:"2026-12-22"},new Map(),new Map()).operator).toBeUndefined();
 expect(resolveNationalRailOperator({...v4055,code:"V4054"},new Map(),new Map()).operator).toBeUndefined();
 expect(resolveNationalRailOperator({...v4055,code:"K8055"},new Map(),new Map()).operator).toBeUndefined();
});

it("preserves fourth-batch direct operator evidence only for the same complete train identity",()=>{
 const records=[
  ["G7006","55000G7006A3","SHH","上海","NJH","南京","上海局"],
  ["G1509","5l000G150904","NKH","南京南","SVS","三明","上海局"],
  ["G1417","5l000G141700","AOH","上海虹桥","WYG","婺源","南昌局"],
  ["V4221","43000V422100","AKY","安康","HOY","汉中","西安局"],
 ];
 for(const [code,trainNo,fromCode,from,toCode,to,bureau] of records){
  const candidate={date:"2026-12-23",code,trainNo,fromCode,from,toCode,to};
  expect(resolveNationalRailOperator(candidate,new Map(),new Map())).toMatchObject({operator:bureau,operatorEvidence:"railway-operator-publication",official:undefined});
  expect(resolveNationalRailOperator({...candidate,date:"2027-01-03"},new Map(),new Map()).operator).toBe(bureau);
  for(const changed of [{date:"2026-12-18"},{trainNo:trainNo+"0"},{code:code+"0"},{fromCode:toCode},{from:to},{toCode:fromCode},{to:from}]) expect(resolveNationalRailOperator({...candidate,...changed},new Map(),new Map()).operator).toBeUndefined();
  const existing=buildBureauReferences([[code,trainNo,"北京局",now-1000]]);
  expect(resolveNationalRailOperator(candidate,new Map(),existing)).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference"});
 }
});

it("same-service alias is date-bound, needs every stop and second and a non-conflicting donor cache",()=>{
 const route=[ ["DUT","丹东",53040,53040],["WBT","五龙背",54480,54600],["FHT","凤凰城",56520,57960],["AHT","叆河",58800,58860],["DVT","大堡",60240,60420],["SCT","石城",61320,61680],["TBT","铁佛寺",62280,62340],["BKT","边沟",62880,63000],["VJT","佟家",63540,63600],["MYT","庙阳",64320,64380],["VQT","天桥",64800,64860],["GST","灌水",65760,65940],["VGT","天桥沟",66900,67020],["YLT","雅河",68040,68160],["DDT","大雅河",69480,69600],["WET","五女山",70620,70860],["HKT","桓龙湖",71460,71580],["GFT","官家沟",72420,72540],["TXL","通化县",74220,74340],["THL","通化",75660,75660] ] as [string,string,number,number][];
 route[17][1]="古城子"; // exact observed station name
 const candidate={date:"2026-12-21",code:"V6517",trainNo:"12000V652000",fromCode:"DUT",from:"丹东",toCode:"THL",to:"通化",bureauRoute:route};
 const donorRef=buildBureauReferences([["V6520",candidate.trainNo,"沈阳局",1797719142803]]);
 expect(resolveNationalRailOperator(candidate,new Map(),donorRef)).toMatchObject({operator:"沈阳局",operatorEvidence:"same-service-alias",official:undefined});
 const changedRoute=route.map(x=>[...x] as [string,string,number,number]);changedRoute[1][2]++;
 for(const changed of [{date:"2026-12-28"},{trainNo:"12000V652001"},{bureauRoute:undefined},{bureauRoute:changedRoute},{bureauRoute:route.slice(1)},{from:"丹东南"}]) expect(resolveNationalRailOperator({...candidate,...changed},new Map(),donorRef).operator).toBeUndefined();
 expect(resolveNationalRailOperator(candidate,new Map(),new Map()).operator).toBeUndefined();
 const conflicting=buildBureauReferences([["V6520",candidate.trainNo,"北京局",now-1000]]);
 expect(resolveNationalRailOperator(candidate,new Map(),conflicting).operator).toBeUndefined();
 const donorOfficial=buildBureauIndex([evidence({date:candidate.date,queryDate:candidate.date,code:"V6520",trainNo:candidate.trainNo,bureau:"上海局",rawBureau:"上海"})],now);
 expect(resolveNationalRailOperator(candidate,donorOfficial,donorRef).operator).toBeUndefined();
 expect(resolveNationalRailOperator(candidate,new Map(),buildBureauReferences([["V6520",candidate.trainNo,"沈阳局",1797719142803],[candidate.code,candidate.trainNo,"北京局",now-1000]]))).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference"});
 expect(resolveNationalRailOperator({...candidate,guangdongIntercity:true},new Map(),donorRef).operator).toBe("广州地铁");
});

it("limits fifth and sixth publication batches to exact current train identities, retaining source priorities",()=>{
 const date="2026-12-23";
 const records=[
  [
    "G1191",
    "38000G119107",
    "JOF",
    "焦作",
    "IOQ",
    "深圳北",
    "郑州局"
  ],
  [
    "G3419",
    "38000G341901",
    "KFF",
    "开封",
    "YKE",
    "宜宾",
    "郑州局"
  ],
  [
    "G3420",
    "77000G342000",
    "YKE",
    "宜宾",
    "ZAF",
    "郑州东",
    "郑州局"
  ],
  [
    "G2031",
    "38000G203108",
    "ZAF",
    "郑州东",
    "HAN",
    "宜昌东",
    "郑州局"
  ],
  [
    "D2822",
    "88000D282210",
    "XNO",
    "西宁",
    "TNV",
    "太原南",
    "青藏局"
  ],
  [
    "C537",
    "1g0000C53702",
    "DFT",
    "大连北",
    "DUT",
    "丹东",
    "沈阳局"
  ],
  [
    "C539",
    "1g0000C53903",
    "DFT",
    "大连北",
    "DUT",
    "丹东",
    "沈阳局"
  ],
  [
    "C541",
    "1g0000C54106",
    "DFT",
    "大连北",
    "DUT",
    "丹东",
    "沈阳局"
  ]
];
 for(const [code,trainNo,fromCode,from,toCode,to,bureau] of records){
  const candidate={date,code,trainNo,fromCode,from,toCode,to};
  expect(resolveNationalRailOperator(candidate,new Map(),new Map())).toMatchObject({operator:bureau,operatorEvidence:"railway-operator-publication",official:undefined});
  expect(resolveNationalRailOperator({...candidate,date:"2027-01-03"},new Map(),new Map())).toMatchObject({operator:bureau,official:undefined});
  for(const mismatch of [{date:"2026-12-18"},{date:"2027-02-29"},{code:code+"0"},{trainNo:trainNo+"0"},{fromCode:"BAD"},{from:"错误"},{toCode:"BAD"},{to:"错误"}])expect(resolveNationalRailOperator({...candidate,...mismatch},new Map(),new Map()).operator).toBeUndefined();
  const historical=buildBureauReferences([[code,trainNo,"北京局",now-86400000]]);
  expect(resolveNationalRailOperator(candidate,new Map(),historical)).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference",official:undefined});
  const proof=buildBureauIndex([evidence({...candidate,queryDate:date,bureau:"上海局",rawBureau:"上海"})],now);
  expect(resolveNationalRailOperator(candidate,proof,historical)).toMatchObject({operator:"上海局",operatorEvidence:"official-dated",official:"上海局"});
  expect(resolveNationalRailOperator(candidate,proof,historical,true)).toMatchObject({operator:"港铁",operatorEvidence:"independent-schedule"});
 }
});

it("adds seventh through ninth verified public crew assignments without overriding priority evidence",()=>{
 const date="2026-12-23";
 const records=[
  [
    "Z22",
    "8800000Z220B",
    "LSO",
    "拉萨",
    "BXP",
    "北京西",
    "青藏局"
  ],
  [
    "Z266",
    "880000Z2660Q",
    "LSO",
    "拉萨",
    "GBA",
    "广州白云",
    "青藏局"
  ],
  [
    "D2735",
    "4f000D27350C",
    "EAY",
    "西安北",
    "XNO",
    "西宁",
    "青藏局"
  ],
  [
    "V788",
    "880000V78800",
    "XNO",
    "西宁",
    "SHH",
    "上海",
    "青藏局"
  ],
  [
    "G6638",
    "38000G663804",
    "ZAF",
    "郑州东",
    "PUF",
    "濮阳东",
    "郑州局"
  ]
];
 for(const [code,trainNo,fromCode,from,toCode,to,bureau] of records){
  const candidate={date,code,trainNo,fromCode,from,toCode,to};
  expect(resolveNationalRailOperator(candidate,new Map(),new Map())).toMatchObject({operator:bureau,operatorEvidence:"railway-operator-publication",official:undefined});
  expect(resolveNationalRailOperator({...candidate,date:"2027-01-03"},new Map(),new Map())).toMatchObject({operator:bureau,official:undefined});
  for(const mismatch of [{date:"2026-12-18"},{date:"2027-02-29"},{code:code+"0"},{trainNo:trainNo+"0"},{fromCode:"BAD"},{from:"错误"},{toCode:"BAD"},{to:"错误"}])expect(resolveNationalRailOperator({...candidate,...mismatch},new Map(),new Map()).operator).toBeUndefined();
  const historical=buildBureauReferences([[code,trainNo,"北京局",now-86400000]]);
  expect(resolveNationalRailOperator(candidate,new Map(),historical)).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference",official:undefined});
  const proof=buildBureauIndex([evidence({...candidate,queryDate:date,bureau:"上海局",rawBureau:"上海"})],now);
  expect(resolveNationalRailOperator(candidate,proof,historical)).toMatchObject({operator:"上海局",operatorEvidence:"official-dated",official:"上海局"});
  expect(resolveNationalRailOperator(candidate,proof,historical,true)).toMatchObject({operator:"港铁",operatorEvidence:"independent-schedule"});
 }
});

it("recognizes the reported D102 direction alone while preserving stronger evidence",()=>{
 const candidate={date:"2026-12-23",code:"D102",trainNo:"880000D10200",fromCode:"XNO",from:"西宁",toCode:"BXP",to:"北京西"};
 expect(resolveNationalRailOperator(candidate,new Map(),new Map())).toMatchObject({operator:"青藏局",operatorEvidence:"railway-operator-publication",official:undefined});
 expect(resolveNationalRailOperator({...candidate,date:"2027-01-03"},new Map(),new Map())).toMatchObject({operator:"青藏局",official:undefined});
 for(const mismatch of [{date:"2026-12-18"},{date:"2027-02-29"},{code:"D101"},{trainNo:"880000D10201"},{fromCode:"BAD"},{from:"错误"},{toCode:"BAD"},{to:"错误"},{fromCode:"BXP",from:"北京西",toCode:"XNO",to:"西宁"}])expect(resolveNationalRailOperator({...candidate,...mismatch},new Map(),new Map()).operator).toBeUndefined();
 const cached=buildBureauReferences([["D102","880000D10200","北京局",now-86400000]]);
 expect(resolveNationalRailOperator(candidate,new Map(),cached)).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference",official:undefined});
 const official=buildBureauIndex([evidence({...candidate,queryDate:candidate.date,bureau:"上海局",rawBureau:"上海"})],now);
 expect(resolveNationalRailOperator(candidate,official,cached)).toMatchObject({operator:"上海局",operatorEvidence:"official-dated",official:"上海局"});
 expect(resolveNationalRailOperator(candidate,official,cached,true)).toMatchObject({operator:"港铁",operatorEvidence:"independent-schedule"});
});

it('matches only dated exact Jinshan line service routes; never labels a line operator as 12306 duty', async()=>{
 const {default:lineEvidence}=await import('../data/rail-jinshan-line-operator.json');
 for(const row of lineEvidence.rows){
  const identity={date:'2026-12-23',code:row.code,trainNo:row.trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:row.route.map((stop):import('../lib/rail-bureau').BureauRouteStop=>[String(stop[0]),String(stop[1]),Number(stop[2]),Number(stop[3])])};
  expect(resolveNationalRailOperator(identity,new Map(),new Map())).toMatchObject({operator:'上海局',operatorEvidence:'official-line-operator',official:undefined});
  for(const changed of [{date:'2026-12-28'},{date:'2026-12-18'},{code:'S9999'},{trainNo:row.trainNo+'0'},{bureauRoute:undefined},{bureauRoute:identity.bureauRoute.slice(1)},{bureauRoute:identity.bureauRoute.map((s,i)=>i===0?[s[0],s[1],s[2]+1,s[3]] as const:s)}]) expect(resolveNationalRailOperator({...identity,...changed},new Map(),new Map()).operator).toBeUndefined();
  expect(resolveNationalRailOperator(identity,new Map(),buildBureauReferences([[row.code,row.trainNo,'北京局',now-1000]]))).toMatchObject({operator:'北京局',operatorEvidence:'cached-reference'});
  expect(resolveNationalRailOperator(identity,new Map(),new Map(),true)).toMatchObject({operator:'港铁',operatorEvidence:'independent-schedule'});
  const official=buildBureauIndex([evidence({...identity,bureau:'北京局',rawBureau:'北京'})],now);
  expect(resolveNationalRailOperator(identity,official,new Map())).toMatchObject({operator:'北京局',operatorEvidence:'official-dated'});
  expect(resolveNationalRailOperator({...identity,guangdongIntercity:true},official,new Map())).toMatchObject({operator:'广州地铁',operatorEvidence:'independent-schedule'});
 }
});

it('matches the seven newly evidenced operating identities only on documented dates and exact complete timed routes', async()=>{
 const {default:publications}=await import('../data/rail-operator-publications.json');
 const recent=publications.rows.filter(row=>['Z49','Z50','G3220','N29','N30','G1156','D7615'].includes(row.code));
 expect(recent).toHaveLength(7);
 for(const row of recent){
  const route=(row as unknown as {route:(string|number)[][]}).route.map((stop):import('../lib/rail-bureau').BureauRouteStop=>[String(stop[0]),String(stop[1]),Number(stop[2]),Number(stop[3])]);
  for(const date of row.dates){
   const identity={date,code:row.code,trainNo:row.trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};
   expect(resolveNationalRailOperator(identity,new Map(),new Map())).toMatchObject({operator:row.bureau,operatorEvidence:'railway-operator-publication',official:undefined});
   for(const changed of [{date:'2026-12-23'},{date:'2026-12-28'},{code:row.code+'0'},{trainNo:row.trainNo+'0'},{bureauRoute:undefined},{bureauRoute:route.slice(1)},{bureauRoute:route.map((s,i)=>i===0?[s[0],s[1],s[2]+60,s[3]] as const:s)}])expect(resolveNationalRailOperator({...identity,...changed},new Map(),new Map()).operator).toBeUndefined();
   expect(resolveNationalRailOperator(identity,new Map(),buildBureauReferences([[row.code,row.trainNo,'北京局',now-1000]]))).toMatchObject({operator:'北京局',operatorEvidence:'cached-reference'});
  }
 }
});

it('adds three separately documented services with exactly four eligible operating dates, never from renamed code alone',async()=>{
 const {default:publications}=await import('../data/rail-operator-publications.json');
 const recent=publications.rows.filter(row=>['G3998','V3657','V1235'].includes(row.code));expect(recent).toHaveLength(3);expect(recent.flatMap(r=>r.dates)).toHaveLength(6);
 for(const row of recent){
  const route=(row as unknown as {route:(string|number)[][]}).route.map((stop):import('../lib/rail-bureau').BureauRouteStop=>[String(stop[0]),String(stop[1]),Number(stop[2]),Number(stop[3])]);
  for(const date of row.dates){const identity={date,code:row.code,trainNo:row.trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};
   expect(resolveNationalRailOperator(identity,new Map(),new Map())).toMatchObject({operator:row.bureau,operatorEvidence:'railway-operator-publication',official:undefined});
   for(const bad of [{date:'2026-12-23'},{date:'2026-12-28'},{trainNo:'123456789012'},{bureauRoute:undefined},{bureauRoute:route.slice(0,-1)},{bureauRoute:route.map((s,i)=>i===0?[s[0],s[1],s[2]+60,s[3]] as const:s)}])expect(resolveNationalRailOperator({...identity,...bad},new Map(),new Map()).operator).toBeUndefined();
  }
 }
});

it('resolves dated G2705/V390 and the exact Beijing suburban line S101 as an operator, not a dated duty result',async()=>{
 const {default:publications}=await import('../data/rail-operator-publications.json');
 const recent=publications.rows.filter(row=>['G2705','V390'].includes(row.code));expect(recent).toHaveLength(2);expect(recent.flatMap(r=>r.dates)).toHaveLength(10);
 for(const row of recent){const route=(row as unknown as {route:(string|number)[][]}).route.map((s):import('../lib/rail-bureau').BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);
  for(const date of row.dates){const trip={date,code:row.code,trainNo:row.trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:row.bureau,operatorEvidence:'railway-operator-publication',official:undefined});expect(resolveNationalRailOperator({...trip,bureauRoute:route.slice(1)},new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator({...trip,date:'2026-12-28'},new Map(),new Map()).operator).toBeUndefined();}
 }
 const {default:line}=await import('../data/rail-beijing-subcenter-line-operator.json');const row=line.rows[0];const route=row.route.map((s):import('../lib/rail-bureau').BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);
 for(const date of row.unknownDates){const trip={date,code:row.code,trainNo:row.trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:'北京局',operatorEvidence:'official-line-operator',official:undefined});for(const bad of [{date:'2026-12-19'},{date:'2026-12-28'},{code:'S102'},{trainNo:row.trainNo+'0'},{bureauRoute:undefined},{bureauRoute:route.slice(1)}]) expect(resolveNationalRailOperator({...trip,...bad},new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator(trip,new Map(),buildBureauReferences([[row.code,row.trainNo,'上海局',now-1000]]))).toMatchObject({operator:'上海局',operatorEvidence:'cached-reference'});expect(resolveNationalRailOperator(trip,new Map(),new Map(),true)).toMatchObject({operator:'港铁',operatorEvidence:'independent-schedule'});}
});

it('matches the seven newly documented exact operating identities and only their sixteen observed dates',async()=>{
 const {default:publications}=await import('../data/rail-operator-publications.json');
 const recent=publications.rows.filter(row=>['V430','G2281','G567','G6648','G2704','G7381','G146'].includes(row.code));expect(recent).toHaveLength(7);expect(recent.flatMap(r=>r.dates)).toHaveLength(25);
 for(const row of recent){const route=(row as unknown as {route:(string|number)[][]}).route.map((s):import('../lib/rail-bureau').BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);
  for(const date of row.dates){const trip={date,code:row.code,trainNo:row.trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:row.bureau,operatorEvidence:'railway-operator-publication',official:undefined});for(const bad of [{date:'2026-12-28'},{trainNo:row.trainNo+'0'},{bureauRoute:undefined},{bureauRoute:route.slice(1)},{bureauRoute:route.map((s,i)=>i===0?[s[0],s[1],s[2]+60,s[3]] as const:s)}])expect(resolveNationalRailOperator({...trip,...bad},new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator(trip,new Map(),buildBureauReferences([[row.code,row.trainNo,'北京局',now-1000]]))).toMatchObject({operator:'北京局',operatorEvidence:'cached-reference'});}
 }
});

it('uses only the evidenced D9198 2026-12-25 full timed journey and keeps the result separate from dated official duty',async()=>{
 const {default:publications}=await import('../data/rail-operator-publications.json');const rows=publications.rows.filter(r=>r.code==='D9198');expect(rows).toHaveLength(1);const row=rows[0];expect(row.dates).toEqual(['2026-12-25']);const route=(row as unknown as {route:(string|number)[][]}).route.map((s):import('../lib/rail-bureau').BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);const trip={date:'2026-12-25',code:row.code,trainNo:row.trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:'南昌局',operatorEvidence:'railway-operator-publication',official:undefined});for(const bad of [{date:'2026-12-24'},{date:'2026-12-28'},{trainNo:row.trainNo+'0'},{bureauRoute:undefined},{bureauRoute:route.slice(1)}])expect(resolveNationalRailOperator({...trip,...bad},new Map(),new Map()).operator).toBeUndefined();
});

it('verifies six dated exact service aliases and eight documented current origins without overriding stronger evidence',async()=>{
 const {default:a}=await import('../data/rail-bureau-service-aliases.json');
 const {default:p}=await import('../data/rail-operator-publications.json');
 const keys=[["2026-12-23", "V3387", "55000V338600"], ["2026-12-23", "V1807", "56000V180600"], ["2026-12-23", "V3473", "56000V347200"], ["2026-12-23", "V5925", "56000V592400"], ["2026-12-23", "V941", "5a0000V94400"], ["2026-12-24", "V6517", "12000V652000"]] as const;
 for(const [date,code,trainNo] of keys){
  const row=a.rows.find(r=>r.date===date&&r.code===code&&r.trainNo===trainNo)!;
  const route=row.route.map((s):import('../lib/rail-bureau').BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);
  const trip={date,code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};
  const donor=row.donors[0], refs=buildBureauReferences([[donor.code,trainNo,donor.bureau,donor.observedAt]]);
  expect(resolveNationalRailOperator(trip,new Map(),refs)).toMatchObject({operator:row.bureau,operatorEvidence:'same-service-alias',official:undefined});
  for(const bad of [{date:'2026-12-28'},{trainNo:trainNo+'0'},{bureauRoute:route.slice(1)}])expect(resolveNationalRailOperator({...trip,...bad},new Map(),refs).operator).toBeUndefined();
  expect(resolveNationalRailOperator(trip,new Map(),new Map()).operator).toBeUndefined();
 }
 const dates=[["G8155", "12000G815501", "2026-12-25"], ["G8155", "12000G815501", "2026-12-26"], ["G1156", "63000G115601", "2026-12-26"], ["G2704", "6i000G270405", "2026-12-26"], ["D7615", "12000D76150H", "2026-12-26"], ["V430", "190000V43000", "2026-12-26"], ["V1235", "57000V123500", "2026-12-26"], ["V390", "880000V39000", "2026-12-26"], ["V1236", "80000V123600", "2026-12-26"]] as const;
 for(const [code,trainNo,date] of dates){
  const row=p.rows.find(r=>r.code===code&&r.trainNo===trainNo&&r.dates.some(d=>d===date))!;
  const route=(row as unknown as {route:(string|number)[][]}).route.map((s):import('../lib/rail-bureau').BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);
  const trip={date,code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};
  expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:row.bureau,operatorEvidence:'railway-operator-publication',official:undefined});
  for(const bad of [{date:'2026-12-28'},{trainNo:trainNo+'0'},{bureauRoute:route.slice(1)}])expect(resolveNationalRailOperator({...trip,...bad},new Map(),new Map()).operator).toBeUndefined();
  expect(resolveNationalRailOperator(trip,new Map(),buildBureauReferences([[code,trainNo,'北京局',now-1000]]))).toMatchObject({operator:'北京局',operatorEvidence:'cached-reference'});
 }
});

it("checks fourteen new publication dates without overriding stronger provenance",async()=>{
 const {default:p}=await import("../data/rail-operator-publications.json");
 for(const [code,trainNo,date,bureau] of [["Z50", "1100000Z5000", "2026-12-26", "沈阳局"], ["G146", "120000G14604", "2026-12-26", "沈阳局"], ["G567", "380000G56702", "2026-12-21", "郑州局"], ["G2281", "38000G228109", "2026-12-21", "郑州局"], ["G3998", "57000G399805", "2026-12-26", "南昌局"], ["Z49", "2400000Z490P", "2026-12-26", "沈阳局"], ["G567", "380000G56702", "2026-12-26", "郑州局"], ["G2281", "38000G228109", "2026-12-26", "郑州局"], ["G6648", "38000G66480A", "2026-12-26", "郑州局"], ["G3220", "4e000G322002", "2026-12-26", "武汉局"], ["G2705", "4e000G27050C", "2026-12-26", "武汉局"], ["G7381", "5l000G738100", "2026-12-26", "上海局"], ["N30", "5300000N3000", "2026-12-26", "上海局"], ["N29", "2400000N2900", "2026-12-26", "上海局"]] as const){const row=p.rows.find(r=>r.code===code&&r.trainNo===trainNo&&r.dates.some(d=>d===date))!;const route=(row as unknown as {route:(string|number)[][]}).route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);const trip={date,code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:bureau,operatorEvidence:"railway-operator-publication",official:undefined});expect(resolveNationalRailOperator({...trip,date:"2026-12-28"},new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator({...trip,bureauRoute:route.slice(1)},new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator(trip,new Map(),buildBureauReferences([[code,trainNo,"北京局",now-1000]]))).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference"});}
});

it("extends only checked suburban services through December 26",async()=>{const {default:j}=await import("../data/rail-jinshan-line-operator.json");const {default:b}=await import("../data/rail-beijing-subcenter-line-operator.json");for(const row of [...j.rows,...b.rows]){const route=row.route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);const trip={date:"2026-12-26",code:row.code,trainNo:row.trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:row.operator,operatorEvidence:"official-line-operator",official:undefined});for(const bad of [{date:"2026-12-27"},{date:"2026-12-28"},{bureauRoute:route.slice(1)},{trainNo:row.trainNo+"0"}])expect(resolveNationalRailOperator({...trip,...bad},new Map(),new Map()).operator).toBeUndefined();}});

it("only uses the V6519 December 24 alias with its exact full route and donor",async()=>{const {default:a}=await import("../data/rail-bureau-service-aliases.json");const row=a.rows.find(x=>x.code==="V6519"&&x.date==="2026-12-24")!;const route=row.route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);const trip={date:row.date,code:row.code,trainNo:row.trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};const donor=row.donors[0],refs=buildBureauReferences([[donor.code,row.trainNo,donor.bureau,donor.observedAt]]);expect(resolveNationalRailOperator(trip,new Map(),refs)).toMatchObject({operator:"沈阳局",operatorEvidence:"same-service-alias",official:undefined});expect(resolveNationalRailOperator(trip,new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator({...trip,bureauRoute:route.slice(1)},new Map(),refs).operator).toBeUndefined();});

it("recognizes Z166 only on seven precise checked dates and the complete journey",async()=>{const {default:p}=await import("../data/rail-operator-publications.json");const row=p.rows.find(r=>r.code==="Z166"&&r.trainNo==="880000Z1660E")!;const route=(row as unknown as {route:(string|number)[][]}).route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);expect(row.dates).toHaveLength(7);expect(route).toHaveLength(14);for(const date of row.dates){const trip={date,code:row.code,trainNo:row.trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:"青藏局",operatorEvidence:"railway-operator-publication",official:undefined});for(const change of [{date:"2026-12-27"},{trainNo:row.trainNo+"0"},{bureauRoute:route.slice(1)},{bureauRoute:route.map((s,i)=>i===0?[s[0],s[1],s[2]+60,s[3]] as const:s)}])expect(resolveNationalRailOperator({...trip,...change},new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator(trip,new Map(),buildBureauReferences([[row.code,row.trainNo,"北京局",now-1000]]))).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference"});}});

it("allows the seven same-day aliases only with matching full timetable and independent donor evidence",async()=>{const {default:a}=await import("../data/rail-bureau-service-aliases.json");for(const [date,code,trainNo] of [["2026-12-24", "V684", "240000V68100"], ["2026-12-24", "V1118", "24000V111500"], ["2026-12-24", "V1612", "24000V161300"], ["2026-12-24", "V1904", "24000V190100"], ["2026-12-24", "V1603", "25000V160200"], ["2026-12-24", "V1457", "26000V145600"], ["2026-12-24", "V3639", "26000V363800"]] as const){const row=a.rows.find(x=>x.date===date&&x.code===code&&x.trainNo===trainNo)!;const route=row.route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);const trip={date,code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};const donor=row.donors[0],refs=buildBureauReferences([[donor.code,row.trainNo,donor.bureau,donor.observedAt]]);expect(resolveNationalRailOperator(trip,new Map(),refs)).toMatchObject({operator:row.bureau,operatorEvidence:"same-service-alias",official:undefined});expect(resolveNationalRailOperator(trip,new Map(),new Map()).operator).toBeUndefined();for(const change of [{date:"2026-12-28"},{trainNo:trainNo+"0"},{bureauRoute:route.slice(1)}])expect(resolveNationalRailOperator({...trip,...change},new Map(),refs).operator).toBeUndefined();}});

it("uses four further same-day aliases solely with an exact timed route and proven donor",async()=>{const {default:a}=await import("../data/rail-bureau-service-aliases.json");for(const [date,code,trainNo] of [["2026-12-24", "V3889", "33000V388800"], ["2026-12-24", "V1104", "38000V110100"], ["2026-12-24", "V1148", "38000V114900"], ["2026-12-24", "V1046", "39000V104700"]] as const){const row=a.rows.find(x=>x.date===date&&x.code===code&&x.trainNo===trainNo)!;const route=row.route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);const trip={date,code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};const donor=row.donors[0],refs=buildBureauReferences([[donor.code,row.trainNo,donor.bureau,donor.observedAt]]);expect(resolveNationalRailOperator(trip,new Map(),refs)).toMatchObject({operator:row.bureau,operatorEvidence:"same-service-alias",official:undefined});expect(resolveNationalRailOperator(trip,new Map(),new Map()).operator).toBeUndefined();for(const change of [{date:"2026-12-28"},{trainNo:trainNo+"0"},{bureauRoute:route.slice(1)}])expect(resolveNationalRailOperator({...trip,...change},new Map(),refs).operator).toBeUndefined();}});

it("requires donor, full route, and exact date for eleven further actual same-day aliases",async()=>{const {default:a}=await import("../data/rail-bureau-service-aliases.json");for(const [date,code,trainNo] of [["2026-12-24", "V3890", "33000V389000"], ["2026-12-24", "V4053", "39000V405600"], ["2026-12-24", "V6707", "40000V670600"], ["2026-12-24", "V6705", "40000V670800"], ["2026-12-24", "V7672", "41000V767300"], ["2026-12-24", "V7674", "41000V767100"], ["2026-12-24", "V4208", "41000V420500"], ["2026-12-24", "V7606", "41000V760700"], ["2026-12-24", "V7608", "41000V760500"], ["2026-12-24", "V4206", "43000V420700"], ["2026-12-24", "V538", "400000V53800"]] as const){const row=a.rows.find(x=>x.date===date&&x.code===code&&x.trainNo===trainNo)!;const route=row.route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);const trip={date,code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};const donor=row.donors[0],refs=buildBureauReferences([[donor.code,row.trainNo,donor.bureau,donor.observedAt]]);expect(resolveNationalRailOperator(trip,new Map(),refs)).toMatchObject({operator:row.bureau,operatorEvidence:"same-service-alias",official:undefined});expect(resolveNationalRailOperator(trip,new Map(),new Map()).operator).toBeUndefined();for(const change of [{date:"2026-12-28"},{trainNo:trainNo+"0"},{bureauRoute:route.slice(1)}])expect(resolveNationalRailOperator({...trip,...change},new Map(),refs).operator).toBeUndefined();}});

it("uses two precisely documented Qinghai-Tibet passenger operations on seven complete timed journeys each",async()=>{const {default:p}=await import("../data/rail-operator-publications.json");for(const [code,trainNo,count] of [["D1081", "24000D108103", 25], ["D101", "240000D10100", 11]] as const){const row=p.rows.find(r=>r.code===code&&r.trainNo===trainNo)!;const route=(row as unknown as {route:(string|number)[][]}).route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);expect(row.dates).toHaveLength(7);expect(route).toHaveLength(count);for(const date of row.dates){const trip={date,code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:"青藏局",operatorEvidence:"railway-operator-publication",official:undefined});for(const change of [{date:"2026-12-27"},{trainNo:row.trainNo+"0"},{bureauRoute:route.slice(1)},{bureauRoute:route.map((s,i)=>i===0?[s[0],s[1],s[2]+60,s[3]] as const:s)}])expect(resolveNationalRailOperator({...trip,...change},new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator(trip,new Map(),buildBureauReferences([[row.code,row.trainNo,"北京局",now-1000]]))).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference"});}}});

it("accepts current G7371 and G7372 only on the exact documented 26 December full journeys",async()=>{const {default:p}=await import("../data/rail-operator-publications.json");for(const [code,trainNo,count] of [["G7371", "53000G737103", 18], ["G7372", "56000G737208", 20]] as const){const row=p.rows.find(x=>x.code===code&&x.trainNo===trainNo)!;const route=(row as unknown as {route:(string|number)[][]}).route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);expect(row.dates).toEqual(["2026-12-26"]);expect(route).toHaveLength(count);const trip={date:row.dates[0],code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:"上海局",operatorEvidence:"railway-operator-publication",official:undefined});for(const bad of [{date:"2026-12-25"},{date:"2026-12-27"},{trainNo:trainNo+"0"},{bureauRoute:route.slice(1)},{bureauRoute:route.map((s,i)=>i===0?[s[0],s[1],s[2]+60,s[3]] as const:s)}])expect(resolveNationalRailOperator({...trip,...bad},new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator(trip,new Map(),buildBureauReferences([[code,trainNo,"北京局",now-1000]]))).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference"});}});

 it("accepts C190 and C192 only on the documented Xi'an passenger depot exact two-day journeys",async()=>{const {default:p}=await import("../data/rail-operator-publications.json");for(const [code,trainNo] of [["C190","410000C1900Q"],["C192","430000C1920Q"]] as const){const row=p.rows.find(x=>x.code===code&&x.trainNo===trainNo)!;const route=(row as unknown as {route:(string|number)[][]}).route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);expect(row.dates).toEqual(["2026-12-25","2026-12-26"]);expect(route).toHaveLength(6);for(const date of row.dates){const trip={date,code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:"西安局",operatorEvidence:"railway-operator-publication",official:undefined});for(const bad of [{date:"2026-12-24"},{date:"2026-12-27"},{trainNo:trainNo+"0"},{bureauRoute:route.slice(1)},{bureauRoute:route.map((s,i)=>i===0?[s[0],s[1],s[2]+60,s[3]] as const:s)}])expect(resolveNationalRailOperator({...trip,...bad},new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator(trip,new Map(),buildBureauReferences([[code,trainNo,"北京局",now-1000]]))).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference"});}}});

it("accepts C1315 only on the documented Changchun passenger depot exact full journeys",async()=>{const {default:p}=await import("../data/rail-operator-publications.json");const code="C1315",trainNo="11000C131503",row=p.rows.find(x=>x.code===code&&x.trainNo===trainNo)!;const route=(row as unknown as {route:(string|number)[][]}).route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);expect(row.dates).toEqual(["2026-12-25","2026-12-26"]);expect(route).toHaveLength(6);for(const date of row.dates){const trip={date,code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:"沈阳局",operatorEvidence:"railway-operator-publication",official:undefined});for(const bad of [{date:"2026-12-24"},{date:"2026-12-27"},{trainNo:trainNo+"0"},{bureauRoute:route.slice(1)},{bureauRoute:route.map((s,i)=>i===0?[s[0],s[1],s[2]+60,s[3]] as const:s)}])expect(resolveNationalRailOperator({...trip,...bad},new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator(trip,new Map(),buildBureauReferences([[code,trainNo,"北京局",now-1000]]))).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference"});}});

it("accepts five existing documented stable railway operator identities on their independently verified December 21 operating date",async()=>{const {default:p}=await import("../data/rail-operator-publications.json");for(const [code,trainNo] of [["G1191","38000G119107"],["G2031","38000G203108"],["G1991","38000G19910F"],["G6638","38000G663804"],["G2693","38000G269305"]] as const){const row=p.rows.find(x=>x.code===code&&x.trainNo===trainNo)!;expect(row.dates).toContain("2026-12-21");const trip={date:"2026-12-21",code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:"郑州局",operatorEvidence:"railway-operator-publication",official:undefined});for(const bad of [{date:"2026-12-19"},{trainNo:trainNo+"0"},{fromCode:"ZZZ"},{toCode:"ZZZ"}])expect(resolveNationalRailOperator({...trip,...bad},new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator(trip,new Map(),buildBureauReferences([[code,trainNo,"北京局",now-1000]]))).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference"});}});

it("requires exact date, full journey, and verified unique donor for the four additional December 24 aliases",async()=>{const {default:a}=await import("../data/rail-bureau-service-aliases.json");for(const [code,trainNo,expected] of [["V4335","49000V433400","济南局"],["V3387","55000V338600","上海局"],["V4275","47000V427810","济南局"],["V4277","49000V427610","济南局"]] as const){const row=a.rows.find(x=>x.date==="2026-12-24"&&x.code===code&&x.trainNo===trainNo)!;const route=row.route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);const trip={date:row.date,code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};const donor=row.donors[0],refs=buildBureauReferences([[donor.code,trainNo,donor.bureau,donor.observedAt]]);expect(row.notOfficialDuty).toBe(true);expect(resolveNationalRailOperator(trip,new Map(),refs)).toMatchObject({operator:expected,operatorEvidence:"same-service-alias",official:undefined});expect(resolveNationalRailOperator(trip,new Map(),new Map()).operator).toBeUndefined();for(const change of [{date:"2026-12-25"},{trainNo:trainNo+"0"},{bureauRoute:route.slice(1)},{bureauRoute:route.map((s,i)=>i===0?[s[0],s[1],s[2]+60,s[3]] as const:s)}])expect(resolveNationalRailOperator({...trip,...change},new Map(),refs).operator).toBeUndefined();}});

it("allows nine further exact December 24 aliases only with the verified same-day donor and complete timed journey",async()=>{const {default:a}=await import("../data/rail-bureau-service-aliases.json");for(const [code,trainNo,expected] of [["V3473","56000V347200","上海局"],["V5925","56000V592400","上海局"],["V1807","56000V180600","兰州局"],["V4759","57000V476201","南昌局"],["V4755","57000V475800","南昌局"],["V941","5a0000V94400","上海局"],["V413","5e0000V41600","成都局"],["V845","5e0000V84800","成都局"],["V1581","5e000V158400","南宁局"]] as const){const row=a.rows.find(x=>x.date==="2026-12-24"&&x.code===code&&x.trainNo===trainNo)!;const route=row.route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);const trip={date:row.date,code,trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};const donor=row.donors[0],refs=buildBureauReferences([[donor.code,trainNo,donor.bureau,donor.observedAt]]);expect(row.notOfficialDuty).toBe(true);expect(resolveNationalRailOperator(trip,new Map(),refs)).toMatchObject({operator:expected,operatorEvidence:"same-service-alias",official:undefined});expect(resolveNationalRailOperator(trip,new Map(),new Map()).operator).toBeUndefined();for(const change of [{date:"2026-12-25"},{trainNo:trainNo+"0"},{bureauRoute:route.slice(1)},{bureauRoute:route.map((s,i)=>i===0?[s[0],s[1],s[2]+60,s[3]] as const:s)}])expect(resolveNationalRailOperator({...trip,...change},new Map(),refs).operator).toBeUndefined();}});

it("accepts N142 as a documented railway operator reference only for the exact officially linked new service on December 24",async()=>{const {default:p}=await import("../data/rail-operator-publications.json");const row=p.rows.find(r=>r.code==="N142"&&r.trainNo==="5f0000N14200")!,route=(row as unknown as {route:(string|number)[][]}).route.map((s):import("../lib/rail-bureau").BureauRouteStop=>[String(s[0]),String(s[1]),Number(s[2]),Number(s[3])]);expect(row.dates).toEqual(["2026-12-24"]);expect(route).toHaveLength(16);const trip={date:"2026-12-24",code:row.code,trainNo:row.trainNo,from:row.from,to:row.to,fromCode:row.fromCode,toCode:row.toCode,bureauRoute:route};expect(resolveNationalRailOperator(trip,new Map(),new Map())).toMatchObject({operator:"郑州局",operatorEvidence:"railway-operator-publication",official:undefined});for(const change of [{date:"2026-12-25"},{date:"2026-12-28"},{code:"N143"},{trainNo:row.trainNo+"0"},{bureauRoute:route.slice(1)},{bureauRoute:route.map((s,i)=>i===0?[s[0],s[1],s[2]+60,s[3]] as const:s)}])expect(resolveNationalRailOperator({...trip,...change},new Map(),new Map()).operator).toBeUndefined();expect(resolveNationalRailOperator(trip,new Map(),buildBureauReferences([[row.code,row.trainNo,"北京局",now-1000]]))).toMatchObject({operator:"北京局",operatorEvidence:"cached-reference"});});
