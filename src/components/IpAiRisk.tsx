import { useState } from "react";
import { ArrowUpRight, CircleHelp, ShieldCheck } from "lucide-react";
import { AI_DETAILS_VERIFIED_ON, AI_POLICY_VERIFIED_ON, AI_SITE_POLICIES } from "@/data/ai-access-policies";
import { assessAiSites, type AiRiskLevel } from "@/lib/ip-ai-risk";
import type { IpReport } from "@/lib/ip";

const filters: { id: "all" | AiRiskLevel; label: string }[] = [
  { id: "all", label: "全部服务" }, { id: "low", label: "地区名单内" }, { id: "high", label: "地区有限制" }, { id: "unknown", label: "地区待核实" },
];

export function IpAiRisk({ report, loading }: { report: IpReport | null; loading: boolean }) {
  const [filter, setFilter] = useState<"all" | AiRiskLevel>("all");
  const result = report ? assessAiSites(report) : null;
  const sites = result?.sites.filter(site => filter === "all" || site.level === filter) || [];
  return <section className="ip-ai" aria-labelledby="ip-ai-title" data-testid="ip-ai-risk">
    <div className="ip-section-heading"><div><p className="eyebrow">AI ACCESS / PUBLIC RULES</p><h2 id="ip-ai-title">AI 服务访问条件</h2></div><span>{AI_SITE_POLICIES.length} 个服务 · 说明核对 {AI_DETAILS_VERIFIED_ON}</span></div>
    <p className="ip-ai-intro">按公开地区规则分类，账号、功能和额度未检测。</p>
    {result && report ? <>
      <div className={`ip-ai-context ip-ai-${result.network.level}`}><ShieldCheck size={20} /><div><strong>共享网络证据：{result.network.label}</strong><span>核对地址 {report.ip} · {result.countries.length ? `IP 地区：${result.countries.map(item => `${item.label} (${item.code})`).join(" / ")}` : "IP 地区未提供"}</span><ul>{result.network.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul></div></div>
      <div className="ip-ai-evidence" aria-label="AI 分析的网络依据">{result.evidence.map(item => <article key={item.id} className={`ip-evidence-${item.level}`}>
        <span className="ip-small-label">{item.title}</span><strong>{item.label}</strong><p>{item.detail}</p><small>{item.sources.length ? `依据：${item.sources.join("、")}` : "尚无有效来源"}</small>
      </article>)}</div>
      <div className="ip-filter-bar" role="group" aria-label="筛选 AI 服务地区规则">{filters.map(item => <button type="button" key={item.id} aria-pressed={filter === item.id} onClick={() => setFilter(item.id)}>{item.label}<small>{item.id === "all" ? result.sites.length : result.sites.filter(site => site.level === item.id).length}</small></button>)}</div>
      <div className="ip-ai-grid">{sites.map(({ policy, level, label, region, conclusion, nextSteps }) => <article className={`ip-ai-card ip-ai-${level}`} key={policy.id} aria-label={`${policy.name} 访问条件`} data-testid={`ai-risk-${policy.id}`}>
        <header><div><a href={policy.href} target="_blank" rel="noreferrer"><h3>{policy.name}</h3><ArrowUpRight size={14} /></a><small>{policy.scope}</small></div><span className={`ip-ai-badge ip-ai-badge-${level}`}>{label}</span></header>
        <p className="ip-ai-conclusion">{conclusion}</p>
        <dl><div><dt>地区规则 · 官方资料</dt><dd className={`ip-ai-region-${region.status}`}>{region.label}</dd></div><div><dt>账号资格</dt><dd className="ip-ai-unchecked">未检测</dd></div><div><dt>功能与额度</dt><dd className="ip-ai-unchecked">未检测</dd></div></dl>
        <p className="ip-ai-region-detail">{region.detail}</p>
        <details className="ip-ai-details"><summary>查看账号、功能与排查建议</summary><div>
          <p><strong>官方说明</strong>{policy.summary}</p>
          <p><strong>账号与会话</strong>{policy.account}</p>
          <p><strong>功能与额度</strong>{policy.features}</p>
          <div className="ip-ai-symptoms"><strong>遇到这些提示时</strong>{policy.symptoms.map(symptom => <p key={symptom.title}><b>{symptom.title}</b>{symptom.detail}</p>)}</div>
          <div className="ip-ai-steps"><strong>按顺序核对</strong><ol>{nextSteps.map(step => <li key={step}>{step}</li>)}</ol></div>
          <p className="ip-ai-advice">{policy.advice}</p>
        </div></details>
        <nav aria-label={`${policy.name} 官方依据`}>{policy.links.map(link => <a key={link.href} href={link.href} target="_blank" rel="noreferrer">{link.label}<ArrowUpRight size={11} /></a>)}</nav>
      </article>)}</div>
      {!sites.length && <p className="ip-source-empty">本次没有属于这一类别的服务，可以切换筛选查看其余结果。</p>}
    </> : <div className="ip-source-empty">{loading ? "查询完成后，将按这次 IP 的结果更新详细分析。" : "查询纯净度后，展示各服务的网络线索、地区资格、账号要求和排查建议。"}<div className="ip-ai-platforms">{AI_SITE_POLICIES.map(site => <span key={site.id}>{site.name}</span>)}</div></div>}
    <details className="ip-method ip-ai-method"><summary><CircleHelp size={17} /> 网络证据与地区规则如何判断？</summary><div>
      <p>网络风险参考至少两家判断一致的来源，以及已检出的公开威胁记录；机房、代理等出口属性单独展示。</p>
      <p>ChatGPT、Claude、Gemini 地区名单核对于 {AI_POLICY_VERIFIED_ON}；Gemini 按个人账号判断，Workspace 另列。资料缺失或地区有分歧时显示未知。</p>
      <p>威胁名单反映地址或网段记录，缺失与覆盖不足的资料显示未知。</p>
      <p>账号、设备、支付资格及用量请在官方平台核对。</p>
    </div></details>
  </section>;
}
