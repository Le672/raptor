// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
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
