import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, RefreshCw, ExternalLink } from "lucide-react";
import { ServiceHeartbeat } from "@/components/ServiceHeartbeat";
import { HomeLink } from "@/components/HomeLink";
import { useDocumentMeta } from "@/hooks/useDocumentMeta";
import { api } from "@/lib/api";
import type { StatusReport } from "@/lib/status";



import { RegionalCheckBadges, indexStatusResults, sortServicesByResult, StatusNodesPanel, useStatusNodes } from '@/components/StatusNodes';

import { StatusHourNotification, type StatusHourDetail, StatusTimeline, StatusTimelineLegend, useLocalStatus, useRegionalHistory } from '@/components/StatusThreeLane';

const motionKey = 'yukino-status:motion';
const motionOptions = [['system', '跟随系统'], ['on', '开启动效'], ['off', '关闭动效']] as const;
type MotionMode = typeof motionOptions[number][0];

function useStatusMotion() {
  const [mode, setMode] = useState<MotionMode>(() => {
    try {
      const saved = localStorage.getItem(motionKey);
      return saved === 'on' || saved === 'off' ? saved : 'system';
    } catch { return 'system'; }
  });
  const [media] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)'));
  const [reduced, setReduced] = useState(() => media?.matches ?? false);
  useEffect(() => {
    if (!media) return;
    const sync = () => setReduced(media.matches);
    media.addEventListener('change', sync);
    sync();
    return () => media.removeEventListener('change', sync);
  }, [media]);
  const choose = (next: MotionMode) => {
    setMode(next);
    try { localStorage.setItem(motionKey, next); } catch { /* Still applies for this visit. */ }
  };
  return { mode, choose, enabled: mode === 'on' || (mode === 'system' && !reduced) };
}

