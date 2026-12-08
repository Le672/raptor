import { requestRailData } from "./rail-api";
import { applyFares, hasMissingFares } from "./rail-fares";
import type { Fare } from "./rail-fares";
import { equipmentFields, loadTrainEquipment } from "./rail-equipment";
import { mtrLiveryModel } from "./mtr-vibrant";
import { trainIdentity } from "./rail-tickets";
import type { Train } from "./rail-tickets";
const fares = new Map<string, { at: number; value: Record<string, Fare> }>();
const pending = new Map<string, Promise<Record<string, Fare> | null>>();
const signalPending = new WeakMap<AbortSignal, Map<string, Promise<Record<string, Fare> | null>>>();
async function ticketFares(train: Train, date: string, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const key = `${train.code}/${trainIdentity(train, date)}`, cached = fares.get(key);
  if (cached && Date.now() - cached.at < 5 * 60000 && !hasMissingFares(applyFares(train.seats, cached.value))) return cached.value;
  let requests = pending;
  if (signal) {
    requests = signalPending.get(signal) || new Map();
    signalPending.set(signal, requests);
  }
  if (requests.has(key)) return requests.get(key)!;
  const request = (async () => {
    let value: Record<string, Fare> | null = null;
    try {
      const params = new URLSearchParams({ mode: "fare", date: train.date || date, train: train.code, from: train.fromCode || train.from, to: train.toCode || train.to });
      const data = await requestRailData<{ source: string; train: string; date: string; fromCode: string; toCode: string; prices: Record<string, Fare> }>(params, signal);
      signal?.throwIfAborted();
      if (data.source !== "12306" || data.train !== train.code || data.date !== (train.date || date) ||
          !/^[A-Z]{3}$/.test(data.fromCode) || !/^[A-Z]{3}$/.test(data.toCode) ||
          (/^[A-Z]{3}$/.test(params.get("from")!) && data.fromCode !== params.get("from")) ||
          (/^[A-Z]{3}$/.test(params.get("to")!) && data.toCode !== params.get("to")) ||
          !data.prices || typeof data.prices !== "object" || Array.isArray(data.prices)) throw new Error("Official fare unavailable");
      value = data.prices;
    } catch { signal?.throwIfAborted(); }
    if (value && !hasMissingFares(applyFares(train.seats, value))) {
      if (fares.size >= 500) fares.delete(fares.keys().next().value!);
      fares.set(key, { at: Date.now(), value });
    }
    return value;
  })();
  requests.set(key, request);
  try { return await request; } finally { requests.delete(key); }
}
export async function enrichTrainFares(train: Train, date: string, signal?: AbortSignal): Promise<Train> {
  const unresolved = () => ({ ...train, fareStatus: hasMissingFares(train.seats) ? "missing" as const : "available" as const });
  if (signal?.aborted) return unresolved();
  let prices: Record<string, Fare> | null;
  try { prices = hasMissingFares(train.seats) ? await ticketFares(train, date, signal) : null; }
  catch (error) { if (signal?.aborted) return unresolved(); throw error; }
  if (signal?.aborted) return unresolved();
  const seats = prices ? applyFares(train.seats, prices) : train.seats;
  return { ...train, seats, fareStatus: hasMissingFares(seats) ? "error" : "available" };
}
export async function enrichTrainDetails(train: Train, date: string, signal?: AbortSignal): Promise<Train> {
  const [equipment, priced] = await Promise.all([
    train.trainsetModel && train.trainsetSource !== "RailGo" && train.trainsetScope !== "inferred" ? Promise.resolve(train) : loadTrainEquipment(train.code, train.originDate || train.date || date).then(item => {
      const next = { ...train, ...equipmentFields(item) };
      return { ...next, trainsetSource: item.model ? item.source : null, trainsetScope: item.model ? item.scope : "reference" as const,
        trainsetModel: mtrLiveryModel(next, { date: item.date, fromCode: train.fromCode, toCode: train.toCode }) };
    }),
    enrichTrainFares(train, date, signal),
  ]);
  return { ...equipment, seats: priced.seats, fareStatus: priced.fareStatus };
}
export async function enrichTrainList(trains: Train[], date: string, onBatch: (updates: Train[], completed: number) => void, signal?: AbortSignal) {
  const unique = [...new Map(trains.map(t => [trainIdentity(t, date), t])).values()];
  for (let i = 0; i < unique.length; i += 3) {
    if (signal?.aborted) return;
    let batch: Train[];
    try { batch = await Promise.all(unique.slice(i, i + 3).map(t => enrichTrainDetails(t, date, signal))); }
    catch (error) { if (signal?.aborted) return; throw error; }
    if (signal?.aborted) return;
    onBatch(batch, Math.min(i + 3, unique.length));
  }
}
export function mergeTrainDetails<T extends Train>(train: T, updated: Train | undefined): T {
  return updated ? { ...train, trainsetModel: updated.trainsetModel, trainsetOwner: updated.trainsetOwner, trainOperator: updated.trainOperator,
    trainsetSource: updated.trainsetSource, trainsetScope: updated.trainsetScope, trainsetDate: updated.trainsetDate,
    trainsetNumber: updated.trainsetNumber, trainsetCheckedAt: updated.trainsetCheckedAt, trainsetHistory: updated.trainsetHistory,
    seats: updated.seats, fareStatus: updated.fareStatus } : train;
}
