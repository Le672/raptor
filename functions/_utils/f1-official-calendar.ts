import type { F1Date, F1Race } from "../../src/lib/f1";

export const OFFICIAL_2027_CALENDAR = "https://www.formula1.com/en/racing/2027";
export const OFFICIAL_2027_START_TIMES = "https://www.formula1.com/en/latest/article/official-grand-prix-start-times-for-2027-f1-season-confirmed.1rQfmyNMmlfKoSXqRXuP6G";

// F1's 9 December 2026 timing announcement contains all 24 race and
// qualifying starts, plus ten sprints; dates are local to the host venue.
const entries = [
  ["bahrain","Bahrain","bahrain","Bahrain International Circuit","Sakhir","Bahrain","Asia/Bahrain","03-14","18:00","19:00","15:00"],
  ["saudi-arabia","Saudi Arabian","jeddah","Jeddah Corniche Circuit","Jeddah","Saudi Arabia","Asia/Riyadh","03-21","21:00","20:00"],
  ["australia","Australian","albert_park","Albert Park Grand Prix Circuit","Melbourne","Australia","Australia/Melbourne","04-04","15:00","16:00","12:00"],
  ["japan","Japanese","suzuka","Suzuka Circuit","Suzuka","Japan","Asia/Tokyo","04-11","15:00","15:00","11:00"],
  ["china","Chinese","shanghai","Shanghai International Circuit","Shanghai","China","Asia/Shanghai","04-18","15:00","16:00"],
  ["miami","Miami","miami","Miami International Autodrome","Miami","USA","America/New_York","05-02","16:00","16:00"],
  ["canada","Canadian","villeneuve","Circuit Gilles Villeneuve","Montreal","Canada","America/Toronto","05-23","15:00","16:00","12:00"],
  ["monaco","Monaco","monaco","Circuit de Monaco","Monte Carlo","Monaco","Europe/Monaco","06-06","15:00","16:00","12:00"],
  ["portugal","Portuguese","portimao","Autódromo Internacional do Algarve","Portimão","Portugal","Europe/Lisbon","06-20","15:00","16:00"],
  ["great-britain","British","silverstone","Silverstone Circuit","Silverstone","UK","Europe/London","07-04","15:00","16:00","12:00"],
  ["austria","Austrian","red_bull_ring","Red Bull Ring","Spielberg","Austria","Europe/Vienna","07-11","15:00","16:00"],
  ["belgium","Belgian","spa","Circuit de Spa-Francorchamps","Spa","Belgium","Europe/Brussels","07-25","15:00","16:00"],
  ["hungary","Hungarian","hungaroring","Hungaroring","Mogyoród","Hungary","Europe/Budapest","08-01","15:00","16:00"],
  ["italy","Italian","monza","Autodromo Nazionale Monza","Monza","Italy","Europe/Rome","09-05","15:00","16:00","12:00"],
  ["spain","Spanish","madring","MADRING","Madrid","Spain","Europe/Madrid","09-12","15:00","16:00"],
  ["azerbaijan","Azerbaijan","baku","Baku City Circuit","Baku","Azerbaijan","Asia/Baku","09-26","15:00","16:00"],
  ["turkiye","Turkish","istanbul","Istanbul Park","Istanbul","Türkiye","Europe/Istanbul","10-03","15:00","16:00"],
  ["singapore","Singapore","marina_bay","Marina Bay Street Circuit","Singapore","Singapore","Asia/Singapore","10-10","20:00","21:00"],
  ["united-states","United States","americas","Circuit of the Americas","Austin","USA","America/Chicago","10-24","15:00","16:00"],
  ["mexico","Mexico City","rodriguez","Autódromo Hermanos Rodríguez","Mexico City","Mexico","America/Mexico_City","10-31","14:00","15:00"],
  ["brazil","São Paulo","interlagos","Autódromo José Carlos Pace","São Paulo","Brazil","America/Sao_Paulo","11-07","14:00","15:00","11:00"],
  ["las-vegas","Las Vegas","vegas","Las Vegas Strip Circuit","Las Vegas","USA","America/Los_Angeles","11-20","20:00","20:00"],
  ["qatar","Qatar","losail","Lusail International Circuit","Lusail","Qatar","Asia/Qatar","12-05","19:00","21:00","17:00"],
  ["abu-dhabi","Abu Dhabi","yas_marina","Yas Marina Circuit","Yas Marina","UAE","Asia/Dubai","12-12","17:00","18:00","14:00"],
] as const;

function asUtc(date: string, time: string, timeZone: string): F1Date {
  const wall = Date.parse(date + "T" + time + ":00Z");
  const formatter = new Intl.DateTimeFormat("en-GB", { timeZone, timeZoneName: "longOffset" });
  // Read the track's offset on the event date, not at build time or the GP date
  // for earlier sessions. Melbourne changes offset on its 2027 race weekend.
  const noon = new Date(date + "T12:00:00Z");
  const label = formatter.formatToParts(noon).find(part => part.type === "timeZoneName")?.value;
  const parts = label?.match(/^GMT([+-])(\d\d):(\d\d)$/);
  if (label !== "GMT" && !parts) throw new Error("Unknown F1 track time zone: " + timeZone);
  const offset = parts ? (Number(parts[2]) * 60 + Number(parts[3])) * (parts[1] === "-" ? -1 : 1) : 0;
  const iso = new Date(wall - offset * 60000).toISOString();
  return { date: iso.slice(0, 10), time: iso.slice(11, 19) + "Z" };
}

export function officialF1Calendar(year: number): F1Race[] {
  if (year !== 2027) return [];
  return entries.map(([slug, name, circuitId, circuitName, locality, country, timeZone, day, race, qualifying, sprint = ""], index) => {
    const localDate = "2027-" + day;
    const saturday = new Date(Date.parse(localDate + "T12:00:00Z") - 86400000).toISOString().slice(0, 10);
    return {
      season: "2027", round: String(index + 1), raceName: name + " Grand Prix", ...asUtc(localDate, race, timeZone),
      url: OFFICIAL_2027_CALENDAR + "/" + slug,
      Circuit: { circuitId, circuitName, Location: { lat: "", long: "", locality, country } },
      Qualifying: asUtc(saturday, qualifying, timeZone),
      ...(sprint ? { Sprint: asUtc(saturday, sprint, timeZone) } : {}),
    };
  });
}
