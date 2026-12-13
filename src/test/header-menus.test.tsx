// @vitest-environment jsdom
import {afterEach,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {MemoryRouter} from 'react-router-dom';
import {TopNav} from '../components/TopNav';
import {useAuthStore} from '../hooks/useAuthStore';
import {startPageTranslation} from '../../shared/i18n/client.mjs';
let stop:(()=>void)|undefined;
afterEach(()=>{stop?.();cleanup();document.body.replaceChildren();document.cookie='yukino_language=; Max-Age=0; Path=/';useAuthStore.setState({user:null,token:null});vi.unstubAllGlobals();});
it('uses the account name as an avatar and opens role-specific options with keyboard dismissal',()=>{
  useAuthStore.setState({user:{id:1,name:'admin',email:'fixture@example.test',role:'admin'}});
  render(<MemoryRouter><TopNav/></MemoryRouter>);
  const avatar=screen.getByRole('button',{name:'账户菜单'});
  expect(avatar).toHaveTextContent('admin');expect(screen.queryByRole('menu')).toBeNull();
  fireEvent.click(avatar);const menu=screen.getByRole('menu',{name:'账户选项'});
  expect(within(menu).getByRole('menuitem',{name:'管理台'})).toHaveAttribute('href','https://user.yukino.bond/admin');
  expect(within(menu).getByRole('menuitem',{name:'退出'})).toBeTruthy();
  fireEvent.keyDown(menu,{key:'End'});expect(document.activeElement).toHaveTextContent('退出');
  fireEvent.keyDown(menu,{key:'Escape'});expect(screen.queryByRole('menu')).toBeNull();expect(avatar).toHaveFocus();
  fireEvent.click(avatar);fireEvent.pointerDown(document.body);expect(screen.queryByRole('menu')).toBeNull();
});
it('regular accounts cannot see an admin option',()=>{
  useAuthStore.setState({user:{id:2,name:'Reader',email:'fixture@example.test',role:'user'}});
  render(<MemoryRouter><TopNav/></MemoryRouter>);fireEvent.click(screen.getByRole('button',{name:'账户菜单'}));
  expect(screen.queryByRole('menuitem',{name:'管理台'})).toBeNull();expect(screen.getByRole('menuitem',{name:'个人中心'})).toBeTruthy();
});
it('mounts the language icon beside the brand, keeps status inside the popup, and navigates cn/en/jp',()=>{
  document.body.innerHTML='<header class="collection-header"><div class="brand-lockup"><a>Yukino</a></div><div class="nav-tools"></div></header><a href="https://news.yukino.bond/?tab=science#top">新闻</a>';
  vi.stubGlobal('fetch',vi.fn(async()=>Response.json({translations:[]})));
  const navigate=vi.fn();stop=startPageTranslation({navigate});
  const control=document.querySelector('[data-yukino-language]')!;
  expect(control.parentElement).toHaveClass('brand-lockup');expect(control.querySelector('select')).toBeNull();
  const trigger=screen.getByRole('button',{name:'页面语言 / Page language / 表示言語'});
  for(const [value,prefix]of [['zh','cn'],['en','en'],['ja','jp']]){
    fireEvent.click(trigger);fireEvent.click(document.querySelector(`[data-language-option="${value}"]`)!);
    expect(new URL(navigate.mock.calls.at(-1)![0]).pathname).toBe('/'+prefix+'/');
    expect(document.querySelector('[data-language-state]')?.closest('[role="menu"]')).toHaveAttribute('hidden');
    expect(control.textContent).not.toContain('…');
  }
  fireEvent.click(trigger);fireEvent.keyDown(trigger,{key:'Escape'});expect(trigger).toHaveAttribute('aria-expanded','false');expect(trigger).toHaveFocus();
});
