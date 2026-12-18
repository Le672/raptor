"""Validate and restore immutable railway map data; never extract application code."""
import argparse
from array import array
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import tarfile

VERSION = re.compile(r"20\d{6}(?:\d{4})?-v1")
PREFIX = "public/rail-network/"
DATA = {
    "src/data/urban-rail-network.json", "src/data/rail-network-stations.json",
    "src/data/rail-station-coordinates.json", "src/data/rail-map-version.json",
}
ROUTES = [
    ("VNP", "AOH"), ("IZQ", "IOQ"), ("IOQ", "XJA"), ("ICW", "CXW"),
    ("KOM", "YTM"), ("VAB", "CRT"),
]
MAX_BYTES = 25 * 1024 * 1024


def require(condition, why):
    if not condition:
        raise ValueError(why)


def stamp(value):
    date = datetime.fromisoformat(value.replace("Z", "+00:00"))
    require(date.tzinfo is not None and date <= datetime.now(timezone.utc), f"Invalid source timestamp: {value}")
    return date


def newer_sources(old, new):
    require(old.keys() <= new.keys(), "A known source is missing")
    for name in old:
        require(stamp(new[name]) >= stamp(old[name]), f"{name} source timestamp regressed")
    return any(name not in old or stamp(value) > stamp(old[name]) for name, value in new.items())


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def unpack(archive, target, version):
    require(VERSION.fullmatch(version), "Invalid release version")
    with tarfile.open(archive, "r:gz") as handle:
        members = handle.getmembers()
        names = set()
        require(1 <= len(members) <= 10000 and sum(m.size for m in members) <= 1024**3, "Unexpected archive size")
        for item in members:
            path = PurePosixPath(item.name)
            require(not path.is_absolute() and ".." not in path.parts and "\\" not in item.name and path.as_posix() == item.name
                    and item.name not in names, "Unsafe archive path")
            names.add(item.name)
            if item.isdir():
                require(item.name == f"{PREFIX}{version}" or item.name.startswith(f"{PREFIX}{version}/"), "Unexpected directory")
            else:
                require(item.isfile() and 0 < item.size < MAX_BYTES and
                        (item.name in DATA or item.name == PREFIX + "manifest.json"
                         or item.name.startswith(f"{PREFIX}{version}/") and path.suffix in (".json", ".png")), "Unexpected data file")
        require(DATA | {PREFIX + "manifest.json"} <= names, "Archive is missing data")
        target.mkdir(parents=True, exist_ok=False)
        handle.extractall(target, filter="data")
    require(read(target / (PREFIX + "manifest.json"))["version"] == version, "Archive version mismatch")


def check_routes(size, edges, stations, pairs):
    parents = array("I", range(size))

    def root(i):
        while i != parents[i]:
            parents[i] = parents[parents[i]]
            i = parents[i]
        return i

    for a, b, distance, _, flags in edges:
        require(0 <= a < size and 0 <= b < size and distance > 0, "Invalid graph edge")
        if not flags & (4 | 8 | 16):
            parents[root(a)] = root(b)
    for start, end in pairs:
        a = {root(i) for i in stations.get(start, {}).get("candidates", [])}
        b = {root(i) for i in stations.get(end, {}).get("candidates", [])}
        require(a & b, f"Rail corridor not connected: {start} -> {end}")


