import {useSiteAppearance} from '../../shared/theme/react';
import { recordFeature } from "../../shared/analytics/client.mjs";
import { LibraryMigration,MigrationPage } from './Migration';
import { readerSite } from './reader-site.mjs';
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode, type FormEvent } from 'react';
import { Link, NavLink, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowLeft, ArrowRight, Bookmark, BookMarked, BookOpen, Check, ChevronLeft, ChevronRight, Clock3, CloudDownload, Download, ExternalLink, Heart, History, Home, Library, LoaderCircle, Moon, RefreshCw, Search, Settings2, Sun, Upload, WifiOff, X } from 'lucide-react';
import { dateLabel, directId, isLoginRequired, relativeDate, request, READING_CACHE, type Book, type BookDetail, type Chapter, type Envelope, type Meta, type ReaderPreview, type SearchPage, type Volume } from './api';
import { AccountControl, LoginNotice, LoginRequiredPanel, LoginPage } from './AuthControls';
import { AppNotices, InstallControl, InstallPage } from './Install';
import { usePwa } from './pwa';
import { SourceBadge, SourceSelect, SourceStateStrip, SourceSwitcher, SourceSettings } from './SourceUI';
import { bookSource, sourceInfo, sourceBookUrl } from './reader-sources.mjs';
import './sources.css';
import { downloadFile, exportLibrary, history, importLibrary, isSaved, persistenceFailed, preferences, progressFor, saveProgress, setPreferences, shelf, toggleSaved, type Preferences } from './library';

