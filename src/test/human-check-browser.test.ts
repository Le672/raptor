// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {requestHumanProof} from '../../shared/turnstile/browser.mjs';

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();vi.restoreAllMocks();delete (window as any).turnstile;});

function setup() {
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({enabled:true,required:true,siteKey:'public-widget-key',action:'portal_login'})));
  let options:any;
  const remove=vi.fn();
  const api={render:vi.fn((_mount:any,opts:any)=>{options=opts;return 'widget';}),execute:vi.fn(),remove};
  (window as any).turnstile=api;
  return {api,options:()=>options,mount:document.createElement('div')};
}

it('keeps the challenge visible and removes it after a successful proof',async()=>{
  const {api,options,mount}=setup();
  const pending=requestHumanProof(mount,'portal_login','/api/human-check');
  await vi.waitFor(()=>expect(api.execute).toHaveBeenCalledWith('widget'));
  expect(options().appearance).toBe('always');
  expect(options().language).toBe('auto');
  options().callback('one-time-proof');
  expect(await pending).toBe('one-time-proof');
  expect(api.remove).toHaveBeenCalledExactlyOnceWith('widget');
});

it('logs only the action and bounded numeric widget error, then permits a fresh retry',async()=>{
  const {api,options,mount}=setup();
  const warn=vi.spyOn(console,'warn').mockImplementation(()=>{});
  const pending=requestHumanProof(mount,'portal_login','/api/human-check');
  const rejected=expect(pending).rejects.toThrow('人机验证失败');
  await vi.waitFor(()=>expect(api.execute).toHaveBeenCalled());
  options()['error-callback']('110200');
  await rejected;
  expect(warn.mock.calls).toEqual([['[turnstile]','portal_login','widget-error','110200']]);
  expect(api.remove).toHaveBeenCalledExactlyOnceWith('widget');
});

it('shows a Yukino card with localized copy, embedded widget and a cancel action',async()=>{
  const {api,mount}=setup();
  document.documentElement.lang='ja';
  const pending=requestHumanProof(mount,'portal_login','/api/human-check');
  const rejected=expect(pending).rejects.toThrow('認証をキャンセルしました');
  await vi.waitFor(()=>expect(api.execute).toHaveBeenCalled());
  expect(mount.querySelector('h3')?.textContent).toBe('セキュリティ認証');
  expect(mount.textContent).toContain('YUKINO');
  expect(api.render.mock.calls[0][0]).toBe(mount.querySelector('[data-yukino-turnstile]'));
  expect(mount.querySelector('button')?.textContent).toBe('キャンセル');
  mount.querySelector('button')?.click();
  await rejected;
  expect(mount.childElementCount).toBe(0);
  expect(api.remove).toHaveBeenCalledExactlyOnceWith('widget');
  document.documentElement.lang='';
});

it('never shows an extra verification card when the server disables a widget',async()=>{
  const {api,mount}=setup();
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({enabled:false,required:false,action:'portal_login'})));
  expect(await requestHumanProof(mount,'portal_login','/api/human-check')).toBeUndefined();
  expect(mount.childElementCount).toBe(0);
  expect(api.render).not.toHaveBeenCalled();
});

it('does not mount a second visual widget if its caller has already aborted',async()=>{
  const {api,mount}=setup();
  const controller=new AbortController();
  const req=requestHumanProof(mount,'portal_login','/api/human-check',controller.signal);
  controller.abort();
  await expect(req).rejects.toThrow();
  expect(mount.childElementCount).toBe(0);
  expect(api.render).not.toHaveBeenCalled();
});
