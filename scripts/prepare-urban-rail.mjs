import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const outDir = resolve(process.argv[2] ?? "dist");
const versionInfo = JSON.parse(readFileSync(resolve("src/data/rail-map-version.json"), "utf8"));
const version = String(versionInfo.version || "").trim();
if (!/^20\d{6}-[a-z0-9-]+$/i.test(version)) {
  throw new Error(`Invalid rail-map-version: ${version}`);
}

const targetDir = resolve(outDir, "rail-network", version);
mkdirSync(targetDir, { recursive: true });
const source = resolve("src/data/urban-rail-network.json");
const target = resolve(targetDir, "urban-rail-network.json");
copyFileSync(source, target);
console.log(`Prepared immutable urban rail dataset: /rail-network/${version}/urban-rail-network.json`);
