import { useState } from "react";
import { money } from "../lib/rail-tickets";
import { tripCharges, validFareAmount } from "../lib/rail-trip-prices";
import type { TripFareQuote } from "../lib/rail-trip-prices";
import type { Trip } from "../lib/rail-transfer";

function FareEntry({ label, onSave }: { label: string; onSave: (quote: TripFareQuote) => void }) {
  const [amount, setAmount] = useState(""), [reference, setReference] = useState("");
  const numeric = Number(amount);
  const valid = amount.trim() !== "" && validFareAmount(numeric) && reference.trim().length > 0;
  return <details className="rail-fare-entry"><summary>补录已核实票价</summary><div>
    <label>票据金额（元）<input aria-label={`${label} 票据金额`} type="number" min="0" max="1000000" step="0.01" value={amount} onChange={event => setAmount(event.target.value)}/></label>
    <label>金额依据<input aria-label={`${label} 金额依据`} value={reference} onChange={event => setReference(event.target.value)} placeholder="例如运营方票价查询结果或票据" maxLength={160}/></label>
    <button type="button" disabled={!valid} onClick={() => onSave({ amount: numeric, source: reference.trim(), kind: "entered" })}>采用该金额</button>
  </div><p>按当前行程和席别记录，标注为手动核实；各段采用相同币种后合计。</p></details>;
}
export function TripPriceBreakdown({ trip, seat, onQuote }: { trip: Trip; seat: string; onQuote: (id: string, quote: TripFareQuote | null) => void }) {
  const charges = tripCharges(trip, seat);
  const missing = charges.filter(charge => charge.amount == null).length;
  return <details className="rail-price-breakdown" aria-label="全程费用明细" open={missing > 0}>
    <summary><strong>全程费用明细</strong><span>人民币 · {missing ? `${missing} 段待补全` : "各段金额已齐全"}</span></summary>
    <ul>{charges.map(charge => <li key={charge.id}>
      <div className="rail-price-item"><span>{charge.label}<small>{charge.quote?.kind === "entered" ? "手动核实 · " : ""}{charge.source}</small></span><strong>{money(charge.amount)}</strong></div>
      {charge.quote?.url && <a href={charge.quote.url} target="_blank" rel="noreferrer">查看票价来源</a>}
      {charge.amount == null && <FareEntry label={charge.label} onSave={quote => onQuote(charge.id, quote)}/>}
      {charge.quote?.kind === "entered" && <button className="rail-fare-reset" type="button" onClick={() => onQuote(charge.id, null)}>撤销补录</button>}
    </li>)}</ul>
  </details>;
}
