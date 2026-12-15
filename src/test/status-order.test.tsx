// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it, vi } from 'vitest';
import Status from '../pages/Status';
import { api } from '../lib/api';
import type { StatusReport } from '../lib/status';

vi.mock('../lib/api', () => ({ api: { getStatus: vi.fn() } }));
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('puts current errors first, then unconfirmed services, preserving order within each state', async () => {
  const checkedAt = new Date().toISOString();
  const names = ['正常甲', '待确认乙', '错误丙', '正常丁', '错误戊', '待确认己'];
  const states = ['reachable', 'unknown', 'error', 'reachable', 'error', 'unknown'] as const;
  const services = names.map((name, index) => ({
    name, url: `https://example.com/${index}`, state: states[index],
    code: null, latency: 0, checkedAt, detail: name,
  }));
  const cached: StatusReport = { checkedAt, services };
  const refreshed: StatusReport = {
    checkedAt,
    services: services.map((service, index) => index === 2 ? { ...service, state: 'reachable' } : service),
  };
  localStorage.setItem('yukino-status:last-report', JSON.stringify(cached));
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({ hours: Array(72).fill(null), end: Date.now() }) }));
  vi.mocked(api.getStatus).mockResolvedValueOnce(refreshed);

  render(<MemoryRouter><Status /></MemoryRouter>);
  const visibleOrder = () => screen.getAllByRole('link', { name: /^(正常|待确认|错误)/ })
    .map(link => link.textContent);
  expect(visibleOrder()).toEqual(['错误丙', '错误戊', '待确认乙', '待确认己', '正常甲', '正常丁']);
  await screen.findByRole('heading', { name: '3 项可访问 · 1 项返回错误 · 2 项暂未确认' });
  expect(visibleOrder()).toEqual(['错误戊', '待确认乙', '待确认己', '正常甲', '错误丙', '正常丁']);
  expect(JSON.parse(localStorage.getItem('yukino-status:last-report')!).services.map((service: { name: string }) => service.name)).toEqual(names);
});

it('shows hour details in a floating notification and replaces or dismisses it', async () => {
  const checkedAt = new Date().toISOString();
  const services = ['上方服务', '底部服务'].map(name => ({ name, url: 'https://example.com/'+encodeURIComponent(name), state: 'reachable' as const, code: 200, latency: 40, checkedAt, detail: name }));
  vi.mocked(api.getStatus).mockResolvedValue({ checkedAt, services });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
  const {container} = render(<MemoryRouter><Status /></MemoryRouter>);
  const history = await screen.findByRole('group', {name:'底部服务 最近72小时双节点检测'});
  const cell = within(history).getAllByRole('button');
  expect(cell).toHaveLength(72);
  expect(cell.every(button=>button.children.length===2)).toBe(true);
  const local = screen.getByRole('button', {name:/^底部服务 · 本机测速/});
  fireEvent.click(local);
  expect(within(screen.getByRole('region', {name:'小时检测详情'})).getByText('尚未测速，可点击「重新检测」')).toBeTruthy();
  fireEvent.click(cell[0]);
  const card = screen.getByRole('region', { name: '小时检测详情' });
  expect(container.contains(card)).toBe(false);
  expect(within(card).getByText('底部服务')).toBeTruthy();
  for (const region of ['新加坡', '加拿大']) expect(within(card).getByText(region)).toBeTruthy();
  fireEvent.click(screen.getAllByRole('button', {name: /^上方服务 · /})[1]);
  expect(screen.getAllByRole('region', {name: '小时检测详情'})).toHaveLength(1);
  expect(within(card).getByText('上方服务')).toBeTruthy();
  fireEvent.keyDown(window, {key:'Escape'});
  expect(screen.queryByRole('region', {name:'小时检测详情'})).toBeNull();
  fireEvent.click(cell[0]);
  fireEvent.click(screen.getByRole('button', {name:'关闭小时检测详情'}));
  expect(screen.queryByRole('region', {name:'小时检测详情'})).toBeNull();
});
it('combines manual refresh with one browser check per current service and does not probe on page load', async () => {
  const checkedAt = new Date(Date.now()-120000).toISOString();
  const urls = ['https://www.yukino.bond/', 'https://cr.yukino.bond/', 'https://f1.yukino.bond/'];
  const services = urls.map((url,index)=>({ name:'Service '+index, url, state:'reachable' as const, code:200, latency:10, checkedAt, detail:'Ready' }));
  vi.mocked(api.getStatus).mockResolvedValue({checkedAt, services});
  const requests = vi.fn().mockResolvedValue({ok:true, status:200, json:async()=>({})});
  vi.stubGlobal('fetch',requests);
  render(<MemoryRouter><Status /></MemoryRouter>);
  await screen.findByRole('heading', {name:'3 项可访问 · 0 项返回错误 · 0 项暂未确认'});
  const measured=()=>requests.mock.calls.filter(([,options])=>options?.method==='HEAD').map(([url])=>url);
  expect(measured()).toEqual([]);
  fireEvent.click(screen.getByRole('button', {name:/^重新检测$/}));
  await screen.findByText('3/3 已测');
  expect(measured().sort()).toEqual([...urls].sort());
  expect(api.getStatus).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('button', {name:'一键测速全部'})).toBeNull();
});

