import { RailQueryNotice } from "../components/RailQueryNotice";
import { RailStationOptions } from "../components/RailStationOptions";
import { resolveStation } from "../lib/rail-station-search";
import { Bell, BellOff, Clock3, Download, ExternalLink, RefreshCw, TrainFront } from "lucide-react";
import { useDocumentMeta } from "@/hooks/useDocumentMeta";
import { TrainIllustration } from "@/components/TrainIllustration";
import { RailPosition } from "@/components/RailPosition";
import { StationBoard } from "../components/StationBoard";
import { RailTransfer } from "../components/RailTransfer";
import { RailResultControls, TrainFare, useTrainListing } from "../components/RailResultControls";
import { money } from "../lib/rail-tickets";
import { equipmentLabel, equipmentTitle } from "../lib/rail-equipment";
import { useRailMonitor, SEAT_OPTIONS, matchingSeats, formatCheckedAt, railIntervalLabel, RAIL_INTERVAL_MIN_SECONDS, RAIL_INTERVAL_MAX_SECONDS } from "../hooks/useRailMonitor";
import { useNavigate } from "react-router-dom";
import { useRailPageNavigation } from "../hooks/useRailPageNavigation";
import { railFeatureUrl } from "../lib/rail-navigation";
import { lazy, Suspense } from "react";
import "./rail-query-spacing.css";

const NationalRail = lazy(() => import("../components/NationalRail"));

