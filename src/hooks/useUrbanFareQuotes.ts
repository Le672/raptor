import { useEffect, useRef, useState } from "react";
import { requestUrbanFare } from "../lib/urban-fare-client";
import type { FareLookup, FareTask } from "../lib/urban-fare-client";

type Worker = { controller: AbortController; queue: FareTask[]; seen: Set<string>; active: number };
export function useUrbanFareQuotes(tasks: FareTask[], scope: number, stopped = false) {
  const current = useRef<Worker | null>(null);
  const [state, setState] = useState<{ scope: number; values: Record<string, FareLookup> }>({ scope, values: {} });
  useEffect(() => {
    const worker: Worker = { controller: new AbortController(), queue: [], seen: new Set(), active: 0 };
    current.current = worker;
    setState({ scope, values: {} });
    return () => { worker.controller.abort(); if (current.current === worker) current.current = null; };
  }, [scope]);
  useEffect(() => { if (stopped) { current.current?.controller.abort(); if (current.current) current.current.queue.length = 0; } }, [stopped, scope]);
  useEffect(() => {
    const worker = current.current;
    if (!worker || stopped) return;
    for (const task of tasks) if (!worker.seen.has(task.key)) { worker.seen.add(task.key); worker.queue.push(task); }
    const pump = () => {
      while (worker.active < 2 && worker.queue.length && !worker.controller.signal.aborted) {
        const task = worker.queue.shift()!;
        worker.active++;
        void requestUrbanFare(task, worker.controller.signal).catch(error => ({ quote: null, reason: error instanceof Error ? error.message : "官方票价暂时无法获取" } as FareLookup)).then(value => {
          if (current.current === worker && !worker.controller.signal.aborted) setState(previous => ({ scope, values: { ...previous.values, [task.key]: value } }));
        }).finally(() => { worker.active--; pump(); });
      }
    };
    pump();
  }, [tasks, scope, stopped]);
  return state.scope === scope ? state.values : {};
}