const message = (error: unknown) => error instanceof Error ? error.message : '加载失败，请重试';
export function useResource<T>(path: string, poll = false) {
  const [result, setResult] = useState<Envelope<T> | null>(null), [error, setError] = useState(''), [loading, setLoading] = useState(true), [revision, setRevision] = useState(0);
  const [authRequired,setAuthRequired] = useState(false);
  const pendingRefreshPath=useRef<string|null>(null);
  useEffect(() => {
    const controller = new AbortController(); let active = true;
    setResult(null); setError(''); setLoading(true); setAuthRequired(false);
    const load = async (refresh = false) => {
      try { const value = await request<T>(path + (refresh ? `${path.includes('?') ? '&' : '?'}refresh=1` : ''), controller.signal); if (active) { setResult(value); setError(''); } }
      catch (cause) { if (active && !controller.signal.aborted) { setError(message(cause));setAuthRequired(isLoginRequired(cause)); } }
      finally { if (active) setLoading(false); }
    };
    const force=pendingRefreshPath.current===path;pendingRefreshPath.current=null;
    void load(force);
    const refresh = () => { if (!document.hidden) void load(); };
    const clearPrivate = () => { if (/^\/api\/book\/[^/]+\/chapter\//.test(path)) { active = false; controller.abort(); setResult(null); setAuthRequired(true); setLoading(false); setError('请登录后继续阅读'); } };
    window.addEventListener('novel-session-cleared', clearPrivate);
    const timer = poll ? window.setInterval(refresh, 5 * 60000) : 0;
    if (poll) document.addEventListener('visibilitychange', refresh);
    return () => { active = false; controller.abort(); clearInterval(timer); window.removeEventListener('novel-session-cleared', clearPrivate); document.removeEventListener('visibilitychange', refresh); };
  }, [path, revision, poll]);
  return { result, error, loading, authRequired, retry: () => { pendingRefreshPath.current=null;setRevision(x => x + 1); }, reload: () => { pendingRefreshPath.current=path;setRevision(x => x + 1); } };
}
function useLibrary() { const [, setTick] = useState(0); useEffect(() => { const change = () => setTick(x => x + 1); window.addEventListener('novel-library', change); window.addEventListener('storage', change); return () => { window.removeEventListener('novel-library', change); window.removeEventListener('storage', change); }; }, []); }
function Busy({ text = '正在翻开书页…' }: { text?: string }) { return <div className="state-panel" role="status"><LoaderCircle className="spin" size={25} /><p>{text}</p></div>; }
function Failure({ error, retry }: { error: string; retry?: () => void }) { return <div className="state-panel error" role="alert"><WifiOff size={27} /><h3>这一页暂时没有送达</h3><p>{error}</p>{retry && <button className="button" onClick={retry}><RefreshCw size={15} />重新获取</button>}</div>; }
function Empty({ title, text, children }: { title: string; text: string; children?: ReactNode }) { return <div className="state-panel"><BookOpen size={36} strokeWidth={1.2} /><h3>{title}</h3><p>{text}</p>{children}</div>; }
function SyncNote({ meta }: { meta?: Meta }) { if (!meta) return null; return <div className={`sync-note ${meta.stale ? 'is-stale' : ''}`} role="status">{meta.stale ? <WifiOff size={14} /> : <span className="status-dot" />}<span>{meta.stale ? meta.reason : `书目已同步 · ${dateLabel(meta.checkedAt, true)}`}</span>{meta.stale && <small>上次成功：{dateLabel(meta.checkedAt, true)}</small>}</div>; }
function Cover({ book, eager = false }: { book: Pick<Book, 'cover' | 'title'>; eager?: boolean }) { const [failed, setFailed] = useState(false); useEffect(() => setFailed(false), [book.cover]); return <div className="cover">{book.cover && !failed ? <img src={book.cover} alt={`${book.title} 封面`} loading={eager ? 'eager' : 'lazy'} onError={() => setFailed(true)} /> : <div className="cover-fallback"><BookOpen size={28} strokeWidth={1.2} /><span>{book.title}</span><small>暂无封面</small></div>}</div>; }
function BookCard({ book, hint }: { book: Book; hint?: ReactNode }) { const saved = isSaved(book.id); return <article className="book-card"><Link to={`/book/${book.id}`} className="book-cover-link" aria-label={`打开 ${book.title}`}><Cover book={book} /><SourceBadge book={book} />{hint && <span className="cover-badge">{hint}</span>}</Link><button className={`save-book ${saved ? 'saved' : ''}`} aria-label={`${saved ? '移出书架' : '加入书架'} ${book.title}`} onClick={() => toggleSaved(book)}><Heart size={16} fill={saved ? 'currentColor' : 'none'} /></button><Link to={`/book/${book.id}`} className="book-title">{book.title}</Link><span className="book-author">{book.author || '作者未标注'}</span><small className="book-updated"><Clock3 size={11} />{relativeDate(book.updatedAt)}</small></article>; }
function SearchForm({ initial = '', compact = false }: { initial?: string; compact?: boolean }) { const [value, setValue] = useState(initial); const navigate = useNavigate(); const [searchParams] = useSearchParams(); useEffect(() => setValue(initial), [initial]); return <form className={`search-form ${compact ? 'compact' : ''}`} onSubmit={(event: FormEvent) => { event.preventDefault(); if(value.trim())recordFeature('search'); const id = directId(value); navigate(id ? `/book/${id}` : `/?q=${encodeURIComponent(value.trim())}${searchParams.get('source') ? `&source=${searchParams.get('source')}` : ''}`); }}><Search size={20} /><input aria-label={`搜索${readerSite.genre}`} placeholder="书名、作者、标签，或粘贴支持的书籍链接" value={value} onChange={event => setValue(event.target.value)} maxLength={240} /><button type="submit">搜索<ArrowRight size={16} /></button></form>; }

function Discover() {
  const [params, setParams] = useSearchParams();
  const { result, error, loading, reload } = useResource<SearchPage>(`/api/books?${params.toString()}`, true);
  const data = result?.data, query = params.get('q') || '', filtered = query || params.get('tag') || params.get('status');
  const change = (key: string, value: string) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); if (key !== 'page') next.delete('page'); if (key === 'source') { next.delete('tag'); next.delete('status'); } setParams(next); };
  const featured = data?.items.slice(0, 3) || [];
  const recent = history()[0];
  return <>
    {!filtered && <section className="hero"><div className="hero-copy"><span className="eyebrow"><span className="tiny-rule" />{readerSite.upperBrand} / {readerSite.title}</span><h1>故事很长，<br />慢慢<span>读下去。</span></h1><p>追一部连载，遇见另一个世界。<br className="desktop-break" />把喜欢的故事放进书架，下次从这里继续。</p><SearchForm /><div className="search-hints"><span>试试</span>{readerSite.hints.map(text => <Link key={text} to={`/?q=${encodeURIComponent(text)}`}>{text}<ArrowRight size={11} /></Link>)}</div></div><div className="hero-books" aria-hidden="true"><div className="book-halo" />{featured.length ? featured.map((item, index) => <div className={`hero-book book-${index}`} key={item.id}><Cover book={item} eager /></div>) : <BookOpen size={120} strokeWidth={.7} />}<span className="hero-caption">A LITTLE ESCAPE, ONE PAGE AT A TIME.</span><span className="art-spark one">✦</span><span className="art-spark two">＋</span></div></section>}
    {!filtered && <aside className="library-note">
      <BookOpen size={19} aria-hidden="true" />
      <div><strong>挑一本书，免登录试读</strong><p>打开任意书籍的详情页，即可试读源站公开章节的开头。</p></div>
    </aside>}
    {filtered && <section className="search-heading"><span className="eyebrow">FIND YOUR NEXT STORY</span><h1>{query ? <>寻找「{query}」</> : `发现喜欢的${readerSite.genre}`}</h1><SearchForm initial={query} compact /></section>}
    {recent && !filtered && <Link className="resume-strip" to={`/read/${recent.book.id}/${recent.volumeId}/${recent.chapterId}`}><span className="resume-icon"><Bookmark size={20} /></span><div><small>上次读到这里</small><strong>{recent.book.title}</strong><span>{recent.chapterTitle} · {Math.round(recent.percent)}%</span></div><span className="resume-action">继续阅读<ArrowRight size={17} /></span></Link>}
    <section className="catalog-section"><div className="section-heading"><div><span className="eyebrow">{filtered ? 'SEARCH RESULTS' : 'FRESH FROM THE SHELF'}</span><h2>{filtered ? '搜索结果' : '最近更新'}<span className="count-pill">{data ? filtered ? data.total : data.indexed : '…'}</span></h2></div><button className="text-button" onClick={reload} disabled={loading}><RefreshCw size={14} className={loading ? 'spin' : ''} />同步书目</button></div>
      <div className="catalog-tools"><div className="sort-tabs" aria-label="书目排序">{[...(query&&!readerSite.light?[['relevance','相关程度']]:[]),['updated','最近更新'],['new','编号由新到旧'],['title','书名排序']].map(([value, label]) => <button key={value} className={(params.get('sort') || (query&&!readerSite.light?'relevance':'updated')) === value ? 'active' : ''} onClick={() => change('sort', value)}>{label}</button>)}</div><div className="selects"><SourceSelect value={params.get('source') || 'all'} onChange={value => change('source', value)} /><label><span className="sr-only">题材筛选</span><select aria-label="题材筛选" value={params.get('tag') || ''} onChange={event => change('tag', event.target.value)}><option value="">全部题材</option>{data?.tags.map(tag => <option key={tag} value={tag}>{tag}</option>)}</select></label><label><span className="sr-only">连载状态</span><select aria-label="连载状态" value={params.get('status') || ''} onChange={event => change('status', event.target.value)}><option value="">全部状态</option><option value="ongoing">连载中</option><option value="completed">已完结</option><option value="unknown">状态未标注</option></select></label>{filtered && <Link className="clear-filter" to="/" aria-label="清除筛选"><X size={15} /></Link>}</div></div>
      <SourceStateStrip sources={data?.sources} /><SyncNote meta={result?.meta} />
      {loading ? <Busy text={`正在同步${readerSite.genre}书目…`} /> : error && !data ? <Failure error={error} retry={reload} /> : data?.items.length ? <><div className="books-grid">{data.items.map(book => <BookCard key={book.id} book={book} hint={book.status === 'completed' ? '已完结' : undefined} />)}</div><div className="pagination"><button className="button secondary" disabled={data.page <= 1} onClick={() => change('page', String(data.page - 1))}><ChevronLeft size={16} />上一页</button><span>第 {data.page} / {data.pages} 页<small>共 {data.total} 本</small></span><button className="button secondary" disabled={data.page >= data.pages} onClick={() => change('page', String(data.page + 1))}>下一页<ChevronRight size={16} /></button></div></> : <Empty title="暂时没有找到这个故事" text="可以缩短书名、尝试作者名或清除筛选。搜索范围以各源当前返回的公开结果为准。"><Link to="/" className="button secondary">浏览全部书目</Link></Empty>}
      <p className="catalog-footnote">{data ? `当前${query ? '查询' : '发现'} ${query ? data.total : data.indexed} 条书源记录` : '公开书源索引'} · 支持四个书源的书籍链接直达 · 搜索范围以各源当前返回的公开结果为准</p>
    </section>
  </>;
}

