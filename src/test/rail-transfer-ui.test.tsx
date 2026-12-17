import { useAuthStore } from "../hooks/useAuthStore";
import { fixtureUser } from "./rail-auth-fixture";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { RailTransfer } from "../components/RailTransfer";
import type { Train, Station } from "../lib/rail-tickets";
const stations: Station[] = [{ name: "深圳北", code: "IOQ", pinyin: "", city: "深圳" }, { name: "广州南", code: "IZQ", pinyin: "", city: "广州" }, { name: "番禺", code: "PYA", pinyin: "", city: "广州" }, { name: "西平西", code: "EGQ", pinyin: "", city: "东莞" }];
const make = (code: string, fromCode: string, toCode: string, departure: string, arrival: string, duration: string, price: number, model: string, value = "有"): Train => ({ code, trainNo: `TRAIN${code}`, fromCode, toCode, from: stations.find(s => s.code === fromCode)!.name, to: stations.find(s => s.code === toCode)!.name, departure, arrival, duration, saleStatus: "Y", trainsetModel: model, date: "2026-10-04", originDate: code === "G2" ? "2026-10-03" : "2026-10-04", seats: [{ label: "二等座", value, available: value === "有", price }] });
beforeEach(() => { useAuthStore.setState({ user: fixtureUser, token: null, isLoading: false }); vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-10-04T08:00:00+08:00")); });
afterEach(() => { cleanup(); useAuthStore.getState().logout(); localStorage.clear(); vi.unstubAllGlobals(); vi.useRealTimers(); });

it("searches arrival and onward stations independently with mixed pinyin", () => {
  const { container } = render(<RailTransfer stations={[...stations, { name: "广州新塘", code: "XWQ", pinyin: "guangzhouxintang" }]} onPosition={vi.fn()}/>);
  const arrival = screen.getByLabelText("换乘 1 到达站（可选）"), departure = screen.getByLabelText("换乘 1 继续乘车站（可选）");
  fireEvent.change(arrival, { target: { value: "gznan" } });
  fireEvent.change(departure, { target: { value: "gzxt" } });
  expect(arrival.getAttribute("list")).not.toBe(departure.getAttribute("list"));
  expect(container.querySelector(`#${arrival.getAttribute("list")} option[value="广州南"]`)).not.toBeNull();
  expect(container.querySelector(`#${departure.getAttribute("list")} option[value="广州新塘"]`)).not.toBeNull();
  expect(departure).toHaveValue("gzxt");
  fireEvent.change(screen.getByLabelText("最多中转"), { target: { value: "2" } });
  expect(screen.getByLabelText("换乘 2 到达站（可选）").getAttribute("list")).not.toBe(screen.getByLabelText("换乘 2 继续乘车站（可选）").getAttribute("list"));
});

it("updates an expired saved date while preserving stations and transfer choices", () => {
  localStorage.setItem("yukino-rail-transfer-v1", JSON.stringify({ date: "2026-10-02", from: "深圳北", to: "西平西", via: "广州南", minimum: 35 }));
  render(<RailTransfer stations={stations} onPosition={vi.fn()}/>);
  expect(screen.getByLabelText("首程乘车日期")).toHaveValue("2026-10-04");
  expect(screen.getByLabelText("出发站")).toHaveValue("深圳北");
  expect(screen.getByLabelText("换乘 1 到达站（可选）")).toHaveValue("广州南");
  expect(screen.getByLabelText("同站最短预留（分钟）")).toHaveValue(35);
  expect(screen.getByRole("status")).toHaveTextContent("2026-10-02 已过期，已更新为今天 2026-10-04");
  expect(screen.getByLabelText("首程乘车日期")).toHaveAttribute("min", "2026-10-04");
  expect(screen.getByLabelText("首程乘车日期")).toHaveAttribute("max", "2026-10-18");
});

it("explains why a higher-fare named-via transfer is hidden and lets users reveal it", async () => {
  const services = [make("G9301", "IOQ", "EGQ", "09:00", "11:00", "02:00", 80, "CR400AF"), make("G9302", "IOQ", "IZQ", "09:00", "10:00", "01:00", 60, "CR400AF"), make("G9303", "IZQ", "EGQ", "10:30", "11:30", "01:00", 60, "CR400AF")];
  vi.stubGlobal("fetch", vi.fn(async input => {
    const params = new URL(String(input), "https://cr.yukino.bond").searchParams;
    return Response.json({ source: "12306", checkedAt: new Date().toISOString(), trains: services.filter(train => train.fromCode === params.get("from") && train.toCode === params.get("to")) });
  }));
  render(<RailTransfer stations={stations} onPosition={vi.fn()}/>);
  for (const [label, value] of [["首程乘车日期", "2026-10-06"], ["出发站", "深圳北"], ["到达站", "西平西"], ["换乘 1 到达站（可选）", "广州南"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "查询中转" }));
  await screen.findByText(/同日有票直达最低 ¥80/);
  expect(await screen.findByText("已找到方案，但当前结果被直达票价筛选隐藏。取消勾选可查看。")).toBeVisible();
  expect(screen.getByText(/已隐藏 1 个贵于有票直达的方案/)).toBeVisible();
  expect(screen.queryByText("G9302")).not.toBeInTheDocument();
  expect(screen.getByLabelText("排序")).toHaveValue("price");
  const filter = screen.getByRole("checkbox", { name: "隐藏贵于有票直达的方案" });
  expect(filter).toBeChecked();
  fireEvent.click(filter);
  expect(await screen.findByText("G9302")).toBeVisible();
  fireEvent.change(screen.getByLabelText("排序"), { target: { value: "comfort" } });
  expect(screen.getByText("舒适度参考：78 / 100 · CR400 标准动车组")).toBeVisible();
  expect(screen.getByText(/按各程铁路车型中最低的档位排序/)).toBeVisible();
});

it("retains a saved future travel date", () => {
  localStorage.setItem("yukino-rail-transfer-v1", JSON.stringify({ date: "2026-10-08", from: "深圳北" }));
  render(<RailTransfer stations={stations} onPosition={vi.fn()}/>);
  expect(screen.getByLabelText("首程乘车日期")).toHaveValue("2026-10-08");
  expect(screen.queryByText(/已更新为今天/)).not.toBeInTheDocument();
});

it("makes the metro bridge discoverable and labels Panyu intercity alternatives which omit via2", async () => {
  vi.setSystemTime(new Date("2026-10-09T08:00:00+08:00"));
  const { officialStationCatalog } = await import("../lib/rail-official-stations");
  const all = officialStationCatalog([...stations, { name: "广州新塘", code: "XWQ", pinyin: "", city: "广州" }, { name: "惠州北", code: "HUA", pinyin: "", city: "惠州" }]);
  const raw = (code: string, fromCode: string, toCode: string, departure: string, arrival: string, duration: string): Train => ({ code, trainNo: code, fromCode, toCode, from: all.find(s => s.code === fromCode)!.name, to: all.find(s => s.code === toCode)!.name,
    departure, arrival, duration, saleStatus: "Y", trainsetModel: "CRH6A", date: "2026-10-09", originDate: "2026-10-09", seats: [{ label: "二等座", value: "有", available: true, price: 50 }] });
  const services = [raw("G9101", "IOQ", "IZQ", "09:00", "10:00", "01:00"), raw("G9103", "XWQ", "HUA", "14:00", "15:00", "01:00"), raw("C9105", "PYA", "KBA", "10:30", "13:30", "03:00")];
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const q = new URL(String(input), "https://cr.yukino.bond").searchParams;
    return Response.json({ source: "12306", checkedAt: new Date().toISOString(), trains: services.filter(t => t.fromCode === q.get("from") && t.toCode === q.get("to") && t.date === q.get("date")) });
  }));
  const { container } = render(<RailTransfer stations={all} onPosition={vi.fn()}/>);
  for (const [label, value] of [["出发站", "深圳北"], ["到达站", "惠州北"], ["换乘 1 到达站（可选）", "广州南"], ["最多中转", "2"], ["换乘 2 到达站（可选）", "广州新塘"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByLabelText("城市轨道交通（可选，默认关闭）"));
  await waitFor(() => expect(screen.getByRole("button", { name: "查询中转" })).toBeEnabled());
  fireEvent.click(screen.getByRole("button", { name: "查询中转" }));
  await screen.findByRole("button", { name: /^含地铁／城市轨道（[1-9]/ });
  expect(screen.getByLabelText("城市轨道方案比较")).toHaveTextContent("含城市轨道的最短方案");
  expect(screen.queryByLabelText("方案优先顺序")).not.toBeInTheDocument();
  expect(screen.getByLabelText("排序")).toHaveValue("price");
  fireEvent.change(screen.getByLabelText("排序"), { target: { value: "price" } });
  fireEvent.click(screen.getByRole("button", { name: "查看最短轨道备选" }));
  expect(screen.getByLabelText("排序")).toHaveValue("duration");
  expect(screen.getByRole("button", { name: /^含地铁／城市轨道/ })).toHaveAttribute("aria-pressed", "true");
  await waitFor(() => expect(container.querySelectorAll(".rail-trip")).toHaveLength(1));
  let trip = container.querySelector(".rail-trip") as HTMLElement;
  expect(within(trip).getByText(/地铁 7号线/)).toBeVisible();
  expect(within(trip).getByText(/地铁 13号线/)).toBeVisible();
  expect(within(trip).getByText("G9103")).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: /^减少中转备选/ }));
  expect(screen.getByText(/以下备选经过 广州南.*不限定第二中转站 广州新塘/)).toBeVisible();
  trip = container.querySelector(".rail-trip") as HTMLElement;
  expect(within(trip).getByText("C9105")).toBeVisible();
  expect(within(trip).getByText("惠州北（城际）")).toBeVisible();
  expect(screen.queryByLabelText("城市轨道方案比较")).toBeNull();
  expect(screen.getByLabelText("换乘 2 到达站（可选）")).toHaveValue("广州新塘");
});
it("shows the requested walking connection before slow city alternatives and retains it on cancellation", async () => {
  vi.setSystemTime(new Date("2026-10-05T08:00:00+08:00"));
  const extra: Station = { name: "广州东", code: "GGQ", pinyin: "", city: "广州" };
  const fetchMock = vi.fn(async (input: string | URL, options?: RequestInit) => {
    const url = new URL(String(input), "https://cr.yukino.bond"), key = `${url.searchParams.get("from")}/${url.searchParams.get("to")}`;
    if (url.searchParams.get("mode") === "equipment") return Response.json({ source: "12306", train: url.searchParams.get("train"), date: "2026-10-05", scope: "dated", checkedAt: Date.now(), model: url.searchParams.get("train") === "G91" ? "CR400AF" : "CRH6A" });
    if (url.searchParams.get("from") === "GGQ") return await new Promise<Response>((_resolve, reject) => {
      options?.signal?.addEventListener("abort", () => reject(options.signal!.reason), { once: true });
    });
    const trains = url.searchParams.get("date") !== "2026-10-05" ? [] : key === "IOQ/IZQ" ? [make("G91", "IOQ", "IZQ", "09:00", "10:00", "01:00", 80, "CR400AF")] : key === "PYA/EGQ" ? [make("C92", "PYA", "EGQ", "10:30", "11:00", "00:30", 30, "CRH6A")] : [];
    return Response.json({ source: "12306", trains: trains.map(t => ({ ...t, trainsetModel: null, date: "2026-10-05", originDate: "2026-10-05" })), checkedAt: new Date().toISOString() });
  });
  vi.stubGlobal("fetch", fetchMock);
  const { container } = render(<RailTransfer stations={[...stations, extra]} onPosition={vi.fn()}/>);
  for (const [label, value] of [["出发站", "深圳北"], ["到达站", "西平西"], ["换乘 1 到达站（可选）", "广州南"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "查询中转" }));
  await screen.findByText("已确认的方案先行展示，其余区间及车型票价资料仍在查询中。");
  expect(container.querySelectorAll(".rail-trip")).toHaveLength(1);
  expect(screen.getByRole("button", { name: "取消查询" })).toBeVisible();
  expect(await screen.findByText("车型：CR400AF")).toBeVisible();
  expect(await screen.findByText("车型：CRH6A")).toBeVisible();
  const calls = fetchMock.mock.calls.map(([input]) => new URL(String(input), "https://cr.yukino.bond").searchParams);
  expect(calls.findIndex(query => query.get("from") === "PYA" && query.get("to") === "EGQ")).toBeLessThan(calls.findIndex(query => query.get("from") === "GGQ"));
  fireEvent.click(screen.getByRole("button", { name: "取消查询" }));
  expect(screen.getByText("查询已停止，以下保留已确认的部分方案；其余区间与缺失资料尚未完成。")).toBeVisible();
  expect(screen.getByText("G91")).toBeVisible(); expect(screen.getByText("C92")).toBeVisible();
});
it("shows each leg and physical walk transfer, sorts the summed price and filters whole-trip availability and exact models", async () => {
  localStorage.clear(); const onPosition = vi.fn();
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => {
    const url = new URL(String(input), "https://cr.yukino.bond"), key = `${url.searchParams.get("from")}/${url.searchParams.get("to")}`;
    const trains = url.searchParams.get("date") !== "2026-10-04" ? [] : key === "IOQ/IZQ" ? [make("G1", "IOQ", "IZQ", "09:00", "10:00", "01:00", 80, "CR400AF"), make("G2", "IOQ", "IZQ", "10:00", "11:00", "01:00", 60, "CRH380A")] : key === "PYA/EGQ" ? [make("C10", "PYA", "EGQ", "10:30", "11:00", "00:30", 30, "CRH6A"), make("C20", "PYA", "EGQ", "12:00", "12:30", "00:30", 20, "CRH6A", "无")] : [];
    return Response.json({ source: "12306", checkedAt: new Date().toISOString(), trains });
  }));
  const { container } = render(<RailTransfer stations={stations} onPosition={onPosition}/>);
  for (const [label, value] of [["首程乘车日期", "2026-10-04"], ["出发站", "深圳北"], ["到达站", "西平西"], ["换乘 1 到达站（可选）", "广州南"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "查询中转" }));
  await waitFor(() => expect(container.querySelectorAll(".rail-trip")).toHaveLength(3));
  expect(screen.getByLabelText("排序")).toHaveValue("price");
  fireEvent.change(screen.getByLabelText("排序"), { target: { value: "duration" } });
  let first = container.querySelector(".rail-trip") as HTMLElement;
  expect(within(first).getByText("G1")).toBeVisible();
  expect(within(first).getByText("C10")).toBeVisible();
  expect(within(first).getByText(/相邻站群换乘：广州南 → 番禺/)).toBeVisible();
  fireEvent.change(screen.getByLabelText("排序"), { target: { value: "price" } });
  first = container.querySelector(".rail-trip") as HTMLElement;
  expect(within(first).getByText("G2")).toBeVisible(); expect(first.querySelector(".rail-trip-total strong")?.textContent).toBe("¥80");
  fireEvent.click(within(first).getAllByRole("button", { name: "位置 / 下一站" })[0]);
  expect(onPosition).toHaveBeenCalledWith("G2", "2026-10-03");
  fireEvent.click(screen.getByLabelText("仅看全程有票"));
  expect(container.querySelectorAll(".rail-trip")).toHaveLength(1);
  fireEvent.click(screen.getByLabelText("仅看全程有票"));
  fireEvent.change(screen.getByLabelText("至少一程车型"), { target: { value: "CRH380A" } });
  expect(container.querySelectorAll(".rail-trip")).toHaveLength(1);
  fireEvent.click(screen.getByLabelText("车型筛选要求每程均匹配"));
  expect(screen.getByText("没有符合当前行程类型、车型或余票筛选的方案。")).toBeVisible();
});

