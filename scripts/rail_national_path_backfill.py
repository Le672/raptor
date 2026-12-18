"""Audited, offline OSM corridor estimates for missing national timetable legs."""

import hashlib
import json
import math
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


def _selected_parts(parent, parts, key, edge_ids):
    result = {}
    for desc in parts:
        ids = [i for i in edge_ids if desc["first"] <= i < desc["first"] + desc["count"]]
        if not ids:
            continue
        row = _read(parent, desc)
        if row["version"] != VERSION or row["first"] != desc["first"] or len(row[key]) != desc["count"]:
            raise ValueError("rail geometry part mismatch")
        for i in ids:
            result[i] = row[key][i - desc["first"]]
    if set(result) != set(edge_ids):
        raise ValueError("rail geometry missing a verified edge")
    return result


def load_corridor(parent: Path, stations=(FROM, TO), anchors=ANCHORS, edge_ids=EDGE_IDS, length_bounds=(18000, 21000)):
    manifest = json.loads((parent / "manifest.json").read_bytes())
    if manifest["version"] != VERSION or manifest["graph"]["sha256"] != GRAPH_SHA:
        raise ValueError("rail graph version not audited for the Guantang-Guang corridor")
    graph = _read(parent, manifest["graph"])
    for (code, name), node in zip(stations, anchors):
        anchor = graph["stations"][code]
        if anchor["name"] != name or node not in anchor["candidates"]:
            raise ValueError("rail station anchor mismatch")
    edges = _selected_parts(parent, graph["edgeFiles"], "edges", edge_ids)
    lines = _selected_parts(parent, manifest["geometry"], "lines", edge_ids)
    points, current, meters = [], anchors[0], 0
    for i in edge_ids:
        a, b, length, _, flags = edges[i]
        if current not in (a, b) or flags & 30:
            raise ValueError("non-consecutive or invalid corridor edge")
        line = lines[i] if a == current else lines[i][::-1]
        if len(line) < 2 or points and points[-1] != line[0]:
            raise ValueError("discontinuous corridor geometry")
        points.extend(line[1:] if points else line)
        current = b if a == current else a
        meters += length
    if current != anchors[1] or not length_bounds[0] < meters < length_bounds[1]:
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


def append_guantang_paths(trains, stations, paths, network):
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


FUTIAN = ("NZQ", "福田")
SHENZHEN_NORTH = ("IOQ", "深圳北")
# The Shenzhen transport authority identifies this as the Guangshen-Hong Kong
# high-speed main line: https://jtys.sz.gov.cn/attachment/0/235/235695/4292854.pdf#page=80
# Audited disjoint original graph paths, including the Futian platform segment.
FUTIAN_CORRIDORS = (
    ((FUTIAN, SHENZHEN_NORTH), (118146,232759),
     (307527,307526,308391,306836,306881,306882,306883,306884,308390,308373,308374,308375,306948,307512,307513)),
    ((SHENZHEN_NORTH, FUTIAN), (232760,167836),
     (307510,307511,306949,306950,308371,308372,306954,306955,306956,306957,307177,307529,308370,308392,308393)),
)


def limit_to_futian_platform(points, reverse):
    # The graph junctions bracket the platform; cut the already validated track
    # at official platform latitude, rather than matching to any nearby track.
    north_south = points[::-1] if reverse else points
    latitude = 225413.178
    cuts = [i for i,(a,b) in enumerate(zip(north_south,north_south[1:])) if a[1] <= latitude < b[1]]
    if len(cuts) != 1:
        raise ValueError("Futian platform is not on the pinned corridor")
    i = cuts[0]
    a,b = north_south[i:i+2]
    ratio = (latitude-a[1])/(b[1]-a[1])
    result = [[a[0]+(b[0]-a[0])*ratio,latitude], *north_south[i+1:]]
    return result[::-1] if reverse else result


def _packed_distance(a, b):
    # Packed WGS84 degrees converted to metres in Shenzhen.
    return 11.12 * math.hypot((a[0]-b[0]) * .924, a[1]-b[1])


def _matches_coarse_corridor(old, line):
    if len(old)<2 or max(_packed_distance(old[0],line[0]),_packed_distance(old[-1],line[-1]))>400:
        return False
    def separation(a,b,p):
        ax,ay=a; bx,by=b; px,py=p
        dx=(bx-ax)*.924; dy=by-ay
        fraction=max(0,min(1,((px-ax)*.924*dx+(py-ay)*dy)/(dx*dx+dy*dy))) if dx or dy else 0
        return _packed_distance(p,(ax+(bx-ax)*fraction,ay+(by-ay)*fraction))
    coarse_difference = False
    divergence = []
    progress = 0
    for a,b in zip(old,old[1:]):
        length=_packed_distance(a,b)
        for f in (.25,.5,.75):
            p=(a[0]+(b[0]-a[0])*f,a[1]+(b[1]-a[1])*f)
            gap=min(separation(u,v,p) for u,v in zip(line,line[1:]))
            if gap>350:
                return False
            if gap>20:
                coarse_difference |= length>=1800
                at=progress+f*length
                # Do not mistake station-anchor offsets for a bad approach.
                if min(_packed_distance(p,line[0]),_packed_distance(p,line[-1]))>180:
                    divergence.append(at)
        progress+=length
    return coarse_difference or len(divergence)>=2 and divergence[-1]-divergence[0]>=180


def append_futian_paths(trains, stations, paths, network):
    picks = [[], []]
    for train in trains:
        code, _, stops, travel, *_ = train
        if code[0:1] not in ("G","D","T"):
            continue
        for i,(a,b) in enumerate(zip(stops,stops[1:])):
            if (i>=len(travel) or not 0<=travel[i]<len(paths) or
                not 0<=a[0]<len(stations) or not 0<=b[0]<len(stations) or not 180<=b[1]-a[2]<=1800):
                continue
            pair=(tuple(stations[a[0]][:2]),tuple(stations[b[0]][:2]))
            for j,(known,_,_) in enumerate(FUTIAN_CORRIDORS):
                if pair==known:
                    picks[j].append((travel,i))
    provenance={}
    for j,(pair, anchors, edge_ids) in enumerate(FUTIAN_CORRIDORS):
        if not picks[j]:
            continue
        try:
            line=limit_to_futian_platform(load_corridor(network,pair,anchors,edge_ids,(8400,10000)),bool(j))
        except (OSError, ValueError, KeyError, IndexError, TypeError) as error:
            print(f"::warning::Audited Futian rail alignment skipped: {error}")
            continue
        checks={old:_matches_coarse_corridor(paths[old],line) for old in {travel[i] for travel,i in picks[j]}}
        accepted=[(travel,i) for travel,i in picks[j] if checks[travel[i]]]
        if not accepted:
            continue
        path_id=len(paths)
        paths.append(line)
        for travel,i in accepted:
            travel[i]=path_id
        provenance[str(path_id)]={"source":"osm-inferred","networkVersion":VERSION,"corridor":"广深港高铁（福田—深圳北）"}
    return provenance


def append_inferred_paths(trains, stations, paths, network):
    return {**append_guantang_paths(trains, stations, paths, network),
            **append_futian_paths(trains, stations, paths, network)}
