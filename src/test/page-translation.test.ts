// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {waitFor} from '@testing-library/react';
import {startPageTranslation} from '../../shared/i18n/client.mjs';

let stop: (()=>void)|undefined;
afterEach(()=>{stop?.();document.body.replaceChildren();sessionStorage.clear();document.cookie='yukino_language=; Max-Age=0; Path=/';vi.unstubAllGlobals();});
const select=()=>document.querySelector<HTMLSelectElement>('[data-yukino-language] select')!;
const choose=(value:string)=>{select().value=value;select().dispatchEvent(new Event('change'));};

it('translates refreshed article text, restores originals and leaves editable text and code intact',async()=>{
  document.body.innerHTML='<header class="nav-tools"></header><h1>首页</h1><article><h2>今天发布新的科学发现</h2></article><input value="私人输入"><pre>不要翻译代码</pre>';
  const fetcher=vi.fn(async(_url:string,opts:RequestInit)=>{
    const {items}=JSON.parse(opts.body as string);
    return Response.json({translations:items.map((i:any)=>'English '+i.text)});
  });
  vi.stubGlobal('fetch',fetcher);
  stop=startPageTranslation();choose('en');
  await waitFor(()=>expect(document.querySelector('h1')?.textContent).toBe('Home'));
  await waitFor(()=>expect(document.querySelector('h2')?.textContent).toBe('English 今天发布新的科学发现'));
  document.querySelector('h2')!.textContent='新闻来源刚刚更新标题';
  await waitFor(()=>expect(document.querySelector('h2')?.textContent).toBe('English 新闻来源刚刚更新标题'));
  choose('original');
  expect(document.querySelector('h2')?.textContent).toBe('新闻来源刚刚更新标题');
  expect(document.querySelector('h1')?.textContent).toBe('首页');
  expect(document.querySelector('input')?.value).toBe('私人输入');
  expect(document.querySelector('pre')?.textContent).toBe('不要翻译代码');
  expect(fetcher.mock.calls.flatMap(([,o])=>JSON.parse(o.body as string).items).every((x:any)=>!x.text.includes('私人输入')&&!x.text.includes('不要翻译代码'))).toBe(true);
});

it('does not overwrite a newer language choice when an earlier translation finishes',async()=>{
  document.body.innerHTML='<header class="nav-tools"></header><p>一段需要翻译的公开文字</p>';
  let finish!:(r:Response)=>void;
  vi.stubGlobal('fetch',vi.fn(()=>new Promise(r=>{finish=r;})));
  stop=startPageTranslation();choose('en');
  await waitFor(()=>expect(finish).toBeTypeOf('function'));
  choose('original');
  finish(Response.json({translations:['An earlier result']}));
  await new Promise(r=>setTimeout(r,50));
  expect(document.querySelector('p')?.textContent).toBe('一段需要翻译的公开文字');
});

it('continues the newly selected language when an obsolete request fails',async()=>{
  document.body.innerHTML='<header class="nav-tools"></header><p>测试语言切换时失败的请求</p>';
  let failFirst!:(error:Error)=>void;
  const fetcher=vi.fn().mockImplementationOnce(()=>new Promise((_,reject)=>{failFirst=reject;}))
    .mockImplementation(async()=>Response.json({translations:['日本語の新しい翻訳']}));
  vi.stubGlobal('fetch',fetcher);
  vi.spyOn(console,'warn').mockImplementation(()=>{});
  stop=startPageTranslation();choose('en');
  await waitFor(()=>expect(failFirst).toBeTypeOf('function'));
  choose('ja');
  // A rate response is terminal for the obsolete transport request.
  failFirst(Object.assign(new Error('obsolete'),{status:429}));
  await waitFor(()=>expect(document.querySelector('p')?.textContent).toBe('日本語の新しい翻訳'));
});