def validate(root, baseline=None):
    assets = root / PREFIX
    current = read(assets / "manifest.json")
    urban = read(root / "src/data/urban-rail-network.json")
    source_time = stamp(current["snapshotAt"])
    stamp(urban["sourceDate"])
    version = current["version"]
    require(VERSION.fullmatch(version) and current["schema"] == 1 and current["coordinateSystem"] == "WGS84", "Invalid map manifest")
    require(read(root / "src/data/rail-map-version.json")["version"] == version, "Mismatched UI version")
    official = read(root / "src/data/rail-network-stations.json")["stations"]
    official_codes = {row["code"]: row["name"] for row in official}
    require(len(official_codes) == len(official) == current["counts"]["officialStations"], "Station roster mismatch")
    if baseline:
        old = read(baseline / (PREFIX + "manifest.json"))
        old_urban = read(baseline / "src/data/urban-rail-network.json")
        require(source_time >= stamp(old["snapshotAt"]) and stamp(urban["sourceDate"]) >= stamp(old_urban["sourceDate"]), "Snapshot date regressed")
        for field in ("ways", "edges", "officialStations", "mappedStations"):
            require(current["counts"][field] >= old["counts"][field] * .98, f"Railway coverage regressed: {field}")
        for field in ("lines", "stops"):
            require(len(urban[field]) >= len(old_urban[field]) * .98, f"Urban coverage regressed: {field}")
    stop_ids = {s["id"] for s in urban["stops"]}
    require(len(stop_ids) == len(urban["stops"]) >= 1000 and len(urban["lines"]) >= 100, "Insufficient urban railway coverage")
    for line in urban["lines"]:
        require(len(line["stops"]) >= 2 and all(k in stop_ids for k in line["stops"]), "Unmapped urban line stop")

    def asset(row):
        relative = row["file"]
        require(re.fullmatch(re.escape(version) + r"/[A-Za-z0-9_.-]+\.json", relative), f"Invalid asset path: {relative}")
        data = (assets / relative).read_bytes()
        require(0 < len(data) == row["bytes"] < MAX_BYTES and hashlib.sha256(data).hexdigest() == row["sha256"], f"Broken asset: {relative}")
        return json.loads(data)

    graph = asset(current["graph"])
    overview = asset(current["overview"])
    require(graph["version"] == overview["version"] == version, "Graph/overview version mismatch")
    cursor = 0
    for part in graph["nodeFiles"]:
        data = asset(part)
        require(data["version"] == version and part["first"] == data["first"] == cursor and len(data["nodes"]) == part["count"], "Node shard gap")
        cursor += part["count"]
    require(cursor == current["counts"]["junctions"] < 1500000, "Incorrect junction count")
    edge_cursor = 0
    edges = []
    for part in graph["edgeFiles"]:
        data = asset(part)
        require(data["version"] == version and part["first"] == data["first"] == edge_cursor and len(data["edges"]) == part["count"], "Edge shard gap")
        edges.extend(data["edges"])
        edge_cursor += part["count"]
    require(edge_cursor == current["counts"]["edges"] < 2000000, "Incorrect edge count")
    geometry_cursor = 0
    for part in current["geometry"]:
        data = asset(part)
        require(data["version"] == version and part["first"] == data["first"] == geometry_cursor and len(data["lines"]) == part["count"], "Geometry shard gap")
        geometry_cursor += part["count"]
    require(geometry_cursor == edge_cursor, "Geometry does not cover all edges")
    if "lineIdentity" in current:  # Backwards-compatible with the existing release.
        identities = asset(current["lineIdentity"])
        require(identities["version"] == version and identities["schema"] == 1
                and len(identities["ways"]) <= current["counts"]["ways"], "Invalid railway line identity")
        previous_id = 0
        for row in identities["ways"]:
            way, names, refs, relations = row
            require(type(way) is int and way > previous_id and all(isinstance(v, str) and v for v in names + refs)
                    and all(type(v) is int and v > 0 for v in relations), "Invalid railway way identity")
            previous_id = way
    for part in overview["tiles"]:
        require(asset(part)["version"] == version, "Regional tile version mismatch")
    check_routes(cursor, edges, graph["stations"], ROUTES)
    require(len(graph["stations"]) == current["counts"]["mappedStations"] and all(official_codes.get(c) == d["name"] for c,d in graph["stations"].items()), "Incorrect station mapping")
    detail = assets / version / "station-details-v1"
    if (detail / "index.json").is_file():
        station_tiles = read(detail / "index.json")["stations"]
        require(len(station_tiles) >= 100, "Station detail index is incomplete")
        for tile in set(station_tiles.values()):
            require(re.fullmatch(r"\d{2,3}-\d{2,3}", tile) and (detail / f"{tile}.json").is_file(), "Missing station detail tile")
    else:
        raise ValueError("Station detail index is missing")
    raster = assets / version / "national-overview-v1"
    index = read(raster / "index.json")
    require(index["version"] == version and len(index["tiles"]) >= 100 and index["detail"] == overview["tiles"], "Incorrect raster index")
    for tile in index["tiles"]:
        require(re.fullmatch(r"\d+-\d+-\d+", tile) and (raster / f"{tile}.png").is_file(), "Missing raster tile")
    print(f"{version}: {len(urban['lines'])} urban routes, {len(stop_ids)} urban stops, {len(graph['stations'])} mapped railway stations")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    cmd = parser.add_subparsers(dest="cmd", required=True)
    check = cmd.add_parser("check")
    check.add_argument("root", type=Path)
    check.add_argument("--baseline", type=Path)
    extract = cmd.add_parser("unpack")
    extract.add_argument("archive", type=Path)
    extract.add_argument("target", type=Path)
    extract.add_argument("version")
    args = parser.parse_args()
    if args.cmd == "unpack":
        unpack(args.archive, args.target, args.version)
    else:
        validate(args.root, args.baseline)