it("exposes nationwide city transfers and expands the automatic station search when requested", async () => {
  const endpoints: Station[] = [{ name: "南京", code: "NJH", city: "南京", cityCode: "0711", pinyin: "" }, { name: "银川", code: "YIJ", city: "银川", cityCode: "2301", pinyin: "" }];
  const extra: Station[] = Array.from({ length: 70 }, (_, i) => ({ name: `测试城${i}`, code: `N${String.fromCharCode(65 + Math.floor(i / 26))}${String.fromCharCode(65 + i % 26)}`, city: `测试城${i}`, cityCode: `测试${i}`, pinyin: "" }));
  vi.stubGlobal("fetch", vi.fn(async (input: string | URL) => new URL(String(input), "https://cr.yukino.bond").searchParams.get("mode") === "hubs" ? Response.json({ source: "12306", hubs: [] }) : Response.json({ source: "12306", trains: [], checkedAt: new Date().toISOString() })));
  render(<RailTransfer stations={[...endpoints, ...extra]} onPosition={vi.fn()}/>);
  expect(screen.getByLabelText("允许全国同城异站换乘（需站外交通）")).toBeChecked();
  for (const [label, value] of [["首程乘车日期", "2026-10-09"], ["出发站", "南京"], ["到达站", "银川"]]) fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fireEvent.click(screen.getByRole("button", { name: "查询中转" }));
  await screen.findByRole("button", { name: "扩大范围重新查询" });
  expect(screen.getByText(/^本次选取 64 \/ 70 个全国候选站/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "扩大范围重新查询" }));
  await waitFor(() => expect(screen.getByText(/已请求 .*70 \/ 70 个全国候选站/)).toBeVisible());
  expect(screen.getByLabelText("搜索范围")).toHaveValue("128");
  expect(screen.queryByRole("button", { name: "扩大范围重新查询" })).toBeNull();
});