function Detail() {
  const { id = '' } = useParams();
  const { result, loading, error, reload } = useResource<BookDetail>(`/api/book/${id}`);
  const book = result?.data;
  const [selected, setSelected] = useState(''), [filter, setFilter] = useState(''), [reverse, setReverse] = useState(false);
  const [starting, setStarting] = useState(false), [startError, setStartError] = useState('');
  const navigate = useNavigate();
  useEffect(() => { setSelected(''); setFilter(''); }, [id]);
  useEffect(() => { if (book?.volumes.length) setSelected(old => book.volumes.some(x => x.id === old) ? old : progressFor(id)?.volumeId && book.volumes.some(x => x.id === progressFor(id)?.volumeId) ? progressFor(id)!.volumeId : book.volumes[0].id); }, [book, id]);
  if (loading) return <Busy />;
  if (!book) return <><Failure error={error} retry={reload} />{sourceBookUrl(id)&&<a className="button secondary source-fallback" href={sourceBookUrl(id)} target="_blank" rel="noreferrer">前往源站查看此书<ExternalLink size={14} /></a>}</>;
  const progress = progressFor(id), saved = isSaved(id);
  const start = async (latest = false) => { const info = latest ? book.volumes.at(-1) : book.volumes[0]; if (!info) return; setStartError(''); setStarting(true); try { const { data } = await request<Volume>(`/api/book/${id}/volume/${info.id}`); const chapter = latest ? data.chapters.at(-1) : data.chapters[0]; if (!chapter) throw new Error('这一卷暂未返回章节'); if (chapter.restricted) throw new Error('此章节需在源站登录订阅，请使用下方源站入口'); navigate(`/read/${id}/${info.id}/${chapter.id}`); } catch (cause) { setStartError(message(cause)); } finally { setStarting(false); } };
  return <><Link to="/" className="back-link"><ArrowLeft size={15} />回到书房</Link><div className="book-detail"><div className="detail-cover"><Cover book={book} eager /></div><div className="detail-copy"><span className="eyebrow">A STORY WORTH KEEPING · NO.{book.id}</span><h1>{book.title}</h1><div className="author-line">{book.author || '作者未标注'}{book.illustrator && <span> / {book.illustrator} 绘</span>}</div><div className="tags">{book.tags.map(tag => <Link key={tag} to={`/?tag=${encodeURIComponent(tag)}`}>{tag}</Link>)}</div><p className="description">{book.description || '书源暂未提供简介。'}</p><SourceBadge book={book} inline /><div className="detail-dates"><span><Clock3 size={13} />源站更新 {dateLabel(book.updatedAt, true)}</span><span>{book.volumes.length} 个分卷</span></div><div className="detail-actions"><Link className="button secondary" to={`/book/${id}/preview`}><BookOpen size={16} />免登录试读</Link>{progress ? <Link className="button" to={`/read/${id}/${progress.volumeId}/${progress.chapterId}`}><BookOpen size={16} />继续阅读</Link> : <button className="button" onClick={() => void start()} disabled={starting || !book.volumes.length}><BookOpen size={16} />{starting ? '正在打开…' : '开始阅读'}</button>}<button className={`button secondary ${saved ? 'is-saved' : ''}`} onClick={() => toggleSaved(book)}>{saved ? <Check size={16} /> : <Bookmark size={16} />}{saved ? '已在书架' : '加入书架'}</button><button className="text-button" onClick={() => void start(true)} disabled={starting || !book.volumes.length}>读到最新<ArrowRight size={15} /></button></div>{progress && <small className="resume-detail">上次读到：{progress.chapterTitle} · {Math.round(progress.percent)}%</small>}{startError && <p className="inline-error" role="alert">{startError}</p>}<SourceSwitcher key={book.id} book={book} /></div></div><SyncNote meta={result?.meta} />
    <section className="chapter-section"><div className="section-heading"><div><span className="eyebrow">TABLE OF CONTENTS</span><h2>故事的目录</h2></div><div className="button-group"><button className="text-button" onClick={() => setReverse(x => !x)}><ArrowDown size={14} />{reverse ? '恢复正序' : '分卷倒序'}</button><button className="text-button" onClick={reload}><RefreshCw size={14} />刷新目录</button></div></div>{book.volumes.length ? <div className="toc-layout"><div className="volume-list" aria-label="选择分卷">{(reverse ? [...book.volumes].reverse() : book.volumes).map((vol, index) => <button key={vol.id} className={vol.id === selected ? 'active' : ''} onClick={() => setSelected(vol.id)}><small>{String(reverse ? book.volumes.length - index : index + 1).padStart(2, '0')}</small><span>{vol.title}</span><ChevronRight size={15} /></button>)}</div><div className="toc-main"><div className="chapter-search"><Search size={15} /><input aria-label="搜索当前卷章节" placeholder="在当前卷中寻找章节…" value={filter} onChange={event => setFilter(event.target.value)} /></div>{selected && <VolumeChapters key={selected} id={id} volumeId={selected} filter={filter} />}</div></div> : <Empty title="目录还在路上" text="书源暂未提供分卷，可以稍后刷新或前往源站查看。" />}</section><a className="source-link" href={book.sourceUrl} target="_blank" rel="noreferrer">在{sourceInfo(book.source || bookSource(book.id))?.name || '源站'}查看原页面<ExternalLink size={13} /></a></>;
}

