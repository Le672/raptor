import { useEffect, useRef, useState } from "react";
import { bureauKey, type BureauIdentity } from "../lib/rail-bureau";
import { getOfficialEquipment } from "../lib/rail-equipment";

// Public cached references are served separately. This hook never queries a
// train without an explicit single-train action, nor loops over the roster.
export function useBureauChecks(index: Map<string,string>, ready: boolean,
  refresh: (signal: AbortSignal) => Promise<boolean>) {
  const [busy, setBusy] = useState(false);
  const [delayed, setDelayed] = useState(false);
  const pending = useRef(false), controller = useRef<AbortController>();
  useEffect(() => () => controller.current?.abort(), []);
  const checkOne = async (train: BureauIdentity) => {
    if (!ready || !train.trainNo || pending.current || index.has(bureauKey(train))) return false;
    const current = new AbortController();
    controller.current = current;
    pending.current = true;
    setBusy(true);
    try {
      const result = await getOfficialEquipment(train.code, train.date);
      if (current.signal.aborted) return false;
      if (!result || !await refresh(current.signal)) throw new Error();
      if (!current.signal.aborted) setDelayed(false);
      return !current.signal.aborted;
    } catch {
      if (!current.signal.aborted) setDelayed(true);
      return false;
    } finally {
      pending.current = false;
      if (!current.signal.aborted) setBusy(false);
    }
  };
  return {busy, delayed, checkOne};
}
