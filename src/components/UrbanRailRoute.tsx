import { BusFront, TramFront } from "lucide-react";
import { URBAN_MODES } from "../lib/urban-rail-types";
import type { UrbanRoute } from "../lib/urban-rail-types";
import { money } from "../lib/rail-tickets";
export function UrbanRailRoute({ route, title = "城市轨道接驳（备选）" }: { route: UrbanRoute; title?: string }) {
  return <section className="rail-urban-route" aria-label={title}>
    <header><b>{route.rides.some(ride => ride.mode === "bus") ? <BusFront size={16}/> : <TramFront size={16}/>}{title}</b><span>预估 {route.minutes} 分钟 · {Math.max(0, route.rides.length - 1)} 次换线</span></header>
    <ol>{route.rides.map((ride, index) => <li key={`${ride.lineId}/${index}`}>
      <div className="rail-urban-line"><i style={{ backgroundColor: ride.colour || "var(--rt-ink)" }}/><strong title={ride.line}>{ride.line.split(/[:：]/)[0]}</strong><small>{URBAN_MODES[ride.mode]}</small></div>
      <p><b>{ride.from}</b><span> → </span><b>{ride.to}</b>{ride.endpointsOnly ? " · 直达（中途站未列）" : ` · ${ride.stops.length - 1} 站`} · 乘车预估 {ride.minutes} 分钟</p>
      <details><summary>{ride.endpointsOnly ? "上下车点与公开运营资料" : `途经 ${Math.max(0, ride.stops.length - 1)} 站与运营资料`}</summary><p>{ride.stops.join(" → ")}</p><p>{ride.operator || "运营方资料暂缺"} · {ride.hours ? `来源标注时段：${ride.hours}（未核实所选日期）` : "首末班时间暂未核实"}</p></details>
    </li>)}</ol>
    <footer><span>步行 {route.walkingMinutes} 分钟 · 候车 {route.waitingMinutes} 分钟 · 换线 {route.transferMinutes} 分钟</span>{route.fare != null && <strong>交通票款 {money(route.fare)}</strong>}<details><summary>计价与运行依据</summary><p>各段金额及来源统一列于本方案的全程费用明细。首末班、班次与实时余票仍需运营方确认。</p><p>{route.note}</p>{route.sourceUrl && <p><a href={route.sourceUrl} target="_blank" rel="noopener noreferrer">查看线路发布资料</a></p>}</details></footer>
  </section>;
}
