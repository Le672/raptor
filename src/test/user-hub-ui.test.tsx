import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import UserHub from '@/pages/UserHub';
import { TopNav } from '@/components/TopNav';
import { useAuthStore } from '@/hooks/useAuthStore';

describe('personal centre sign-in', () => {
  beforeEach(() => useAuthStore.setState({ user: null, token: null, isLoading: false }));
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });
  it('offers a dedicated account sign-in from both entry points and preserves the admin return path', () => {
    vi.stubGlobal('window', new Proxy(window, {
      get(target, property) {
        if (property === 'location') return new URL('https://user.yukino.bond/admin');
        return Reflect.get(target, property, target);
      },
    }));
    render(<MemoryRouter initialEntries={['/admin']}><TopNav/><UserHub admin/></MemoryRouter>);
    expect(within(screen.getByRole('navigation', { name: '主导航' })).queryByRole('link', { name: '首页', current: 'page' })).toBeNull();
    expect(screen.getByLabelText('当前位置').textContent).toContain('全站统计');
    fireEvent.click(screen.getByRole('button',{name:'账户菜单'}));
    const links = [...screen.getAllByRole('link', { name: /登录/ }),...screen.getAllByRole('menuitem',{name:'登录'})];
    expect(links).toHaveLength(2);
    for (const link of links) {
      const url = new URL(link.getAttribute('href')!);
      expect(url.hostname).toBe('www.yukino.bond');
      expect(url.pathname).toBe('/login');
      expect(url.searchParams.get('returnTo')).toBe('https://user.yukino.bond/admin');
      expect(link.hasAttribute('data-yukino-direct-login')).toBe(true);
    }
  });
  it('shows the original editors inside the same admin dashboard as the statistics', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url.startsWith('/api/user-hub')
      ? Response.json({ metrics:[{ key:'posts', label:'文章', value:12 }], trend:[], updatedAt:'2026-12-11T10:00:00Z' })
      : Response.json({ checkedAt:'2026-12-11T10:00:00Z', services:[] })));
    useAuthStore.setState({ user: { id: 49, name: 'Admin Test', email: 'test@example.invalid', role: 'admin' } });
    render(<MemoryRouter><UserHub admin/></MemoryRouter>);
    expect(screen.getByRole('heading', { name: '管理工作区' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /文章管理/ }).getAttribute('href')).toBe('https://www.yukino.bond/admin/posts');
    expect(screen.getByRole('link', { name: /资源管理/ }).getAttribute('href')).toBe('https://www.yukino.bond/admin/box');
    expect(screen.getByRole('link', { name: /设备与环境/ }).getAttribute('href')).toBe('https://uses.yukino.bond/');
    expect(await screen.findByText('12')).toBeTruthy();
    expect(screen.queryByText(/原管理台/)).toBeNull();
  });
  it('never fetches aggregate data for a regular user on the admin screen', () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    useAuthStore.setState({ user: { id: 47, name: 'Test', email: 'test@example.invalid', role: 'user' } });
    render(<MemoryRouter><UserHub admin/></MemoryRouter>);
    expect(screen.getByRole('heading', { name: '仅管理员可查看' })).toBeTruthy();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