function Preview() {
  const { id = '' } = useParams();
  const { result, error, loading, retry } = useResource<ReaderPreview>(`/api/preview/${id}`);
  const preview = result?.data;
  const source = sourceBookUrl(id);
  return <><Link className="back-link" to={`/book/${id}`}><ArrowLeft size={15} />返回书籍目录</Link>
    {loading ? <Busy text="正在打开这本书的试读…" /> : !preview ? <>
      <Failure error={error} retry={retry} />
      {source && <a className="button secondary" href={source} target="_blank" rel="noreferrer">查看源站<ExternalLink size={14} /></a>}
    </> : <article className="reader-article book-preview">
      <header><span className="eyebrow">免登录试读</span><Link to={`/book/${id}`}>{preview.bookTitle}</Link><h1>{preview.chapterTitle}</h1><div className="chapter-ornament">· · ·</div></header>
      <div className="chapter-body">{preview.paragraphs.map((text, index) => <p key={index}>{text}</p>)}</div>
      <div className="chapter-end">— 试读结束 —</div>
      <div className="reader-nav"><Link className="button" to={`/read/${id}/${preview.volumeId}/${preview.chapterId}`}>阅读完整章节<ArrowRight size={16} /></Link><a className="button secondary" href={preview.sourceUrl} target="_blank" rel="noreferrer">查看源站<ExternalLink size={14} /></a></div>
    </article>}
  </>;
}

function VolumeChapters({ id, volumeId, filter }: { id: string; volumeId: string; filter: string }) {
  const { result, loading, error, reload } = useResource<Volume>(`/api/book/${id}/volume/${volumeId}`);
  if (loading) return <Busy text="正在展开这一卷…" />;
  if (!result) return <Failure error={error} retry={reload} />;
  const progress = progressFor(id), chapters = result.data.chapters.filter(x => x.title.toLowerCase().includes(filter.trim().toLowerCase()));
  return <><SyncNote meta={result.meta} /><div className="chapter-links">{chapters.map((chapter, index) => chapter.restricted ? <a key={chapter.id} className="restricted-chapter" href={chapter.sourceUrl} target="_blank" rel="noreferrer"><small>VIP</small><span>{chapter.title}</span><ExternalLink size={14} /></a> : <Link key={chapter.id} className={progress?.chapterId === chapter.id ? 'last-read' : ''} to={`/read/${id}/${volumeId}/${chapter.id}`}><small>{String(index + 1).padStart(2, '0')}</small><span>{chapter.title}</span>{progress?.chapterId === chapter.id ? <Bookmark size={14} /> : <ChevronRight size={14} />}</Link>)}</div>{!chapters.length && <Empty title={filter ? '没有匹配的章节' : '这一卷暂未整理完成'} text={filter ? '换一个关键词试试。' : '稍后刷新目录，或前往源站查看。'} />}</>;
}

