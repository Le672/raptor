// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Login from "../pages/Login";
import { api } from "../lib/api";
import { requestHumanProof } from "../../shared/turnstile/browser.mjs";

const { navigate, auth } = vi.hoisted(() => ({ navigate: vi.fn(), auth: {setUser: vi.fn(), setToken: vi.fn()} }));
vi.mock("../hooks/useSiteNavigate", () => ({useSiteNavigate: () => navigate}));
vi.mock("../hooks/useAuthStore", () => ({useAuthStore: () => auth}));
vi.mock("../components/SiteLink", () => ({SiteLink: "a"}));
vi.mock("../lib/api", () => ({api:{login: vi.fn(async () => { throw new Error("test"); }), getMe: vi.fn(async () => { throw new Error("not signed in"); })}}));
vi.mock("../../shared/turnstile/browser.mjs", () => ({requestHumanProof: vi.fn(async () => "proof")}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const setup = (url = "/login") => render(<MemoryRouter initialEntries={[url]}><Login /></MemoryRouter>);
const enter = (label:string, value:string) => fireEvent.change(screen.getByLabelText(label), {target:{value}});
const submit = () => fireEvent.click(screen.getByRole("button",{name:"登录"}));

it.each(["Alice","Alice@YUKINO.BOND"])("submits a single fixed domain for %s", async value => {
  setup();
  enter("邮箱账号", value);
  expect((screen.getByLabelText("邮箱账号") as HTMLInputElement).value).toBe("Alice");
  expect(screen.getByText("@yukino.bond")).toBeTruthy();
  enter("密码","example");
  submit();
  await waitFor(() => expect(api.login).toHaveBeenCalledWith("alice@yukino.bond","example","mail","proof"));
});

it("rejects foreign domains before verification and keeps legacy login separate", async () => {
  setup();
  enter("邮箱账号","alice@example.org");
  enter("密码","example");
  submit();
  expect(requestHumanProof).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"原主站账号"}));
  expect(screen.queryByText("@yukino.bond")).toBeNull();
  expect((screen.getByLabelText("密码") as HTMLInputElement).value).toBe("");
  enter("邮箱","admin@example.org");
  enter("密码","legacy");
  submit();
  await waitFor(() => expect(api.login).toHaveBeenCalledWith("admin@example.org","legacy","local","proof"));
});

it("keeps login focused on the form rather than repeating account instructions", () => {
  setup();
  expect(screen.getByRole("heading", { name: "欢迎回来" })).toBeTruthy();
  expect(screen.queryByText(/无需重复注册/)).toBeNull();
  expect(screen.getByRole("button", { name: "显示密码" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "显示密码" }));
  expect(screen.getByRole("button", { name: "隐藏密码" }).getAttribute("aria-pressed")).toBe("true");
  expect((screen.getByLabelText("密码") as HTMLInputElement).type).toBe("text");
  fireEvent.click(screen.getByRole("button", { name: "原主站账号" }));
  expect(screen.queryByText(/保留已有管理员权限/)).toBeNull();
  expect((screen.getByLabelText("密码") as HTMLInputElement).type).toBe("password");
});

it("announces invalid account names without submitting", () => {
  setup();
  enter("邮箱账号", "alice@example.org");
  enter("密码", "example");
  submit();
  expect(screen.getByRole("alert").textContent).toContain("账号名");
  expect(api.login).not.toHaveBeenCalled();
});

it("continues to the requested page on deliberate sign-in even for an administrator", async () => {
  const user = { id: 1, name: "Admin", email: "a@example.test", role: "admin" as const };
  vi.mocked(api.login).mockResolvedValueOnce({ token: "test", user });
  const destination = "/f1?tab=leclerc#vote";
  setup("/login?" + new URLSearchParams({ next: destination, interactive: "1" }));
  enter("邮箱账号", "alice");
  enter("密码", "example");
  const button = await screen.findByRole("button", {name: "登录"});
  fireEvent.click(button);
  await waitFor(() => expect(navigate).toHaveBeenCalledWith(destination, { replace: true }));
});

it("continues to the requested page when an existing session is restored", async () => {
  const user = { id: 1, name: "Reader", email: "a@example.test", role: "user" as const };
  vi.mocked(api.getMe).mockResolvedValueOnce({ user });
  const destination = "/uses?section=hardware#devices";
  setup("/login?" + new URLSearchParams({ next: destination }));
  await waitFor(() => expect(navigate).toHaveBeenCalledWith(destination, { replace: true }));
  expect(api.login).not.toHaveBeenCalled();
});

it("does not silently return when a visitor deliberately opens the login form", async () => {
  const user = { id: 1, name: "Reader", email: "a@example.test", role: "user" as const };
  vi.mocked(api.getMe).mockResolvedValueOnce({ user });
  const destination = "/uses?section=hardware#devices";
  setup("/login?" + new URLSearchParams({ next: destination, interactive: "1" }));
  const form = await screen.findByRole("button", { name: "登录" });
  expect(form).not.toBeDisabled();
  expect(api.getMe).not.toHaveBeenCalled();
  expect(navigate).not.toHaveBeenCalled();
  vi.mocked(api.getMe).mockReset().mockRejectedValue(new Error("not signed in"));
});
