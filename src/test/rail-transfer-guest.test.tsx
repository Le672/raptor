import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { RailTransfer } from "../components/RailTransfer";
import { useAuthStore } from "../hooks/useAuthStore";
import { searchTransfers, type TransferResult } from "../lib/rail-transfer";
import { safeAuthReturn } from "../lib/auth-return";

vi.mock("../lib/rail-transfer", async original => ({ ...await original<typeof import("../lib/rail-transfer")>(), searchTransfers: vi.fn() }));

afterEach(() => { cleanup(); vi.unstubAllGlobals(); localStorage.clear(); });
it("shows both train numbers but does not load or render connection details for guests", async () => {
  useAuthStore.setState({ user: null, token: null, isLoading: false });
  const fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  const stations = [{ code: "HUA", name: "惠州北", city: "惠州", pinyin: "huizhoubei" },
    { code: "KNA", name: "惠州南", city: "惠州", pinyin: "huizhounan" }];
  const [from, to] = stations, stamp = Date.now();
  const leg = (code: string, a: typeof from, b: typeof to) => ({ code, from: a.name, to: b.name, fromCode: a.code, toCode: b.code, date: "2026-12-17", departure: "10:00", arrival: "11:00", departureAt: stamp, arrivalAt: stamp + 3600000, seats: [], saleStatus: "Y", duration: "01:00", trainsetModel: null });
  const value: TransferResult = { from: from.name, to: to.name, date: "2026-12-17", checkedAt: new Date().toISOString(), trips: [
    { id: "preview", legs: [leg("G501", from, to), leg("G502", to, from)], connections: [{ kind: "city", from, to, minimum: 90, note: "私有接驳说明" }], departureAt: stamp, arrivalAt: stamp + 7200000, duration: 120 },
  ], hubs: [], warnings: [], queryCount: 0, candidateCount: 0, hubLimit: 64 };
  vi.mocked(searchTransfers).mockResolvedValue(value);
  render(<RailTransfer stations={stations} onPosition={vi.fn()}/>);
  fireEvent.change(screen.getByLabelText("出发站"), { target: { value: from.name } });
  fireEvent.change(screen.getByLabelText("到达站"), { target: { value: to.name } });
  fireEvent.click(screen.getByRole("button", { name: "查询中转" }));
  expect(await screen.findByText("G501")).toBeVisible();
  expect(screen.getByText("G502")).toBeVisible();
  expect(screen.getByRole("article", { name: "方案 01" })).toBeVisible();
  expect(screen.queryByText("私有接驳说明")).not.toBeInTheDocument();
  expect(screen.queryByText("站外换乘")).not.toBeInTheDocument();
  const link = screen.getByRole("link", { name: "登录查看中转详情" }) as HTMLAnchorElement;
  expect(safeAuthReturn(new URL(link.href).searchParams.get("returnTo"))).toBe("https://cr.yukino.bond/transfer");
  expect(safeAuthReturn("https://unknown.yukino.bond/elsewhere")).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
  act(() => useAuthStore.setState({ user: { id: 1, name: "Test", email: "test@example.invalid", role: "user" }, isLoading: false }));
  const detailCard = screen.getByRole("article", { name: "方案 01" });
  expect(detailCard).toHaveAttribute("data-plan-kind", "站外换乘");
  expect(detailCard).toHaveTextContent("G501 → G502");
  expect(screen.getByText("公交／地铁接驳详情").closest("details")).not.toHaveAttribute("open");
  act(() => useAuthStore.getState().logout());
  expect(screen.queryByText("公交／地铁接驳详情")).not.toBeInTheDocument();
  expect(screen.getByText("G502")).toBeVisible();
});
