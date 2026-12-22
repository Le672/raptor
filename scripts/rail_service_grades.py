"""Precompute service-speed tiers on complete infrastructure line identities.

This is a timetable/route estimate, NOT line operating limits, current train
speed, or confirmation of the actual run path. No network requests here.
"""
from collections import Counter, defaultdict
import hashlib
import json
import math
from pathlib import Path
import re
import subprocess
import tempfile

from rail_line_operating_speeds import OUT_OF_SCOPE

BASIS = "whole-line-max-service-v1"
CUTOVER = "2026-12-28"
SERVICE_BANDS = (120, 140, 160, 200, 250, 300, 350, 400)

def service_class(speed):
    return 0 if not speed else 1 + sum(speed >= band for band in SERVICE_BANDS[1:])


def service_grade(code, date):
    """Nominal upper speed of the published category, not a fleet assignment."""
    p = str(code).upper()[:1]
    if date >= CUTOVER:
        # X >350 is displayed in the top band, represented by 400 for the palette.
        speeds = {"X":400,"G":350,"T":300,"K":250,"D":200,"C":200,"S":160,"Z":160,"N":140,"V":120}
    else:
        speeds = {"X":350,"G":350,"D":250,"C":200,"S":160,"Z":160,"T":140,"K":120,"N":140,"V":120}
    speed = speeds.get(p, 0)
    profile = 2 if p in "GX" or date >= CUTOVER and p in "TK" else 1 if p in "DCS" else 0
    return speed, profile


class LineGroups:
    """Exact OSM railway reference or unambiguous infrastructure relation."""
    def __init__(self, metadata):
        self.relation_refs = defaultdict(set)
        for names, refs, relations in metadata.values():
            ref = self.ref(refs)
            if ref is not None:
                for relation in relations:
                    self.relation_refs[relation].add(ref)

    @staticmethod
    def ref(refs):
        refs = {r.strip() for r in refs if isinstance(r, str) and r.strip()}
        if len(refs) != 1:
            return None
        ref = next(iter(refs))
        return ref if re.fullmatch(r"[0-9]{4}", ref) else None

    def key(self, metadata):
        names, refs, relations = metadata
        ref = self.ref(refs)
        if ref is not None and (names or relations):
            return f"ref:{ref}"
        # Unnumbered route=railway memberships are accepted only if unambiguous.
        if refs or not relations:
            return None
        candidates = [self.relation_refs.get(rel, set()) for rel in relations]
        if any(len(value) > 1 for value in candidates):
            return None
        combined = set().union(*candidates)
        if len(combined) == 1 and all(candidates):
            return f"ref:{next(iter(combined))}"
        if len(relations) == 1 and not combined:
            return f"relation:{relations[0]}"
        return None


def read_asset(root, descriptor):
    raw = (root / descriptor["file"]).read_bytes()
    if len(raw) == descriptor["bytes"] + 1 and raw.endswith(b"\r\n"):
        raw = raw[:-2] + b"\n"
    if len(raw) != descriptor["bytes"] or hashlib.sha256(raw).hexdigest() != descriptor["sha256"]:
        raise ValueError("Railway asset integrity mismatch")
    return json.loads(raw)


def jobs_from_timetable(timetable, graph):
    if timetable.get("schema") != 1 or not timetable.get("days") or len(timetable.get("trains",())) < 1:
        raise ValueError("Scheduled train roster unavailable")
    stations = timetable["stations"]
    matches = []
    for code, name, *_ in stations:
        candidate = graph["stations"].get(code)
        matches.append(candidate if candidate and candidate.get("name") == name and candidate.get("candidates") else None)
    jobs = {}
    trip_count = 0
    omitted = Counter()
    for code, mask, stops, *_ in timetable["trains"]:
        dates = [row[0] for i, row in enumerate(timetable["days"]) if mask & (1 << i)]
        if not dates: continue
        ranked = [(service_grade(code,date), date) for date in dates]
        (speed,profile), run_date = max(ranked)
        if not speed:
            omitted["unknownGrade"] += 1
            continue
        trip_count += 1
        for first,last in zip(stops, stops[1:]):
            a,b = first[0],last[0]
            if a == b: continue
            if not (0 <= a < len(matches) and 0 <= b < len(matches)) or not matches[a] or not matches[b]:
                omitted["missingStationAnchor"] += 1
                continue
            seconds = last[1] - first[2]
            if seconds <= 0:
                omitted["invalidTravelTime"] += 1
                continue
            key = (min(a,b), max(a,b), profile)
            # Keep a real train/date witness for the fastest category, and use
            # the largest time among equal-grade services to permit slower paths.
            item = jobs.get(key)
            if item is None or speed > item["speed"]:
                jobs[key] = dict(a=key[0],b=key[1],profile=profile,speed=speed,seconds=seconds,train=code,date=run_date)
            elif speed == item["speed"] and seconds > item["seconds"]:
                jobs[key] = dict(a=key[0],b=key[1],profile=profile,speed=speed,seconds=seconds,train=code,date=run_date)
    return list(jobs.values()), matches, {"trainsWithKnownCategory":trip_count,"omitted":dict(omitted)}


def physical_distance(first, last):
    ax,ay=first;bx,by=last
    x=math.radians(bx-ax)*math.cos(math.radians((ay+by)/2))
    y=math.radians(by-ay)
    return 6371000*math.hypot(x,y)


