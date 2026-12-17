import { signJWT } from "../../functions/_utils/auth";

export const fixtureUser = { id: 123, email: "rail-test@example.invalid", name: "Rail Test", role: "user" as const };
export const fixtureEnv = { JWT_SECRET: "rail-local-test-secret-not-production", DB: { prepare: () => ({ bind: () => ({ first: async () => fixtureUser }) }) } };
export async function railAuthenticated(request: Request) {
  const token = await signJWT({ ...fixtureUser, userId: fixtureUser.id }, fixtureEnv);
  const headers = new Headers(request.headers);
  headers.set("Authorization", `Bearer ${token}`);
  return { request: new Request(request, { headers }), env: fixtureEnv };
}