function Shelf({ recent = false }: { recent?: boolean }) {
  const saved = shelf(), reads = history(); const ids = (recent ? reads : saved).map(x => x.book.id).join(',');
  const { result, loading, error, reload } = useResource<{ items: Book[]; indexed: number }>(`/api/books?ids=${ids}`, true);
  const current = new Map(result?.data.items.map(x => [x.id, x]) || []);
  const [onlyUpdates, setOnlyUpdates] = useState(false);
  const items = (recent ? reads : saved).map(x => ({ ...x, book: current.get(x.book.id) || x.book }));
  const updated = (book: Book) => Boolean(book.updatedAt && Date.parse(book.updatedAt) > (progressFor(book.id)?.updatedAt || saved.find(x => x.book.id === book.id)?.savedAt || Date.now()));
  const visible = onlyUpdates ? items.filter(x => updated(x.book)) : items;
  return <><div className="page-heading"><span className="eyebrow">{recent ? 'YOUR READING TRAIL' : 'STORIES YOU KEEP'}</span><h1>{recent ? '阅读的足迹' : '我的书架'}<span className="count-pill">{items.length}</span></h1><p>{recent ? '每一段停留，都为下次留了书签。' : '喜欢的故事，值得留一个位置。书架与阅读进度保存在此浏览器。'}</p></div><div className="shelf-toolbar"><div className="sort-tabs"><button className={!onlyUpdates ? 'active' : ''} onClick={() => setOnlyUpdates(false)}>全部{recent ? '记录' : '收藏'}</button><button className={onlyUpdates ? 'active' : ''} onClick={() => setOnlyUpdates(true)}>有新更新 <span>{items.filter(x => updated(x.book)).length}</span></button></div><button className="text-button" onClick={reload} disabled={loading}><RefreshCw size={14} className={loading ? 'spin' : ''} />检查更新</button></div>{items.length > 0 && <><SyncNote meta={result?.meta} />{error && <p className="inline-error">检查更新失败，保留本地书架：{error}</p>}</>}{visible.length ? <div className="books-grid">{visible.map(item => <div key={item.book.id}><BookCard book={item.book} hint={updated(item.book) ? '有新更新' : undefined} />{progressFor(item.book.id) && <Link className="continue-link" to={`/read/${item.book.id}/${progressFor(item.book.id)!.volumeId}/${progressFor(item.book.id)!.chapterId}`}><BookOpen size={13} />继续 · {Math.round(progressFor(item.book.id)!.percent)}%<ArrowRight size={13} /></Link>}</div>)}</div> : <Empty title={onlyUpdates ? '暂时没有新的更新' : recent ? '故事还没有开始' : '书架上还有很多空位'} text={onlyUpdates ? '依照源站的更新时间，与收藏或最近阅读时间比较。' : '找到喜欢的小说，点一下书签，就能在这里再次相遇。'}><Link className="button" to="/">去发现故事<ArrowRight size={15} /></Link></Empty>}<div className="library-note"><CloudDownload size={19} /><div><strong>给书架留一份备份</strong><p>换浏览器前可导出书架和进度，在“书源与设置”中导入。</p></div><button className="button secondary" onClick={exportLibrary}><Download size={14} />导出备份</button></div></>;
}

