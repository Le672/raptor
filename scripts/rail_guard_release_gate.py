"""Block publication if real previously corrected routes or coverage regress.

The weekly candidate is re-routed from the exact current immutable timetable,
not the old graph's path data. Reused date masks and exact full stop-time
identities allow coverage comparisons for matching real service instances.
"""
import argparse
import collections
import copy
import hashlib
import json
import gc
from pathlib import Path
from rail_specific_passenger_legs import service_digest
from rail_missing_geometry import decode_e7,decode_unsigned,backfill_missing_geometry
from rail_guard_rebind import configure_route_guards,require
from rail_national_corridor import BuildGraph

TARGETS_PATH=Path(__file__).with_name("rail-guard-regression-targets.json")
def digest(v):
    return hashlib.sha256(json.dumps(v,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()

def path_hashes(snapshot):
    cache={}
    paths=snapshot["paths"]
    def coords(i):
        if i in cache:return cache[i]
        require(type(i) is int and 0<=i<len(paths),"invalid path reference")
        row=paths[i]
        if isinstance(row,list):out=row
        elif row.startswith(("P:","R:")):
            j=int(row[2:]);require(0<=j<i,"invalid path alias")
            out=coords(j)
            if row.startswith("R:"):out=out[::-1]
        elif row.startswith("E7:"):
            out=decode_e7(row)
        else:
            require(row.startswith("S:"),"unknown path wire format")
            out=[]
            for ref in decode_unsigned(row[2:]):
                require(0<=ref//2<len(snapshot["pathSegments"]),"invalid segment ref")
                pt=decode_e7(snapshot["pathSegments"][ref//2])
                if ref&1:pt=pt[::-1]
                require(not out or out[-1]==pt[0],"noncontinuous segment join")
                out+=pt[1:] if out else pt
        require(2<=len(out)<=200000,"invalid route geometry")
        # Only canonical segment coordinates need be retained during one decode.
        if isinstance(row,str) and not row.startswith(("P:","R:")):cache[i]=out
        return out
    hashes={}
    return lambda i:hashes[i] if i in hashes else hashes.setdefault(i,digest(coords(i)))

def targets_by_trip(payload):
    out=collections.defaultdict(list)
    for r in payload["targets"]:out[r["serviceSha"]].append(r)
    return out

def validate_station_fields(snapshot,payload):
    """A graph version cannot silently discard independently certified platform fields."""
    scopes=payload.get("stationFieldScopes",[])
    if not scopes:return {}
    rows={r[0]:r for r in snapshot["stations"]}
    required=collections.Counter()
    for scope in scopes:
        stations=scope["stations"]
        if not any(code in rows for code in stations):continue
        for code,expected in stations.items():
            require(rows.get(code)==[code,*expected],f"{code}: verified passenger station field changed or disappeared")
            receipt=snapshot.get("stationCoordinateCorrections",{}).get(code)
            if receipt:
                require(receipt.get("name")==expected[0] and receipt.get("corrected")==expected[1:],f"{code}: invalid station field correction receipt")
        required[scope["metric"]]+=scope["count"]
    observed=snapshot.get("missingGeometryAudit",{})
    for metric,count in required.items():
        require(observed.get(metric)==count,f"{metric}: previously verified station field/platform evidence not applied (expected {count}, got {observed.get(metric)})")
    return dict(required)

def validate_targets(snapshot,payload):
    field_scope=validate_station_fields(snapshot,payload)
    by_trip=targets_by_trip(payload);path_hash=path_hashes(snapshot)
    count=0;seen=set();fail=[]
    for t in snapshot["trains"]:
        key=service_digest(t,snapshot["stations"])
        if key not in by_trip:continue
        for r in by_trip[key]:
            i=r["legIndex"]
            if not 0<=i<len(t[2])-1 or i>=len(t[3]) or t[3][i]<0:
                fail.append(f"{r['code']}/{i}: formerly corrected leg unavailable");continue
            path=t[3][i];actual=path_hash(path);prov=snapshot.get("pathProvenance",{}).get(str(path),{})
            if actual!=r["correctPointSha"]:
                reason="known wrong route returned" if actual==r["wrongPointSha"] else "unreviewed change to verified route"
                fail.append(f"{r['code']}/{i}: {reason}")
            elif (prov.get("source")!="osm-inferred" or prov.get("confidence")!=r.get("correctConfidence") or prov.get("historicalCorridorDate")!=r.get("correctHistoricalCorridorDate") or ("correctAnchorEvidence" in r and prov.get("anchorEvidence")!=r["correctAnchorEvidence"])):
                fail.append(f"{r['code']}/{i}: corrected route evidence/confidence changed")
            count+=1;seen.add((key,i))
    require(not fail,"verified railway routes regressed: "+"; ".join(fail[:20]))
    return {"matchedTargetInstances":count,"matchedVerifiedTargets":len(seen),"expectedReferenceTargets":sum(map(len,by_trip.values())),"verifiedStationFieldScope":field_scope}

def coverage(snapshot):
    out={}
    for t in snapshot["trains"]:
        trip=service_digest(t,snapshot["stations"])
        if trip is None:continue
        for j,day in enumerate(snapshot["days"]):
            if not t[1]&(1<<j):continue
            for i in range(len(t[2])-1):
                key=(trip,day[0],i);located=i<len(t[3]) and 0<=t[3][i]<len(snapshot["paths"])
                out[key]=out.get(key,False) or located
    return out

def validate_coverage(before,after,identical_input=False):
    a,b=coverage(before),coverage(after)
    if identical_input:
        require(a.keys()==b.keys(),"rebuild changed timetable/date identity")
    common=a.keys()&b.keys()
    require(bool(common) or not a,"no exact timetable identities overlap")
    loss=collections.Counter(day for k,day,i in common if a[k,day,i] and not b[k,day,i])
    gain=collections.Counter(day for k,day,i in common if not a[k,day,i] and b[k,day,i])
    require(not loss,f"previously positioned exact timetable legs regressed: {dict(loss)}")
    return {"exactCommonDailyLegs":len(common),"coverageLoss":sum(loss.values()),"coverageGain":sum(gain.values())}

def rebuild(snapshot,network,prior):
    stations=copy.deepcopy(snapshot["stations"]);trains=copy.deepcopy(snapshot["trains"]);paths=[]
    for t in trains:t[3]=[]
    for st in stations:
        row=snapshot.get("stationCoordinateCorrections",{}).get(st[0])
        if row:
            require(row["name"]==st[1] and row["corrected"]==st[2:],"invalid source station receipt")
            st[2:]=row["previous"]
    correction={}
    meta,report=backfill_missing_geometry(trains,stations,paths,network,snapshot["days"],native_prior=prior,station_corrections=correction)
    return {"stations":stations,"trains":trains,"days":snapshot["days"],"paths":paths,"pathProvenance":meta,"missingGeometryAudit":dict(report),"stationCoordinateCorrections":correction}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--network",type=Path,required=True);p.add_argument("--snapshot",type=Path,required=True)
    p.add_argument("--previous",type=Path);p.add_argument("--rebuild",action="store_true");p.add_argument("--native-prior",type=Path)
    a=p.parse_args();graph=BuildGraph(a.network);version=graph.version
    print("route evidence",configure_route_guards(graph),flush=True)
    from rail_station_evidence_rebind import verify_station_evidence_scope
    from rail_hua_north import verified_hua_north_scope
    from rail_xwq_hua import verify_xwq_graph_scope
    from rail_ydu_zjh_exact_detour import verify_ydu_graph_scope
    require(verify_station_evidence_scope(graph),"verified station rail scope unavailable")
    require(verified_hua_north_scope(graph),"verified Huizhou North corridor unavailable")
    require(verify_xwq_graph_scope(graph),"verified Xintang passenger field unavailable")
    print("verified local passenger corridors",verify_ydu_graph_scope(graph),flush=True)
    del graph;gc.collect()
    snapshot=json.loads(a.snapshot.read_bytes());targets=json.loads(TARGETS_PATH.read_bytes())
    if a.rebuild:
        require(a.native_prior is not None,"preflight requires native prior")
        blob=a.native_prior.read_bytes()
        require(hashlib.sha256(blob).hexdigest()=="7f4906cb5aa2e8014b58fe24143464c44ee4c04624ed197d763178bf5175d182","native prior hash mismatch")
        # Same exact service and days; old path coordinates are NEVER carried over.
        candidate=rebuild(snapshot,a.network,json.loads(blob))
        print("preflight coverage",validate_coverage(snapshot,candidate,identical_input=True),flush=True)
        print("preflight target geometry",validate_targets(candidate,targets),flush=True)
    else:
        require(snapshot.get("routingGraphVersion")==version,"production timetable graph mismatch")
        print("published candidate target geometry",validate_targets(snapshot,targets),flush=True)
        if a.previous and a.previous.exists():
            old=json.loads(a.previous.read_bytes())
            if old.get("routingGraphVersion")!=version:
                print("graph transition coverage",validate_coverage(old,snapshot),flush=True)
if __name__=="__main__":main()
