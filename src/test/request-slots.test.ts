import { describe, expect, it } from "vitest";
import { requestSlots } from "../../functions/_utils/request-slots";

describe("request concurrency leases", () => {
  it("bounds active work and releases completed work", () => {
    const slots = requestSlots(2, 100);
    const first = slots.acquire(1000)!;
    expect(slots.acquire(1000)).not.toBeNull();
    expect(slots.acquire(1000)).toBeNull();
    slots.release(first);
    expect(slots.acquire(1001)).not.toBeNull();
  });
  it("expires abandoned work without retaining promises or releasing a newer lease", () => {
    const slots = requestSlots(1, 100);
    const abandoned = slots.acquire(1000)!;
    expect(slots.acquire(1099)).toBeNull();
    const recovered = slots.acquire(1100);
    expect(recovered).not.toBeNull();
    slots.release(abandoned);
    expect(slots.acquire(1101)).toBeNull();
    slots.release(recovered!);
    expect(slots.acquire(1101)).not.toBeNull();
  });
});
