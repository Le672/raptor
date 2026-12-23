"""Build a dated, compact nationwide passenger railway timetable from GTFS."""

import argparse
import csv
import io
import itertools
import json
import math
import re
import time
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from zipfile import ZipFile

from rail_national_path_backfill import append_inferred_paths
from rail_national_corridor import backfill_supported_corridors
from rail_missing_geometry import correct_station_coordinates, backfill_missing_geometry, ensure_geometry_coverage, encode_paths, encode_segment_paths, verify_segment_paths
from urllib.error import HTTPError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

CODE = re.compile(r"(?:[GDCZTKYSNVX]\d{1,4}[A-Z]?|\d{4})")


def rows(archive, name):
    with io.TextIOWrapper(archive.open(name + ".txt"), encoding="utf-8-sig") as stream:
        yield from csv.DictReader(stream)


def seconds(value):
    hours, minutes, secs = map(int, value.split(":"))
    return hours * 3600 + minutes * 60 + secs


def distance_squared(point, other, longitude_scale):
    return ((point[0] - other[0]) * longitude_scale) ** 2 + (point[1] - other[1]) ** 2


def simplify(points, scale):
    """Keep bends to within roughly 11 m before timetable coordinate quantization."""
    keep = {0, len(points) - 1}
    pending = [(0, len(points) - 1)]
    while pending:
        first, last = pending.pop()
        ax, ay = points[first]
        bx, by = points[last]
        dx, dy = (bx - ax) * scale, by - ay
        length = dx * dx + dy * dy
        farthest, threshold = 0, .0001**2
        for i in range(first + 1, last):
            x, y = (points[i][0] - ax) * scale, points[i][1] - ay
            fraction = min(1, max(0, (x * dx + y * dy) / length)) if length else 0
            error = (x - fraction * dx) ** 2 + (y - fraction * dy) ** 2
            if error > threshold:
                farthest, threshold = i, error
        if farthest:
            keep.add(farthest)
            pending.extend(((first, farthest), (farthest, last)))
    return tuple(tuple(round(value * 10000) for value in points[i]) for i in sorted(keep))


def shape_legs(points, stops, stations):
    anchors = []
    start = 0
    for index, (station, _, _) in enumerate(stops):
        _, _, lon, lat = stations[station]
        scale = math.cos(math.radians(lat))
        previous = stops[index - 1][0] if index else None
        if previous == station:
            anchors.append(anchors[-1])
            continue
        candidates = range(start, len(points))
        nearest = min(candidates, key=lambda i: distance_squared(points[i], (lon, lat), scale), default=None)
        if nearest is None or distance_squared(points[nearest], (lon, lat), scale) > .023**2:
            anchors.append(None)
            continue
        anchors.append(nearest)
        start = nearest + 1
    for start, end in zip(anchors, anchors[1:]):
        if start is None or end is None or start >= end:
            yield None
            continue
        line = points[start:end + 1]
        scale = math.cos(math.radians(line[0][1]))
        length = sum(math.sqrt(distance_squared(a, b, scale)) for a, b in zip(line, line[1:]))
        direct = math.sqrt(distance_squared(line[0], line[-1], scale))
        yield simplify(line, scale) if length <= max(.45, direct * 4.5) else None


def official_roster(directory, day):
    file = directory / (day.isoformat() + ".json")
    if not file.exists():
        return None
    payload = json.loads(file.read_text(encoding="utf-8-sig"))
    if payload.get("status") is not True or not isinstance(payload.get("data"), list):
        raise ValueError(f"12306 roster unavailable for {day}")
    roster = defaultdict(set)
    for row in payload["data"]:
        if not isinstance(row, dict):
            continue
        code = re.split(r"[（(]", str(row.get("station_train_code", "")), maxsplit=1)[0].strip()
        if row.get("train_no") and CODE.fullmatch(code):
            roster[row["train_no"]].add(code)
    if len(roster) < 4000:
        raise ValueError(f"12306 roster unexpectedly small for {day}: {len(roster)}")
    return roster


def verified_mask(train_id, code, mask, days, rosters, today):
    for index, (day, roster) in enumerate(zip(days, rosters)):
        if (roster is None and day >= today) or (roster is not None and code not in roster.get(train_id, ())):
            mask &= ~(1 << index)
    return mask


