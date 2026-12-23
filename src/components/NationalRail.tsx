import { RailNoticeEvidence } from "./RailNoticeEvidence";
import { noticeIdentityForNational } from "../lib/rail-notice-evidence";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, LocateFixed, Search, TrainFront, CircleHelp, TriangleAlert } from "lucide-react";
import { NationalRailMap } from "./NationalRailMap";
import { beijingDay, categoryOf, NEW_TRAIN_PREFIX_DATE, nationalCategoryOptions, nationalTrainColor, nationalTrainsAt, parseNationalTimetable, trainPrefixOf } from "../lib/rail-national";
import type { NationalTimetable, NationalTrain } from "../lib/rail-national";
import type { Coordinate } from "../lib/train-position";
import { DETAIL_ZOOM, dwellForTrain, platformTrainBody, symbolLength } from "../lib/rail-national-detail";
import type { RailViewport } from "../lib/rail-national-detail";
import { equipmentKey, useNationalRailDetail } from "../hooks/useNationalRailDetail";
import { buildBureauIndex, buildBureauReferences, RAIL_OPERATOR_FILTERS, resolveNationalRailOperator, type BureauSnapshot, type OfficialBureauObservation } from "../lib/rail-bureau";
import { isScheduledMtrService, passengerOperatorCompany } from "../lib/nonbureau-operator";
import { railwayGradeLabels, railwayStationGrade, railwayStationGradeStatus, stationGradeStatusLabels, stationDisplayModel } from "../lib/rail-national-stations";
import type { StationDisplay, StationGradeStatus } from "../lib/rail-national-stations";
import type { NationalStation } from "../lib/rail-national";
import railTrackColors from "../data/rail-track-colors.json";
import "./rail-national.css";
import { railOperatorEmblems } from "../assets/rail-operators";

const clock = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" });
const stopClock = new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const compareTrainCode = new Intl.Collator("zh-CN").compare;
const PAGE_SIZE = 30;
const noStations: NationalStation[] = [];

