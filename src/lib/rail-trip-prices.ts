import { money, trainIdentity, trainPrice } from "./rail-tickets";
import type { Trip } from "./rail-transfer";
import type { TransferLink } from "./rail-station-groups";
import { lookupUrbanFare } from "./urban-fares";
import { chinaDateTime } from "./train-position";

export type FareCurrency = "CNY" | "HKD" | "MOP";
export type TripFareQuote = { amount: number; currency?: FareCurrency; source: string; url?: string; kind: "operator" | "provider" | "entered" };
export type TripFareQuotes = Record<string, TripFareQuote>;
export type TripCharge = { id: string; label: string; amount: number | null; source: string; at?: number; quote?: TripFareQuote; link?: TransferLink; route?: Trip["urbanOnly"] };
export function validFareAmount(amount: number) { return Number.isFinite(amount) && amount >= 0 && amount <= 1000000 && Math.abs(Math.round(amount * 100) - amount * 100) < .00001; }
export function railChargeId(trip: Trip, index: number, seat: string) { return `rail/${trainIdentity(trip.legs[index])}/${seat}`; }
export function tripCharges(trip: Trip, seat: string): TripCharge[] {
  const charges: TripCharge[] = [];
  const append = (charge: TripCharge) => {
    const quote = trip.fareQuotes?.[charge.id];
    charges.push(quote && validFareAmount(quote.amount) && quote.source.trim() ? { ...charge, amount: quote.amount, source: quote.source, quote } : charge);
  };
  const connection = (link: TransferLink | undefined, position: string, at: number) => {
    if (!link) return;
    const walking = link.kind === "same" || link.kind === "walk";
    append({ id: `${position}/${trip.departureAt}/${link.from.code}/${link.to.code}/${link.urban?.id || link.kind}`,
      label: `${walking ? "步行换乘" : link.urban ? "城市轨道／公交" : "市内交通"} · ${link.from.name} → ${link.to.name}`,
      amount: walking ? 0 : link.urban?.fare ?? null, source: walking ? "步行，无交通票款" : link.urban?.fare != null ? "线路票价" : "待查询运营方票价", link, route: link.urban, at });
  };
  if (trip.urbanOnly) {
    append({ id: `urban/${trip.departureAt}/${trip.urbanOnly.id}`, label: "城市公共交通", amount: trip.urbanOnly.fare, source: "线路票价", route: trip.urbanOnly, at: trip.departureAt });
    return charges;
  }
  connection(trip.access, "access", trip.departureAt);
  trip.legs.forEach((leg, index) => {
    if (index) connection(trip.connections[index - 1], `connection/${index - 1}`, trip.legs[index - 1].arrivalAt);
    append({ id: railChargeId(trip, index, seat), label: `${leg.code} · ${leg.from} → ${leg.to} · ${seat}`, amount: trainPrice(leg, seat), source: "12306" });
  });
  connection(trip.egress, "egress", trip.arrivalAt);
  return charges;
}
const officialQuotes = new Map<string, TripFareQuote | null>();
export function officialTripQuotes(trip: Trip, seat: string): TripFareQuotes {
  const quotes: TripFareQuotes = {};
  for (const charge of tripCharges({ ...trip, fareQuotes: {} }, seat)) {
    if (!charge.route || charge.amount != null) continue;
    const date = chinaDateTime(charge.at).slice(0, 10), key = JSON.stringify([date, charge.route.id, charge.route.rides]);
    if (!officialQuotes.has(key)) {
      const result = lookupUrbanFare({ city: "广州", date, route: charge.route }).quote;
      if (officialQuotes.size >= 1000) officialQuotes.clear();
      officialQuotes.set(key, result ? { amount: result.amount, source: `${result.ticket} · ${result.source} · 核验 ${result.checkedAt.slice(0, 10)}`, url: result.url, kind: "operator" } : null);
    }
    const value = officialQuotes.get(key);
    if (value) quotes[charge.id] = value;
  }
  return quotes;
}
export function quotedTripTotal(trip: Trip, seat: string) {
  const charges = tripCharges(trip, seat);
  return !charges.length || charges.some(charge => charge.amount == null || charge.quote?.currency && charge.quote.currency !== "CNY") ? null : charges.reduce((sum, charge) => sum + Math.round(charge.amount! * 100), 0) / 100;
}
export function fareMoney(amount: number | null, currency: FareCurrency = "CNY") { return amount == null ? money(null) : `${currency === "HKD" ? "HK$" : currency === "MOP" ? "MOP$" : "¥"}${amount.toFixed(2).replace(/\.?0+$/, "")}`; }
export function tripTotalLabel(trip: Trip, seat: string) {
  const charges = tripCharges(trip, seat);
  if (!charges.length || charges.some(charge => charge.amount == null)) return money(null);
  const totals = new Map<FareCurrency, number>();
  for (const charge of charges) {
    const currency = charge.quote?.currency || "CNY";
    totals.set(currency, (totals.get(currency) || 0) + Math.round(charge.amount! * 100));
  }
  const nonzero = [...totals.values()].some(cents => cents !== 0);
  return [...totals].filter(([, cents]) => cents || !nonzero || totals.size === 1).map(([currency, cents]) => fareMoney(cents / 100, currency)).join(" + ");
}