def official_routes(directory, day):
    payload = json.loads((directory / f"{day.isoformat()}.json").read_text(encoding="utf-8-sig"))
    routes = {}
    ambiguous = set()
    for row in payload["data"]:
        if not isinstance(row, dict) or not row.get("train_no"):
            continue
        match = re.fullmatch(r"([^()（）]+)[(（]([^()（）]+)-([^()（）]+)[)）]", str(row.get("station_train_code", "")))
        if not match or not CODE.fullmatch(match[1]):
            continue
        key = (row["train_no"], match[1])
        route = (match[2].strip(), match[3].strip())
        if key in routes and routes[key] != route:
            ambiguous.add(key)
        routes[key] = route
    return {key: route for key, route in routes.items() if key not in ambiguous}


def official_stops(payload, code, route, station_names):
    data = payload.get("data") if isinstance(payload, dict) else None
    timetable = data.get("data") if isinstance(data, dict) else None
    if not isinstance(payload, dict) or payload.get("status") is not True or not isinstance(timetable, list) or not 2 <= len(timetable) <= 250 or not all(isinstance(row, dict) for row in timetable):
        raise ValueError("Official timetable unavailable")
    ordered = sorted(timetable, key=lambda row: int(row["station_no"]))
    if int(ordered[0]["station_no"]) != 1 or (ordered[0].get("station_name"), ordered[-1].get("station_name")) != route:
        raise ValueError("Official timetable endpoints disagree with dated roster")
    if code not in {row.get("station_train_code") for row in ordered} or str(ordered[0].get("arrive_day_diff")) != "0":
        raise ValueError("Official timetable service identity mismatch")
    stops = []
    previous_sequence = 0
    for index, row in enumerate(ordered):
        sequence = int(row["station_no"])
        if sequence <= previous_sequence or row.get("station_name") not in station_names:
            raise ValueError("Official timetable station is ambiguous, unmapped or out of order")
        previous_sequence = sequence
        day = str(row.get("arrive_day_diff", ""))
        if not re.fullmatch(r"[0-4]", day):
            raise ValueError("Official timetable day offset missing")
        arrival, departure = row.get("arrive_time"), row.get("start_time")
        if index == 0 and arrival in (None, "----", "--:--"):
            arrival = departure
        if index == len(ordered) - 1 and departure in (None, "----", "--:--"):
            departure = arrival
        if not all(isinstance(clock, str) and re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", clock) for clock in (arrival, departure)):
            raise ValueError("Official timetable clock missing")
        arrive = int(day) * 86400 + seconds(arrival + ":00")
        leave = int(day) * 86400 + seconds(departure + ":00")
        if leave < arrive:
            leave += 86400
        if arrive < (stops[-1][2] if stops else 0) or leave >= 5 * 86400:
            raise ValueError("Official timetable clocks are not monotonic")
        stops.append([station_names[row["station_name"]], arrive, leave])
    if stops[0][2] >= min(86400, stops[-1][1]):
        raise ValueError("Official timetable duration invalid")
    return stops


def fetch_official_timetable(day, train_id):
    query = urlencode({"leftTicketDTO.train_no": train_id, "leftTicketDTO.train_date": day.isoformat(), "rand_code": ""})
    request = Request("https://kyfw.12306.cn/otn/queryTrainInfo/query?" + query,
                      headers={"User-Agent": "Mozilla/5.0", "Referer": "https://kyfw.12306.cn/otn/leftTicket/init"})
    with urlopen(request, timeout=6) as response:
        content = response.read(1024 * 1024 + 1)
    if len(content) > 1024 * 1024:
        raise ValueError("Official timetable response too large")
    return json.loads(content)


def supplement_trains(trains, days, rosters, stations, directory, today, fetcher, limit, previous=None):
    report = {"attempted": 0, "added": 0, "reused": 0, "failed": 0, "services": [], "attemptedServices": []}
    names = defaultdict(list)
    for index, station in enumerate(stations):
        names[station[1]].append(index)
    station_names = {name: indexes[0] for name, indexes in names.items() if len(indexes) == 1}
    known = [{(train[4], train[0]) for train in trains if train[1] & (1 << index)} for index in range(len(days))]
    previous = previous if isinstance(previous, dict) and previous.get("schema") == 1 else {}
    prior_report = previous.get("officialSupplement", {})
    attempted = {(record.get("date"), record.get("trainNo"), record.get("code"))
                 for record in prior_report.get("attemptedServices", []) if isinstance(record, dict)}
    attempts = {key for key in attempted if key[0] in {day.isoformat() for day in days}}
    routes_by_day = {index: official_routes(directory, day) for index, day in enumerate(days)
                     if rosters[index] is not None and (previous or (fetcher is not None and limit > 0))}
    for record in prior_report.get("services", []):
        if not isinstance(record, dict):
            continue
        key = (record.get("trainNo"), record.get("code"))
        index = next((index for index, day in enumerate(days) if day.isoformat() == record.get("date")), None)
        if index is None or rosters[index] is None or key in known[index] or key[1] not in rosters[index].get(key[0], ()):
            continue
        route = routes_by_day[index].get(key)
        if not route:
            continue
        try:
            old_index = next(index for index, day in enumerate(previous["days"]) if day[0] == record["date"])
            candidates = [train for train in previous["trains"] if len(train) == 5 and (train[4], train[0]) == key and train[1] & (1 << old_index)]
            if len(candidates) != 1:
                continue
            old_stops = candidates[0][2]
            stops = []
            for station, arrive, leave in old_stops:
                if not all(isinstance(value, int) for value in (station, arrive, leave)) or not 0 <= station < len(previous["stations"]):
                    raise ValueError("Invalid cached stop")
                name = previous["stations"][station][1]
                if name not in station_names or arrive < (stops[-1][2] if stops else 0) or leave < arrive or leave >= 5 * 86400:
                    raise ValueError("Invalid cached timetable")
                stops.append([station_names[name], arrive, leave])
            if not 2 <= len(stops) <= 250 or stops[0][2] >= min(86400, stops[-1][1]) or (stations[stops[0][0]][1], stations[stops[-1][0]][1]) != route:
                continue
        except (KeyError, ValueError, TypeError, IndexError, StopIteration):
            continue
        trains.append([key[1], 1 << index, stops, [], key[0]])
        known[index].add(key)
        report["reused"] += 1
        report["services"].append({"date": days[index].isoformat(), "code": key[1], "trainNo": key[0]})
    def finish():
        report["attemptedServices"] = [{"date": day, "trainNo": train_id, "code": code} for day, train_id, code in sorted(attempts)]
        return report
    if fetcher is None or limit <= 0:
        return finish()
    order = sorted(range(len(days)), key=lambda index: (days[index] != today, abs((days[index] - today).days), days[index]))
    for index in order:
        if rosters[index] is None:
            continue
        missing = sorted(((train_id, code) for train_id, codes in rosters[index].items() for code in codes if (train_id, code) not in known[index]),
                         key=lambda item: (not item[1].startswith(("N", "V", "X")), (days[index].isoformat(), item[0], item[1]) in attempted, item))
        if not missing:
            continue
        routes = routes_by_day[index]
        for train_id, code in missing:
            if report["attempted"] >= limit:
                return finish()
            route = routes.get((train_id, code))
            if not route:
                continue
            report["attempted"] += 1
            attempts.add((days[index].isoformat(), train_id, code))
            try:
                stops = official_stops(fetcher(days[index], train_id), code, route, station_names)
            except HTTPError as error:
                report["failed"] += 1
                if error.code in (403, 429):
                    return finish()
            except (ValueError, KeyError, TypeError, OSError):
                report["failed"] += 1
            else:
                trains.append([code, 1 << index, stops, [], train_id])
                report["added"] += 1
                report["services"].append({"date": days[index].isoformat(), "code": code, "trainNo": train_id})
            time.sleep(.25)
    return finish()


def compile_feed(archive, roster_directory, today, feed_url, official_fetcher=None, official_limit=60, previous=None, native_geometry_prior=None):
    info = next(rows(archive, "feed_info"))
    feed_date = date.fromisoformat(info["feed_version"])
    days = [today + timedelta(days=offset) for offset in range(-4, 3)]
    if feed_date > today:
        raise ValueError(f"Timetable snapshot is outside the accepted freshness window: {feed_date}")
    feed_start = datetime.strptime(info["feed_start_date"], "%Y%m%d").date() if info.get("feed_start_date") else None
    feed_end = datetime.strptime(info["feed_end_date"], "%Y%m%d").date() if info.get("feed_end_date") else None
    if (feed_start and today < feed_start) or (feed_end and today > feed_end):
        raise ValueError(f"Timetable validity does not include {today}: {feed_start} to {feed_end}")
    day_index = {day.strftime("%Y%m%d"): index for index, day in enumerate(days)}
    rosters = [official_roster(roster_directory, day) for day in days]
    if rosters[days.index(today)] is None:
        raise ValueError(f"12306 roster is required for the current origin date: {today}")
    service = defaultdict(int)
    for row in rows(archive, "calendar_dates"):
        index = day_index.get(row["date"])
        if index is not None and row["exception_type"] == "1" and (not feed_start or days[index] >= feed_start) and (not feed_end or days[index] <= feed_end):
            service[row["service_id"]] |= 1 << index
    for row in rows(archive, "calendar_dates"):
        index = day_index.get(row["date"])
        if index is not None and row["exception_type"] == "2":
            service[row["service_id"]] &= ~(1 << index)

    stations, station_index = [], {}
    for row in rows(archive, "stops"):
        try:
            lon, lat = float(row["stop_lon"]), float(row["stop_lat"])
        except ValueError:
            continue
        if not (10 <= lat <= 58 and 65 <= lon <= 145):
            continue
        station_index[row["stop_id"]] = len(stations)
        stations.append([row["stop_id"], row["stop_name"], round(lon, 5), round(lat, 5)])

    network = Path(__file__).resolve().parent.parent / "public" / "rail-network"
    station_corrections = {}
    from rail_national_corridor import _read
    graph_manifest = json.loads((network / "manifest.json").read_text(encoding="utf-8"))
    station_corrections.update(correct_station_coordinates(stations, _read(network, graph_manifest["graph"])["stations"]))
    stops_by_trip = defaultdict(list)
    for row in rows(archive, "stop_times"):
        stops_by_trip[row["trip_id"]].append(row)

    trains, shape_users, path_index = [], defaultdict(list), {}
    for row in rows(archive, "trips"):
        code, train_id = row["trip_short_name"], row["trip_id"]
        mask = service.get(row["service_id"], 0)
        if not CODE.fullmatch(code) or not mask:
            continue
        mask = verified_mask(train_id, code, mask, days, rosters, today)
        if not mask:
            continue
        try:
            timetable = sorted(stops_by_trip[train_id], key=lambda item: int(item["stop_sequence"]))
            stops = [[station_index.get(item["stop_id"], -1), seconds(item["arrival_time"]),
                      seconds(item["departure_time"])] for item in timetable]
        except ValueError:
            continue
        if len(stops) < 2 or len(stops) > 250 or any(
            arrive < (stops[i - 1][2] if i else 0) or leave < arrive or leave >= 5 * 86400
            for i, (_, arrive, leave) in enumerate(stops)
        ) or stops[0][2] >= min(86400, stops[-1][1]):
            continue
        train = [code, mask, stops, [], train_id]
        trains.append(train)
        if row["shape_id"] and all(stop[0] >= 0 for stop in stops):
            shape_users[row["shape_id"]].append(train)

    for shape, records in itertools.groupby(rows(archive, "shapes"), key=lambda row: row["shape_id"]):
        if shape not in shape_users:
            continue
        points = [(float(row["shape_pt_lon"]), float(row["shape_pt_lat"])) for row in records]
        if len(points) < 2 or not all(65 <= x <= 145 and 10 <= y <= 58 for x, y in points):
            continue
        for train in shape_users[shape]:
            train[3].extend(-1 if line is None else path_index.setdefault(line, len(path_index))
                            for line in shape_legs(points, train[2], stations))

    paths = list(path_index)
    supplement = supplement_trains(trains, days, rosters, stations, roster_directory, today, official_fetcher, official_limit, previous)
    network = Path(__file__).resolve().parent.parent / "public" / "rail-network"
    inferred = append_inferred_paths(trains, stations, paths, network)
    try:
        audited, audit_report = backfill_supported_corridors(trains, stations, paths, network, protected_path_ids=inferred)
        inferred.update(audited)
    except (OSError, ValueError, KeyError, IndexError, TypeError) as error:
        print(f"::warning::Nationwide corridor audit skipped: {error}")
        audit_report = {"sourceUnavailable": 1}
    # Preserve native and already-audited legs; use the current stop sequence to
    # recover missing geometry, never use an old timetable or synthetic chord.
    missing_paths, missing_report = backfill_missing_geometry(
        trains, stations, paths, network, [[day.isoformat()] for day in days], native_prior=native_geometry_prior, station_corrections=station_corrections)
    inferred.update(missing_paths)
    coverage = [0] * len(days)
    matched = [set() for _ in days]
    for code, mask, _, _, train_id in trains:
        for index in range(len(days)):
            if mask & (1 << index):
                coverage[index] += 1
                matched[index].add((train_id, code))
    current = days.index(today)
    if len(stations) < 2500 or len(trains) < 6500 or coverage[current] < 5500:
        raise ValueError(f"Nationwide timetable coverage is unexpectedly low: {coverage}")
    roster_coverage = []
    for index, (day, roster) in enumerate(zip(days, rosters)):
        missing = sorted((train_id, code) for train_id, codes in roster.items() for code in codes
                         if (train_id, code) not in matched[index]) if roster is not None else None
        roster_coverage.append({
            "date": day.isoformat(),
            "missingTimetableCount": len(missing) if missing is not None else None,
            "missingTimetableSample": sorted({code for _, code in missing})[:20] if missing is not None else [],
        })
    snapshot = {
        "schema": 1, "feedDate": feed_date.isoformat(), "feedUrl": feed_url,
        "rosterCoverage": roster_coverage,
        "officialSupplement": supplement,
        "freshness": {"feedAgeDays": (today - feed_date).days, "feedOlderThanTwoDays": today - feed_date > timedelta(days=2),
                      "feedStartDate": feed_start.isoformat() if feed_start else None,
                      "feedEndDate": feed_end.isoformat() if feed_end else None},
        "days": [[day.isoformat(), coverage[i], len(rosters[i]) if rosters[i] is not None else None]
                 for i, day in enumerate(days)],
        "stations": stations, "trains": trains, "paths": paths,
        **({"pathProvenance": inferred} if inferred else {}),
        **({"corridorAudit": dict(audit_report)} if audit_report else {}),
        "missingGeometryAudit": dict(missing_report),
        **({"stationCoordinateCorrections": station_corrections} if station_corrections else {}),
        "routingGraphVersion": json.loads((network / "manifest.json").read_text(encoding="utf-8"))["version"],
    }
    return snapshot


def simplify_for_publication(points, tolerance_m):
    """Bound added error against the original packed path, not prior passes."""
    if len(points) <= 2:
        return points
    scale = math.cos(math.radians((points[0][1] + points[-1][1]) / 20_000))
    tolerance_squared = (tolerance_m / 11.1195) ** 2
    keep = {0, len(points) - 1}
    pending = [(0, len(points) - 1)]
    while pending:
        start, end = pending.pop()
        ax, ay = points[start]
        bx, by = points[end]
        dx, dy = (bx - ax) * scale, by - ay
        span = dx * dx + dy * dy
        worst, pivot = tolerance_squared, None
        for i in range(start + 1, end):
            x, y = points[i]
            vx, vy = (x - ax) * scale, y - ay
            f = min(1, max(0, (vx * dx + vy * dy) / span)) if span else 0
            error = (vx - f * dx) ** 2 + (vy - f * dy) ** 2
            if error > worst:
                worst, pivot = error, i
        if pivot is not None:
            keep.add(pivot)
            pending.extend(((start, pivot), (pivot, end)))
    return [points[i] for i in sorted(keep)]


def pack_snapshot(snapshot, limit=24 * 1024 * 1024):
    encode = lambda value: json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    packed = encode(snapshot)
    if len(packed) <= limit:
        return packed
    before = len(packed)
    paths = snapshot["paths"]
    if snapshot.get("missingGeometryAudit",{}).get("routed",0):
        compressed = {**snapshot, "pathEncoding":"E7", "paths":encode_paths(paths)}
        packed=encode(compressed)
        if len(packed)<=limit:
            print(f"National paths losslessly encoded: {before:,} -> {len(packed):,} bytes")
            return packed
        rows,segments=encode_segment_paths(paths)
        verify_segment_paths(paths,rows,segments)
        encoded={**snapshot,"pathEncoding":"E7-segments","paths":rows,"pathSegments":segments}
        packed=encode(encoded)
        if len(packed)<=limit:
            print(f"National paths losslessly encoded in shared segments: {before:,} -> {len(packed):,} bytes")
            return packed
        raise ValueError(f"Lossless national timetable exceeds serving size limit: {len(packed):,} > {limit:,} bytes")
    protected = snapshot.get("pathProvenance", {})
    # Same schema, indexes and endpoints. Audit and inference have already run
    # on the denser paths. Every graph-backed or otherwise sourced path is copied.
    for tolerance in (18, 25, 35, 50, 75, 110, 160, 230, 330):
        compacted = [path if str(i) in protected else simplify_for_publication(path, tolerance)
                     for i, path in enumerate(paths)]
        output = {**snapshot, "paths": compacted,
                  "nativePathPacking": {"toleranceMeters": tolerance,
                                        "simplifiedPathCount": sum(len(a) != len(b) for a, b in zip(paths, compacted))}}
        packed = encode(output)
        if len(packed) <= limit:
            print(f"::warning::National native paths packed at {tolerance} m: {before:,} -> {len(packed):,} bytes; graph paths unchanged")
            return packed
    raise ValueError(f"Nationwide timetable exceeded the serving size limit even after bounded native path packing: {len(packed):,} > {limit:,} bytes")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--feed", type=Path, required=True)
    parser.add_argument("--feed-url", required=True)
    parser.add_argument("--rosters", type=Path, required=True)
    parser.add_argument("--today", type=date.fromisoformat,
                        default=datetime.now(timezone(timedelta(hours=8))).date())
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--official-limit", type=int, default=60)
    parser.add_argument("--previous", type=Path)
    parser.add_argument("--geometry-prior", type=Path)
    args = parser.parse_args()
    previous = None
    if args.previous and args.previous.exists():
        try:
            if args.previous.stat().st_size > 24 * 1024 * 1024:
                raise ValueError("Previous snapshot too large")
            previous = json.loads(args.previous.read_text(encoding="utf-8-sig"))
        except (ValueError, OSError) as error:
            print(f"::warning::Previous snapshot could not be reused: {error}")
    prior = json.loads(args.geometry_prior.read_text(encoding="utf-8")) if args.geometry_prior and args.geometry_prior.exists() else None
    with ZipFile(args.feed) as archive:
        kwargs={"native_geometry_prior":prior} if prior is not None else {}
        snapshot = compile_feed(archive, args.rosters, args.today, args.feed_url,
                                fetch_official_timetable, max(0, min(args.official_limit, 120)), previous, **kwargs)
    snapshot["geometryCoverage"] = ensure_geometry_coverage(snapshot, args.today.isoformat(), previous=previous, native_prior=prior)
    if any(row.get("networkVersion")!=snapshot.get("routingGraphVersion") for row in snapshot.get("pathProvenance",{}).values()):
        raise ValueError("Inconsistent published railway graph provenance")
    packed = pack_snapshot(snapshot)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_bytes(packed)
    print(f"{len(snapshot['trains'])} timetable records, {len(snapshot['paths'])} paths, {len(packed):,} bytes")
    print(snapshot["days"])
    print("Official dated timetable supplement:", snapshot["officialSupplement"])
    if snapshot.get("freshness", {}).get("feedOlderThanTwoDays"):
        print(f"::warning::GTFS base timetable is older than two days; current roster validates identity, not unchanged stop times: {snapshot['freshness']}")
    for coverage in snapshot["rosterCoverage"]:
        if coverage["missingTimetableCount"]:
            print(f"::warning::Official services without a usable dated GTFS timetable: {coverage}")


if __name__ == "__main__":
    main()
