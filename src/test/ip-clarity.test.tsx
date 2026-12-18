// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import Ip from "@/pages/Ip";
import { assessIp, type IpReport } from "@/lib/ip";

const { queryIp, refresh } = vi.hoisted(() => ({ queryIp: vi.fn(), refresh: vi.fn() }));
vi.mock("@/lib/ip-client", () => ({ queryIp }));
vi.mock("@/hooks/useVisitorNetwork", () => ({ useVisitorNetwork: () => ({
  loading: false, error: null, refresh,
  data: { ip: "1.1.1.1", version: "IPv4", asn: "AS13335", organization: "Example" },
}) }));
vi.mock("@/components/IpAiRisk", () => ({ IpAiRisk: () => <div>AI 诊断详情</div> }));
vi.mock("@/components/IpSources", () => ({ IpSources: () => <div>公开证据详情</div>, ipDateText: () => "2026-12-19" }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

function result(ip: string): IpReport {
  return { ip, version: ip.includes(":") ? "IPv6" : "IPv4", checkedAt: "2026-12-19T00:00:00.000Z", model: "yukino-ip-v2", sources: [], assessment: assessIp([]) };
}

test("clear landing: own connection and another-address lookup stay separate without a request", () => {
  render(<Ip />);
  expect(screen.getByRole("heading", { level: 1, name: "IP 地址查询" })).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "我的公网 IP" })).getByText("1.1.1.1")).toBeTruthy();
  const lookup = screen.getByRole("region", { name: "查询指定 IP" });
  expect((within(lookup).getByRole("textbox") as HTMLInputElement).value).toBe("");
  expect(queryIp).not.toHaveBeenCalled();
  expect(screen.queryByText("公开证据详情")).toBeNull();
});

test("evaluate only after an explicit own-address action and render the real report area", async () => {
  queryIp.mockResolvedValueOnce(result("1.1.1.1"));
  render(<Ip />);
  fireEvent.click(screen.getByRole("button", { name: "检测我的 IP" }));
  await waitFor(() => expect(queryIp).toHaveBeenCalledWith("1.1.1.1", expect.any(AbortSignal)));
  expect(await screen.findByText("公开证据详情")).toBeTruthy();
  expect(within(screen.getByRole("region", { name: "查询结果" })).getByText("1.1.1.1")).toBeTruthy();
});

test("manual lookup retains validation and accepts a public IPv6 address", async () => {
  queryIp.mockResolvedValueOnce(result("2606:4700:4700::1111"));
  render(<Ip />);
  const field = screen.getByRole("textbox");
  const submit = screen.getByRole("button", { name: "查询纯净度" });
  fireEvent.change(field, { target: { value: "192.168.1.1" } });
  fireEvent.click(submit);
  expect(screen.getByRole("alert").textContent).toContain("不支持内网地址");
  expect(queryIp).not.toHaveBeenCalled();
  fireEvent.change(field, { target: { value: "2606:4700:4700::1111" } });
  fireEvent.click(submit);
  expect(await screen.findByText("公开证据详情")).toBeTruthy();
  expect(queryIp).toHaveBeenCalledWith("2606:4700:4700::1111", expect.any(AbortSignal));
  expect(screen.queryByRole("alert")).toBeNull();
});
