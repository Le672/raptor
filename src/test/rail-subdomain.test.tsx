// @vitest-environment jsdom
// @vitest-environment-options {"url":"https://cr.yukino.bond/"}
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import App from "../App";
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); localStorage.clear(); });
describe("rail subdomain routes", () => {
  it("titles the live page for the selected tool rather than the ticket monitor", async () => {
    vi.stubGlobal("scrollTo", vi.fn());
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => new Promise(() => {})));
    window.history.replaceState({}, "", "/live"); render(<App />);
    await screen.findByRole("heading", { level: 1, name: /列车位置与下一站/ }, { timeout: 10000 });
    expect(screen.queryByRole("heading", { level: 1, name: /余票提醒/ })).not.toBeInTheDocument();
  });
  it("uses the shared rail hero before the tabs and keeps warning with search", async () => {
    vi.stubGlobal("scrollTo", vi.fn());
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => new Promise(() => {})));
    window.history.replaceState({}, "", "/transfer"); render(<App />);
    await screen.findByRole("heading", { level: 1, name: /中转行程/ }, { timeout: 10000 });
    const hero = screen.getByRole("heading", { level: 1, name: /中转行程/ }).closest(".rail-hero");
    expect(hero?.nextElementSibling).toBe(screen.getByRole("group", { name: "功能选择" }));
    const panel = screen.getByRole("region", { name: "中转行程查询" });
    expect(panel).toContainElement(screen.getByRole("heading", { level: 2, name: "查询条件" }));
    expect(panel).toHaveTextContent("01 / SEARCH");
    expect(panel).toHaveClass("rail-card");
    expect(panel).toContainElement(screen.getByRole("note"));
    expect(panel).toContainElement(screen.getByLabelText("出发站"));
    expect(panel).toContainElement(screen.getByRole("button", { name: "查询中转" }));
  });
  it("opens a ticket train using its origin date and starts the journey request immediately", async () => {
    vi.spyOn(Date, "now").mockReturnValue(Date.parse("2026-10-10T01:00:00Z")); vi.stubGlobal("scrollTo", vi.fn());
    localStorage.setItem("yukino-rail-monitor-v1", JSON.stringify({ queryMode: "train", date: "2026-10-10", train: "K123", seat: "任意席别", intervalMinutes: 5, enabled: false }));
    const request = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input), "https://cr.yukino.bond"), mode = url.searchParams.get("mode");
      if (mode === "stations") return Response.json({ stations: [] });
      if (!mode) return Response.json({ date: "2026-10-10", checkedAt: "2026-10-10T01:00:00Z", from: "北京", to: "上海", trains: [{ code: "K123", trainNo: "NO123", from: "北京", to: "上海", departure: "08:00", arrival: "17:00", duration: "09:00", originDate: "2026-10-09", trainsetModel: null, saleStatus: "Y", seats: [] }] });
      return Response.json({ error: "Test endpoint unavailable" }, { status: 400 });
    });
    vi.stubGlobal("fetch", request); window.history.replaceState({}, "", "/ticket"); render(<App/>);
    fireEvent.click(await screen.findByRole("button", { name: "立即查询" }, { timeout: 10000 }));
    fireEvent.click(await screen.findByRole("button", { name: "位置／下一站" }));
    await waitFor(() => expect(window.location.pathname).toBe("/live"));
    expect(new URLSearchParams(window.location.search).get("date")).toBe("2026-10-09");
    await waitFor(() => expect(request.mock.calls.some(([input]) => {
      const url = new URL(String(input), "https://cr.yukino.bond"); return url.searchParams.get("mode") === "journey" && url.searchParams.get("train") === "K123" && url.searchParams.get("date") === "2026-10-09";
    })).toBe(true));
  }, 15000);
  it("keeps the homepage clean and uses stable feature paths without restarting the monitor", async () => {
    vi.stubGlobal("scrollTo", vi.fn()); vi.stubGlobal("fetch", vi.fn().mockImplementation(() => new Promise(() => {})));
    window.history.replaceState({}, "", "/"); render(<App />);
    await screen.findByRole("heading", { name: /余票提醒/ }, { timeout: 10000 });
    expect(screen.queryByRole("link", { name: "返回主页" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "首页" })).toHaveAttribute("href", "https://www.yukino.bond/");
    expect(screen.getAllByRole("link", { name: "Yukino." }).find(link => link.classList.contains("brand"))).toHaveAttribute("href", "https://www.yukino.bond/");
    expect(window.location.hostname).toBe("cr.yukino.bond"); expect(window.location.pathname).toBe("/");
    fireEvent.change(screen.getByLabelText("车次"), { target: { value: "G1039" } });
    const requests = vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("mode=stations")).length;
    for (const [name, pathname] of [["余票查询与监控", "/ticket"], ["中转行程", "/transfer"], ["列车位置与下一站", "/live"], ["车站大屏", "/arrivalinfo"]]) {
      fireEvent.click(screen.getByRole("button", { name }));
      await waitFor(() => expect(window.location.pathname).toBe(pathname));
      expect(screen.getByRole("button", { name })).toHaveAttribute("aria-pressed", "true"); expect(window.location.search).toBe("");
    }
    act(() => window.history.back());
    await waitFor(() => expect(screen.getByRole("button", { name: "列车位置与下一站" })).toHaveAttribute("aria-pressed", "true"));
    expect(window.location.pathname).toBe("/live");
    fireEvent.click(screen.getByRole("button", { name: "余票查询与监控" })); expect(screen.getByLabelText("车次")).toHaveValue("G1039");
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("mode=stations"))).toHaveLength(requests);
  }, 15000);
  it("links the two query modes directly from matching scope notices", async () => {
    vi.stubGlobal("scrollTo", vi.fn());
    vi.stubGlobal("fetch", vi.fn().mockImplementation(() => new Promise(() => {})));
    window.history.replaceState({}, "", "/transfer"); render(<App />);
    const direct = await screen.findByRole("link", { name: "余票查询与监控" }, { timeout: 10000 });
    expect(direct).toHaveAttribute("href", "/ticket");
    expect(direct.closest('[role="note"]')).toHaveTextContent("此工具仅用于中转查询。");
    fireEvent.click(direct);
    await waitFor(() => expect(window.location.pathname).toBe("/ticket"));
    const transfer = await screen.findByRole("link", { name: "中转行程" });
    expect(transfer).toHaveAttribute("href", "/transfer");
    expect(transfer.closest('[role="note"]')).toHaveTextContent("此工具仅用于直达车次的余票查询与监控。");
    fireEvent.click(transfer);
    await waitFor(() => expect(window.location.pathname).toBe("/transfer"));
  }, 15000);
  it("migrates a legacy board URL while retaining the selected station", async () => {
    vi.stubGlobal("scrollTo", vi.fn()); vi.stubGlobal("fetch", vi.fn().mockImplementation(() => new Promise(() => {})));
    window.history.replaceState({}, "", "/cr?view=board&station=IZQ"); render(<App />);
    await screen.findByRole("button", { name: "车站大屏" }, { timeout: 10000 });
    await waitFor(() => expect(window.location.pathname).toBe("/arrivalinfo"));
    expect(window.location.search).toBe("?station=IZQ"); expect(screen.getByRole("button", { name: "车站大屏" })).toHaveAttribute("aria-pressed", "true");
  }, 15000);
  it("opens a board train at /live and automatically queries its origin day, including refreshable links", async () => {
    const date = "2026-10-05", originDate = "2026-10-04", now = Date.parse(`${date}T09:00:00+08:00`);
    vi.stubGlobal("scrollTo", vi.fn());
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = new URL(String(input), "https://cr.yukino.bond"), mode = url.searchParams.get("mode");
      if (mode === "stations") return Response.json({ stations: [{ name: "广州南", code: "IZQ", pinyin: "guangzhounan" }] });
      if (mode === "board") return Response.json({ source: "12306", station: "广州南", stationCode: "IZQ", date, checkedAt: Date.now(), rows: [
        { id: "NO0/2026-10-04/K123", train: "K123", trainNo: "NO0", originDate, from: "上海松江", to: "十堰", fromCode: "IMH", toCode: "SNN",
          arrival: "10:00", departure: "10:04", arrivalAt: now + 3600000, departureAt: now + 3840000, dwellMinutes: 4, model: null },
      ] });
      return Response.json({ error: "Test endpoint unavailable" }, { status: 502 });
    });
    vi.stubGlobal("fetch", fetchMock); window.history.replaceState({}, "", "/arrivalinfo?date=2026-10-05");
    render(<App/>); fireEvent.click(await screen.findByLabelText("近期车次", {}, { timeout: 10000 }));
    fireEvent.click(await screen.findByRole("button", { name: "查看 K123 的实时位置" }));
    await waitFor(() => expect(window.location.pathname).toBe("/live"));
    expect(screen.getByLabelText("定位车次")).toHaveValue("K123"); expect(screen.getByLabelText("始发日期")).toHaveValue(originDate);
    expect(new URLSearchParams(window.location.search).get("date")).toBe(originDate);
    await waitFor(() => expect(fetchMock.mock.calls.some(([input]) => {
      const url = new URL(String(input), "https://cr.yukino.bond");
      return url.searchParams.get("mode") === "journey" && url.searchParams.get("train") === "K123" && url.searchParams.get("date") === originDate;
    })).toBe(true));
  }, 15000);
});
