import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import SpeedApp from '../../speed/src/SpeedApp';
import { SERVERS } from '../../speed/src/servers.mjs';

const fastly = SERVERS.find(server => server.id === 'steam-fastly-package')!;

const start = vi.hoisted(() => vi.fn(async (_config: unknown) => null));
vi.mock('../../speed/src/browser-runner.mjs', () => ({
  BrowserRunner: class {
    start = start;
    setEnvironment = vi.fn(async () => ({}));
    snapshot = () => null;
    dispose = () => {};
  },
}));
beforeEach(() => {
  const memory = () => {
    const store = new Map<string, string>();
    return {getItem: (key: string) => store.get(key) ?? null, setItem: (key: string, value: string) => store.set(key, value), removeItem: (key: string) => store.delete(key)};
  };
  vi.stubGlobal('localStorage', memory());
  vi.stubGlobal('sessionStorage', memory());
  start.mockClear();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}')));
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('allows the former Windows preset to start directly in web test with only two thread choices', async () => {
  localStorage.setItem('yukino-speed:settings', JSON.stringify({
    threads: 24, duration: 60, quotaOn: true, quota: 'invalid', rateOn: true, rate: 'invalid', cacheBust: false,
  }));
  await act(async () => { render(<SpeedApp embedded />); });
  const node = screen.getByRole('combobox', { name: '下载服务器' });
  expect(within(node).getAllByRole('option').length).toBeGreaterThan(450);
  fireEvent.change(node, { target: { value: 'steam-fastly-package' } });
  expect(screen.queryByText('此源仅 Windows 版可用', { exact: false })).toBeNull();
  const thread = screen.getByRole('combobox', { name: '下载线程' });
  expect(within(thread).getAllByRole('option').map(item => item.textContent)).toEqual(['单线程', '多线程']);
  expect(screen.queryByRole('combobox', { name: '持续时间' })).toBeNull();
  expect(screen.queryByRole('checkbox', { name: '锁定消耗流量' })).toBeNull();
  expect(screen.queryByRole('checkbox', { name: '锁定实时带宽' })).toBeNull();
  expect(screen.queryByRole('checkbox', { name: '下载链接添加防缓存参数' })).toBeNull();
  fireEvent.change(thread, { target: { value: '1' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始测速' })); });
  expect(start).toHaveBeenLastCalledWith(expect.objectContaining({
    url: fastly.url,
    threads: 1, durationMs: 15000, rateBps: 0, limitBytes: 0,
  }));
  fireEvent.change(thread, { target: { value: '4' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始测速' })); });
  expect(start).toHaveBeenLastCalledWith(expect.objectContaining({ threads: 4 }));
});

it('keeps consumption limits and allows the same former Windows preset there', async () => {
  localStorage.setItem('yukino-speed:settings', JSON.stringify({threads: 8, quotaOn: true, quota: '1', quotaUnit: 'GB'}));
  await act(async () => { render(<SpeedApp embedded />); });
  fireEvent.click(screen.getByRole('tab', { name: '持续消耗' }));
  expect(screen.getByRole('checkbox', { name: '锁定消耗流量' })).toBeChecked();
  fireEvent.change(screen.getByRole('combobox', { name: '下载服务器' }), { target: { value: 'steam-fastly-package' } });
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: '开始消耗' })); });
  expect(start).toHaveBeenLastCalledWith(expect.objectContaining({ threads: 8, durationMs: 0, limitBytes: 1e9 }));
});
