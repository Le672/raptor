import { describe, it, expect, vi, afterEach } from "vitest";
import { parseDriverOfTheDay } from "../../functions/_utils/f1-driver-of-the-day";


afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

describe("F1 official source freshness", () => {
  it("parses a yearless official award heading only when race links match the season", () => {
    const fixture = '<h1>Salesforce Driver of the Day Award</h1><table><thead><tr><th>Grand Prix</th><th>Winner</th></tr></thead><tbody><tr><td><a href="/en/results/2026/races/1302/abu-dhabi/race-result">Abu Dhabi</a></td><td>Max Verstappen<span class="md:hidden">VER</span></td></tr></tbody></table>';
    expect(parseDriverOfTheDay(fixture, 2026)).toEqual([{ race: "Abu Dhabi", driver: "Max Verstappen", raceUrl: "https://www.formula1.com/en/results/2026/races/1302/abu-dhabi/race-result" }]);
    expect(() => parseDriverOfTheDay(fixture, 2025)).toThrow();
  });

  it("uses the verified 2027 calendar when Jolpica has not published it", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ MRData: { RaceTable: { Races: [] }, StandingsTable: { StandingsLists: [] } } })));
    const { onRequestGet } = await import("../../functions/api/f1");
    const r = await onRequestGet({ request: new Request("https://f1.yukino.bond/api/f1?action=season&year=2027") });
    const d = await r.json();
    expect(r.status).toBe(200);
    expect(d.races).toHaveLength(24);
    expect(d.races.filter((race: { Sprint?: unknown }) => race.Sprint)).toHaveLength(10);
    expect(d.source).toContain("FIA");
    expect(d.drivers).toEqual([]);
    expect(d.teams).toEqual([]);
    expect(d.races[4]).toMatchObject({ raceName: "Chinese Grand Prix", date: "2027-04-18", time: "07:00:00Z", Qualifying: { date: "2027-04-17", time: "08:00:00Z" } });
    expect(d.races[4].Sprint).toBeUndefined();
    expect(d.races[2].Qualifying).toEqual({ date: "2027-04-03", time: "05:00:00Z" });
    expect(d.races[2].time).toBe("05:00:00Z");
    expect(d.races[21]).toMatchObject({ date: "2027-11-21", time: "04:00:00Z" });
  });
  it("does not hide official rounds when only some Jolpica dates have arrived", async () => {
    const incoming = { round: "1", raceName: "Bahrain Grand Prix", date: "2027-03-14", time: "15:00:00Z", Circuit: { circuitId: "bahrain", Location: { lat: "26.03", long: "50.51" } }, FirstPractice: { date: "2027-03-12", time: "11:30:00Z" } };
    vi.stubGlobal("fetch", vi.fn(async (url: string) => Response.json({ MRData: { RaceTable: { Races: url.includes("/2027.json") ? [incoming] : [] }, StandingsTable: { StandingsLists: [] } } })));
    const { onRequestGet } = await import("../../functions/api/f1");
    const r = await onRequestGet({ request: new Request("https://www.yukino.bond/api/f1?action=season&year=2027") });
    const d = await r.json();
    expect(d.races).toHaveLength(24);
    expect(d.races[0]).toMatchObject({ FirstPractice: incoming.FirstPractice, Qualifying: { date: "2027-03-13" }, Circuit: { circuitName: "Bahrain International Circuit", Location: { lat: "26.03", locality: "Sakhir" } } });
  });
});
