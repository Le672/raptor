import type { BookCard, SearchPage } from './api';

export const recommendationTopics = [
  { query: '冒险', label: '冒险奇幻', description: '踏进陌生世界' },
  { query: '日常', label: '轻松日常', description: '找一篇慢慢读' },
  { query: '悬疑', label: '悬疑推理', description: '跟着线索读下去' },
  { query: '原创', label: '原创故事', description: '发现新的画风' },
] as const;

type SearchBooks = (query: string, page: number, category: string, order: string, time: string, signal?: AbortSignal) => Promise<Pick<SearchPage, 'items'>>;

export async function loadRecommendations(search: SearchBooks, signal?: AbortSignal): Promise<BookCard[]> {
  const { items } = await search('漫画', 1, '0', 'mv', 'w', signal);
  const seen = new Set<string>();
  const picks: BookCard[] = [];
  for (const item of items) {
    if (!/^\d+$/.test(item.id) || !item.title.trim() || seen.has(item.id)) continue;
    seen.add(item.id);
    picks.push(item);
    if (picks.length === 8) break;
  }
  return picks;
}
