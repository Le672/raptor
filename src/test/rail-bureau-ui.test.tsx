import {cleanup,fireEvent,render,screen,within} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import NationalRail from "../components/NationalRail";
import {beijingDay} from "../lib/rail-national";
import {OFFICIAL_BUREAU_ENDPOINT} from "../lib/rail-bureau";
import type {NationalTrain} from "../lib/rail-national";
vi.mock("../components/NationalRailMap",()=>({NationalRailMap:({trains}:{trains:NationalTrain[]})=><output data-testid="map-trains">{trains.map(t=>t.code).join(" ")}</output>}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
const proof=(date:string,code:string,trainNo:string,bureau:string,now:number)=>({date,queryDate:date,code,trainNo,bureau,rawBureau:bureau,source:"12306",endpoint:OFFICIAL_BUREAU_ENDPOINT,observedAt:now-1000});
it("filters the plotted trains and list together, including a separate unknown option",async()=>{
 const now=Date.now(), date=beijingDay(now), sec=Math.floor((now-Date.parse(date+"T00:00:00+08:00"))/1000);
 const make=(code:string,id:string)=>[code,1,[[0,sec-60,sec-60],[1,sec+3600,sec+3600]],[],id];
 vi.stubGlobal("fetch",vi.fn(async(path:string)=>Response.json(path==="/api/rail-bureaus"?{source:"12306",snapshot:{date,eligible:3,confirmed:2,references:[["G1","24000000G10A","上海局"],["G3","24000000G30A","北京局"]]},rows:[
   proof(date,"G1","24000000G10A","上海局",now),proof(date,"G3","24000000G30A","北京局",now),
 ]}:{schema:1,feedDate:date,feedUrl:"https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261211-010000",
 days:[[date,3,3]],stations:[["AAA","始发",110,30],["BBB","终到",112,31]],paths:[],
 trains:[make("G1","24000000G10A"),make("G3","24000000G30A"),make("K5","24000000K50A")]})));
 render(<NationalRail onPosition={()=>{}}/>);
 await screen.findByRole("button",{name:"上海局（1）"});
 expect(screen.queryByRole("button",{name:/自动核对/})).not.toBeInTheDocument();
 expect(screen.getByText("当前车次已归类 2 / 3 趟")).toBeInTheDocument();
 expect(screen.queryByText(/当日核实|常规缓存|独立运营|图例提前展示新规/)).toBeNull();
 const selector=within(screen.getByRole("group",{name:"担当局／运营方"}));
 fireEvent.click(selector.getByRole("button",{name:/^上海局（/}));
 expect(screen.getByTestId("map-trains")).toHaveTextContent(/^G1$/);
 const side=within(screen.getByRole("complementary",{name:"车次列表"}));
 expect(side.getByText("G1")).toBeInTheDocument();
 expect(side.queryByText("G3")).not.toBeInTheDocument();
 expect(screen.getByText("运营公司：中国铁路上海局集团有限公司")).toBeVisible();
 fireEvent.click(side.getByRole("button",{name:/G1/}));
 expect(side.getByText("运营公司：中国铁路上海局集团有限公司")).toBeVisible();
 fireEvent.click(selector.getByRole("button",{name:/^未确认（/}));
 expect(screen.getByTestId("map-trains")).toHaveTextContent(/^K5$/);
 expect(screen.queryByText(/^运营公司：/)).not.toBeInTheDocument();
});

it("groups documented intercity by operator and shows the 12306 bureau separately", async () => {
 const now=Date.now(), date=beijingDay(now), sec=Math.floor((now-Date.parse(date+"T00:00:00+08:00"))/1000);
 const make=(code:string,id:string)=>[code,1,[[0,sec-60,sec-60],[1,sec+3600,sec+3600]],[],id];
 vi.stubGlobal("fetch",vi.fn(async(path:string)=>Response.json(path==="/api/rail-bureaus"?{source:"12306",rows:[
   proof(date,"C7515","62000C751501","广州局",now),
   proof(date,"G6502","62000G650201","广州局",now),
 ]}:{schema:1,feedDate:date,feedUrl:"https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261211-010000",
 days:[[date,3,3]],stations:[["PYA","番禺",113.3,23],["KBA","惠州北",114.4,23.1]],paths:[],
 trains:[make("C7515","62000C751501"),make("G6502","62000G650201"),make("S4762","62000S476201")]})));
 render(<NationalRail onPosition={()=>{}}/>);
 await screen.findByRole("button",{name:"广州地铁（2）"});
 const selector=within(screen.getByRole("group",{name:"担当局／运营方"}));
 fireEvent.click(selector.getByRole("button",{name:/^广州地铁（/}));
 expect(screen.getByTestId("map-trains")).toHaveTextContent(/C7515 S4762/);
 fireEvent.click(screen.getByRole("button",{name:/C7515/}));
 expect(screen.getByText("12306 始发日确认：广州局")).toBeVisible();
 expect(screen.getByText("运营公司：广东城际铁路运营有限公司",{selector:".rail-national-detail p"})).toBeVisible();
 fireEvent.click(selector.getByRole("button",{name:/^广州局（/}));
 expect(screen.getByText("运营公司：中国铁路广州局集团有限公司")).toBeVisible();
 expect(screen.getByTestId("map-trains")).toHaveTextContent(/^G6502$/);
 fireEvent.click(selector.getByRole("button",{name:/^未确认（/}));
 expect(screen.getByTestId("map-trains")).toBeEmptyDOMElement();
});

it("uses an exact dated 12306 observation over the snapshot, and never promotes external attributions into a bureau", async () => {
 const now=Date.now(), date=beijingDay(now), sec=Math.floor((now-Date.parse(date+"T00:00:00+08:00"))/1000);
 const train=(code:string,id:string,from:number,to:number)=>[code,1,[[from,sec-60,sec-60],[to,sec+3600,sec+3600]],[],id];
 vi.stubGlobal("fetch",vi.fn(async(path:string)=>Response.json(path==="/api/rail-bureaus"?{
   source:"12306", rows:[proof(date,"V1396","5a000V139600","上海局",now)],
   snapshot:{date,eligible:4,confirmed:3,references:[
     ["V1396","5a000V139600","北京局"],["V398","490000V39800","济南局"],["V1066","999999999999","济南局"]
   ]}
 }:{schema:1,feedDate:date,feedUrl:"https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261211-010000",
   days:[[date,4,4]],stations:[["AAA","温州",120,28],["BBB","太原",112,37],["CCC","威海",122,37],["DDD","西安",108,34],["EEE","武昌",114,30]],
   paths:[],trains:[train("V1396","5a000V139600",0,1),train("V398","490000V39800",2,3),train("V1066","49000V106600",2,4),train("V1258","76000V125800",3,0)]
 })));
 render(<NationalRail onPosition={()=>{}}/>);
 await screen.findByRole("button",{name:"上海局（1）"});
 expect(screen.queryByRole("button",{name:/金温铁道|桃威铁路/})).not.toBeInTheDocument();
 expect(screen.getByRole("button",{name:"北京局（0）"})).toBeInTheDocument();
 const selector=within(screen.getByRole("group",{name:"担当局／运营方"}));
 fireEvent.click(selector.getByRole("button",{name:/^上海局（/}));
 expect(screen.getByTestId("map-trains")).toHaveTextContent(/^V1396$/);
 expect(selector.getByRole("button",{name:"济南局（1）"})).toBeVisible();
 fireEvent.click(selector.getByRole("button",{name:"济南局（1）"}));
 expect(screen.getByTestId("map-trains")).toHaveTextContent(/^V398$/);
 fireEvent.click(selector.getByRole("button",{name:/^未确认（/}));
 expect(screen.getByTestId("map-trains")).toHaveTextContent(/V1066 V1258/);
 expect(screen.queryByText(/^运营公司：/)).not.toBeInTheDocument();
});
