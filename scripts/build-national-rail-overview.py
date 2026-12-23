"""Rasterize the versioned OSM railway overview for zoom levels 2 through 9.

Run with Pillow installed and the repository root as the working directory.
Detailed track geometry remains in the existing railway-network cache.
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
import math
from pathlib import Path

from PIL import Image, ImageColor, ImageDraw

from rail_line_operating_speeds import OperatingSpeedRegistry, speed_class
from rail_actual_line_speeds import classify_network, DISPLAY_SCOPE, HIDDEN_TRACK_CLASS

ROOT = Path("public/rail-network")
TILE = 256
SUPERSAMPLE = 2


def projected(lon, lat):
    # Match coordtransform's WGS84-to-GCJ02 conversion used by the map.
    if 73.66 < lon < 135.05 and 3.86 < lat < 53.55:
        x, y = lon - 105, lat - 35
        base = (20 * math.sin(6 * x * math.pi) + 20 * math.sin(2 * x * math.pi)) * 2 / 3
        shift_y = -100 + 2 * x + 3 * y + .2 * y * y + .1 * x * y + .2 * math.sqrt(abs(x))
        shift_y += base + (20 * math.sin(y * math.pi) + 40 * math.sin(y / 3 * math.pi)) * 2 / 3
        shift_y += (160 * math.sin(y / 12 * math.pi) + 320 * math.sin(y / 30 * math.pi)) * 2 / 3
        shift_x = 300 + x + 2 * y + .1 * x * x + .1 * x * y + .1 * math.sqrt(abs(x))
        shift_x += base + (20 * math.sin(x * math.pi) + 40 * math.sin(x / 3 * math.pi)) * 2 / 3
        shift_x += (150 * math.sin(x / 12 * math.pi) + 300 * math.sin(x / 30 * math.pi)) * 2 / 3
        latitude = math.radians(lat)
        magic = 1 - 0.00669342162296594323 * math.sin(latitude) ** 2
        lon += math.degrees(shift_x * math.sqrt(magic) / (6378245 * math.cos(latitude)))
        lat += math.degrees(shift_y * magic ** 1.5 / (6378245 * (1 - 0.00669342162296594323)))
    return (lon + 180) / 360, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2


def build():
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    overview = json.loads((ROOT / manifest["overview"]["file"]).read_text(encoding="utf-8"))
    destination = ROOT / manifest["version"] / "national-overview-v1"
    destination.mkdir(parents=True, exist_ok=True)
    lines = [[projected(*point) for point in line] for line in overview["lines"]]
    coverage = []
    size = TILE * SUPERSAMPLE
    for zoom in range(2, 10):
        world = 2 ** zoom
        images = {}
        for line in lines:
            for (ax, ay), (bx, by) in zip(line, line[1:]):
                ax, ay, bx, by = ax * world, ay * world, bx * world, by * world
                for x in range(math.floor(min(ax, bx)), math.floor(max(ax, bx)) + 1):
                    for y in range(math.floor(min(ay, by)), math.floor(max(ay, by)) + 1):
                        key = (x, y)
                        if key not in images:
                            image = Image.new("L", (size, size))
                            images[key] = image, ImageDraw.Draw(image)
                        _, draw = images[key]
                        draw.line(((round((ax - x) * size), round((ay - y) * size)),
                                   (round((bx - x) * size), round((by - y) * size))), fill=155, width=2)
        for (x, y), (image, _) in sorted(images.items()):
            key = f"{zoom}-{x}-{y}"
            tile = Image.new("RGBA", (TILE, TILE), (162, 186, 196, 0))
            tile.putalpha(image.resize((TILE, TILE), Image.Resampling.BOX))
            tile.save(destination / f"{key}.png", optimize=True)
            coverage.append(key)
        print(f"z{zoom}: {len(images)} tiles", flush=True)
    (destination / "index.json").write_text(json.dumps({
        "version": manifest["version"], "tiles": coverage, "detail": overview["tiles"],
    }, separators=(",", ":")) + "\n", encoding="utf-8")
    write_raster_index(destination, manifest["version"], coverage)


def write_raster_index(destination, version, coverage, basis=None, display_scope=None):
    (destination / "raster.json").write_text(json.dumps({
        "version": version, "tiles": coverage, **({"basis": basis} if basis else {}),
        **({"displayScope": display_scope} if display_scope else {}),
    }, separators=(",", ":")) + "\n", encoding="utf-8")


def checked_json(asset):
    raw = (ROOT / asset["file"]).read_bytes()
    # A Git checkout on Windows may convert the single terminal newline.
    if len(raw) == asset["bytes"] + 1 and raw.endswith(b"\r\n"):
        raw = raw[:-2] + b"\n"
    if len(raw) != asset["bytes"] or hashlib.sha256(raw).hexdigest() != asset["sha256"]:
        raise ValueError(f'Invalid railway asset: {asset["file"]}')
    return json.loads(raw)


def collect_classes(manifest, registry):
    version = manifest["version"]
    graph = checked_json(manifest["graph"])
    edge_flags = []
    for part in graph["edgeFiles"]:
        data = checked_json(part)
        if data["version"] != version or data["first"] != len(edge_flags) or len(data["edges"]) != part["count"]:
            raise ValueError("Incomplete class metadata for railway graph")
        edge_flags.extend((edge[2], edge[4]) for edge in data["edges"])
    if len(edge_flags) != manifest["counts"]["edges"]:
        raise ValueError("Unexpected railway edge count")

    metadata = {}
    if "lineIdentity" in manifest:
        identity = checked_json(manifest["lineIdentity"])
        if identity["version"] != version or identity["schema"] != 1:
            raise ValueError("Line identity belongs to another railway snapshot")
        for way, names, refs, relations in identity["ways"]:
            if way in metadata:
                raise ValueError("Duplicate way ID in railway line identity")
            metadata[way] = (names, refs, relations)

    counts = defaultdict(Counter)
    meters = Counter()
    uncovered = Counter()
    by_line = defaultdict(Counter)
    classes = []
    for part in manifest["geometry"]:
        data = checked_json(part)
        seen = len(classes)
        if (data["version"] != version or data["first"] != seen or len(data["lines"]) != part["count"]
                or len(data["osmWays"]) != part["count"]):
            raise ValueError("Incomplete classified railway geometry")
        for index, way in enumerate(data["osmWays"], seen):
            length, flags = edge_flags[index]
            names, refs, relations = metadata.get(way, ((), (), ()))
            line_id, match = registry.resolve(way, flags, (names, refs, relations))
            speed = registry.lines[line_id]["maxOperatingSpeedKmh"] if line_id is not None else None
            classes.append(speed_class(speed))
            counts[match]["edges"] += 1
            meters[match] += length
            if line_id is not None:
                by_line[line_id]["edges"] += 1
                by_line[line_id]["meters"] += length
            elif match != "excluded":
                uncovered.update(names)
    if len(classes) != len(edge_flags):
        raise ValueError("Railway class / geometry count mismatch")

    audited = {}
    for key, row in registry.lines.items():
        count = by_line[key]
        audited[key] = dict(row, edges=count["edges"], trackKm=round(count["meters"] / 1000, 3))
    audit = {"version": version, "basis": "whole-line-max-operating-v1", "hasLineIdentity": bool(metadata),
             "match": {key: dict(count, trackKm=round(meters[key] / 1000, 3)) for key, count in counts.items()},
             "topUnresolvedWayNames": uncovered.most_common(50), "lines": audited}
    return classes, audit


def build_classified():
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    version = manifest["version"]
    raw_sources = Path("src/data/rail-line-speed-references.json").read_bytes()
    raw_registry = Path("src/data/rail-line-operating-speeds.json").read_bytes()
    classes, audit = classify_network(ROOT, manifest, json.loads(raw_sources), json.loads(raw_registry))
    if audit["lineCount"] < 1000 or sum(0 < c < HIDDEN_TRACK_CLASS for c in classes) < 100000:
        raise ValueError("Source speed data insufficient; keep previous map")
    geometry = manifest["geometry"]
    palette = json.loads(Path("src/data/rail-track-colors.json").read_text(encoding="utf-8"))
    groups = [[] for _ in palette]
    seen = 0
    for part in geometry:
        data = json.loads((ROOT / part["file"]).read_text(encoding="utf-8"))
        if data["version"] != version or data["first"] != seen or len(data["lines"]) != part["count"]:
            raise ValueError("Incomplete classified railway geometry")
        for index, line in enumerate(data["lines"], seen):
            track_class = classes[index]
            if track_class == HIDDEN_TRACK_CLASS:
                continue  # OSM service/depot/industrial/test/preserved: display only.
            groups[track_class].append([projected(*point) for point in line])
        seen += part["count"]
    if seen != len(classes):
        raise ValueError("Railway class / geometry count mismatch")

    colors = [ImageColor.getrgb(t["color"]) + (t["alpha"],) for t in palette]
    # The graph version does not change when speeds are corrected. Hash the
    # registry, palette and classifier so stale immutable CDN tiles cannot win.
    revision = hashlib.sha256(bytes(classes) + raw_sources + raw_registry + Path("src/data/rail-track-colors.json").read_bytes()
                              + Path(__file__).read_bytes()
                              + Path(__file__).with_name("rail_actual_line_speeds.py").read_bytes()).hexdigest()[:16]
    folder = "national-source-speed-v2-" + revision
    destination = ROOT / version / folder
    destination.mkdir(parents=True, exist_ok=True)
    coverage = []
    size = TILE * SUPERSAMPLE
    for zoom in range(2, 10):
        world = 2 ** zoom
        images = {}
        for track_type in range(len(palette)):
            lines = groups[track_type]
            for line in lines:
                points = [(x * world, y * world) for x, y in line]
                # Every point in one tile: draw it in one Pillow call. Lines
                # crossing tile boundaries are split without clipping segments.
                x, y = map(math.floor, points[0])
                if all(x <= a < x + 1 and y <= b < y + 1 for a, b in points):
                    segments = ((x, y, points),)
                else:
                    segments = (
                        (tile_x, tile_y, (a, b)) for a, b in zip(points, points[1:])
                        for tile_x in range(math.floor(min(a[0], b[0])), math.floor(max(a[0], b[0])) + 1)
                        for tile_y in range(math.floor(min(a[1], b[1])), math.floor(max(a[1], b[1])) + 1)
                    )
                for tile_x, tile_y, vertices in segments:
                    key = (tile_x, tile_y)
                    if key not in images:
                        image = Image.new("RGBA", (size, size))
                        images[key] = image, ImageDraw.Draw(image)
                    _, draw = images[key]
                    draw.line([(round((a - tile_x) * size), round((b - tile_y) * size)) for a, b in vertices],
                              fill=colors[track_type], width=2 if track_type == 0 else 3)
        for (x, y), (image, _) in sorted(images.items()):
            key = f"{zoom}-{x}-{y}"
            image.resize((TILE, TILE), Image.Resampling.BOX).save(destination / f"{key}.png")
            coverage.append(key)
        print(f"classified z{zoom}: {len(images)} tiles", flush=True)
    if len(coverage) < 100:
        raise ValueError("Classified railway overview is incomplete")
    (destination / "index.json").write_text(json.dumps({
        "version": version, "tiles": coverage, "geometry": geometry, "basis": audit["basis"],
        "trackTypes": "".join(format(value, "x") for value in classes), "displayScope": DISPLAY_SCOPE,
    }, separators=(",", ":")) + "\n", encoding="utf-8")
    write_raster_index(destination, version, coverage, audit["basis"], DISPLAY_SCOPE)
    (destination / "line-speed-audit.json").write_text(json.dumps(audit, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf-8")
    version_path = Path("src/data/rail-map-version.json")
    version_data = json.loads(version_path.read_text(encoding="utf-8"))
    if version_data["version"] != version:
        raise ValueError("Asset and frontend graph versions differ")
    version_path.write_text(json.dumps(dict(version_data, lineSpeedFolder=folder, displayScope=DISPLAY_SCOPE), separators=(",", ":")) + "\n", encoding="utf-8")
    print("Line speed source evidence:", json.dumps(audit["match"]), flush=True)
    print("Classified railway edges by speed group:", [len(group) for group in groups], "hidden:", classes.count(HIDDEN_TRACK_CLASS), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--classified", action="store_true")
    args = parser.parse_args()
    if args.classified:
        build_classified()
    else:
        build()
