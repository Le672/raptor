// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://focus.yukino.bond/"}
import { render, screen, within, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, expect, it } from "vitest";
import { TopNav } from "../components/TopNav";
afterEach(cleanup);
it("returns to the real main homepage and opens each section on its own canonical domain", () => {
  render(<MemoryRouter initialEntries={["/"]}><TopNav /></MemoryRouter>);
  const navigation = within(screen.getByRole("navigation", { name: "主导航" }));
  expect(navigation.getByRole("link", { name: "首页" })).toHaveAttribute("href", "https://www.yukino.bond/");
  expect(navigation.getByRole("link", { name: "工具" })).toHaveAttribute("href", "https://tools.yukino.bond/");
  expect(navigation.getAllByRole("link")).toHaveLength(30);
  const labels = navigation.getAllByRole("link").map(link => link.textContent?.trim());
  const cinema = labels.indexOf("影视");
  expect(cinema).toBeGreaterThanOrEqual(0);
  expect(labels.slice(cinema, cinema + 5)).toEqual(["影视", "测速", "IP", "F1", "视频解析"]);
  expect(navigation.getByRole("link", { name: "视频解析" })).toHaveAttribute("href", "https://videodl.yukino.bond/");
  expect(navigation.getByRole("link", { name: "姬漫" })).toHaveAttribute("href", "https://jm.yukino.bond/");
  expect(navigation.getByRole("link", { name: "轻小说" })).toHaveAttribute("href", "https://ln.yukino.bond/");
  expect(navigation.getByRole("link", { name: "番剧" })).toHaveAttribute("href", "https://comic.yukino.bond/");
  expect(navigation.getByRole("link", { name: "影视" })).toHaveAttribute("href", "https://cinema.yukino.bond/");
  expect(navigation.getByRole("link", { name: "IP" })).toHaveAttribute("href", "https://ip.yukino.bond/");
  expect(navigation.getByRole("link", { name: "测速" })).toHaveAttribute("href", "https://speed.yukino.bond/");
  expect(navigation.queryByRole("button", { name: /更多/ })).toBeNull();
});