def route_jobs(nodes,edges,jobs,matches):
    source=Path(__file__).with_name('rail_service_router.cpp')
    with tempfile.TemporaryDirectory(prefix='rail-service-router-') as temporary:
        folder=Path(temporary); executable=folder/'router'
        subprocess.run(['g++','-O3','-std=c++17',str(source),'-o',str(executable)],check=True)
        request=folder/'request.txt'; response=folder/'response.txt'
        with request.open('w',encoding='utf-8') as out:
            print(len(nodes),len(edges),len(jobs),file=out)
            for lon,lat in nodes: print(lon,lat,file=out)
            for a,b,meters,tagged,flags in edges: print(a,b,meters,tagged,flags,file=out)
            for item in jobs:
                a,b=matches[item['a']],matches[item['b']]
                origins,destinations=a['candidates'],b['candidates']
                direct=physical_distance(a['coordinate'],b['coordinate'])
                # A physically implausible route isn't evidence of a service.
                maximum=min(max(50000,direct*4.5),item['seconds']/3600*item['speed']*1150)
                print(item['profile'],maximum,len(origins),len(destinations),*origins,*destinations,file=out)
        with request.open('r') as inp,response.open('w') as out:
            subprocess.run([str(executable)],stdin=inp,stdout=out,check=True)
        with response.open('r') as inp:
            for line in inp:
                yield [int(value) for value in line.split()]


def classify_services(root, manifest, timetable, route_function=route_jobs):
    graph=read_asset(root,manifest['graph']); version=manifest['version']
    nodes=[];edges=[]
    for name,dest in [('nodeFiles',nodes),('edgeFiles',edges)]:
        field='nodes' if name=='nodeFiles' else 'edges'
        for desc in graph[name]:
            data=read_asset(root,desc)
            if data['version']!=version or data['first']!=len(dest) or len(data[field])!=desc['count']:
                raise ValueError('Incomplete service routing graph')
            dest.extend(data[field])
    if len(edges)!=manifest['counts']['edges'] or 'lineIdentity' not in manifest:
        raise ValueError('Service classification requires a complete versioned line identity')
    identity=read_asset(root,manifest['lineIdentity'])
    if identity['version']!=version: raise ValueError('Line identity version mismatch')
    metadata={way:(names,refs,relations) for way,names,refs,relations in identity['ways']}
    groups=LineGroups(metadata); edge_groups=[]; group_length=Counter(); group_names=defaultdict(Counter)
    for desc in manifest['geometry']:
        data=read_asset(root,desc)
        if data['version']!=version or data['first']!=len(edge_groups) or len(data['osmWays'])!=desc['count']:
            raise ValueError('Invalid service display geometry')
        for way in data['osmWays']:
            edge=edges[len(edge_groups)]; length,flags=edge[2],edge[4]
            key=None if flags & OUT_OF_SCOPE else groups.key(metadata.get(way,((),(),())))
            edge_groups.append(key)
            if key:
                group_length[key]+=length
                for name in metadata.get(way,((),(),()))[0]:group_names[key][name]+=length
    if len(edge_groups)!=len(edges):raise ValueError('Incomplete service group mapping')
    jobs,matches,stats=jobs_from_timetable(timetable,graph)
    grades={};witness={};direct_edges={};routed=0;total=0
    for item,path in zip(jobs,route_function(nodes,edges,jobs,matches)):
        total+=1
        if not path: continue
        routed+=1; traversed=Counter()
        for idx in path:
            length,flags=edges[idx][2],edges[idx][4]
            if flags & OUT_OF_SCOPE:continue
            key=edge_groups[idx]
            if key:traversed[key]+=length
            else:direct_edges[idx]=max(direct_edges.get(idx,0),item['speed'])
        # Do not paint an entire main line because a computed route only moves
        # through a tiny junction connector bearing its reference.
        for key,length in traversed.items():
            if length < min(10000, group_length[key]*.2):continue
            if grades.get(key,0)<item['speed'] or grades.get(key,0)==item['speed'] and length/1000 > witness.get(key,{}).get("traversedKm",0):
                grades[key]=item['speed'];witness[key]={'train':item['train'],'date':item['date'],'traversedKm':round(length/1000,3)}
    if total!=len(jobs):raise ValueError('Incomplete service route result')
    classes=[];counts=defaultdict(Counter)
    for idx,(edge,key) in enumerate(zip(edges,edge_groups)):
        excluded=bool(edge[4]&OUT_OF_SCOPE)
        value=0 if excluded else grades.get(key,0) if key else direct_edges.get(idx,0)
        classes.append(service_class(value)); kind='excluded' if excluded else 'lineService' if value and key else 'routedUnidentified' if value else 'noPassengerRoute'
        counts[kind]['edges']+=1;counts[kind]['meters']+=edge[2]
    audit={'version':version,'basis':BASIS,'timetableDate':timetable['feedDate'],'days':[day[0] for day in timetable['days']], 'routeJobs':len(jobs),'routedJobs':routed,**stats,
           'match':{k:{'edges':v['edges'],'trackKm':round(v['meters']/1000,3)} for k,v in counts.items()},
           'lines':{k:{'maxScheduledGradeKmh':grade,'trackKm':round(group_length[k]/1000,3),'names':[name for name,_ in group_names[k].most_common(4)],**witness[k]} for k,grade in grades.items()},
           'source':'dated timetable, OSM infrastructure identity and stop-order route inference; not operating limits, actual speed, or verified fleet type'}
    if not routed or not grades:raise ValueError('No identified lines with scheduled service evidence; do not publish neutral-only overlay')
    return classes,audit
