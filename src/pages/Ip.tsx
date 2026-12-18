import { useEffect, useRef, useState } from "react";
import { ArrowUpRight, CircleHelp, Globe2, Network, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { CopyButton } from "@/components/CopyButton";
import { IpAiRisk } from "@/components/IpAiRisk";
import { IpSources, ipDateText as dateText } from "@/components/IpSources";
import { PUBLIC_IP_SOURCE_COUNT } from "@/data/ip-sources";
import { useDocumentMeta } from "@/hooks/useDocumentMeta";
import { useVisitorNetwork } from "@/hooks/useVisitorNetwork";
import { isPublicIp, normalizeIp, IP_SIGNAL_LABELS, type IpReport } from "@/lib/ip";
import { queryIp } from "@/lib/ip-client";
import "@/ip.css";

const confidenceText = { good: "资料较完整", limited: "结果需交叉核对", insufficient: "资料不足" };
export default function Ip() {
  useDocumentMeta("IP 地址查询", "查看公网 IP 与 ASN，交叉核对 IP 纯净度、原始资料和评分依据，并结合网络标记与官方地区规则提示常见 AI 网站的访问风险。");
  const visitor = useVisitorNetwork();
  const [input, setInput] = useState(""), [loading, setLoading] = useState(false), [error, setError] = useState<string | null>(null), [report, setReport] = useState<IpReport | null>(null), [activeIp, setActiveIp] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => () => controller.current?.abort(), []);
  async function inspect(value: string) {
    const target = normalizeIp(value);
    if (!target || !isPublicIp(target.ip)) { setActiveIp(null); setError("请输入公网 IPv4 或 IPv6 地址，不支持内网地址、域名或 URL。"); return; }
    controller.current?.abort(); const active = new AbortController(); controller.current = active;
    setLoading(true); setError(null); setReport(null); setActiveIp(target.ip);
    try { const result = await queryIp(target.ip, active.signal); if (!active.signal.aborted) setReport(result); }
    catch (failure) { if (!active.signal.aborted) setError(failure instanceof Error ? failure.message : "查询失败，请稍后重试。"); }
    finally { if (!active.signal.aborted) setLoading(false); }
  }
  const assessment = report?.assessment, sources = report?.sources || [];
  const network = sources.find(source => source.status === "ok" && source.asn);
  const identities = [...new Set(sources.filter(s => s.status === "ok" && s.asn).map(s => s.asn))];
  return <div className="ip-page">
    <header className="ip-hero">
      <div><p className="eyebrow"><span className="status-dot" /> 网络工具</p>
        <h1>IP 地址查询</h1><p>查看你的公网出口，或查询任意公网 IP 的网络归属和风险记录。</p></div>
      <div className="ip-hero-note"><Globe2 size={17} aria-hidden="true" /><span>IPv4 / IPv6 · {PUBLIC_IP_SOURCE_COUNT} 个公开数据来源</span><a href="https://speed.yukino.bond/" className="text-link" target="_blank" rel="noreferrer">网络测速 <ArrowUpRight size={15} /></a></div>
    </header>
    <div className="ip-workspace">
      <section className="ip-panel ip-connection-panel" aria-labelledby="ip-connection-title">
        <div className="ip-utility-title"><Globe2 size={21} aria-hidden="true" /><div><h2 id="ip-connection-title">我的公网 IP</h2><p>访问本站时使用的网络出口</p></div></div>
        <div className="ip-current">
          {visitor.loading ? <p role="status">正在读取你的公网 IP…</p> : visitor.data?.ip ? <>
            <span className="ip-small-label">{visitor.data.version || "公网地址"} · Cloudflare</span>
            <strong className="ip-current-address">{visitor.data.ip}</strong>
            <p><Network size={14} aria-hidden="true" /> {visitor.data.asn || "ASN 未提供"}{visitor.data.organization ? ` · ${visitor.data.organization}` : ""}</p>
            <div className="ip-current-actions">
              <CopyButton text={visitor.data.ip} label="复制当前 IP" />
              <button className="ip-text-button" type="button" disabled={loading} onClick={() => inspect(visitor.data!.ip!)}>检测我的 IP <ArrowUpRight size={14} aria-hidden="true" /></button>
              <button className="ip-text-button" type="button" onClick={visitor.refresh}><RefreshCw size={13} aria-hidden="true" /> 刷新</button>
            </div></> : <>
            <p>{visitor.error || "暂时无法识别你的公网 IP，可在查询框手动输入。"}</p>
            <button className="ip-text-button" type="button" onClick={visitor.refresh}><RefreshCw size={13} aria-hidden="true" /> 重新读取</button>
          </>}
        </div>
        <p className="ip-query-hint">使用代理时，这里显示的可能是代理出口。主动检测会把目标地址发送给数据提供方。</p>
      </section>
      <section className="ip-panel ip-query-panel" aria-labelledby="ip-lookup-title">
        <div className="ip-utility-title"><Search size={21} aria-hidden="true" /><div><h2 id="ip-lookup-title">查询指定 IP</h2><p>查归属、纯净度及代理或滥用标记</p></div></div>
        <form onSubmit={event => { event.preventDefault(); void inspect(input); }} className="ip-query-form">
          <label htmlFor="ip-address">公网 IPv4 或 IPv6</label>
          <div className="ip-lookup-controls"><input id="ip-address" autoComplete="off" spellCheck={false} placeholder="例如 8.8.8.8" value={input} onChange={event => { setInput(event.target.value); if (error) setError(null); }} disabled={loading} aria-describedby="ip-query-hint" />
            <button type="submit" className="ip-primary-button" disabled={loading}><Search size={16} aria-hidden="true" /> {loading ? "查询中…" : "查询纯净度"}</button></div>
          <div className="ip-input-tools"><button className="ip-text-button" type="button" disabled={loading} onClick={() => { setInput("1.1.1.1"); setError(null); }}>IPv4 示例</button><button className="ip-text-button" type="button" disabled={loading} onClick={() => { setInput("2606:4700:4700::1111"); setError(null); }}>IPv6 示例</button></div>
          <p id="ip-query-hint" className="ip-query-hint">只支持一个公网地址。点击查询后，才会把目标地址发送给数据提供方。</p>
          {error && !activeIp && <p className="ip-error" role="alert">{error}</p>}
        </form>
      </section>
    </div>
    {(loading || report || (error && activeIp)) && <section className={`ip-panel ip-result-panel ip-tone-${assessment?.tone || "unknown"}`} aria-labelledby="ip-result-title">
      <div className="ip-panel-heading"><h2 id="ip-result-title"><ShieldCheck size={19} aria-hidden="true" /> 查询结果</h2><small>{report ? "公网地址 · 综合纯净度" : ""}</small></div>
      {loading ? <p className="ip-progress" role="status">正在查询 <strong>{activeIp}</strong>，并交叉比对公开资料…</p> :
        error && activeIp ? <p className="ip-progress ip-error" role="alert">{error}</p> :
        <>
        <div className="ip-result-main"><div className="ip-gauge" role="img" aria-label={assessment?.purity == null ? "尚无可用的纯净度评分" : `综合纯净度 ${assessment.purity} 分`}><svg viewBox="0 0 180 180" aria-hidden="true"><circle className="ip-gauge-track" cx="90" cy="90" r="77" /><circle className="ip-gauge-value" cx="90" cy="90" r="77" pathLength="100" strokeDasharray={`${assessment?.purity ?? 0} 100`} /></svg><div><span>纯净度</span><strong>{assessment?.purity ?? "—"}</strong><small>综合分 / 100 · 越高越好</small></div></div>
          <div className="ip-score-copy"><span className="ip-small-label">综合纯净度</span><h2>{assessment?.label || "暂无评分"}</h2><p>{assessment?.purity == null ? "暂无有效风险分数，仍可查看各来源结果。" : "综合分来自有效的原始风险分数及已检出的网络标记。"}</p>{report && <div className="ip-result-address"><strong>{report.ip}</strong><span>{report.version} · {network?.asn || "ASN 未提供"}</span><span>{network?.organization}</span></div>}</div></div>
        <div className="ip-summary-grid"><div><span>数据来源</span><strong>{assessment ? `${assessment.availableSources} / ${assessment.totalSources}` : "—"}</strong><small>有效 / 已启用</small></div><div><span>原始风险</span><strong>{assessment?.baselineRisk ?? "—"}<small> / 100</small></strong><small>{assessment ? `${assessment.scoredSources} 家风险数据库` : "有效风险分数的平均值"}</small></div><div><span>资料完整度</span><strong className="ip-confidence">{assessment ? confidenceText[assessment.confidence] : "待查询"}</strong><small>{assessment?.riskRange ? `原始风险范围 ${assessment.riskRange.join("–")}` : "缺失值不按零风险计算"}</small></div></div>
        {report && <>
          <div className="ip-signals" aria-label="网络标记">{assessment!.signals.map(signal => <div key={signal.signal} className={signal.detected ? "ip-signal-positive" : ""}><span>{IP_SIGNAL_LABELS[signal.signal]}</span><strong>{signal.detected === null ? "未提供" : signal.detected ? "有来源检出" : "未检出"}</strong><small>{signal.disagreement ? "来源判断有分歧" : signal.detected ? `${signal.positive.length} 个来源` : signal.negative.length ? `${signal.negative.length} 个来源核对` : "暂无覆盖"}</small></div>)}</div>
          {assessment!.disagreement && <p className="ip-notice"><CircleHelp size={16} /> 来源评分或标记存在分歧，请结合下方原始结果判断。</p>}
          {identities.length > 1 && <p className="ip-notice">网络归属有分歧：{identities.join(" / ")}，位置差异不直接扣分。</p>}
          {!!assessment!.reasons.length && <div className="ip-score-reasons"><span className="ip-small-label">影响综合分的标记</span>{assessment!.reasons.map(reason => <p key={reason.signal}><span>{reason.label}<small>{reason.sources.join("、")}</small></span><strong>风险下限 {reason.floor}</strong></p>)}</div>}
          <p className="ip-result-date">查询时间 {dateText(report.checkedAt)} · 模型 {report.model === "yukino-ip-v2" ? "v2" : "v1"}</p>
        </>}
        <p className="ip-result-foot">此分数反映地址属性和公开记录，不代表个人信誉，也不保证任何网站放行。VPN、代理和机房属性本身不等于恶意行为。</p>
    </>}
    </section>}
    {report && !loading && <>
      <nav className="ip-section-nav" aria-label="查询结果导航"><a href="#ip-ai-title">AI 服务分析</a><a href="#ip-sources-title">各来源证据</a><a href="#ip-review-title">外部网站复核</a></nav>
      <IpAiRisk report={report} loading={loading} />
      <IpSources report={report} />
    </>}
    <details className="ip-method"><summary><CircleHelp size={17} /> 综合评分是怎样计算的？</summary><div>
      <p><strong>综合纯净度 = 100 − 综合风险。</strong>对成功返回的广义风险数据库分数取等权平均，再应用已检出标记的风险下限。默认评分来自 IPQuery、proxycheck 与 Layer3 Intel，启用授权 IPQualityScore 后可增加该评分。没有有效原始风险分数时不生成纯净度；失败、缺失、未启用或不支持的结果不会算作零风险。</p>
      <p>风险下限：机房 20、VPN / 匿名网络 35、公开代理 50、Tor 或滥用 / 扫描标记 70、被入侵记录 80、近期恶意 C2 或 DROP 95。同类标记只算一次，下限之间取最大值，不按名单数量重复扣分。此分数是本站的可解释启发式模型，不表示统计概率。</p>
      <p>位置与 ASN 资料不参与风险平均；ASN 注册地不作为出口位置。AbuseIPDB 的滥用置信分单独展示，在分数 ≥50 且有报告时提示标记，不能与广义欺诈评分混算。IPsum 仅核对至少 3 份名单收录的地址，聚合记录可能与其他来源重叠；DShield 检测的是扫描活跃网段，不能证明每个用户的行为。</p>
      <p>Blackbox 使用公开 v3beta 分类接口，与 IPinfo.io 是不同提供方；测试接口可能调整字段，资料不符时显示不可用。IPlogs 的匿名网络检出分及 Stop Forum Spam 的垃圾信息置信度单独展示，不参与风险平均。论坛记录仅在最近 30 天、置信度 ≥50 且有报告时提示滥用；Blackbox 聚合的 Spamhaus / SFS 标记不作为额外名单证据。</p>
      <p>Layer3 Intel 与 Emerging Threats 仅覆盖 IPv4；blocklist.de 同时核对 IPv4 / IPv6。新增地址名单必须有最近 3 天内的数据日期，缓存最多每小时刷新一次。Layer3 公开版未提供实时住宅代理资料，缺失字段保留为未知。</p>
      <p>Tor、Feodo、DShield、CINS 与 IPsum 公共名单仅核对 IPv4，未覆盖 IPv6 时明确显示不支持。Spamhaus DROP 核对 IPv4 / IPv6 网段。Feodo 超过 30 天的记录不参与判断；新增名单缺少日期、格式异常或超过 3 天不会当作干净结果。</p>
      <p>风险与网络接口缓存最多 10 分钟；Tor 10 分钟、Feodo 5 分钟；DROP、DShield、CINS、IPsum 全站共享且最多每小时刷新一次。来源卡保留数据日期、缓存与限制状态。遇到限额时遵守提供方重试时间，个别失败仍保留其他来源。</p>
      <p>© The Spamhaus Project SLU，版权与日期保留在来源卡。<a href="https://www.spamhaus.org/drop/terms/" target="_blank" rel="noreferrer">DROP 使用说明 <ArrowUpRight size={12} /></a> · DShield 数据来源 SANS Technology Institute / Internet Storm Center，遵循其 CC BY-NC-SA 2.5 使用条件。</p>
    </div></details>
  </div>;
}
