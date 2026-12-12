import { useEffect, useRef, useState } from "react";
import { bureauKey, type BureauIdentity } from "../lib/rail-bureau";
import { getOfficialEquipment } from "../lib/rail-equipment";

export function useBureauChecks(trains: BureauIdentity[], index: Map<string,string>, ready: boolean,
  refresh: (signal: AbortSignal) => Promise<boolean>, priority: BureauIdentity[]) {
  const [enabled, setEnabled] = useState(true);
  const [busy, setBusy] = useState(false);
  const [delayed, setDelayed] = useState(false);
  const latest = useRef({trains, index, priority});
  const retryAt = useRef(new Map<string, number>());
  const resumeAt = useRef(0);
  const pending = useRef(false);
  useEffect(() => { latest.current = {trains, index, priority}; }, [trains, index, priority]);

  useEffect(() => {
    if (!enabled || !ready) return;
    const controller = new AbortController();
    const signal = controller.signal;
    let sinceRefresh = 0;
    const check = async () => {
      const now = Date.now();
      if (pending.current || document.hidden || navigator.onLine === false || now < resumeAt.current) return;
      const {trains, index, priority} = latest.current;
      const eligible = (train: BureauIdentity) => !!train.trainNo && !index.has(bureauKey(train))
        && (retryAt.current.get(bureauKey(train)) ?? 0) <= now;
      const train = priority.find(eligible) ?? trains.find(eligible);
      if (!train && !sinceRefresh) return;
      pending.current = true;
      try {
        if (train) {
          setBusy(true);
          const key = bureauKey(train);
          retryAt.current.set(key, now + 15 * 60_000);
          const result = await getOfficialEquipment(train.code, train.date);
          if (signal.aborted) return;
          if (!result) throw new Error();
          setDelayed(false);
          sinceRefresh++;
        }
        if ((!train || sinceRefresh >= 4) && !document.hidden) {
          sinceRefresh = 0;
          if (!await refresh(signal)) throw new Error();
        }
      } catch {
        if (!signal.aborted) {
          resumeAt.current = Date.now() + 60_000;
          setDelayed(true);
        }
      } finally {
        pending.current = false;
        if (!signal.aborted) setBusy(false);
      }
    };
    const timer = window.setInterval(check, 5000);
    void check();
    return () => { controller.abort(); window.clearInterval(timer); };
  }, [enabled, ready, refresh]);
  return {enabled, busy: enabled && ready && busy, delayed, toggle: () => {
    setBusy(false);
    setEnabled(value => !value);
  }};
}