function Reader({ settings, updateSettings }: { settings: Preferences; updateSettings: (value: Preferences) => void }) {
  const { id = '', vid = '', cid = '' } = useParams(); const navigate = useNavigate();
  const { result, loading, error, authRequired, reload } = useResource<Chapter>(`/api/book/${id}/chapter/${cid}`);
  const bookData = useResource<BookDetail>(`/api/book/${id}`), volumeData = useResource<Volume>(`/api/book/${id}/volume/${vid}`);
  const [showSettings, setShowSettings] = useState(false), [showToc, setShowToc] = useState(false), [switching, setSwitching] = useState(false), [switchError, setSwitchError] = useState(''), [percent, setPercent] = useState(0);
  const article = useRef<HTMLElement>(null), restored = useRef(''), lastPercent = useRef(0), persistTimer = useRef(0);
  const book = bookData.result?.data, chapter = result?.data, vol = volumeData.result?.data;
  const measuredChapter=useRef('');
  useEffect(()=>{const key=id+'|'+cid;if(chapter&&!loading&&measuredChapter.current!==key){measuredChapter.current=key;recordFeature('chapter-open');}},[id,cid,chapter,loading]);
  const chapterIndex = vol?.chapters.findIndex(x => x.id === cid) ?? -1;
  const volumeIndex = book?.volumes.findIndex(x => x.id === vid) ?? -1;
  const canPrevious = chapterIndex > 0 || volumeIndex > 0, canNext = Boolean(vol && chapterIndex >= 0 && (chapterIndex < vol.chapters.length - 1 || (book && volumeIndex < book.volumes.length - 1)));
  const adjacent = useCallback(async (delta: number) => {
    if (!vol || !book || switching) return;
    setSwitching(true); setSwitchError('');
    try { let target = vol.chapters[chapterIndex + delta], targetVid = vid;
      if (!target) { const nextVol = book.volumes[volumeIndex + delta]; if (!nextVol) return; const { data } = await request<Volume>(`/api/book/${id}/volume/${nextVol.id}`); target = delta < 0 ? data.chapters.at(-1)! : data.chapters[0]; targetVid = nextVol.id; }
      if (!target) throw new Error('相邻分卷暂未返回章节'); if (target.restricted) throw new Error('此章节需在源站登录订阅，可通过下方源站入口阅读'); navigate(`/read/${id}/${targetVid}/${target.id}`);
    } catch (cause) { setSwitchError(message(cause)); } finally { setSwitching(false); }
  }, [vol, book, switching, chapterIndex, volumeIndex, vid, id, navigate]);
  useEffect(() => { setShowToc(false); setSwitchError(''); restored.current = ''; setPercent(0); }, [cid]);
  useEffect(() => {
    if (!chapter || !book || chapter.volumeId !== vid || !article.current) return;
    const old = progressFor(id), savedPercent = old?.chapterId === cid ? Math.min(100, Math.max(0, old.percent)) : 0;
    let active = true; const savedKey = `${id}:${cid}`;
    const measure = () => { const node = article.current; if (!node) return; const start = node.getBoundingClientRect().top + scrollY - 100; const distance = Math.max(1, node.scrollHeight - innerHeight + 140); const value = Math.max(0, Math.min(100, (scrollY - start) / distance * 100)); lastPercent.current = value; setPercent(value); };
    const persist = () => saveProgress({ book, volumeId: vid, chapterId: cid, chapterTitle: chapter.title, percent: lastPercent.current, updatedAt: Date.now() });
    const onScroll = () => { measure(); clearTimeout(persistTimer.current); persistTimer.current = window.setTimeout(persist, 500); };
    const restore = () => { if (!active || !article.current || restored.current === savedKey) return; const node = article.current; const start = node.getBoundingClientRect().top + scrollY - 100; const distance = Math.max(1, node.scrollHeight - innerHeight + 140); window.scrollTo({ top: savedPercent ? Math.max(0, start + distance * savedPercent / 100) : 0, behavior: 'instant' }); restored.current = savedKey; measure(); persist(); window.addEventListener('scroll', onScroll, { passive: true }); };
    const images = Array.from(article.current.querySelectorAll('img')); const loadingImages = images.filter(image => !image.complete);
    let timer = 0;
    if (!loadingImages.length || savedPercent === 0) timer = window.setTimeout(restore, 80);
    else { void Promise.all(loadingImages.map(image => new Promise(resolve => { image.addEventListener('load', resolve, { once: true }); image.addEventListener('error', resolve, { once: true }); }))).then(restore); timer = window.setTimeout(restore, 5000); }
    window.addEventListener('pagehide', persist);
    return () => { active = false; clearTimeout(timer); clearTimeout(persistTimer.current); window.removeEventListener('scroll', onScroll); window.removeEventListener('pagehide', persist); if (restored.current === savedKey) persist(); };
  }, [chapter, book, cid, id, vid]);
  useEffect(() => { const keyboard = (event: KeyboardEvent) => { const target = event.target as HTMLElement; if (event.altKey || event.ctrlKey || event.metaKey || /^(INPUT|SELECT|TEXTAREA|BUTTON)$/.test(target.tagName) || showSettings || showToc) return; if (event.key === 'ArrowLeft' && canPrevious) { event.preventDefault(); void adjacent(-1); } if (event.key === 'ArrowRight' && canNext) { event.preventDefault(); void adjacent(1); } }; window.addEventListener('keydown', keyboard); return () => window.removeEventListener('keydown', keyboard); }, [adjacent, canPrevious, canNext, showSettings, showToc]);
  if (authRequired) return <><Link className="back-link" to={`/book/${id}`}><ArrowLeft size={15} />返回书籍目录</Link><LoginRequiredPanel bookId={id} /></>;
  if (loading || bookData.loading) return <Busy text="正在打开这一章…" />;
  if (!chapter || !book) return <><Link className="back-link" to={`/book/${id}`}><ArrowLeft size={15} />返回书籍目录</Link><Failure error={error || bookData.error} retry={() => { reload(); bookData.reload(); }} />{book && <a className="button secondary" href={book.sourceUrl} target="_blank" rel="noreferrer">前往源站<ExternalLink size={14} /></a>}</>;
  if (chapter.volumeId !== vid) return <Failure error="此章节不属于链接中的分卷，请从书籍目录重新打开。" />;
  return <div className={`reader paper-${settings.paper}`} style={{ '--reader-size': `${settings.fontSize}px`, '--reader-leading': settings.lineHeight, '--reader-width': `${settings.width}px` } as CSSProperties}>
    <div className="reader-toolbar"><Link to={`/book/${id}`} className="reader-back" aria-label="返回书籍目录"><ArrowLeft size={18} /><span>{book.title}</span></Link><div className="reader-tools"><button className="icon-button" aria-label="章节目录" onClick={() => setShowToc(x => !x)}><Library size={18} /></button><button className="icon-button" aria-label="阅读设置" onClick={() => setShowSettings(x => !x)}><Settings2 size={18} /></button><button className="icon-button" aria-label={isSaved(id) ? '移出书架' : '加入书架'} onClick={() => toggleSaved(book)}><Bookmark size={18} fill={isSaved(id) ? 'currentColor' : 'none'} /></button></div></div>
    <div className="reading-progress" style={{ width: `${percent}%` }} />
    {showSettings && <section className="reader-settings" aria-label="阅读设置面板"><div className="panel-heading"><strong>把阅读调成喜欢的样子</strong><button className="icon-button" aria-label="关闭阅读设置" onClick={() => setShowSettings(false)}><X size={16} /></button></div><div className="paper-options">{[['paper','暖纸'],['white','白昼'],['night','夜读']].map(([value,label]) => <button key={value} className={`paper-swatch swatch-${value} ${settings.paper === value ? 'active' : ''}`} onClick={() => updateSettings({ ...settings, paper: value as Preferences['paper'] })}>{label}</button>)}</div><label>字号 <span>{settings.fontSize}px</span><input aria-label="阅读字号" type="range" min="16" max="30" value={settings.fontSize} onChange={event => updateSettings({ ...settings, fontSize: Number(event.target.value) })} /></label><label>行间距 <span>{settings.lineHeight.toFixed(2)}</span><input aria-label="阅读行间距" type="range" min="1.5" max="2.5" step="0.05" value={settings.lineHeight} onChange={event => updateSettings({ ...settings, lineHeight: Number(event.target.value) })} /></label><label>页面宽度 <span>{settings.width}px</span><input aria-label="阅读页面宽度" type="range" min="560" max="960" step="40" value={settings.width} onChange={event => updateSettings({ ...settings, width: Number(event.target.value) })} /></label><button className="button secondary" onClick={() => updateSettings({ ...settings, serif: !settings.serif })}>{settings.serif ? '切换为黑体' : '切换为宋体'}</button><small>设置会保存在此浏览器</small></section>}
    {showToc && <section className="reader-toc" aria-label="阅读目录面板"><div className="panel-heading"><strong>本卷目录</strong><button className="icon-button" aria-label="关闭章节目录" onClick={() => setShowToc(false)}><X size={16} /></button></div><select aria-label="切换分卷" value={vid} onChange={async event => { setSwitchError(''); try { const nextVid = event.target.value; const { data } = await request<Volume>(`/api/book/${id}/volume/${nextVid}`); if (!data.chapters.length) throw new Error('这一卷暂未返回章节'); navigate(`/read/${id}/${nextVid}/${data.chapters[0].id}`); } catch (cause) { setSwitchError(message(cause)); } }}>{book.volumes.map(volume => <option key={volume.id} value={volume.id}>{volume.title}</option>)}</select>{volumeData.error && <p className="inline-error">{volumeData.error}</p>}{vol?.chapters.map(item => <Link key={item.id} className={item.id === cid ? 'active' : ''} to={`/read/${id}/${vid}/${item.id}`}>{item.title}{item.id === cid && <Bookmark size={13} />}</Link>)}</section>}
    <article ref={article} className={`reader-article ${settings.serif ? 'serif' : ''}`}><header><Link to={`/book/${id}`}>{book.title}</Link><SourceBadge book={book} inline /><span>{vol?.title || book.volumes.find(x => x.id === vid)?.title}</span><h1>{chapter.title}</h1><div className="chapter-ornament">· · ·</div></header><SyncNote meta={result.meta} /><div className="chapter-body">{chapter.blocks.map((block,index) => block.type === 'text' ? <p key={index}>{block.text}</p> : <ReaderImage key={index} src={block.src} alt={block.alt} />)}</div><div className="chapter-end">— 本章完 —</div><div className="reader-nav"><button className="button secondary" disabled={!canPrevious || switching} onClick={() => void adjacent(-1)}><ChevronLeft size={16} />上一章</button><Link className="text-button" to={`/book/${id}`}><Library size={16} />目录</Link><button className="button" disabled={!canNext || switching} onClick={() => void adjacent(1)}>{switching ? '加载中…' : '下一章'}<ChevronRight size={16} /></button></div>{switchError && <p className="inline-error" role="alert">{switchError}</p>}{volumeData.error && <p className="inline-error">相邻章节导航暂不可用：{volumeData.error} <button className="text-button" onClick={volumeData.reload}>重试目录</button></p>}<div className="reader-bottom"><button className="text-button" onClick={() => downloadFile(`${book.title}-${chapter.title}.txt`, `${book.title}\n${vol?.title || ''}\n${chapter.title}\n\n${chapter.blocks.filter(block => block.type === 'text').map(block => block.type === 'text' ? block.text : '').join('\n\n')}\n\n来源：${chapter.sourceUrl}`)}><Download size={13} />保存本章 TXT</button><a href={chapter.sourceUrl} target="_blank" rel="noreferrer">查看源站<ExternalLink size={12} /></a></div></article><div className="reader-status"><span>{Math.round(percent)}% · {result.meta.offline ? '浏览器缓存' : '阅读进度自动保存'}</span><span>← / → 切换章节</span></div>
  </div>;
}
function ReaderImage({ src, alt }: { src: string; alt: string }) { const [failed, setFailed] = useState(false), [retry, setRetry] = useState(0); return <figure>{failed ? <div className="image-error"><BookOpen size={24} /><span>这张插图暂时没有加载成功</span><button className="text-button" onClick={() => { setFailed(false); setRetry(x => x + 1); }}>重新加载</button></div> : <img key={retry} src={src} alt={alt} onError={() => setFailed(true)} />}</figure>; }