export default function Rail() {
  const { desktop, settings, dateRange, dateNotice, stations, result, error, storageError, checking, feature, setFeature: setScreen, positionSelection, setPositionSelection, permission, matched, update, runCheck, toggleMonitor } = useRailMonitor();
  const page = feature === "position"
    ? { title: "列车位置与下一站", description: "查看当前区间、下一停靠站和停站时刻；乘车时可开启 GPS 定位。" }
    : feature === "transfer"
      ? { title: "中转行程", description: "查询全国铁路中转方案，比较车次、时间和接驳方式。" }
      : { title: "余票提醒", description: "查询余票、查看列车位置与下一站，或打开车站到发大屏。余票变化时，及时收到提醒。" };
  useDocumentMeta(feature === "national" ? "全国铁路运行图" : page.title, feature === "national"
    ? "按北京时间查看全国铁路客运列车的时刻表估算位置和下一站。" : page.description);
  const navigate = useNavigate();
  const setFeature = useRailPageNavigation(setScreen, navigate, setPositionSelection);
  const { filters, setFilters, visibleTrains } = useTrainListing(result?.trains, settings.seat);
  return (
    <div className="rail-page">
      <div className="rail-wrap">
        <div className="rail-topline">
          <span className="rail-domain">cr.yukino.bond</span>
          <button className="rail-install-trigger" type="button" data-yukino-app-launcher><Download size={15} aria-hidden="true" /> 安装应用</button>
        </div>
        <header className="rail-hero">
          <div>
            <p className="eyebrow"><span className="status-dot" /> RAIL WATCH / 12306</p>
            <h1>{page.title}<span aria-hidden="true">.</span></h1>
            <p>{page.description}</p>
          </div>
          <div className="rail-hero-icon" aria-hidden="true"><TrainFront size={54} strokeWidth={1.25} /></div>
        </header>
        <div className="rail-feature-tabs rail-web-tabs" role="group" aria-label="功能选择">
          <button type="button" aria-pressed={feature === "tickets"} onClick={() => setFeature("tickets")}>余票查询与监控</button>
          <button type="button" aria-pressed={feature === "transfer"} onClick={() => setFeature("transfer")}>中转行程</button>
          <button type="button" aria-pressed={feature === "position"} onClick={() => setFeature("position")}>列车位置与下一站</button>
          <button type="button" aria-pressed={feature === "board"} onClick={() => setFeature("board")}>车站大屏</button>
          <button type="button" aria-pressed={feature === "national"} onClick={() => setFeature("national")}>全国运行图</button>
        </div>
        <div hidden={feature !== "tickets"}>
        {storageError && <p role="status" className="rail-note mb-4">浏览器无法保存查询条件，本次查询和监控仍可使用；刷新页面后需要重新填写。</p>}
        <div className="rail-layout">
          <section className="rail-card rail-form" aria-labelledby="rail-settings-title">
            <div className="rail-card-heading"><div><span className="rail-overline">01 / SEARCH</span><div className="rail-query-heading"><h2 id="rail-settings-title">查询条件</h2><RailQueryNotice feature="tickets" onSwitch={() => setFeature("transfer")}/></div></div><span className="rail-small">数据来自 12306</span></div>
            <div className="rail-search-modes" role="group" aria-label="查询方式">
              <button type="button" aria-pressed={settings.queryMode === "train"} onClick={() => update({ queryMode: "train" })}>按车次查询</button>
              <button type="button" aria-pressed={settings.queryMode === "route"} onClick={() => update({ queryMode: "route" })}>按区间查询</button>
            </div>
            <p className="rail-search-help">{settings.queryMode === "train" ? "只需输入车次，自动识别该日期的始发和终到站，查询全程余票。" : "只需选择出发站和到达站，查询该区间全部车次，无需填写车次。"}</p>
            <div className="rail-fields">
              <label className={settings.queryMode === "route" ? "rail-date" : undefined}>出行日期<input type="date" min={dateRange.min} max={dateRange.max} required value={settings.date} onChange={(event) => update({ date: event.target.value })} /></label>
              {settings.queryMode === "train" ?
                <label>车次<input type="text" placeholder="例如 G101 或 1461" value={settings.train} onChange={(event) => update({ train: event.target.value.toUpperCase() })} /></label> : <>
                  <label>出发站<input list="rail-from-stations" placeholder="例如 北京南" value={settings.from} onChange={(event) => update({ from: event.target.value })} aria-invalid={!!settings.from && stations.length > 0 && !resolveStation(stations, settings.from)} /></label>
                  <label>到达站<input list="rail-to-stations" placeholder="例如 上海虹桥" value={settings.to} onChange={(event) => update({ to: event.target.value })} aria-invalid={!!settings.to && stations.length > 0 && !resolveStation(stations, settings.to)} /></label>
                </>}
              <label>关注席别<select value={settings.seat} onChange={(event) => update({ seat: event.target.value })}>{SEAT_OPTIONS.map((seat) => <option key={seat}>{seat}</option>)}</select></label>
              <label><span className="rail-field-heading">检查间隔 <small>15 秒–60 分钟</small></span><div className="rail-interval"><input type="number" min={RAIL_INTERVAL_MIN_SECONDS} max={RAIL_INTERVAL_MAX_SECONDS} step={15} value={Math.round(settings.intervalMinutes * 60)} onChange={(event) => update({ intervalMinutes: Number(event.target.value) / 60 })} /><span>秒</span></div></label>
            </div>
            <datalist id="rail-from-stations"><RailStationOptions stations={stations} value={settings.from}/></datalist>
            <datalist id="rail-to-stations"><RailStationOptions stations={stations} value={settings.to}/></datalist>
            <p className="rail-hint">余票查询范围：{dateRange.min} 至 {dateRange.max}（含当天 15 天）。</p>
            {dateNotice && <p className="rail-note" role="status">{dateNotice}</p>}
            <div className="rail-actions">
              <button className="rail-primary" type="button" onClick={() => void runCheck(false)} disabled={checking}><RefreshCw size={17} className={checking ? "rail-spin" : ""} /> {checking ? "正在查询" : "立即查询"}</button>
              <button className={settings.enabled ? "rail-stop" : "rail-secondary"} type="button" onClick={() => void toggleMonitor()}>{settings.enabled ? <BellOff size={17} /> : <Bell size={17} />}{settings.enabled ? "停止监控" : "开启监控"}</button>
            </div>
            <p className="rail-hint">{settings.queryMode === "train" ? "全程余票表示始发站到终到站；查询中途乘车余票请切换到区间查询。" : "车站请选用 12306 站名，例如“北京南”。"}轮询间隔最短 15 秒；上游限流时自动等待。余票以 12306 查询时返回的数据为准。</p>
          </section>
          <aside className="rail-card rail-status" aria-label="监控状态">
            <span className="rail-overline">02 / MONITOR</span>
            <div className="rail-status-icon">{settings.enabled ? <Bell size={25} /> : <Clock3 size={25} />}</div>
            <h2>{settings.enabled ? "正在监控" : "等待开始"}</h2>
            <p>{settings.enabled ? `每 ${railIntervalLabel(settings.intervalMinutes)}检查一次` : "填写条件后开启余票监控"}</p>
            <div className="rail-status-meta"><span>通知方式</span><strong>{desktop ? "Windows 系统通知" : permission === "granted" ? "浏览器系统通知" : permission === "denied" ? "浏览器已阻止系统通知" : permission === "unsupported" ? "此浏览器不支持系统通知" : "需允许浏览器通知"}</strong></div>
            <div className="rail-status-meta"><span>最近检查</span><strong>{result ? formatCheckedAt(result.checkedAt) : "尚未查询"}</strong></div>
            <p className="rail-note">{desktop ? "关闭窗口后会留在系统托盘继续监控。" : "网页监控需要保持此页面打开；浏览器休眠时检查可能延迟。"}</p>
          </aside>
        </div>
        {error && <div className="rail-error" role="alert">查询失败：{error}</div>}
        <section className="rail-results" aria-labelledby="rail-results-title">
          <div className="rail-section-heading"><div><span className="rail-overline">03 / RESULTS</span><h2 id="rail-results-title">查询结果</h2></div>{result && <span>{result.trains.length} 趟车 · {matched.length} 趟有关注席别余票</span>}</div>
          {result && <p className="rail-result-route">{result.date} · {result.from} → {result.to}{result.queryMode === "train" ? " · 全程余票" : ""}</p>}
          {result && result.trains.length > 0 && <RailResultControls filters={filters} onChange={setFilters} trains={result.trains} count={visibleTrains.length}/>}
          {!result ? <div className="rail-empty">还没有查询结果。填写车次或乘车区间后点击“立即查询”。</div> : result.trains.length === 0 ? <div className="rail-empty">没有找到符合条件的余票数据。请检查日期，或前往 12306 查看开行情况。</div> :
            <div className="rail-trains">{!visibleTrains.length && <div className="rail-empty">没有符合当前车型或余票筛选的车次。</div>}{visibleTrains.map((train) => {
              const available = matchingSeats(train, settings.seat);
              return <article className="rail-train" key={`${train.code}-${train.departure}`}>
                <div className="rail-train-main"><div className="rail-train-identity"><span className="rail-train-code">{train.code}</span><TrainIllustration model={train.trainsetModel} /></div><div className="rail-journey"><strong>{train.departure}</strong><span>{train.from}</span></div><div className="rail-route"><span>{train.duration}</span><i /></div><div className="rail-journey"><strong>{train.arrival}</strong><span>{train.to}</span></div><span className={available.length ? "rail-badge is-available" : "rail-badge"}>{available.length ? "有余票" : "暂无余票"}</span></div>
                <div className="rail-seats">{train.seats.filter((seat) => seat.value !== "--").map((seat) => <span className={seat.available ? "rail-seat is-available" : "rail-seat"} key={seat.label}>{seat.label} <strong>{seat.value}</strong>{seat.price != null && <small>{money(seat.price)}</small>}</span>)}</div>
                <div className="rail-train-foot"><span title={equipmentTitle(train)}>{equipmentLabel(train)}</span><TrainFare train={train} seat={settings.seat}/><div className="rail-train-links"><button type="button" onClick={() => setFeature("position", { train: train.code, date: train.originDate || result.date, autoQuery: true })}>位置／下一站</button><a href="https://www.12306.cn/" target="_blank" rel="noreferrer">前往 12306 <ExternalLink size={13} /></a></div></div>
              </article>;
            })}</div>}
        </section>
        </div>
        {feature === "board" && <StationBoard stations={stations} onPosition={(train, date) => setFeature("position", { train, date, autoQuery: true })}/>}
        {feature === "transfer" && <RailTransfer sharedHero stations={stations} onTickets={() => setFeature("tickets")} onPosition={(train, date) => setFeature("position", { train, date, autoQuery: true })}/>}
        {feature === "position" && <RailPosition key={`${positionSelection.train}/${positionSelection.date}`} initialTrain={positionSelection.train} initialDate={positionSelection.date} autoQuery={positionSelection.autoQuery} onQuery={(train, date) => navigate(railFeatureUrl("position", window.location, { train, date }), { replace: true })} />}
        {feature === "national" && <Suspense fallback={<p className="rail-empty" role="status">正在打开全国运行图…</p>}>
          <NationalRail onPosition={(train, date) => setFeature("position", { train, date, autoQuery: true })} />
        </Suspense>}
        <p className="rail-disclaimer">本工具仅展示公开查询结果，不提供购票或抢票。车票状态会随时变化，最终以 12306 官网为准。</p>
      </div>
    </div>
  );
}
