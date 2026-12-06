import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { TopNav } from '../components/TopNav';
afterEach(() => { cleanup(); localStorage.clear(); });
it('collapses, restores the preference after remount, and expands again', () => {
  const view = render(<MemoryRouter><TopNav /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: '收起侧栏' }));
  expect(document.documentElement).toHaveClass('yukino-sidebar-collapsed');
  expect(screen.getByRole('button', { name: '展开侧栏' })).toHaveAttribute('aria-expanded', 'false');
  view.unmount();
  render(<MemoryRouter><TopNav /></MemoryRouter>);
  fireEvent.click(screen.getByRole('button', { name: '展开侧栏' }));
  expect(document.documentElement).not.toHaveClass('yukino-sidebar-collapsed');
});
