import type { PortalDatabase } from "./db";
import type { OfficialTrainRoute } from "../../src/lib/rail-official";
import type { TrainEquipment } from "../../src/lib/rail-equipment";
import { bureauFromOperator } from "../../src/lib/rail-bureau";

const init = new WeakMap<PortalDatabase, Promise<unknown>>();
let lastPrune = "";
async function prepare(db: PortalDatabase) {
  let work = init.get(db);
  if (!work) {
    work = db.prepare(`CREATE TABLE IF NOT EXISTS rail_bureau_observations (
      day TEXT NOT NULL, code TEXT NOT NULL, train_no TEXT NOT NULL,
      bureau TEXT NOT NULL, checked_at INTEGER NOT NULL,
      PRIMARY KEY(day,code,train_no)
    )`).run();
    init.set(db, work);
  }
  try { await work; } catch (error) { init.delete(db); throw error; }
}
export async function recordRailBureau(db: PortalDatabase, code: string, route: OfficialTrainRoute, equipment: TrainEquipment) {
  const bureau = equipment.source === "12306" ? bureauFromOperator(equipment.operator) : null;
  if (!bureau || !/^[A-Z0-9]{6,24}$/i.test(route.trainNo)) return;
  try {
    await prepare(db);
    await db.prepare(`INSERT INTO rail_bureau_observations(day,code,train_no,bureau,checked_at)
      VALUES (?,?,?,?,?) ON CONFLICT(day,code,train_no) DO UPDATE SET bureau=excluded.bureau,checked_at=excluded.checked_at
      WHERE excluded.checked_at>=rail_bureau_observations.checked_at`)
      .bind(equipment.date,code,route.trainNo,bureau,equipment.checkedAt).run();
    const today = new Date().toISOString().slice(0, 10);
    if(lastPrune!==today){
      await db.prepare("DELETE FROM rail_bureau_observations WHERE day < ?").bind(new Date(Date.now()-7*86400000).toISOString().slice(0,10)).run();
      lastPrune=today;
    }
  } catch { /* Lookup still succeeds if the optional index cannot be written. */ }
}
export async function readRailBureaus(db:PortalDatabase,today:string){
  await prepare(db);
  const since=new Date(Date.parse(today+"T00:00:00Z")-4*86400000).toISOString().slice(0,10);
  const {results}=await db.prepare("SELECT day AS date,code,train_no AS trainNo,bureau FROM rail_bureau_observations WHERE day BETWEEN ? AND ? ORDER BY day DESC LIMIT 30000").bind(since,today).all();
  return results??[];
}
