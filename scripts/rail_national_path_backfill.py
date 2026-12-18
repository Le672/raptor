"""Audited, offline OSM corridor estimates for missing national timetable legs."""

import hashlib
import json
from pathlib import Path


# 12306 fixes the stop sequence, not the actual track used. Government documents
# link Guangshen I/II to the northbound Guantang-Guang connection at Tangxia:
# https://www.sz.gov.cn/cn/xxgk/zfxxgj/zwdt/content/mpost_9181396.html
# https://gdjt.dg.gov.cn/xwzx/tzgg/content/post_4332745.html
# Guangzhou East–Futian service corridor:
# https://epaper.nfgb.cn/resfile/2025-11-07/02/NFGB2025110702.pdf#page=1
VERSION = "20261004-v1"
GRAPH_SHA = "b17073c7553fcaa2c09c9ef894eec8c77b16673a35cf65c8070bb0e6099b47a0"
FROM, TO = ("DNA", "东莞南"), ("DAQ", "常平")
# Audited Guangzhou-bound representative corridor, original graph edge ordinals.
# Ordinals are meaningful only against the pinned version AND graph digest.
EDGE_IDS = (307646, 307647, 308381, 307962, 307963, 307595, 307704, 307715,
            307118, 306790, 306789, 306788, 306787, 306623, 306540, 306539,
            306538, 306537, 308398)
ANCHORS = (411385, 111597)


def _read(parent, descriptor):
    data = (parent / descriptor["file"]).read_bytes()
    # A Windows Git text checkout may add one CR at the final line ending.
    if data.endswith(b"\r\n"):
        data = data[:-2] + b"\n"
    if len(data) != descriptor["bytes"] or hashlib.sha256(data).hexdigest() != descriptor["sha256"]:
        raise ValueError("rail geometry digest mismatch")
    return json.loads(data)


def _selected_parts(parent, parts, key):
    result = {}
    for desc in parts:
        ids = [i for i in EDGE_IDS if desc["first"] <= i < desc["first"] + desc["count"]]
        if not ids:
            continue
        row = _read(parent, desc)
        if row["version"] != VERSION or row["first"] != desc["first"] or len(row[key]) != desc["count"]:
            raise ValueError("rail geometry part mismatch")
        for i in ids:
            result[i] = row[key][i - desc["first"]]
    if set(result) != set(EDGE_IDS):
        raise ValueError("rail geometry missing a verified edge")
    return result


def load_corridor(parent: Path):
    manifest = json.loads((parent / "manifest.json").read_bytes())
    if manifest["version"] != VERSION or manifest["graph"]["sha256"] != GRAPH_SHA:
        raise ValueError("rail graph version not audited for the Guantang-Guang corridor")
    graph = _read(parent, manifest["graph"])
    for (code, name), node in zip((FROM, TO), ANCHORS):
        anchor = graph["stations"][code]
        if anchor["name"] != name or node not in anchor["candidates"]:
            raise ValueError("rail station anchor mismatch")
    edges = _selected_parts(parent, graph["edgeFiles"], "edges")
    lines = _selected_parts(parent, manifest["geometry"], "lines")
    points, current, meters = [], ANCHORS[0], 0
    for i in EDGE_IDS:
        a, b, length, _, flags = edges[i]
        if current not in (a, b) or flags & 30:
            raise ValueError("non-consecutive or invalid corridor edge")
        line = lines[i] if a == current else lines[i][::-1]
        if len(line) < 2 or points and points[-1] != line[0]:
            raise ValueError("discontinuous corridor geometry")
        points.extend(line[1:] if points else line)
        current = b if a == current else a
        meters += length
    if current != ANCHORS[1] or not 18000 < meters < 21000:
        raise ValueError("invalid corridor endpoints or distance")
    # Legacy decoder divides by 10,000, so use fractional packed numbers to
    # retain all seven OSM decimals. Do not simplify or round the track here.
    return [[round(x * 10000, 3), round(y * 10000, 3)] for x, y in points]


def _candidate_legs(trains, stations):
    # This pilot covers only Guangzhou-bound D services that stop in Shenzhen
    # and then at a downstream Guangzhou-direction station. A station pair by
    # itself (including the reverse direction) is intentionally not evidence.
    shenzhen = {("NZQ", "福田"), ("IOQ", "深圳北")}
    guangzhou = {("RTQ", "东莞"), ("XWQ", "广州新塘"), ("GGQ", "广州东"), ("GZQ", "广州")}
    for train in trains:
        code, _, stops, travel, *_ = train
        if not code.startswith("D"):
            continue
        names = [tuple(stations[i][:2]) if 0 <= i < len(stations) else None for i, _, _ in stops]
        for index in range(1, len(stops) - 2):
            if (names[index:index + 2] != [FROM, TO] or
                    not shenzhen.intersection(names[:index]) or
                    not guangzhou.intersection(names[index + 2:]) or
                    index < len(travel) and travel[index] >= 0):
                continue
            seconds = stops[index + 1][1] - stops[index][2]
            if 5 * 60 <= seconds <= 40 * 60:
                yield train, index


def append_inferred_paths(trains, stations, paths, network):
    matches = list(_candidate_legs(trains, stations))
    if not matches:
        return {}
    try:
        points = load_corridor(network)
    except (OSError, ValueError, KeyError, IndexError, TypeError) as error:
        print(f"::warning::Audited national route backfill skipped: {error}")
        return {}
    path_id = len(paths)
    paths.append(points)
    for train, index in matches:
        travel = train[3]
        if len(travel) < len(train[2]) - 1:
            travel.extend([-1] * (len(train[2]) - 1 - len(travel)))
        travel[index] = path_id
    return {str(path_id): {"source": "osm-inferred", "networkVersion": VERSION, "corridor": "莞塘广联络线／广深ⅠⅡ线"}}
