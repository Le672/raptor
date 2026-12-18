import { portalLoginHref } from "@/lib/auth-return";
import { useAuthStore } from "@/hooks/useAuthStore";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowRightLeft, RefreshCw, X, ExternalLink } from "lucide-react";
import { SEAT_OPTIONS } from "../hooks/useRailMonitor";
import { enrichTrainFares, enrichTrainList, mergeTrainDetails } from "../lib/rail-enrichment";
import { chinaDateTime, isJourneyDate } from "../lib/train-position";
import { ticketDateRange } from "../lib/rail-ticket-date";
import { DEFAULT_TRANSFER, searchTransfers, sortTrips, tripFare, tripRailFare, tripSeats, hasUrban, directFare, economicalTrips } from "../lib/rail-transfer";
import type { TransferSettings, TransferResult, TransferProgress } from "../lib/rail-transfer";
import { DEFAULT_TRAIN_FILTERS, durationLabel, money, trainIdentity } from "../lib/rail-tickets";
import type { Station, Train, TrainFilters } from "../lib/rail-tickets";
import { RailResultControls, TrainFare } from "./RailResultControls";
import { tripComfort } from "../lib/rail-comfort";
import { TrainIllustration } from "./TrainIllustration";
import { UrbanRailRoute } from "./UrbanRailRoute";
import { CityTransferRoute } from "./CityTransferRoute";
import { TripPriceBreakdown } from "./TripPriceBreakdown";
import type { TripFareQuote, TripFareQuotes } from "../lib/rail-trip-prices";
import { officialTripQuotes, tripCharges, tripTotalLabel } from "../lib/rail-trip-prices";
import { urbanFareKey } from "../lib/urban-fare-client";
import type { FareTask } from "../lib/urban-fare-client";
import { useUrbanFareQuotes } from "../hooks/useUrbanFareQuotes";
import type { UrbanRoute } from "../lib/urban-rail-types";
import type { TransferLink } from "../lib/rail-station-groups";
import { RailStationOptions } from "./RailStationOptions";
import { equipmentLabel, equipmentTitle } from "../lib/rail-equipment";
import { RailQueryNotice } from "./RailQueryNotice";
import "./rail-transfer.css";
const STORAGE = "yukino-rail-transfer-v1";
const planLabel = (number: number) => `方案 ${String(number).padStart(2, "0")}`;
function initialSettings(): { settings: TransferSettings; notice: string | null } {
  const today = ticketDateRange().min, defaults = { ...DEFAULT_TRANSFER, date: today };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE) || "null");
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return { settings: defaults, notice: null };
    const validDate = typeof saved.date === "string" && isJourneyDate(saved.date), expired = validDate && saved.date < today;
    return { settings: { ...defaults, ...saved, date: validDate && !expired ? saved.date : today },
      notice: expired ? `上次保存的乘车日期 ${saved.date} 已过期，已更新为今天 ${today}，请核对出行日期。` : null };
  } catch { return { settings: defaults, notice: null }; }
}
export function RailTransfer({ stations, onPosition, onTickets, sharedHero = false }: { stations: Station[]; onPosition: (train: string, date: string) => void; onTickets?: () => void; sharedHero?: boolean }) {
  const urbanHelpId = useId();
  const canSeeDetails = useAuthStore(state => !!state.user && !state.isLoading);
  const loginHref = portalLoginHref(window.location.hostname.endsWith(".yukino.bond") || window.location.hostname === "yukino.bond"
    ? window.location.href : "https://cr.yukino.bond/transfer", { interactive: true });
  const [initial] = useState(initialSettings);
  const [settings, setSettings] = useState(initial.settings), [dateNotice, setDateNotice] = useState(initial.notice);
  const [result, setResult] = useState<TransferResult | null>(null);
  const [dateRange, setDateRange] = useState(ticketDateRange);
  const [filters, setFilters] = useState<TrainFilters>({ ...DEFAULT_TRAIN_FILTERS, sort: "price" });
  const [seat, setSeat] = useState("任意席别"), [everyModel, setEveryModel] = useState(false), [page, setPage] = useState(1);
  const [checking, setChecking] = useState(false), [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<TransferProgress | null>(null), [details, setDetails] = useState<{ done: number; total: number } | null>(null);
  const [fareQuotes, setFareQuotes] = useState<Record<string, TripFareQuotes>>({});
  const [fareGeneration, setFareGeneration] = useState(0), [fareStopped, setFareStopped] = useState(false);
  const [resolvedRoutes, setResolvedRoutes] = useState<Record<string, UrbanRoute>>({});
  const [hideAboveDirect, setHideAboveDirect] = useState(true);
  const [showAlternatives, setShowAlternatives] = useState(false), [journeyKind, setJourneyKind] = useState("all");
  const [missedConnections, setMissedConnections] = useState<Set<string>>(() => new Set());
  const controller = useRef<AbortController | null>(null), generation = useRef(0);
  useEffect(() => { try { localStorage.setItem(STORAGE, JSON.stringify(settings)); } catch { /* Querying remains available without browser storage. */ } }, [settings]);
  useEffect(() => {
    const refresh = () => setDateRange(ticketDateRange());
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener("visibilitychange", refresh);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, []);
  useEffect(() => () => { controller.current?.abort(); generation.current++; }, []);
  const previousAccess = useRef(canSeeDetails);
  useEffect(() => {
    if (previousAccess.current && !canSeeDetails) {
      controller.current?.abort(); generation.current++;
      setChecking(false); setProgress(null); setDetails(null); setResolvedRoutes({}); setFareQuotes({});
      setFareGeneration(value => value + 1);
    }
    previousAccess.current = canSeeDetails;
  }, [canSeeDetails]);
  const update = (patch: Partial<TransferSettings>) => {
    controller.current?.abort(); generation.current++;
    if (patch.date !== undefined) setDateNotice(null);
    setSettings(current => ({ ...current, ...patch })); setResult(null); setChecking(false); setProgress(null); setDetails(null); setError(null); setPage(1); setShowAlternatives(false); setJourneyKind("all");
    setMissedConnections(new Set());
    setFareQuotes({});
    setFareGeneration(value => value + 1); setFareStopped(false);
    setResolvedRoutes({});
  };
  const run = async (requested = settings) => {
    const query: TransferSettings = canSeeDetails ? requested : { ...requested, maxChanges: 1, via2: "", via2Departure: "", allowUrban: false };
    controller.current?.abort(); const current = ++generation.current, abort = new AbortController(); controller.current = abort;
    setChecking(true); setError(null); setResult(null); setDetails(null); setPage(1); setShowAlternatives(false); setJourneyKind("all");
    setMissedConnections(new Set());
    setFareQuotes({});
    setFareGeneration(value => value + 1); setFareStopped(false);
    setResolvedRoutes({});
    // Enrich confirmed legs while slower route searches continue, and retain those
    // details when a later partial snapshot arrives. Limit each batch to three.
    const completed = new Map<string, Train>(), queued = new Set<string>(), queue: Train[] = [];
    let working = false, done = 0, pricing = false;
    const priceQueue: Train[] = [], priced = new Set<string>();
    const merge = (value: TransferResult): TransferResult => {
      const legs = (trip: TransferResult["trips"][number]) => ({ ...trip, legs: trip.legs.map(leg => {
        const detail = completed.get(trainIdentity(leg));
        if (!detail) return leg;
        const prices = new Map(detail.seats.map(seat => [seat.label, seat]));
        return { ...mergeTrainDetails(leg, detail), seats: leg.seats.map(seat => Number.isFinite(seat.price) && seat.price! > 0 ? seat :
          { ...seat, price: prices.get(seat.label)?.price, priceMax: prices.get(seat.label)?.priceMax }) };
      }) });
      return { ...value, trips: value.trips.map(legs), alternatives: value.alternatives?.map(legs), directTrains: value.directTrains?.map(leg => {
        const detail = completed.get(trainIdentity(leg));
        return detail ? mergeTrainDetails(leg, detail) : leg;
      }) };
    };
    const price = async () => {
      pricing = true;
      try {
        while (priceQueue.length && current === generation.current && !abort.signal.aborted) {
          const updates = await Promise.all(priceQueue.splice(0, 3).map(train => enrichTrainFares(train, query.date, abort.signal)));
          if (current !== generation.current || abort.signal.aborted) return;
          for (const train of updates) {
            const key = trainIdentity(train), previous = completed.get(key);
            completed.set(key, previous ? { ...previous, seats: train.seats, fareStatus: train.fareStatus } : train);
          }
          setResult(previous => previous ? merge(previous) : previous);
        }
      } catch { if (!abort.signal.aborted && current === generation.current) setError("部分票价暂时无法补全，请重新查询核实。"); }
      finally { pricing = false; }
    };
    const enrich = async () => {
      working = true;
      try {
        while (queue.length && current === generation.current && !abort.signal.aborted) {
          const batch = queue.splice(0, 3);
          await enrichTrainList(batch, query.date, updates => {
            if (current !== generation.current || abort.signal.aborted) return;
            for (const train of updates) completed.set(trainIdentity(train), train);
            done += updates.length;
            setResult(previous => previous ? merge(previous) : previous);
            setDetails({ done, total: queued.size });
          }, abort.signal);
        }
      } catch { if (current === generation.current) setDetails(null); }
      finally { working = false; }
    };
    const publish = (value: TransferResult) => {
      if (current !== generation.current || abort.signal.aborted) return;
      setResult(merge(value));
      if (!canSeeDetails) return;
      for (const leg of [...value.directTrains || [], ...value.trips.flatMap(trip => trip.legs), ...value.alternatives?.flatMap(trip => trip.legs) || []]) {
        const key = trainIdentity(leg);
        if (!priced.has(key)) { priced.add(key); priceQueue.push(leg); }
      }
      if (!pricing && priceQueue.length) void price();
      for (const leg of [...value.trips, ...value.alternatives || []].flatMap(trip => trip.legs)) {
        const key = trainIdentity(leg);
        if (!queued.has(key)) { queued.add(key); queue.push(leg); }
      }
      if (queued.size) setDetails({ done, total: queued.size });
      if (!working && queue.length) void enrich();
    };
    try {
      const next = await searchTransfers(query, stations, abort.signal, value => { if (current === generation.current) setProgress(value); }, publish);
      if (current !== generation.current) return;
      publish(next); setChecking(false); setProgress(null);
    } catch (cause) { if (current === generation.current && !abort.signal.aborted) setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { if (current === generation.current) { setChecking(false); setProgress(null); } }
  };
  const currentFilters = useMemo(() => ({ ...filters, seat }), [filters, seat]);
  const baseTrips = useMemo(() => (showAlternatives ? result?.alternatives || [] : result?.trips || []).map(trip => {
    const resolve = (link: TransferLink | undefined) => link && resolvedRoutes[`${link.from.code}/${link.to.code}`] ? { ...link, urban: resolvedRoutes[`${link.from.code}/${link.to.code}`] } : link;
    const resolved = { ...trip, access: resolve(trip.access), egress: resolve(trip.egress), connections: trip.connections.map(link => resolve(link)!) };
    return { ...resolved, fareQuotes: { ...officialTripQuotes(resolved, seat), ...fareQuotes[trip.id] } };
  }), [result, showAlternatives, fareQuotes, resolvedRoutes, seat]);
  const fareTasks = useMemo(() => {
    const tasks = new Map<string, FareTask>();
    for (const trip of baseTrips) for (const charge of tripCharges(trip, seat)) {
      if (!charge.route || charge.amount != null) continue;
      const date = chinaDateTime(charge.at).slice(0, 10), city = charge.link?.from.city, key = urbanFareKey(charge.route, date, city);
      tasks.set(key, { key, date, city, route: charge.route });
    }
    return canSeeDetails ? [...tasks.values()] : [];
  }, [baseTrips, seat, canSeeDetails]);
  const automaticFares = useUrbanFareQuotes(fareTasks, fareGeneration, fareStopped || !canSeeDetails);
  const pricedTrips = useMemo(() => baseTrips.map(trip => {
    const quotes = { ...trip.fareQuotes }, fareNotes: Record<string, string> = {};
    for (const charge of tripCharges(trip, seat)) {
      if (!charge.route || charge.amount != null) continue;
      const date = chinaDateTime(charge.at).slice(0, 10), key = urbanFareKey(charge.route, date, charge.link?.from.city), lookup = automaticFares[key];
      if (lookup?.quote) quotes[charge.id] = lookup.quote;
      else fareNotes[charge.id] = lookup?.reason || "正在查询官方公开票价";
    }
    return { ...trip, fareQuotes: quotes, fareNotes };
  }), [baseTrips, automaticFares, seat]);
  const resolveRoute = (link: TransferLink, route: UrbanRoute) => setResolvedRoutes(previous => previous[`${link.from.code}/${link.to.code}`] ? previous : { ...previous, [`${link.from.code}/${link.to.code}`]: route });
  const quote = (tripId: string, id: string, value: TripFareQuote | null) => setFareQuotes(previous => {
    const next = { ...previous[tripId] };
    if (value) next[id] = value; else delete next[id];
    return { ...previous, [tripId]: next };
  });
  const directPrice = directFare(result?.directTrains || [], seat);
  const viableTrips = useMemo(() => pricedTrips.filter(trip => !missedConnections.has(trip.id)), [pricedTrips, missedConnections]);
  const selectedTrips = useMemo(() => hideAboveDirect ? economicalTrips(viableTrips, result?.directTrains || [], seat) : viableTrips, [hideAboveDirect, viableTrips, result?.directTrains, seat]);
  const hiddenByFare = viableTrips.length - selectedTrips.length;
  const eligible = useMemo(() => sortTrips(selectedTrips, currentFilters, everyModel, false), [selectedTrips, currentFilters, everyModel]);
  const urbanCount = eligible.filter(hasUrban).length;
  const comparison = useMemo(() => {
    const fastest = (urban: boolean) => eligible.filter(trip => hasUrban(trip) === urban).reduce<typeof eligible[number] | undefined>((best, trip) => !best || trip.duration < best.duration || trip.duration === best.duration && trip.arrivalAt < best.arrivalAt ? trip : best, undefined);
    return { urban: fastest(true), railway: fastest(false) };
  }, [eligible]);
  const sorted = useMemo(() => eligible.filter(trip => journeyKind === "all" || (journeyKind === "urban" ? hasUrban(trip) : !hasUrban(trip))), [eligible, journeyKind]);
  const pages = Math.max(1, Math.ceil(sorted.length / 20)), currentPage = Math.min(page, pages), shown = sorted.slice((currentPage - 1) * 20, currentPage * 20);
  const trains = useMemo(() => [...result?.trips || [], ...result?.alternatives || []].flatMap(t => t.legs), [result]);
  const trainPreviews = useMemo(() => canSeeDetails ? [] : (result?.trips || []).filter(trip => trip.legs.length === 2), [canSeeDetails, result]);
  const previewPages = Math.max(1, Math.ceil(trainPreviews.length / 20)), previewPage = Math.min(page, previewPages);
  const filter = (value: TrainFilters) => { setFilters(value); setPage(1); };

  return <div className="rail-transfer">
    <section className="rail-card rail-transfer-panel" aria-label="中转行程查询">
      <header className={sharedHero ? "rail-card-heading" : "rail-transfer-intro rail-card-heading"}>
        <div><span className="rail-overline">{sharedHero ? "01 / SEARCH" : "RAIL WATCH / 12306"}</span>
          <div className="rail-query-heading"><h2>{sharedHero ? "查询条件" : "中转行程"}</h2><RailQueryNotice feature="transfer" onSwitch={onTickets}/></div>
          {!sharedHero && <p className="rail-transfer-summary">查询全国铁路中转，比较车次、时间和接驳方式。</p>}
        </div>
        <span className="rail-small">数据来自 12306</span>
      </header>
      {!canSeeDetails && <p className="rail-transfer-purpose"><span>游客可看两程铁路车次。<a href={loginHref}>登录查看中转详情</a>。</span></p>}
      <form className="rail-transfer-form" onSubmit={event => { event.preventDefault(); void run(); }}>
        <div className="rail-transfer-fields rail-transfer-primary-fields">
          <label>出发站<input list="rail-transfer-origins" required placeholder="请输入国铁车站" value={settings.from} onChange={e => update({ from: e.target.value })}/></label>
          <label>到达站<input list="rail-transfer-destinations" required placeholder="请输入国铁车站" value={settings.to} onChange={e => update({ to: e.target.value })}/></label>
          <label>首程乘车日期<span className="rail-transfer-native-picker"><input type="date" required min={dateRange.min} max={dateRange.max} value={settings.date} onChange={e => update({ date: e.target.value })}/></span></label>
          <label>最早出发<span className="rail-transfer-native-picker"><input type="time" required value={settings.earliest} onChange={e => update({ earliest: e.target.value })}/></span></label>
        </div>
        <details className="rail-transfer-advanced" onInvalidCapture={event => { event.currentTarget.open = true; }}>
          <summary>换乘条件</summary>
          <div className="rail-transfer-fields">
            <label>最多中转<select disabled={!canSeeDetails} value={canSeeDetails ? settings.maxChanges : 1} onChange={e => update({ maxChanges: Number(e.target.value) as 1 | 2, via2: e.target.value === "1" ? "" : settings.via2, via2Departure: e.target.value === "1" ? "" : settings.via2Departure })}><option value={1}>1 次 · 最多 2 程</option><option value={2}>2 次 · 最多 3 程</option></select></label>
            <label>搜索范围<select value={settings.hubLimit ?? 64} onChange={e => update({ hubLimit: Number(e.target.value) })}><option value={64}>标准 · 64 个候选站</option><option value={128}>扩展 · 128 个候选站</option><option value={256}>深度 · 256 个候选站</option><option value={512}>广域 · 512 个候选站（耗时较长）</option></select></label>
            <label>换乘 1 到达站（可选）<input list="rail-transfer-via1" placeholder="上一程到达的 B 站，留空自动搜索" value={settings.via} onChange={e => update({ via: e.target.value })}/></label>
            <label>换乘 1 继续乘车站（可选）<input list="rail-transfer-via1-departure" placeholder="A–B，C–D：中转站填 B，此处填 C" value={settings.viaDeparture || ""} onChange={e => update({ viaDeparture: e.target.value })}/></label>
            {canSeeDetails && settings.maxChanges === 2 && <label>换乘 2 到达站（可选）<input list="rail-transfer-via2" placeholder="第二次换乘前铁路到达站" value={settings.via2} onChange={e => update({ via2: e.target.value })}/></label>}
            {canSeeDetails && settings.maxChanges === 2 && <label>换乘 2 继续乘车站（可选）<input list="rail-transfer-via2-departure" placeholder="留空自动选择同站、相邻站或同城车站" value={settings.via2Departure || ""} onChange={e => update({ via2Departure: e.target.value })}/></label>}
            <label>同站最短预留（分钟）<input type="number" min={10} max={180} required value={settings.minimum} onChange={e => update({ minimum: Number(e.target.value) })}/></label>
            <label>单次最长等待（分钟）<input type="number" min={settings.minimum} max={1440} required value={settings.maximumWait} onChange={e => update({ maximumWait: Number(e.target.value) })}/></label>
            <label>站外预留（分钟）<input type="number" min={45} max={360} required value={settings.cityMinutes} onChange={e => update({ cityMinutes: Number(e.target.value) })}/></label>
          </div>
        </details>
        <fieldset className="rail-transfer-options">
          <legend className="sr-only">接驳选项</legend>
          <label><input type="checkbox" checked={settings.stationGroupEndpoints} onChange={e => update({ stationGroupEndpoints: e.target.checked })}/>起终点也纳入相邻站群</label>
          <label><input type="checkbox" checked={settings.allowCity} onChange={e => update({ allowCity: e.target.checked })}/>允许全国同城异站换乘（需站外交通）</label>
          <label><input type="checkbox" disabled={!canSeeDetails} checked={canSeeDetails && !!settings.allowUrban} aria-describedby={urbanHelpId} onChange={e => update({ allowUrban: e.target.checked })}/>城市轨道交通（可选，默认关闭）</label>
          <span className="rail-urban-option-help" id={urbanHelpId}>仅在查询时自动规划接驳</span>
        </fieldset>
        <p className="rail-transfer-help rail-transfer-date-help" role={dateNotice ? "status" : undefined}>{dateNotice || `余票查询范围：${dateRange.min} 至 ${dateRange.max}（含当天 15 天）；已过期的保存日期会自动更新为今天。`}</p>
        <datalist id="rail-transfer-origins"><RailStationOptions stations={stations} value={settings.from}/></datalist>
        <datalist id="rail-transfer-destinations"><RailStationOptions stations={stations} value={settings.to}/></datalist>
        <datalist id="rail-transfer-via1"><RailStationOptions stations={stations} value={settings.via}/></datalist>
        <datalist id="rail-transfer-via2"><RailStationOptions stations={stations} value={settings.via2}/></datalist>
        <datalist id="rail-transfer-via1-departure"><RailStationOptions stations={stations} value={settings.viaDeparture || ""}/></datalist>
        <datalist id="rail-transfer-via2-departure"><RailStationOptions stations={stations} value={settings.via2Departure || ""}/></datalist>
        <div className="rail-transfer-actions"><button className="rail-transfer-primary" disabled={checking || !stations.length} type="submit"><ArrowRightLeft size={16}/>{checking ? "正在规划" : result ? "重新查询 / 刷新余票" : "查询中转"}</button>{checking && <button type="button" onClick={() => { controller.current?.abort(); generation.current++; setChecking(false); setProgress(null); setDetails(null); setFareStopped(true); }}><X size={15}/>取消查询</button>}{(!stations.length || progress) && <span>{!stations.length ? "正在加载官方车站表…" : `${progress!.queryCount} 个区间 · ${progress!.text}`}</span>}</div>
      </form>
    </section>
    {error && <div className="rail-error" role="alert">{error}</div>}
    {result && !canSeeDetails && <div className="rail-transfer-results" aria-label="铁路车次预览">
      <div className="rail-transfer-results-heading"><h3>{result.from} → {result.to}</h3><span>{result.date} · 铁路车次预览</span></div>
      {trainPreviews.slice((previewPage - 1) * 20, previewPage * 20).map((trip, index) => {
        const label = planLabel((previewPage - 1) * 20 + index + 1);
        return <article className="rail-trip rail-trip--preview" aria-label={label} key={trip.id}>
        <header className="rail-trip-preview-header"><span className="rail-plan-index">{label}</span></header>
        <div className="rail-trip-preview-body">{trip.legs.map((leg, index) => <div className="rail-trip-leg" key={trainIdentity(leg)}>
          <div className="rail-trip-leg-title"><span>第 {index + 1} 程 · {leg.date}</span><div><strong>{leg.code}</strong></div></div>
          <div className="rail-trip-leg-times"><div><strong>{leg.departure}</strong><span>{leg.from}</span></div><span aria-hidden="true">→</span><div><strong>{leg.arrival}</strong><span>{leg.to}</span></div></div>
        </div>)}</div>
      </article>; })}
      {!trainPreviews.length && <p className="rail-transfer-empty">{result.serviceUnavailable ? "12306 暂时无法完成查询，请稍后重试。" : "当前范围内暂无两程铁路方案。"}</p>}
      {previewPages > 1 && <nav className="rail-trip-pagination" aria-label="铁路车次预览分页"><button disabled={previewPage === 1} onClick={() => setPage(previewPage - 1)}>上一页</button><span>{previewPage} / {previewPages} · 每页 20 个</span><button disabled={previewPage === previewPages} onClick={() => setPage(previewPage + 1)}>下一页</button></nav>}
    </div>}
    {result && canSeeDetails && <div className="rail-transfer-results">
      <div className="rail-transfer-results-heading"><h3>{result.from} → {result.to}</h3><span>{result.date} · 找到 {baseTrips.length} 个候选方案</span></div>
      {!!result.alternatives?.length && <div className="rail-transfer-alternatives"><div className="rail-transfer-actions" role="group" aria-label="中转条件方案"><button type="button" aria-pressed={!showAlternatives} onClick={() => { setShowAlternatives(false); setJourneyKind("all"); setPage(1); }}>指定中转站方案（{result.trips.length}）</button><button type="button" aria-pressed={showAlternatives} onClick={() => { setShowAlternatives(true); setJourneyKind("all"); setPage(1); }}>减少中转备选（{result.alternatives.length}）</button></div><p className="rail-transfer-help">{showAlternatives ? `以下备选经过 ${settings.via} 或相邻站群，不限定第二中转站 ${result.omittedVia}，可直接衔接城际等后续铁路。` : `另找到 ${result.alternatives.length} 个经过第一中转站或相邻站群、无需经过 ${result.omittedVia} 的备选，可切换查看。`}</p></div>}
      {result.incomplete && <p className="rail-transfer-loading" role="status">{checking ? "已确认的方案先行展示，其余区间及车型票价资料仍在查询中。" : "查询已停止，以下保留已确认的部分方案；其余区间与缺失资料尚未完成。"}</p>}
      {!settings.via && result.hubs.length < result.candidateCount && result.hubLimit < 512 && <div className="rail-transfer-actions"><button type="button" onClick={() => { const next = { ...settings, hubLimit: Math.min(512, result.hubLimit * 2) }; setSettings(next); void run(next); }}>扩大范围重新查询</button><span>本次选取 {result.hubs.length} / {result.candidateCount} 个全国候选站；扩大范围需更多查询时间。</span></div>}
      <RailResultControls filters={currentFilters} onChange={filter} trains={trains} count={sorted.length} multi railSegmentsOnly={!!result.urban}
        leadingControl={<label>票价与余票席别<select value={seat} onChange={e => { setSeat(e.target.value); setPage(1); }}>{SEAT_OPTIONS.map(option => <option key={option}>{option}</option>)}</select></label>}
        additionalFilters={<><label className="rail-control-checkbox"><input type="checkbox" checked={everyModel} onChange={e => { setEveryModel(e.target.checked); setPage(1); }}/>车型筛选要求每程均匹配</label>
          {directPrice != null && <label className="rail-control-checkbox"><input type="checkbox" checked={hideAboveDirect} onChange={e => { setHideAboveDirect(e.target.checked); setPage(1); }}/>隐藏贵于有票直达的方案</label>}</>}/>
      <p className="rail-transfer-help">{directPrice == null ? "直达票价尚未核实。" : `同日有票直达最低 ${money(directPrice)}（仅供比较）。`}{hiddenByFare > 0 ? `已隐藏 ${hiddenByFare} 个贵于有票直达的方案。 ` : ""}结果按上方所选条件排序，费用明细可展开查看与补录。</p>
      {result.urban && <div className="rail-transfer-actions" role="group" aria-label="行程类型"><button type="button" aria-pressed={journeyKind === "all"} onClick={() => { setJourneyKind("all"); setPage(1); }}>全部（{eligible.length}）</button><button type="button" aria-pressed={journeyKind === "railway"} onClick={() => { setJourneyKind("railway"); setPage(1); }}>铁路方案（{eligible.length - urbanCount}）</button><button type="button" aria-pressed={journeyKind === "urban"} onClick={() => { setJourneyKind("urban"); setPage(1); }}>含地铁／城市轨道（{urbanCount}）</button></div>}
      {result.urban && comparison.urban && <aside className="rail-urban-comparison" aria-label="城市轨道方案比较"><div><strong>含城市轨道的最短方案 · {durationLabel(comparison.urban.duration)}</strong><span>{comparison.railway ? `当前筛选下铁路方案最短 ${durationLabel(comparison.railway.duration)}${comparison.railway.duration > comparison.urban.duration ? `；轨道备选预估少用 ${durationLabel(comparison.railway.duration - comparison.urban.duration)}` : ""}` : "当前筛选下已找到城市轨道接驳方案"}。轨道运营时间仍需确认。</span></div><button type="button" onClick={() => { setJourneyKind("urban"); setFilters(previous => ({ ...previous, sort: "duration" })); setPage(1); }}>查看最短轨道备选</button></aside>}
      {result.urban?.coverage && <p className="rail-transfer-help">额外可达铁路接驳站：出发纳入 {result.urban.coverage.from.selected} / {result.urban.coverage.from.reachable} 个，到达纳入 {result.urban.coverage.to.selected} / {result.urban.coverage.to.reachable} 个；铁路间轨道接驳纳入 {result.urban.coverage.selectedInterchangePairs} / {result.urban.coverage.interchangePairs} 组。可扩大搜索范围增加候选，实际完成区间与失败信息见下方。</p>}
      <p className="rail-transfer-help">总耗时包含乘车、等待和接驳。铁路票价按所选席别计算，“任意席别”取各程最低适用票价；有接驳的方案也计入已核实的接驳费用。全程余票取最少的一程，“有”表示未提供精确数量。按总票价排序时，未核实全程价格的方案排在后面。</p>
      {details && details.done < details.total && <p className="rail-transfer-loading" role="status"><RefreshCw size={13} className="rail-spin"/> 正在补充车型及缺失票价：{details.done} / {details.total}；筛选结果会随资料更新。</p>}
      {result.warnings.length > 0 && <details className="rail-transfer-warnings" open={!result.trips.length}><summary>查询范围与未完成区间（{result.warnings.length}）</summary><ul>{result.warnings.map(w => <li key={w}>{w}</li>)}</ul></details>}
      {!shown.length ? <div className="rail-transfer-empty">{hiddenByFare > 0 ? "已找到方案，但当前结果被直达票价筛选隐藏。取消勾选可查看。" : selectedTrips.length ? "没有符合当前行程类型、车型或余票筛选的方案。" : result.serviceUnavailable ? "12306 暂时无法完成查询，请稍后重试；不能据此判断没有可行中转。" : baseTrips.length ? "已找到候选方案，但复核后这些换乘的预留时间不足。" : "当前查询范围内暂无符合预留时间的方案，可调整时间或指定中转站。"}</div> : shown.map((trip, index) => {
        const comfort = currentFilters.sort === "comfort" ? tripComfort(trip.legs) : null;
        const label = planLabel((currentPage - 1) * 20 + index + 1);
        const kind = hasUrban(trip) ? "城市轨道" : [trip.access, ...trip.connections, trip.egress].some(link => link?.kind === "city") ? "站外换乘" : trip.connections.some(link => link.kind === "walk") ? "步行接驳" : "铁路";
        return <article className="rail-trip rail-trip--detail" data-plan-kind={kind} aria-label={label} key={trip.id}>
        <header className="rail-trip-header"><div><div className="rail-plan-heading"><span className="rail-plan-index">{label}</span><span className="rail-plan-kind">{kind}</span></div>
        {trip.legs.length > 0 && <div className="rail-plan-code-chain" aria-label="各程车次">{trip.legs.map(leg => leg.code).join(" → ")}</div>}
        <strong>{hasUrban(trip) ? "预估行程 · " : ""}{chinaDateTime(trip.departureAt).replace("T", " ")} → {chinaDateTime(trip.arrivalAt).replace("T", " ")}</strong><span>{durationLabel(trip.duration)} · {trip.urbanOnly ? "纯轨道备选" : trip.legs.length === 1 ? "1 程铁路" : `${trip.legs.length - 1} 次铁路中转`}{hasUrban(trip) ? " · 含城市轨道（运营待确认）" : trip.connections.some(c => c.kind === "city") ? " · 含站外换乘" : ""}</span></div><div className="rail-trip-total"><strong>{tripTotalLabel(trip, seat)}</strong>{trip.legs.length > 0 && (hasUrban(trip) || trip.connections.some(link => link.kind === "city")) && <span>铁路小计 {money(tripRailFare(trip, seat))}{tripFare(trip, seat) == null ? " · 其余费用见明细" : " · 接驳费用已计入"}</span>}{Object.values(trip.fareQuotes || {}).some(value => value.kind === "entered") && <span>含手动核实金额</span>}<span>{!trip.legs.length ? "轨道班次及余票暂无实时数据" : tripSeats(trip, seat) > 0 ? hasUrban(trip) ? "铁路段有关注席别余票 · 轨道段待确认" : "全程有关注席别余票" : "部分铁路车次暂无关注席别余票"}</span></div></header>
        {currentFilters.sort === "comfort" && <p className="rail-transfer-help">{comfort ? `舒适度参考：${comfort.score} / 100 · ${comfort.label}` : trip.legs.length ? "舒适度待评估：至少一程车型未知" : "纯城市轨道方案不参与车型评分"}</p>}
        {trip.urbanOnly && <UrbanRailRoute route={trip.urbanOnly} title="城市轨道行程（备选）"/>}
        {trip.access && <div className="rail-trip-connection"><b>{trip.access.urban ? "出发轨道接驳" : "出发站群"}：{trip.access.from.name} → {trip.access.to.name}</b><span>至少预留 {trip.access.minimum} 分钟（含进站）</span>{trip.access.kind === "city" ? <details className="rail-connection-more"><summary>出发接驳详情</summary><CityTransferRoute link={trip.access} availableMinutes={trip.access.minimum} onResolved={route => resolveRoute(trip.access!, route)}/></details> : trip.access.urban ? <UrbanRailRoute route={trip.access.urban}/> : <small>{trip.access.note}</small>}</div>}
        {trip.legs.map((leg, index) => <div className="rail-trip-leg-block" key={trainIdentity(leg)}>
          {index > 0 && <div className={`rail-trip-connection is-${trip.connections[index - 1].kind}`}><b>{trip.connections[index - 1].kind === "same" ? "同站换乘" : trip.connections[index - 1].kind === "walk" ? "相邻站群换乘" : trip.connections[index - 1].kind === "urban" ? "城市轨道接驳（备选）" : "站外换乘"}：{trip.connections[index - 1].from.name}{trip.connections[index - 1].from.code !== trip.connections[index - 1].to.code ? ` → ${trip.connections[index - 1].to.name}` : ""}</b><span>间隔 {(leg.departureAt - trip.legs[index - 1].arrivalAt) / 60000} 分钟 · 至少预留 {trip.connections[index - 1].minimum} 分钟</span>{trip.connections[index - 1].kind !== "city" && (trip.connections[index - 1].urban ? <UrbanRailRoute route={trip.connections[index - 1].urban!}/> : <small>{trip.connections[index - 1].note}</small>)}</div>}
          {index > 0 && trip.connections[index - 1].kind === "city" && <details className="rail-connection-more"><summary>公交／地铁接驳详情</summary><CityTransferRoute link={trip.connections[index - 1]} railwayReserveMinutes={settings.minimum} availableMinutes={(leg.departureAt - trip.legs[index - 1].arrivalAt) / 60000} onResolved={route => {
            resolveRoute(trip.connections[index - 1], route);
            if (route.minutes + settings.minimum > (leg.departureAt - trip.legs[index - 1].arrivalAt) / 60000) setMissedConnections(previous => previous.has(trip.id) ? previous : new Set([...previous, trip.id]));
          }}/></details>}
          <div className="rail-trip-leg"><div className="rail-trip-leg-title"><span>第 {index + 1} 程 · {leg.date}</span><div><strong>{leg.code}</strong><TrainIllustration model={leg.trainsetModel}/></div><p title={equipmentTitle(leg)}>{equipmentLabel(leg)}</p></div>
          <div className="rail-trip-leg-times"><div><strong>{leg.departure}</strong><span>{leg.from}</span></div><div className="rail-trip-leg-duration">{durationLabel(Math.round((leg.arrivalAt - leg.departureAt) / 60000))}<span>→</span></div><div><strong>{leg.arrival}</strong><span>{leg.to}</span>{chinaDateTime(leg.arrivalAt).slice(0, 10) !== leg.date && <small>{chinaDateTime(leg.arrivalAt).slice(0, 10)} 到达</small>}</div></div>
          <TrainFare train={leg} seat={seat}/><div className="rail-trip-seats">{leg.seats.filter(s => s.value !== "--").map(s => <span key={s.label} className={s.available ? "is-available" : ""}>{s.label} <b>{s.value}</b><small>{money(s.price)}{s.priceMax && s.price && s.priceMax > s.price ? `–${money(s.priceMax)}` : ""}</small></span>)}</div><div className="rail-trip-leg-links"><button type="button" onClick={() => onPosition(leg.code, leg.originDate || leg.date)}>位置 / 下一站</button><a href="https://www.12306.cn/" target="_blank" rel="noreferrer">前往 12306 <ExternalLink size={12}/></a></div></div>
        </div>)}
        {trip.egress && <div className="rail-trip-connection"><b>{trip.egress.urban ? "到达轨道接驳" : "到达站群"}：{trip.egress.from.name} → {trip.egress.to.name}</b><span>预估至少 {trip.egress.minimum} 分钟</span>{trip.egress.kind !== "city" && (trip.egress.urban ? <UrbanRailRoute route={trip.egress.urban}/> : <small>{trip.egress.note}</small>)}</div>}
        {trip.egress?.kind === "city" && <details className="rail-connection-more"><summary>到达接驳详情</summary><CityTransferRoute link={trip.egress} railwayReserveMinutes={0} availableMinutes={trip.egress.minimum} onResolved={route => resolveRoute(trip.egress!, route)}/></details>}
        <TripPriceBreakdown trip={trip} seat={seat} onQuote={(id, value) => quote(trip.id, id, value)}/>
      </article>; })}
      {pages > 1 && <nav className="rail-trip-pagination" aria-label="中转结果分页"><button disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>上一页</button><span>{currentPage} / {pages} · 每页 20 个</span><button disabled={currentPage === pages} onClick={() => setPage(currentPage + 1)}>下一页</button></nav>}
      <p className="rail-transfer-help">已请求 {result.queryCount} 个区间，本次选取 {result.hubs.length} / {result.candidateCount} 个全国候选站 · {new Date(result.checkedAt).toLocaleString("zh-CN", { hour12: false })}。未完成区间见上方提示；本次结果不保证穷尽所有组合，可扩大范围或指定任意官方中转站补查，余票与检票截止以 12306 和车站现场为准。</p>
      {settings.allowUrban && <p className="rail-urban-credit">轨道网络数据 © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap contributors · ODbL</a>；按已收录线路估算，可能不完整。</p>}
    </div>}
  </div>;
}
