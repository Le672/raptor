import { expect, it, vi } from "vitest";
import { mtrFare, parseFareCsv } from "../../functions/_lib/mtr-fares";
it("parses quoted CSV safely without executing source content", () => {
  expect(parseFareCsv('"a","b,c"\r\n"d","e""f"')).toEqual([["a", "b,c"], ["d", 'e"f']]);
});
it("uses adult single-ticket HKD, not Octopus, and resolves official station IDs", async () => {
  const fetcher = vi.fn<typeof fetch>(async input => new Response(String(input).includes("stations") ? '"Chinese Name","Station ID"\n"中環",1\n"金鐘",2\n' : 'SRC_STATION_ID,DEST_STATION_ID,OCT_ADT_FARE,SINGLE_ADT_FARE\n1,2,4.9,5\n'));
  expect(await mtrFare("中环", "金钟", false, fetcher)).toMatchObject({ amount: 5, currency: "HKD" });
  expect(await mtrFare("西九龙", "金钟", false, fetcher)).toBeNull();
});
