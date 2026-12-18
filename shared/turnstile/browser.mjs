export async function requestHumanProof(mount, action, configUrl, signal) {
  // This function is also serialized into the shared PWA bundle; keep it self-contained.
  const lang = (document.documentElement?.lang || 'zh').toLowerCase().split('-')[0];
  const strings = {
    zh:['安全验证','完成下方 Cloudflare 验证后继续当前操作。','取消','已取消人机验证。','人机验证暂时无法连接，请检查网络后重试。','人机验证失败，请重新验证后再提交。','人机验证已过期，请重试。'],
    en:['Security check','Complete the Cloudflare check below to continue.','Cancel','Verification canceled.','Cannot connect to verification. Check your connection and retry.','Verification failed. Submit again to retry.','Verification expired. Please try again.'],
    ja:['セキュリティ認証','下の Cloudflare 認証を完了すると続行できます。','キャンセル','認証をキャンセルしました。','認証サービスに接続できません。接続を確認して再試行してください。','認証に失敗しました。もう一度お試しください。','認証の有効期限が切れました。もう一度お試しください。'],
  };
  const [title, intro, cancelLabel, canceled, offline, failed, expired] = strings[lang] || strings.en;
  const unavailable = () => new Error(offline);
  const timeoutSignal = AbortSignal.timeout(6500);
  const requestSignal = signal ? AbortSignal.any([timeoutSignal,signal]) : timeoutSignal;
  let config;
  try {
    const response = await fetch(configUrl, {cache:'no-store',credentials:'omit',signal:requestSignal});
    // A browser asset can propagate before its API. The server remains the enforcement point.
    if (response.status === 404 || response.ok && !response.headers.get('Content-Type')?.includes('application/json')) return undefined;
    if (!response.ok) throw unavailable();
    config = await response.json();
  } catch { throw unavailable(); }
  if (signal?.aborted || config.action !== action || config.required && !config.enabled) throw unavailable();
  if (!config.enabled) return undefined;
  if (!mount || typeof config.siteKey !== 'string') throw unavailable();
  const api = window;
  const focusBefore = document.activeElement;
  const node = (tag, label, style) => {
    const el = document.createElement(tag);
    if (label) el.textContent = label;
    Object.assign(el.style, style);
    return el;
  };
  const dark = (document.documentElement.dataset.theme || '').toLowerCase() === 'dark' ||
    (!document.documentElement.dataset.theme && Boolean(api.matchMedia?.('(prefers-color-scheme: dark)').matches));
  const palette = dark
    ? {text:'#ecf4ff',muted:'#bfcee2',accent:'#b6d7ff',blue:'#243d62',line:'#385577',panel:'#182a42'}
    : {text:'#183052',muted:'#465d7a',accent:'#2357a7',blue:'#e3edff',line:'#bfcfe6',panel:'#f5f9ff'};
  const card = node('section', '', {boxSizing:'border-box',display:'grid',gap:'12px',maxWidth:'100%',
    marginBlock:'8px',padding:'14px',borderRadius:'16px',border:'1px solid '+palette.line,
    background:palette.panel,color:palette.text,fontFamily:'system-ui, sans-serif',textAlign:'start'});
  card.setAttribute('aria-label',title);
  card.dataset.yukinoVerification = action;
  const header = node('div','',{display:'flex',alignItems:'flex-start',gap:'12px',justifyContent:'space-between',flexWrap:'wrap'});
  const copy = node('div','',{display:'grid',gap:'3px',minWidth:'0'});
  const brand = node('span','YUKINO',{fontWeight:'700',color:palette.accent,fontSize:'10px',letterSpacing:'.14em',lineHeight:'1.5'});
  const heading = node('h3',title,{fontSize:'16px',margin:'0',lineHeight:'1.4',fontWeight:'700',color:palette.text});
  copy.append(brand,heading);
  const button = node('button',cancelLabel,{cursor:'pointer',display:'inline-flex',justifyContent:'center',alignItems:'center',
    fontSize:'13px',lineHeight:'1.4',fontWeight:'600',width:'auto',minHeight:'36px',padding:'6px 12px',
    border:'1px solid '+palette.line,borderRadius:'12px',background:palette.blue,color:palette.accent,margin:'0'});
  button.type = 'button';
  header.append(copy,button);
  const description = node('p',intro,{margin:'0',fontSize:'13px',lineHeight:'1.55',color:palette.muted});
  const target = node('div','',{width:'100%',minWidth:'0',minHeight:'66px'});
  target.dataset.yukinoTurnstile = '';
  card.append(header,description,target);
  mount.append(card);

  return await new Promise((resolve,reject) => {
    let widget, settled=false;
    const done = (token,err) => {
      if (settled) return;
      settled=true;
      clearTimeout(timeout);
      signal?.removeEventListener('abort',abort);
      if (widget !== undefined) try { api.turnstile.remove(widget); } catch { /* no reusable proofs */ }
      const returnFocus = card.contains(document.activeElement);
      card.remove();
      if (returnFocus && focusBefore instanceof HTMLElement && focusBefore.isConnected) focusBefore.focus({preventScroll:true});
      if (err) reject(err); else resolve(token);
    };
    const abort = () => done(undefined,unavailable());
    const timeout = setTimeout(() => {
      console.warn('[turnstile]',action,'widget-timeout');
      done(undefined,new Error(expired));
    },90000);
    button.addEventListener('click',()=>done(undefined,new Error(canceled)),{once:true});
    signal?.addEventListener('abort',abort,{once:true});
    if (signal?.aborted) { abort();return; }

    const render = () => {
      if (settled) return;
      try {
        widget = api.turnstile.render(target,{sitekey:config.siteKey,action,appearance:'always',execution:'execute',
          size:target.getBoundingClientRect().width<300?'compact':'flexible',theme:'auto',language:'auto','response-field':false,
          callback:token=>done(token), 'error-callback':code=>{
            const safeCode=/^\d{1,8}$/.test(String(code))?String(code):'unknown';
            console.warn('[turnstile]',action,'widget-error',safeCode);
            done(undefined,new Error(failed));
          }, 'expired-callback':()=>done(undefined,new Error(expired)), 'timeout-callback':()=>done(undefined,new Error(expired))});
        if (settled) api.turnstile.remove(widget);
        else api.turnstile.execute(widget);
      } catch { abort(); }
    };

    if (api.turnstile?.render) { render();return; }
    if (!api.__yukinoTurnstileScript) api.__yukinoTurnstileScript = new Promise((ready,rejectLoad) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      const fail = () => {
        clearTimeout(loadTimeout);
        script.remove();
        rejectLoad(unavailable());
      };
      const loadTimeout = setTimeout(fail,7000);
      script.onload = () => { clearTimeout(loadTimeout); api.turnstile?.render ? ready() : fail(); };
      script.onerror = fail;
      document.head.append(script);
    }).catch(error => {delete api.__yukinoTurnstileScript; throw error;});
    api.__yukinoTurnstileScript.then(render,abort);
  });
}