export default function NationalRail({ onPosition }: { onPosition: (train: string, date: string) => void }) {
  const [data, setData] = useState<NationalTimetable>();
  const [error, setError] = useState("");
  const [mapNotice, setMapNotice] = useState("");
  const [retry, setRetry] = useState(0);
  const [now, setNow] = useState(Date.now);
  const [query, setQuery] = useState("");
  const [prefix, setPrefix] = useState("all");
  const [bureau, setBureau] = useState("all");
  const [bureauIndex, setBureauIndex] = useState<Map<string, OfficialBureauObservation>>(() => new Map());
  const [bureauError, setBureauError] = useState(false);
  const [snapshot, setSnapshot] = useState<BureauSnapshot | null>(null);
  const [bureauLoaded, setBureauLoaded] = useState(false);
  const references = useMemo(() => buildBureauReferences(snapshot?.references), [snapshot]);
  const operatorFor = useCallback((train: NationalTrain) => resolveNationalRailOperator(train, bureauIndex, references, isScheduledMtrService(train)), [bureauIndex, references]);
  const bureauFor = useCallback((train: NationalTrain) => operatorFor(train).operator, [operatorFor]);
  const readId = useRef(0);
  const readBureaus = useCallback(async (signal?: AbortSignal) => {
    const id = ++readId.current;
    try {
      const res = await fetch("/api/rail-bureaus", { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(10000)]) : AbortSignal.timeout(10000) });
      if (!res.ok) throw Error();
      const data = await res.json();
      if (data.source !== "12306" || !Array.isArray(data.rows)) throw Error();
      if (!signal?.aborted && id === readId.current) { setBureauLoaded(true); setBureauIndex(buildBureauIndex(data.rows)); setBureauError(false);
        const meta = data.snapshot;
        setSnapshot(meta && typeof meta.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(meta.date) && Number.isSafeInteger(meta.eligible) && Number.isSafeInteger(meta.confirmed) && Array.isArray(meta.references) ? meta : null); }
      return true;
    } catch {
      if (!signal?.aborted && id === readId.current) setBureauError(true);
      return false;
    }
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    void readBureaus(controller.signal);
    return () => { controller.abort(); };
  }, [readBureaus]);
  const [selectedId, setSelectedId] = useState("");
  const [page, setPage] = useState(0);
  const [reset, setReset] = useState(0);
  const [focus, setFocus] = useState<{ point: Coordinate; zoom?: number; stationCode?: string } | null>(null);
  const [stationDisplay, setStationDisplay] = useState<StationDisplay>("daily30");
  const [classifiedTracks, setClassifiedTracks] = useState(false);
  const [view, setView] = useState<RailViewport | null>(null);

  useEffect(() => {
    const tick = () => { if (!document.hidden) setNow(Date.now()); };
    const timer = window.setInterval(tick, 2000);
    document.addEventListener("visibilitychange", tick);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", tick); };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    let loading = false;
    const load = async () => {
      if (loading) return;
      loading = true;
      try {
        const response = await fetch("/api/rail-national", { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(35000)]) });
        if (!response.ok) throw new Error();
        const next = parseNationalTimetable(await response.json());
        if (!controller.signal.aborted) {
          setData(next);
          setError("");
        }
      } catch {
        if (!controller.signal.aborted) setError("时刻表更新失败，请稍后重试。");
      } finally {
        loading = false;
      }
    };
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 20 * 60_000);
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [retry]);

  const today = beijingDay(now);
  const todayPlan = data?.days.find(([date]) => date === today);
  const todayCoverage = data?.rosterCoverage?.find(day => day.date === today);
  const active = useMemo(() => data ? nationalTrainsAt(data, now) : [], [data, now]);
  const catalogCodes = useMemo(() => data?.trains.map(([code]) => code) ?? [], [data]);
  const prefixOptions = useMemo(() => nationalCategoryOptions(NEW_TRAIN_PREFIX_DATE, catalogCodes), [catalogCodes]);
  const baseMatches = useMemo(() => {
    const key = query.trim().toUpperCase();
    return active.filter(train => (prefix === "all" || trainPrefixOf(train.code) === prefix)
      && (!key || [train.code, train.from, train.to, train.previous, train.next].some(value => value.includes(key))))
      .sort((a, b) => a.nextAt - b.nextAt || compareTrainCode(a.code, b.code));
  }, [active, prefix, query]);
  const bureauCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const train of baseMatches) {
      const name = bureauFor(train);
      if (name) counts.set(name, (counts.get(name) || 0) + 1);
    }
    return counts;
  }, [baseMatches, bureauFor]);
  const known = [...bureauCounts.values()].reduce((a,b)=>a+b,0);
  const historicalOnly = baseMatches.filter(train=>{const info=operatorFor(train);return !info.operator&&Boolean(info.historical);}).length;
  const datedCount = baseMatches.filter(train=>Boolean(operatorFor(train).official)).length;
  const independentCount=baseMatches.filter(train=>operatorFor(train).operatorEvidence==="independent-schedule").length;
  const filtered = useMemo(() => baseMatches.filter(train => {
    const info=operatorFor(train),value=info.operator;
    return bureau === "all" || (bureau === "unknown" ? !value&&!info.historical : bureau==="historical" ? !value&&Boolean(info.historical) : value === bureau);
  }), [baseMatches, operatorFor, bureau]);
  const selected = filtered.find(train => train.id === selectedId);
  const selectedAssignmentInfo = selected ? operatorFor(selected) : undefined;
  const selectedOperator = selectedAssignmentInfo?.operator;
  const selectedCompany = passengerOperatorCompany(selectedOperator);
  const filterCompany = passengerOperatorCompany(bureau);
  const operatorChoices = [
    { id: "all", name: "全部", count: null, emblem: null },
    ...[...RAIL_OPERATOR_FILTERS,...[...bureauCounts.keys()].filter(name=>!RAIL_OPERATOR_FILTERS.includes(name))].map(name => ({
      id: name, name, count: bureauCounts.get(name) ?? 0,
      emblem: railOperatorEmblems.get(name) ?? null,
    })),
    { id: "historical", name: "仅历史参考", count:historicalOnly,emblem:null },
    { id: "unknown", name: "未确认", count: baseMatches.length - known - historicalOnly, emblem: null },
  ];
  const { geometry, arrivals, equipment } = useNationalRailDetail(view, filtered, selected);
  const display = useMemo(() => data && stationDisplayModel(data, today), [data, today]);
  const modeStations = display?.byMode.get(stationDisplay) ?? noStations;
  const pinnedCode = focus?.stationCode, selectedCode = selected?.stationCode;
  const mapStations = useMemo(() => {
    if (!display || (!pinnedCode && !selectedCode) || stationDisplay === "all") return modeStations;
    const pins = [...new Set([pinnedCode, selectedCode])].flatMap(code => {
      const row = code && display.byCode.get(code);
      return row ? [row] : [];
    });
    return pins.length ? [...pins, ...modeStations.filter(row => !pins.includes(row))] : modeStations;
  }, [display, modeStations, pinnedCode, selectedCode, stationDisplay]);
  const station = view?.station ? display?.byCode.get(view.station) : undefined;
  const gradeOptions = railwayGradeLabels.map((label, grade) => ({
    label, grade, count: display?.byMode.get(`grade-${grade}`)?.length ?? 0,
  }));
  const grade = station && railwayStationGrade(station);
  const gradeStatus = station && railwayStationGradeStatus(station);
  const statusOptions = (Object.keys(stationGradeStatusLabels) as StationGradeStatus[]).map(status => ({
    status, label: stationGradeStatusLabels[status], count: display?.byMode.get(`grade-status-${status}`)?.length ?? 0,
  }));
  const stationMatches = useMemo(() => {
    const term = query.trim().toUpperCase();
    if (!term || !data) return [];
    return data.stations.filter(([code, name]) => code === term || name.includes(term))
      .sort((a, b) => Number(b[1] === term) - Number(a[1] === term)).slice(0, 4);
  }, [data, query]);
  const activeDwell = useMemo(() => arrivals?.data?.rows.filter(row => row.arrivalAt <= now && row.departureAt > now) || [], [arrivals, now]);
  const selectedLength = selected ? symbolLength(selected, equipment[equipmentKey(selected)]) : null;
  const selectedAssignment = selected?.stopped && selected.stationCode === view?.station ? dwellForTrain(selected, activeDwell) : undefined;
  const detailZoom = view?.zoom ?? 0;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages - 1);
  const mapped = active.reduce((count, train) => count + Number(!!train.point), 0);
  const inMotion = active.reduce((count, train) => count + Number(!train.stopped), 0);
  const recentDays = data?.days.filter(([date]) => date <= today && Date.parse(today) - Date.parse(date) <= 4 * 86400_000);
  const rosterGaps = recentDays?.some(([date, , count]) => date < today && count === null);
  const select = (train: NationalTrain) => {
    setSelectedId(train.id);
    if (train.point) setFocus({ point: train.point, zoom: train.stopped ? DETAIL_ZOOM.station + 1 : DETAIL_ZOOM.lengths });
  };

  return (
    <section className="rail-national" aria-labelledby="rail-national-heading">
      <header className="rail-national-header">
        <div>
          <h2 id="rail-national-heading"><TrainFront size={26} aria-hidden="true" /> 全国运行图</h2>
          <p>按当前北京时间推算全国铁路客运列车的位置。</p>
        </div>
        <div className="rail-national-clock"><span>{today} · 北京时间</span><time dateTime={new Date(now).toISOString()}>{clock.format(now)}</time></div>
      </header>
      <div className="rail-national-metrics">
        <div><strong>{todayPlan ? active.length.toLocaleString("zh-CN") : "—"}</strong><span>行程进行中</span></div>
        <div><strong>{todayPlan ? inMotion.toLocaleString("zh-CN") : "—"}</strong><span>区间行驶</span></div>
        <div><strong>{todayPlan ? (active.length - inMotion).toLocaleString("zh-CN") : "—"}</strong><span>中途停站</span></div>
        <div><strong>{todayPlan ? mapped.toLocaleString("zh-CN") : "—"}</strong><span>地图可定位</span></div>
      </div>
      <div className="rail-national-toolbar">
        <div className="rail-national-filter-group"><span className="rail-national-control-label" title="按新规速度等级排列车次前缀；12月28日零时起 T 为300、K 为200–250 km/h。切换前的车次及跨夜列车仍按始发日归类。">列车类别</span><div className="rail-national-filters" role="group" aria-label="列车类别">
          <button type="button" aria-pressed={prefix === "all"} onClick={() => { setPrefix("all"); setPage(0); setSelectedId(""); }}>全部</button>
          {prefixOptions.map(value => {
            const { id } = value;
            return (
            <button key={id} type="button" aria-pressed={prefix === id} onClick={() => { setPrefix(id); setPage(0); setSelectedId(""); }}>
              <i style={{ background: value.color }} />{value.label}
            </button>);
          })}
        </div>
          {today < NEW_TRAIN_PREFIX_DATE && <small className="rail-national-prefix-note">图例提前展示新规；列车标记按始发日期归类，12月28日起采用新配色，跨夜旧车次仍使用原配色。</small>}
        </div>
        <div className="rail-national-bureau">
          <span className="rail-national-control-label" id="rail-national-operator-label">担当局／运营方</span>
          <div className="rail-national-filters rail-national-operator-filters" role="group" aria-labelledby="rail-national-operator-label">
            {operatorChoices.map(({ id, name, count, emblem }) => (
              <button key={id} type="button" aria-pressed={bureau === id}
                aria-label={count === null ? name : `${name}（${count}）`}
                title={passengerOperatorCompany(id)}
                onClick={() => { setBureau(id); setPage(0); setSelectedId(""); }}>
                {emblem ? <img className="rail-national-operator-emblem" src={emblem} alt="" />
                  : id === "unknown" ? <CircleHelp className="rail-national-operator-unknown" size={16} aria-hidden="true" /> : null}
                <span>{name}</span>{count !== null && <small className="rail-national-operator-count">{count}</small>}
              </button>
            ))}
          </div>
          <div className="rail-national-bureau-meta" title="仅同一开行日及精确车次编号的12306原始证据计为当日担当；广东城际及港铁按官方运营资料单列。旧记录不参与正式担当局筛选。">
            {filterCompany && <strong>运营公司：{filterCompany}</strong>}
            <strong>{bureauError ? "担当资料暂不可用" : bureauLoaded ? `当前车次已确认当日担当 ${datedCount} · 独立运营 ${independentCount} / ${baseMatches.length} 趟` : "正在读取缓存"}</strong>
            <small>{snapshot ? `快照 ${snapshot.date} · 仅历史参考 ${historicalOnly} 趟 · 不计当日担当` : "暂无已验证快照 · 未标注不推断"}</small>
          </div>
        </div>
        <div className="rail-national-view-actions">
          <button type="button" className="rail-national-reset" onClick={() => { setFocus(null); setReset(value => value + 1); }}><LocateFixed size={16} /> 全国视图</button>
        </div>
      </div>
      <div className="rail-national-grid">
        <div className="rail-national-map-panel">
          <div className="rail-national-coverage-notice" role="note" aria-label="铁路覆盖网使用说明">
            <TriangleAlert size={22} aria-hidden="true" />
            <div>
              <strong>铁路线路覆盖示意 · 非地理地图</strong>
              <p>本图仅呈现铁路线路及列车运行示意，不表示行政区划或国界，不可用于导航、测绘或地理边界判断。列车位置依据时刻表估算，并非实时定位。</p>
            </div>
          </div>
          <div className="rail-national-map-tools">
            <div className="rail-national-station-filter">
              <label><span>车站标记</span>
                <select value={stationDisplay} onChange={event => setStationDisplay(event.target.value as StationDisplay)} disabled={!display}
                  aria-describedby="rail-station-filter-help">
                  <optgroup label="按今日时刻表">
                    <option value="daily30">计划停靠 ≥30 趟</option>
                    <option value="daily100">计划停靠 ≥100 趟</option>
                  </optgroup>
                  <optgroup label="铁路站等 · 站内预载">
                    {gradeOptions.map(({ label, grade, count }) => <option key={grade} value={`grade-${grade}`} disabled={!count}>{label}（{count}）</option>)}
                    {statusOptions.map(({ status, label, count }) => <option key={status} value={`grade-status-${status}`} disabled={!count}>{label}（{count}）</option>)}
                    <option value="grade-unknown" disabled={!display?.unknownGradeCount}>站等未确认（{display?.unknownGradeCount ?? 0}）</option>
                  </optgroup>
                  <option value="all">全部车站</option>
                  <option value="hidden">隐藏车站标记</option>
                </select>
              </label>
              <span className="rail-national-station-count">{display ? `${modeStations.length.toLocaleString("zh-CN")} / ${display.byCode.size.toLocaleString("zh-CN")} 站` : "—"}</span>
              {display && <span className="rail-national-station-count" title="按当前运行图车站统计，引用公开资料，并非国铁完整名录。">站等覆盖 {display.knownGradeCount.toLocaleString("zh-CN")} / {display.byCode.size.toLocaleString("zh-CN")} 站</span>}
              {Boolean(display?.identifiedStatusCount) && <span className="rail-national-station-count">已有明确状态 {display!.identifiedStatusCount.toLocaleString("zh-CN")} · 未确认 {display!.unknownGradeCount.toLocaleString("zh-CN")}</span>}
            </div>
            {classifiedTracks && <ul className="rail-national-track-legend" aria-label="线路最高速度等级（km/h）"><li className="rail-national-speed-key" title="优先采用公开运营或技术速度资料，其余仅使用线路已有速度记录；不按车次字头估算。同一线路按资料中最高速度统一着色，不代表各区段或列车的即时速度。">全线最高速度等级（km/h）</li>
              {railTrackColors.map(({ label, color }) => <li key={label}><span style={{ backgroundColor: color }} />{label}</li>)}
            </ul>}
          </div>
          <NationalRailMap trains={filtered} stations={mapStations} selected={selected} onSelect={setSelectedId}
            reset={reset} focus={focus} onMapNotice={setMapNotice} onTrackStyles={setClassifiedTracks} onView={setView}
            geometry={geometry?.data} arrivals={activeDwell} equipment={equipment} />
          <div className="rail-national-map-caption">
            <span>{detailZoom >= DETAIL_ZOOM.station ? "琥珀色轮廓为站台。虚线车身沿站台示意，具体股道未确认。"
              : detailZoom >= DETAIL_ZOOM.lengths ? "车身沿估算路径按地图比例显示，继续放大可查看附近车站的站台。"
              : "滚轮可缩放。圆点代表车次，数字为聚合车次数。放大后显示轨道、车身和站台。线路配色优先采用公开运营或技术资料，其余使用已记录的线路速度，统一显示全线最高等级；不代表各区段即时限速。已隐藏车辆段、动车所及其他非运营场内轨道。"}</span>
            <span id="rail-station-filter-help">{stationDisplay.startsWith("grade-")
              ? stationDisplay === "grade-unknown" ? "没有可靠来源的车站不猜等级。" : stationDisplay.startsWith("grade-status-") ? "等级未确定或未公开的独立状态，不计入已确认等级。" : "站等来自预载资料。部分为公开资料参考，并非完整官方名录。"
              : stationDisplay === "hidden" ? "车次照常显示，定位或选中的停站仍可见。"
              : "停靠次数来自当日时刻表，不是铁路站等。"}</span>
            {mapNotice && <span role="status">{mapNotice}</span>}
          </div>
        </div>
        <aside className="rail-national-side" aria-label="车次列表">
          <label className="rail-national-search">
            <Search size={16} aria-hidden="true" />
            <input aria-label="搜索车次或车站" placeholder="搜索车次或车站" value={query} onChange={event => { setQuery(event.target.value); setPage(0); }} />
          </label>
          {stationMatches.length > 0 && <div className="rail-national-station-matches" aria-label="车站地图定位">
            {stationMatches.map(([code, name, lon, lat]) => <button key={code} type="button" onClick={() => {
              setQuery(""); setPage(0); setSelectedId(""); setFocus({ point: [lon, lat], zoom: 17, stationCode: code });
            }}><LocateFixed size={13} /> {name}</button>)}
          </div>}
          {selected && <article className="rail-national-detail">
            <div><strong>{selected.code}</strong><span>{selected.stopped ? "中途停站" : "区间行驶"}</span></div>
            <p>{selected.from} → {selected.to}</p>
            <p>{selected.stopped ? `停靠 ${selected.previous}` : `${selected.previous} → ${selected.next}`}</p>
            <p>担当局／运营方：{selectedOperator || "未确认"}</p>
            {selectedAssignmentInfo?.official && <p>12306 {selectedAssignmentInfo.officialQueryDate} 担当／运营：{selectedAssignmentInfo.officialRawBureau||selectedAssignmentInfo.official}{selectedAssignmentInfo.official !== selectedOperator ? "（与独立运营安排不同）" : ""}</p>}
            {!selectedAssignmentInfo?.official && selectedAssignmentInfo?.operatorEvidence!=="independent-schedule" && selectedAssignmentInfo?.historical && <p>历史参考（{selectedAssignmentInfo.historicalEvidence==="dated" ? selectedAssignmentInfo.historicalQueryDate : "— 来源未记录"}）：{selectedAssignmentInfo.historical} · 非当日确认</p>}
            {selectedAssignmentInfo?.operatorEvidence==="independent-schedule" && !selectedAssignmentInfo.official && <p>运营方依据公开官方运营资料；当日12306担当待核验。</p>}
            {selectedCompany && <p>运营公司：{selectedCompany}</p>}
            {data && <RailNoticeEvidence identity={noticeIdentityForNational(data,selected)} />}
            <p>下一站 {selected.next} · 计划 {stopClock.format(selected.nextAt)}</p>
            {selectedAssignment?.platform && <p>12306 站台 {selectedAssignment.platform}{selectedAssignment.wicket ? ` · 检票口 ${selectedAssignment.wicket}` : ""}</p>}
            {selectedLength && <p>{selectedLength.source === "12306" ? "" : "约 "}{selectedLength.meters} 米
              {selectedLength.coaches ? ` · ${selectedLength.coaches} 辆` : ""} · {selectedLength.source}</p>}
            {selected.pathLowConfidence && <p className="rail-national-low-confidence"><TriangleAlert size={14} aria-hidden="true" />铁路网推算（低置信）· 非实时定位</p>}
            <small>{selected.date} 始发 · {selected.stopped ? selected.point ? "按停站时刻推算" : "缺少停靠站坐标" : selected.path ? selected.pathLowConfidence ? "当前列车径路存在不确定性，尚未核实" : selected.pathInferred ? "按时刻表及铁路网推定径路，非官方径路" : "虚线为时刻表估算路线，未核实贴轨" : "缺少本区间轨道路径，暂不在地图显示"}</small>
            <button type="button" onClick={() => onPosition(selected.code, selected.date)}>查看位置与停站表</button>
          </article>}
          <div className="rail-national-list-meta"><strong>车次总览</strong><span>{todayPlan ? `${filtered.length.toLocaleString("zh-CN")} 趟` : "—"}</span></div>
          <ul className="rail-national-trains">
            {filtered.slice(currentPage * PAGE_SIZE, (currentPage + 1) * PAGE_SIZE).map(train => <li key={train.id}>
              <button type="button" aria-pressed={train.id === selectedId} onClick={() => select(train)}>
                <i style={{ background: nationalTrainColor(train.code, train.date, train.category) }} /><strong>{train.code}</strong>
                <span className="rail-national-train-summary"><b>{train.from} → {train.to}</b><span><small>{train.stopped ? "当前停站" : "当前区间"}</small>{train.pathLowConfidence && <small className="rail-national-low-confidence-badge">低置信</small>}{train.stopped ? train.previous : `${train.previous} → ${train.next}`}</span></span>
              </button>
            </li>)}
            {!filtered.length && <li className="rail-national-empty">{!data && !error ? "正在加载全国时刻表…" : !todayPlan ? "当日时刻表暂不可用。" : "没有符合当前条件的列车。"}</li>}
          </ul>
          {totalPages > 1 && <div className="rail-national-pages">
            <button type="button" disabled={!currentPage} onClick={() => setPage(currentPage - 1)} aria-label="上一页"><ChevronLeft size={18} /></button>
            <span>{currentPage + 1} / {totalPages}</span>
            <button type="button" disabled={currentPage + 1 === totalPages} onClick={() => setPage(currentPage + 1)} aria-label="下一页"><ChevronRight size={18} /></button>
          </div>}
        </aside>
      </div>
      {station && <section className="rail-national-station-detail" aria-label={station[1] + "站台详情"}>
        <div className="rail-national-station-heading">
          <h3>{station[1]}站台详情</h3>
          <span>铁路站等：{grade ? <a href={grade.source} target="_blank" rel="noreferrer">{railwayGradeLabels[grade.grade]} · {grade.reference ? "公开资料参考" : "来源"}</a> : gradeStatus ? <a href={gradeStatus.source} target="_blank" rel="noreferrer">{stationGradeStatusLabels[gradeStatus.status]}</a> : "未确认"}</span>
          <span>{geometry?.data ? `地图收录 ${geometry.data.platforms.length} 处站台轮廓或边线`
            : geometry?.failed ? "站台地图暂不可用" : geometry ? "地图暂无本站站台轮廓" : "正在读取站台地图…"}</span>
        </div>
        <p>显示 12306 时刻表中此刻处于中途停站窗口的列车。长度示意条共用 800 米量程。</p>
        {activeDwell.length ? <ul className="rail-national-berths">
          {activeDwell.map(row => {
            const train = active.find(item => item.stationCode === station[0] && dwellForTrain(item, [row]));
            const code = train?.code || row.train;
            const length = symbolLength({ code, category: categoryOf(code, row.originDate) }, equipment[equipmentKey({ code, date: row.originDate })]);
            const mapped = geometry?.data && row.platform ? platformTrainBody(geometry.data, row.platform, length.meters) : null;
            return <li key={`${row.trainNo}/${row.originDate}`}>
              <div><strong>{row.train}</strong><span>{row.platform ? `${row.platform} · 12306` : "站台未提供"}</span></div>
              <p>{row.from} → {row.to}</p>
              <p>{stopClock.format(row.arrivalAt)} 到 · {stopClock.format(row.departureAt)} 发{row.wicket ? ` · 检票口 ${row.wicket}` : ""}</p>
              <div className="rail-national-length-bar" aria-hidden="true"><i style={{ width: `${length.meters / 8}%`, background: nationalTrainColor(code, row.originDate) }} /></div>
              <small>{length.source === "12306" ? "" : "约 "}{length.meters} 米{length.coaches ? ` · ${length.coaches} 辆` : ""} · {length.source}
                {row.platform && !mapped ? " · 站台号未匹配地图几何" : mapped && !mapped.track ? " · 车身沿站台示意" : ""}</small>
              <button type="button" onClick={() => {
                if (train && filtered.some(item => item.id === train.id)) setSelectedId(train.id);
                else onPosition(row.train, row.originDate);
              }}>{train && filtered.some(item => item.id === train.id) ? "选中车次" : "打开车次详情"}</button>
            </li>;
          })}
        </ul> : <p role="status">{arrivals?.failed ? "12306 站台数据暂不可用。" : arrivals?.data ? "暂无处于中途停站窗口的列车。" : "正在读取 12306 停站和站台…"}</p>}
        {arrivals?.data?.truncated && <p>本站当前只展示计划最早发车的 30 趟停站列车。</p>}
      </section>}
      <footer className="rail-national-source">
        {error && <div role="status">{error} <button type="button" onClick={() => setRetry(value => value + 1)}>重新加载</button></div>}
        {data && <p>时刻表快照 {data.feedDate}。{todayPlan && `当日纳入 ${todayPlan[1].toLocaleString("zh-CN")} 趟计划车次。`}
          {todayPlan && (todayPlan[2] === null ? "今日按开放时刻表的开行日历推算。" : "今日车次已与 12306 日期车次表核对。")}
          {rosterGaps && "部分跨日班次按开放时刻表的开行日历推算。"}{" "}
          <a href={data.feedUrl} target="_blank" rel="noreferrer">中国铁路 GTFS · wensimehrp</a>{" · "}
          <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>（数据经筛选和简化）
        </p>}
        {!!todayCoverage?.missingTimetableCount && <p>官方当日名单中另有 {todayCoverage.missingTimetableCount} 条车次记录缺少可核实的停站时刻，本图暂未绘制。{todayCoverage.missingTimetableSample.length > 0 && `例如 ${todayCoverage.missingTimetableSample.join("、")}。`}</p>}
        {!!data?.officialSupplement?.added && <p>本次按日期从 12306 补入 {data.officialSupplement.added} 条基础时刻表缺失的车次记录。</p>}
        {data?.freshness?.feedOlderThanTwoDays && <p>基础时刻表距今 {data.freshness.feedAgeDays} 天。官方日期名单核对车次身份，未补查的停站时刻仍来自基础文件，请进入车次详情核对最新时刻。</p>}
        <p>位置按时刻表估算，车身长度优先取 12306 编组资料，缺失时按类别画示意长度。地图无法反映临时停运、晚点或改线，乘车请核对 12306。</p>
      </footer>
    </section>
  );
}
