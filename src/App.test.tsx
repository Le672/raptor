import { fireEvent, render, screen, cleanup, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "@/App";
import { postPreviews, siteProfile } from "@/data/site";
import { useSiteStore } from "@/hooks/useSiteStore";
import { api, ApiError } from "@/lib/api";
import { canonicalSlug, postHref, type Post } from "@/lib/content";

const posts: Post[] = postPreviews.map((preview, index) => ({
  id: index + 1,
  slug: canonicalSlug(new URL(preview.href, "https://example.test").searchParams.get("post")!),
  title: preview.title,
  summary: preview.summary,
  tag: preview.tag,
  content: "测试文章正文。",
  published: true,
  created_at: preview.date,
  updated_at: preview.date,
  author_name: "测试作者",
}));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("scrollTo", vi.fn());
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({}, { status: 503 })));
  vi.spyOn(api, "getPosts").mockResolvedValue({ posts: posts.map(({ content: _content, ...post }) => post) });
  vi.spyOn(api, "getPost").mockImplementation(async slug => {
    const post = posts.find(item => item.slug === slug);
    if (!post) throw new ApiError("这篇文章不存在", 404);
    return { post };
  });
  vi.spyOn(api, "getMe").mockRejectedValue(new ApiError("未登录", 401));
});

afterEach(() => {
  cleanup();
  useSiteStore.getState().setNoteFilter("全部");
  useSiteStore.getState().closeMobileMenu();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("Yukino reading and navigation", () => {
  it("links published homepage notes to the corresponding canonical articles", async () => {
    window.history.pushState({}, "", "/");
    render(<App />);
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(siteProfile.tagline);
    for (const post of posts) {
      expect(await screen.findByRole("link", { name: new RegExp(post.title) }))
        .toHaveAttribute("href", postHref(post.slug));
    }
  });

  it("filters asynchronous notes and opens the selected article", async () => {
    window.history.pushState({}, "", "/notes");
    render(<App />);
    fireEvent.click(await screen.findByRole("button", { name: "随笔" }));
    expect(await screen.findByText("1 篇笔记")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: posts[0].title })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("link", { name: new RegExp(posts[2].title) }));
    expect(await screen.findByRole("heading", { name: posts[2].title })).toBeInTheDocument();
    expect(api.getPost).toHaveBeenCalledWith(posts[2].slug);
  });

  it("opens an old article URL through its canonical slug and handles an unknown article", async () => {
    window.history.pushState({}, "", postPreviews[1].href);
    const first = render(<App />);
    expect(await screen.findByRole("heading", { name: posts[1].title })).toBeInTheDocument();
    expect(api.getPost).toHaveBeenCalledWith(posts[1].slug);
    first.unmount();
    window.history.pushState({}, "", "/blog?post=missing");
    render(<App />);
    expect(await screen.findByRole("heading", { name: "这篇文章不存在或尚未发布" })).toBeInTheDocument();
  });

  it("toggles the current sidebar, closes the account menu on Escape, and navigates", async () => {
    window.history.pushState({}, "", "/");
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: "收起侧栏" }));
    expect(screen.getByRole("button", { name: "展开侧栏" })).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(screen.getByRole("button", { name: "展开侧栏" }));
    expect(screen.getByRole("button", { name: "收起侧栏" })).toHaveAttribute("aria-expanded", "true");

    const account = screen.getByRole("button", { name: "账户菜单" });
    fireEvent.click(account);
    expect(account).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(account).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(account);
    const nav = screen.getByRole("navigation", { name: "主导航" });
    const link = within(nav).getByRole("link", { name: "笔记" });
    fireEvent.click(link);
    expect(await screen.findByRole("heading", { name: "一些笔记，一些日常。" })).toBeInTheDocument();
    expect(account).toHaveAttribute("aria-expanded", "false");
  });
});
