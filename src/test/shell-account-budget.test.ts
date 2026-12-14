// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {startAccountMenu} from '../../shared/shell/account.mjs';

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals();document.body.replaceChildren();});
it('coalesces account checks and limits focus refreshes to once every five minutes',async()=>{
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-14T01:00:00Z'));
  const fetcher=vi.fn(async()=>Response.json({user:null}));
  vi.stubGlobal('fetch',fetcher);
  const host=document.createElement('div');document.body.append(host);
  startAccountMenu(host);
  window.dispatchEvent(new Event('focus'));
  expect(fetcher).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(15000);
  window.dispatchEvent(new Event('focus'));
  expect(fetcher).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(285000);
  window.dispatchEvent(new Event('focus'));
  expect(fetcher).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  window.dispatchEvent(new Event('yukino-app-session'));
  expect(fetcher).toHaveBeenCalledTimes(3);
});
