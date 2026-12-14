const endpoint = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
const busy = () => ({status:503,error:'人机验证暂不可用，请稍后重试。'});
const denied = () => ({status:403,error:'人机验证未通过，请重新验证后再提交。'});
const nonempty = value => typeof value === 'string' && value.trim().length > 0;
export function publicHumanConfig(env, action) {
  // The staged rollout is complete. Existing staged installations now enforce proofs.
  const required = env.TURNSTILE_MODE === 'required' || env.TURNSTILE_MODE === 'staged';
  if (!(required || env.TURNSTILE_MODE === 'staged') || !nonempty(env.TURNSTILE_SITE_KEY) || !nonempty(env.TURNSTILE_SECRET_KEY)) return {action,enabled:false,required};
  return {action,enabled:true,required,siteKey:env.TURNSTILE_SITE_KEY.trim()};
}
export async function checkHuman(env, {action,hostname,token}, fetcher = fetch) {
  const config = publicHumanConfig(env,action);
  if (!config.enabled) return config.required ? busy() : null;
  if (token === undefined && !config.required) return null;
  if (!nonempty(token) || token.length > 2048) return denied();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6500);
  try {
    // Older Workers compatibility dates reject redirect:error before sending the request.
    // Manual mode never forwards the secret, and any 3xx is rejected below.
    const result = await fetcher(endpoint,{
      method:'POST',redirect:'manual',
      headers:{'Content-Type':'application/json'},
      body:JSON.stringify({secret:env.TURNSTILE_SECRET_KEY.trim(),response:token}),
      signal:controller.signal,
    });
    if (!result.ok) {
      console.warn('[turnstile]',action,'upstream-http',result.status);
      return busy();
    }
    const verified = await result.json();
    if (verified?.success !== true || verified.action !== action || typeof verified.hostname !== 'string' || !hostname(verified.hostname)) return denied();
    return null;
  } catch {
    console.warn('[turnstile]',action,controller.signal.aborted?'request-timeout':'request-failed');
    return busy();
  } finally { clearTimeout(timeout); }
}
export function loginHost(hostname) {
  return ['yukino.bond','www.yukino.bond','user.yukino.bond','ln.yukino.bond','novel.yukino.bond','comic.yukino.bond','cinema.yukino.bond','blog.yukino.bond','box.yukino.bond','links.yukino.bond','about.yukino.bond','uses.yukino.bond','changelog.yukino.bond','friends.yukino.bond','rss.yukino.bond','lab.yukino.bond','games.yukino.bond','focus.yukino.bond','news.yukino.bond','cr.yukino.bond','f1.yukino.bond','ip.yukino.bond','tools.yukino.bond','draw.yukino.bond'].includes(hostname);
}
