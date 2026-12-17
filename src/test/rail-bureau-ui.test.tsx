import {cleanup,fireEvent,render,screen,within} from "@testing-library/react";
import {afterEach,expect,it,vi} from "vitest";
import NationalRail from "../components/NationalRail";
import {beijingDay} from "../lib/rail-national";
import type {NationalTrain} from "../lib/rail-national";
vi.mock("../components/NationalRailMap",()=>({NationalRailMap:({trains}:{trains:NationalTrain[]})=><output data-testid="map-trains">{trains.map(t=>t.code).join(" ")}</output>}));
afterEach(()=>{cleanup();vi.unstubAllGlobals();});
it("filters the plotted trains and list together, including a separate unknown option",async()=>{
 const now=Date.now(), date=beijingDay(now), sec=Math.floor((now-Date.parse(date+"T00:00:00+08:00"))/1000);
 const make=(code:string,id:string)=>[code,1,[[0,sec-60,sec-60],[1,sec+3600,sec+3600]],[],id];
 vi.stubGlobal("fetch",vi.fn(async(path:string)=>Response.json(path==="/api/rail-bureaus"?{source:"12306",snapshot:{date,eligible:3,confirmed:2,references:[["G1","24000000G10A","上海局"],["G3","24000000G30A","北京局"]]},rows:[
   {date,code:"G3",trainNo:"24000000G30A",bureau:"北京局"},
 ]}:{schema:1,feedDate:date,feedUrl:"https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261211-010000",
 days:[[date,3,3]],stations:[["AAA","始发",110,30],["BBB","终到",112,31]],paths:[],
 trains:[make("G1","24000000G10A"),make("G3","24000000G30A"),make("K5","24000000K50A")]})));
 render(<NationalRail onPosition={()=>{}}/>);
 await screen.findByRole("option",{name:"上海局（1）"});
 expect(screen.queryByRole("button",{name:/自动核对/})).not.toBeInTheDocument();
 expect(screen.getByText(/每周更新/)).toBeInTheDocument();
 const selector=screen.getByLabelText("担当铁路局");
 fireEvent.change(selector,{target:{value:"上海局"}});
 expect(screen.getByTestId("map-trains")).toHaveTextContent(/^G1$/);
 const side=within(screen.getByRole("complementary",{name:"车次列表"}));
 expect(side.getByText("G1")).toBeInTheDocument();
 expect(side.queryByText("G3")).not.toBeInTheDocument();
 fireEvent.change(selector,{target:{value:"unknown"}});
 expect(screen.getByTestId("map-trains")).toHaveTextContent(/^K5$/);
});
