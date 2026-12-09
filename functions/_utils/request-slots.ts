export function requestSlots(limit: number, lifetimeMs: number) {
  const leases = new Map<symbol, number>();
  return {
    acquire(now = Date.now()) {
      for (const [token, until] of leases) if (until <= now) leases.delete(token);
      if (leases.size >= limit) return null;
      const token = Symbol();
      leases.set(token, now + lifetimeMs);
      return token;
    },
    release(token: symbol) { leases.delete(token); },
  };
}
