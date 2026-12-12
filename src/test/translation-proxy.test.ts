// @vitest-environment node
import {afterEach,expect,it,vi} from 'vitest';
import {onRequest} from '../../functions/api/page-translation';
import {translateTexts} from '../../shared/i18n/transport.mjs';
afterEach(()=>vi.unstubAllGlobals());
const items=[{text:'公开的新闻标题',source:'zh',target:'en'}];
const request=(origin='https://news.yukino.bond',extra={})=>new Request('https://www.yukino.bond/api/page-translation',{
  method:'POST',headers:{Origin:origin,'Content-Type':'application/json',Cookie:'private=session',Authorization:'Bearer private'},body:JSON.stringify({items}),...extra,
});
it('forwards only translation input to the fixed site service and excludes account headers',async()=>{
  const fetcher=vi.fn(async()=>Response.json({translations:['Public news headline']}));vi.stubGlobal('fetch',fetcher);
  const response=await onRequest({request:request()});
  expect(response.status).toBe(200);
  expect(response.headers.get('Access-Control-Allow-Origin')).toBe('https://news.yukino.bond');
  const [url,opts]=fetcher.mock.calls[0] as any;
  expect(url).toBe('https://tools.yukino.bond/lab/api/translate');
  expect(new Headers(opts.headers).has('Cookie')).toBe(false);
  expect(new Headers(opts.headers).has('Authorization')).toBe(false);
  expect(opts.redirect).toBe('manual');
});
it('rejects unrelated origins, oversized input and redirects',async()=>{
  const fetcher=vi.fn(async()=>new Response(null,{status:302,headers:{Location:'https://outside.invalid/'}}));vi.stubGlobal('fetch',fetcher);
  expect((await onRequest({request:request('https://outside.invalid')})).status).toBe(403);
  expect((await onRequest({request:request(undefined,{body:'a'.repeat(18001)})})).status).toBe(413);
  expect(fetcher).not.toHaveBeenCalled();
  expect((await onRequest({request:request()})).status).toBe(503);
});
it('tries the fixed fallback on transport failure but respects service rate limits',async()=>{
  const fetcher=vi.fn().mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(Response.json({translations:['Public news headline']}));
  vi.stubGlobal('fetch',fetcher);
  expect(await translateTexts(items)).toEqual(['Public news headline']);
  expect(fetcher.mock.calls.map(c=>c[0])).toEqual(['https://tools.yukino.bond/lab/api/translate','https://www.yukino.bond/api/page-translation']);
  fetcher.mockReset().mockResolvedValue(new Response(null,{status:429}));
  await expect(translateTexts(items)).rejects.toMatchObject({status:429});
  expect(fetcher).toHaveBeenCalledTimes(1);
});
