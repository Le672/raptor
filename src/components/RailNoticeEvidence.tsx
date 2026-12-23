import { useEffect, useState } from "react";
import { loadRailNotices, type NoticeIdentity, type ResolvedNotice } from "../lib/rail-notice-evidence";
import "./rail-notice-evidence.css";

export function RailNoticeEvidence({identity}:{identity:NoticeIdentity|null}){
 const id=identity?JSON.stringify(identity):"";
 const [result,setResult]=useState<{id:string;notices:ResolvedNotice[]}|null>(null);
 useEffect(()=>{let active=true;if(identity)void loadRailNotices(identity).then(notices=>{if(active)setResult({id,notices});});return()=>{active=false;};},[id]);
 const items=result?.id===id?result.notices:[];
 if(!identity||!items.length)return null;
 return <details key={id} className="rail-notice-evidence rail-small">
  <summary>官方加开公告（{items.length}）</summary>
  <p>以下为12306公布的加开安排，发布方不等同实际担当局。</p>
  {items.map(({source,range,noticeDeparture,noticeArrival,noticeOvernight})=><div key={source.url} className="rail-notice-evidence-entry">
   <strong>{source.publisher}</strong><span>{source.published} 发布 · 本次始发 {identity.date}（公告所列 {range}）</span>
   <span>{identity.from} → {identity.to}{noticeDeparture&&noticeArrival?` · ${noticeDeparture}－${noticeOvernight?"次日 ":""}${noticeArrival}`:""}</span>
   <a href={source.url} target="_blank" rel="noopener noreferrer">查看12306原公告</a>
  </div>)}
 </details>;
}