it('respects system motion, persists overrides, and replays notifications on selection', async () => {
  const checkedAt = new Date().toISOString();
  const service = { name: '演示', url: 'https://example.com/', state: 'reachable' as const, code: 200, latency: 42, checkedAt, detail: '正常' };
  vi.mocked(api.getStatus).mockResolvedValue({ checkedAt, services: [service] });
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) }));
  const media = Object.assign(new EventTarget(), { matches: true });
  vi.stubGlobal('matchMedia', vi.fn(() => media));
  const effects: {target: Element; duration: number; cancel: ReturnType<typeof vi.fn>}[] = [];
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'animate');
  Object.defineProperty(Element.prototype, 'animate', { configurable: true, value(this: Element, _: Keyframe[], {duration}: {duration:number}) {
    const effect = {target: this, duration, cancel: vi.fn()};
    effects.push(effect);
    return effect;
  }});
  try {
    const mount = () => render(<MemoryRouter><Status /></MemoryRouter>);
    const page = mount();
    const group = await screen.findByRole('group', {name:'演示 最近72小时双节点检测'});
    const cells = within(group).getAllByRole('button');
    const choice = (name: string) => screen.getByRole('radio', {name});
    expect(choice('跟随系统')).toBeChecked();
    fireEvent.click(cells[0]);
    expect(effects).toHaveLength(0);
    fireEvent.click(choice('开启动效'));
    expect(effects.find(e => e.target.matches('.status-ecg-trace'))?.duration).toBe(1400);
    fireEvent.click(cells[1]);
    const banner = effects[effects.length-1];
    expect(banner.target.matches('.status-hour-notification')).toBe(true);
    fireEvent.click(cells[2]);
    expect(banner.cancel).toHaveBeenCalled();
    expect(effects[effects.length-1].target).toBe(banner.target);
    expect(effects[effects.length-1]).not.toBe(banner);
    fireEvent.keyDown(window, {key:'Escape'});
    expect(document.activeElement).toBe(cells[2]);
    page.unmount();
    mount();
    await screen.findByRole('group', {name:'演示 最近72小时双节点检测'});
    expect(choice('开启动效')).toBeChecked();
    expect(effects[effects.length-1].target.matches('.status-ecg-trace')).toBe(true);
    fireEvent.click(choice('关闭动效'));
    const count = effects.length;
    expect(effects.every(e => e.cancel.mock.calls.length > 0)).toBe(true);
    fireEvent.click(screen.getByRole('button', {name:/^演示 · 本机测速/}));
    media.matches = false;
    act(() => { media.dispatchEvent(new Event('change')); });
    expect(effects).toHaveLength(count);
    fireEvent.click(choice('跟随系统'));
    expect(effects.length).toBeGreaterThan(count);
    media.matches = true;
    act(() => { media.dispatchEvent(new Event('change')); });
    expect(effects.every(e => e.cancel.mock.calls.length > 0)).toBe(true);
  } finally {
    if (original) Object.defineProperty(Element.prototype, 'animate', original);
    else Reflect.deleteProperty(Element.prototype, 'animate');
  }
});
