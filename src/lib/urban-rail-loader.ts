import railMapVersion from "../data/rail-map-version.json";
import type { UrbanNetwork } from "./urban-rail-types";

let networkPromise: Promise<UrbanNetwork> | undefined;

export function urbanRailDatasetUrl() {
  return `/rail-network/${railMapVersion.version}/urban-rail-network.json`;
}

/**
 * Loads the urban rail network dataset once and shares it across callers.
 * On web HTTP(S) origins it fetches the versioned immutable asset under
 * /rail-network/<version>/ so app code updates do not invalidate the 2.7 MB
 * JSON cache; falls back to the dynamic bundle import on desktop file://,
 * test environments, or transient fetch failures.
 */
export function loadUrbanRailNetwork(): Promise<UrbanNetwork> {
  if (networkPromise) return networkPromise;
  const loader = async (): Promise<UrbanNetwork> => {
    if (typeof window !== "undefined" && /^https?:$/.test(window.location.protocol)) {
      try {
        const response = await fetch(urbanRailDatasetUrl(), { cache: "force-cache" });
        if (response.ok) return (await response.json()) as UrbanNetwork;
      } catch {
        // Fall through to bundled dynamic import below.
      }
    }
    const mod = await import("../data/urban-rail-network.json");
    return mod.default as UrbanNetwork;
  };
  networkPromise = loader().catch(error => {
    networkPromise = undefined;
    throw error;
  });
  return networkPromise;
}
