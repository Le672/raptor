// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Login from "../pages/Login";
import { api } from "../lib/api";
import { requestHumanProof } from "../../shared/turnstile/browser.mjs";

vi.mock("../hooks/useSiteNavigate", () => ({useSiteNavigate: () => vi.fn()}));
vi.mock("../hooks/useAuthStore", () => ({useAuthStore: () => ({})}));
vi.mock("../components/SiteLink", () => ({SiteLink: "a"}));
vi.mock("../lib/api", () => ({api:{login: vi.fn(async () => { throw new Error("test"); })}}));
vi.mock("../../shared/turnstile/browser.mjs", () => ({requestHumanProof: vi.fn(async () => "proof")}));
afterEach(() => { cleanup(); vi.clearAllMocks(); });
const setup = () => render(<MemoryRouter><Login /></MemoryRouter>);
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