export default function Status() {
  const motion = useStatusMotion();
  const local=useLocalStatus();
  const [heartbeatPaused, setHeartbeatPaused] = useState(false);
  const regionalHistory=useRegionalHistory();
  const {result: nodeResults, unavailable: nodeUnavailable} = useStatusNodes();
  useDocumentMeta("服务状态", "根据最近一次 HTTPS 检测查看站点可访问性。");
  const [report, setReport] = useState<StatusReport | null>(() => {
    try { const saved = JSON.parse(localStorage.getItem('yukino-status:last-report') || 'null'); return Array.isArray(saved?.services) && Number.isFinite(Date.parse(saved.checkedAt)) ? saved : null; } catch { return null; }
  }), [loading, setLoading] = useState(false), [error, setError] = useState(""), [now, setNow] = useState(Date.now());
  const mounted = useRef(true), pending = useRef(false);
  const [history, setHistory] = useState<{ end: number; hours: ({ hour: number; states: Record<string, string> } | null)[] } | null>(null);
  const [historyError, setHistoryError] = useState("");
  const [selectedHour, setSelectedHour] = useState<StatusHourDetail|null>(null);
  const selectedTrigger=useRef<HTMLButtonElement|null>(null);
  const selectHour=useCallback((detail:StatusHourDetail, trigger:HTMLButtonElement)=>{
    selectedTrigger.current=trigger;
    setSelectedHour(detail);
  },[]);
  const closeHour=useCallback(()=>{
    setSelectedHour(null);
    selectedTrigger.current?.focus({preventScroll:true});
  },[]);
  const refresh = useCallback(async (): Promise<StatusReport|null> => {
    if (pending.current) return null;
    pending.current = true; setLoading(true); setError("");
    try {
      const data = await api.getStatus();
      if (!Array.isArray(data.services) || !Number.isFinite(Date.parse(data.checkedAt))) throw new Error("检测结果格式错误");
      if (mounted.current) { setReport(data); setNow(Date.now()); try { localStorage.setItem('yukino-status:last-report', JSON.stringify(data)); } catch { /* Unavailable storage must not hide live checks. */ } }
      return data;
    } catch (error) { if (mounted.current) setError(error instanceof Error ? error.message : "检测失败"); return null; }
    finally { pending.current = false; if (mounted.current) setLoading(false); }
  }, []);
  useEffect(() => {
    mounted.current = true; void refresh();
    const readHistory = () => { void fetch('https://status.yukino.bond/api/history', { credentials: 'omit', signal: AbortSignal.timeout(15000) }).then(response => response.ok ? response.json() : Promise.reject()).then(value => { if (mounted.current && Array.isArray(value.hours) && value.hours.length === 72 && Number.isFinite(value.end)) { setHistory(value); setHistoryError(''); } }).catch(() => { if (mounted.current) setHistoryError('历史记录暂时无法读取，请稍后刷新。'); }); };
    readHistory();
    const historyTimer = setInterval(readHistory, 180000);
    const clock = setInterval(() => setNow(Date.now()), 1000);
    const timer = setInterval(() => { if (document.visibilityState === "visible" && navigator.onLine) void refresh(); }, 180000);
    return () => { mounted.current = false; clearInterval(clock); clearInterval(timer); clearInterval(historyTimer); };
  }, [refresh]);
  const services = useMemo(() => report ? sortServicesByResult(report.services, local.points, nodeResults) : [], [report, local.points, nodeResults]);
  const heartbeatResult = useMemo(() => indexStatusResults(local.points, nodeResults, {confirmedLocalOnly:true}), [local.points, nodeResults]);
  const checkAgain = async () => {
    if (pending.current || local.progress.running) return;
    const latest = await refresh();
    if (mounted.current) await local.measure((latest?.services ?? services).map(service => service.url));
  };
  const checking = loading || local.progress.running;
  const age = report ? Math.max(0, Math.floor((now - Date.parse(report.checkedAt)) / 1000)) : null;
  const count = (state: string) => report?.services.filter(service => service.state === state).length ?? 0;
  const labels = { reachable: "可访问", error: "返回错误", unknown: "暂未确认" };
  const colors = { reachable: "bg-emerald-50 text-emerald-800", error: "bg-red-50 text-red-800", unknown: "bg-amber-50 text-amber-800" };
  return <div className="portal-page mx-auto flex w-full max-w-5xl flex-col gap-8 px-6 py-10">
    <div className="portal-heading"><HomeLink className="text-link">← 返回主页</HomeLink><p className="eyebrow mt-6">SERVICE STATUS</p><h1 className="mt-3 font-display text-4xl text-stone-900">服务状态</h1><p className="mt-4 max-w-2xl text-sm leading-7 text-stone-600">加拿大节点与新加坡节点分别检测各子站入口和公开功能。主站滚动提示只显示服务入口及主要接口的已确认故障，单个书源、天气来源与铁路数据源的异常在本页展示。每十五分钟保存一次检测结果，刷新页面只读取已保存的报告。下方每格对应一小时，展示最近 72 小时的记录。</p>
      <fieldset className="status-motion">
        <legend>心跳与通知动效 · {motion.enabled ? '已开启' : '已关闭'}</legend>
        <div>{motionOptions.map(([mode, label]) =>
          <label key={mode}>
            <input className="sr-only" type="radio" name="status-motion" value={mode}
              checked={motion.mode === mode} onChange={() => { motion.choose(mode); setHeartbeatPaused(false); }} />
            <span>{label}</span>
          </label>
        )}</div>
      </fieldset>
    </div>
    <section className="portal-card glass-panel rounded-3xl p-6"><div className="flex flex-wrap items-center justify-between gap-4"><div className="inline-flex items-center gap-3 text-stone-800"><Activity size={22} /><h2 className="text-xl">{report ? `${count("reachable")} 项可访问 · ${count("error")} 项返回错误 · ${count("unknown")} 项暂未确认` : "等待首次检测"}</h2></div><button type="button" className="pill-button" disabled={checking} onClick={() => void checkAgain()}><RefreshCw size={15} className={checking ? "animate-spin motion-reduce:animate-none" : ""} />{local.progress.running ? "本机测速中…" : loading ? "刷新状态中…" : "重新检测"}</button></div><p className="mt-4 text-xs leading-6 text-stone-500" aria-live="polite">{report ? `实际检测时间：${new Date(report.checkedAt).toLocaleString("zh-CN")}（${age} 秒前）` : "首次检测可能需要几秒。"}{age !== null && age > 1800 ? " · 检测结果已过期，请重新检测。" : ""}</p>{local.progress.total>0&&<p role="status" className="mt-2 text-xs text-stone-600">本机测速：<span>{local.progress.done}/{local.progress.total} 已测</span></p>}{error && <p role="alert" className="mt-3 text-sm text-red-700">{error}{report ? "，以下保留上次检测结果。" : ""}</p>}</section>
    <StatusNodesPanel result={nodeResults} unavailable={nodeUnavailable} localPoints={local.points} localTargets={report?.services} localRunning={local.progress.running} />
    <section className="portal-card glass-panel rounded-2xl p-5">
      <p className="mt-2 text-xs leading-6 text-stone-500">本机耗时为当前浏览器发起 HTTPS 请求到响应的时间，不是 ICMP Ping 或带宽。跨域响应可能只能测耗时；本机仅显示最近一次测速，结果只保存在这个浏览器。</p>
      <StatusTimelineLegend />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-stone-500">
        <p>心跳越慢，延迟越高。红色平线是故障，灰色虚线是未确认。动画不代表实时发包。</p>
        {motion.enabled && <button type="button" className="pill-button" onClick={() => setHeartbeatPaused(value => !value)}>{heartbeatPaused ? '继续心跳' : '暂停心跳'}</button>}
      </div>
    </section>
    {loading && !report && <p role="status" className="text-sm text-stone-500">正在检测各服务，请稍候…</p>}
    {historyError && <p role="alert">{historyError}</p>}
    {selectedHour && <StatusHourNotification motion={motion.enabled} detail={selectedHour} onClose={closeHour} />}
    <p className="-mb-5 text-xs leading-6 text-stone-500">结果从差到好：故障、未确认优先，同类按耗时从高到低。有本机结果优先用本机，否则取新加坡与加拿大较差的记录。</p>
    <div className="status-timeline" data-ecg-paused={!motion.enabled || heartbeatPaused}>{services.map((service, index) => {
      const heartbeat = heartbeatResult(service);
      const isStaleReport = heartbeat.source === '站点报告' && age !== null && age > 1800;
      return <section key={service.url} className="portal-card glass-panel rounded-2xl p-5"><div className="flex flex-wrap items-center justify-between gap-2"><a href={service.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 break-all text-sm font-medium text-stone-800">{service.name}<ExternalLink size={13} /></a><span className={`rounded-full px-3 py-1 text-xs ${colors[service.state]}`}>{labels[service.state]}</span></div><div className="mt-3"><ServiceHeartbeat motion={motion.enabled && !heartbeatPaused} phase={index % 3} sample={isStaleReport ? {state:"unknown",latency:null} : heartbeat.sample} source={isStaleReport ? "报告已过期" : heartbeat.source} /></div><p className="mt-4 text-xs text-stone-500">{service.detail}</p><p className="mt-2 font-mono text-xs text-stone-500">{service.code === null ? "无 HTTP 响应" : `HTTP ${service.code}`} · {service.latency} ms</p><RegionalCheckBadges result={nodeResults} url={service.url} /><StatusTimeline name={service.name} url={service.url} now={Math.floor(now / 3600000) * 3600000} history={regionalHistory} legacy={history} local={local.points[service.url]} onSelect={selectHour} /></section>;
    })}</div>
    <p className="rounded-2xl border border-stone-200 p-5 text-xs leading-7 text-stone-500">服务端每小时保留最严重状态，同时汇总该小时成功响应的平均耗时。新加坡历史和延迟从本次接入开始积累，点击「重新检测」时，此浏览器会测量下方所有服务。业务检测通过公开样本检查搜索、详情和目录；正文、播放或原图等登录后操作及其他作品不能由单次样本保证，具体范围见各项说明。</p>
  </div>;
}
