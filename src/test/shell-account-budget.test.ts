// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {startAccountMenu} from '../../shared/shell/account.mjs';

let stop: (() => void) | undefined;
afterEach(()=>{stop?.();stop=undefined;vi.useRealTimers();vi.unstubAllGlobals();document.body.replaceChildren();});
it('revalidates on return without presenting an upstream failure as a logout',async()=>{
  vi.useFakeTimers();
  const account={name:'Raptor',role:'admin'};
  const fetcher=vi.fn()
    .mockResolvedValueOnce(Response.json({user:account}))
    .mockResolvedValueOnce(Response.json({user:null,unavailable:true}))
    .mockResolvedValueOnce(Response.json({user:null}));
  vi.stubGlobal('fetch',fetcher);
  const host=document.createElement('div');document.body.append(host);
  stop=startAccountMenu(host);
  const avatar=host.querySelector('button')!;
  expect(avatar.textContent).not.toBe('访');
  expect(avatar.title).toContain('正在确认');
  window.dispatchEvent(new Event('focus'));
  expect(fetcher).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(6000);
  expect(avatar.textContent).toBe('Ra');
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('focus'));
  await vi.advanceTimersByTimeAsync(6000);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(avatar.title).toContain('暂时无法确认');
  expect(avatar.textContent).toBe('Ra');
  window.dispatchEvent(new Event('pageshow'));
  await vi.advanceTimersByTimeAsync(0);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(avatar.textContent).toBe('访');
});
