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