it("keeps both station fields railway-only even when automatic urban transfers are enabled", async () => {
  render(<RailTransfer stations={stations} onPosition={vi.fn()}/>);
  expect(screen.getByRole("note")).toHaveTextContent("此工具仅用于中转查询。");
  const fields = [screen.getByLabelText("出发站"), screen.getByLabelText("到达站")];
  for (const field of fields) expect(field).toHaveAttribute("placeholder", "请输入国铁车站");
  fireEvent.click(screen.getByLabelText("城市轨道交通（可选，默认关闭）"));
  for (const field of fields) expect(field).toHaveAttribute("placeholder", "请输入国铁车站");
  expect(screen.getByRole("button", { name: "查询中转" })).toBeEnabled();
  fireEvent.change(fields[0], { target: { value: "裕丰围" } });
  fireEvent.change(fields[1], { target: { value: "深圳北" } });
  fireEvent.click(screen.getByRole("button", { name: "查询中转" }));
  expect(await screen.findByText("出发站和到达站请输入国铁车站；城市轨道接驳由系统自动查找。")).toBeInTheDocument();
});

it("keeps transfer preferences together and identifies the automatic urban connection help", () => {
  render(<RailTransfer stations={stations} onPosition={vi.fn()}/>);
  const group = screen.getByRole("group", { name: "接驳选项" });
  expect(within(group).getByRole("checkbox", { name: "起终点也纳入相邻站群" })).toBeVisible();
  expect(within(group).getByRole("checkbox", { name: "允许全国同城异站换乘（需站外交通）" })).toBeVisible();
  const urban = within(group).getByRole("checkbox", { name: "城市轨道交通（可选，默认关闭）" });
  expect(urban).not.toBeChecked();
  expect(urban).toHaveAccessibleDescription("仅在查询时自动规划接驳");
});

it("shows the transfer-only warning next to its title without announcing the icon", () => {
  render(<RailTransfer stations={stations} onPosition={vi.fn()}/>);
  const title = screen.getByRole("heading", { name: "中转行程" });
  const note = screen.getByRole("note");
  expect(title.nextElementSibling).toBe(note);
  expect(note).toHaveTextContent("此工具仅用于中转查询。");
  expect(note.querySelector('svg[aria-hidden="true"]')).not.toBeNull();
  expect(note.parentElement).toHaveClass("rail-query-heading");
  expect(note.parentElement?.nextElementSibling).toHaveTextContent(/查询全国铁路中转/);
});