function Sources() { return <SourceSettings />; }

export default function App() {
  useLibrary(); const location = useLocation(); const reader = location.pathname.startsWith('/read/');
  const { installed } = usePwa();
  const appCenterLabel = installed ? '应用与更新' : '安装书房';
  const [settings, setSettings] = useState(preferences);
  const updateSettings = (value: Preferences) => { setSettings(value); setPreferences(value); };
  const [activeTheme,setActiveTheme]=useSiteAppearance(settings.theme);
  useEffect(() => { document.documentElement.dataset.theme = activeTheme; }, [activeTheme]);
  useEffect(()=>{const sync=()=>setSettings(preferences());window.addEventListener('novel-library',sync);return()=>window.removeEventListener('novel-library',sync);},[]);
  useEffect(() => { if (!reader) window.scrollTo({ top: 0, behavior: 'instant' }); }, [location.pathname, location.search, reader]);
  useEffect(() => { document.title = `${reader ? '阅读中' : location.pathname === '/shelf' ? '我的书架' : location.pathname === '/history' ? '阅读足迹' : location.pathname === '/install' ? appCenterLabel : location.pathname === '/login' ? '账户登录' : readerSite.title} · ${readerSite.brand}`; }, [location.pathname, reader, appCenterLabel]);
  const themeButton = (className: string, label = false) => <button type="button" className={className} aria-label={activeTheme === 'dark' ? '切换浅色主题' : '切换深色主题'} title={activeTheme === 'dark' ? '切换浅色主题' : '切换深色主题'} onClick={() => setActiveTheme(activeTheme === 'dark' ? 'light' : 'dark')}>{activeTheme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}{label && <span>主题</span>}</button>;
  const allShelf = shelf().length;
  return <div className={`app ${reader ? 'reading' : ''}`}><aside className="sidebar"><Link to="/" className="brand"><img src="/book.svg" alt="" /><span><strong>Yukino <em>{readerSite.brandShort}</em></strong><small>把故事，读成日常。</small></span></Link><span className="nav-label">你的书房 / LIBRARY</span><nav aria-label="书房导航"><NavLink to="/" end><Home size={18} /><span>发现故事</span></NavLink><NavLink to="/shelf"><BookMarked size={18} /><span>我的书架</span><small>{allShelf}</small></NavLink><NavLink to="/history"><History size={18} /><span>阅读足迹</span></NavLink><NavLink to="/sources"><Settings2 size={18} /><span>书源与设置</span></NavLink><NavLink to="/install">{installed ? <RefreshCw size={18} /> : <Download size={18} />}<span>{appCenterLabel}</span></NavLink>{themeButton("reader-hosted-action reader-nav-theme")}</nav><div className="sidebar-note"><BookOpen size={26} strokeWidth={1.1} /><p>世界很大，<br />书里还有另一个。</p><span>HAPPY READING, ALWAYS.</span></div><div className="sidebar-bottom"><small>{readerSite.host}</small></div></aside><div className="main"><header className="topbar"><Link to="/" className="mobile-brand"><img src="/book.svg" alt="" />{readerSite.title}</Link><span className="breadcrumb"><BookOpen size={14} />Yukino 的阅读角落<span>/</span><strong>{location.pathname === '/shelf' ? '我的书架' : location.pathname === '/sources' ? '书源与设置' : location.pathname === '/history' ? '阅读足迹' : location.pathname === '/install' ? appCenterLabel : location.pathname === '/login' ? '账户登录' : readerSite.title}</strong></span><InstallControl /><AccountControl /><button className="icon-button" aria-label={activeTheme === 'dark' ? '切换浅色主题' : '切换深色主题'} onClick={() => setActiveTheme(activeTheme === 'dark' ? 'light' : 'dark')}>{activeTheme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}</button></header><main className="content"><AppNotices /><LibraryMigration /><LoginNotice /><Routes><Route path="/" element={<Discover />} /><Route path="/book/:id" element={<Detail />} /><Route path="/book/:id/preview" element={<Preview key={location.pathname} />} /><Route path="/shelf" element={<Shelf />} /><Route path="/history" element={<Shelf recent />} /><Route path="/sources" element={<Sources />} /><Route path="/migration" element={<MigrationPage />} /><Route path="/install" element={<InstallPage />} /><Route path="/login" element={<LoginPage />} /><Route path="/read/:id/:vid/:cid" element={<Reader settings={{ ...settings, theme: activeTheme }} updateSettings={updateSettings} />} /><Route path="*" element={<Empty title="这一页还没有写下故事" text="回到书房，重新挑一本吧。"><Link to="/" className="button">回到书房</Link></Empty>} /></Routes>{persistenceFailed() && <p className="storage-warning" role="alert">当前浏览器无法保存本地数据，离开前请导出书架与进度。</p>}</main>{!reader && <footer><span>{readerSite.upperBrand}<span className="footer-dot">✦</span>给日常留一点想象。</span><Link to="/sources">书源与数据说明<ArrowUpRight /></Link></footer>}</div><nav className="mobile-nav" aria-label="手机书房导航"><NavLink to="/" end><Home size={19} />发现</NavLink><NavLink to="/shelf"><BookMarked size={19} />书架</NavLink><NavLink to="/history"><History size={19} />足迹</NavLink><NavLink to="/sources"><Settings2 size={19} />设置</NavLink><NavLink className="reader-hosted-action" to="/install" aria-label={appCenterLabel}><Download size={19} />安装</NavLink>{themeButton("reader-hosted-action reader-nav-theme", true)}</nav></div>;
}
function ArrowUpRight() { return <ExternalLink size={11} />; }
