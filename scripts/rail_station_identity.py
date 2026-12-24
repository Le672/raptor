"""Verified precise station identity overrides; never change track geometry."""
import json
import math
from pathlib import Path

REGISTRY = json.loads((Path(__file__).resolve().parent.parent / "src/data/rail-station-identity-overrides.json").read_text(encoding="utf8"))
RECORDS = REGISTRY["records"]

def distance_m(a, b):
    return math.hypot((a[0]-b[0])*111195*math.cos(math.radians((a[1]+b[1])/2)), (a[1]-b[1])*111195)

def exact_identity(code, name):
    row=RECORDS.get(code)
    return row if row and row["name"]==name else None

def corrected_graph_stations(stations, version, graph_sha, nodes, edges):
    # The release-specific node/edge receipts are never reused on another graph.
    if version!=REGISTRY["graphVersion"] or graph_sha!=REGISTRY["graphSha256"]:
        return stations
    result=dict(stations)
    for code,row in RECORDS.items():
        if row.get("coordinateOnly"):continue # catalogue evidence is not a routing receipt
        old=stations.get(code)
        if not old or old.get("name")!=row["name"] or old.get("coordinate")!=row["previousGraphCoordinate"] or old.get("candidates")!=row["previousCandidates"]:continue
        if row.get("incorrectFeedCoordinate") and old["coordinate"]==row["coordinate"]:continue
        candidates=[]
        for proof in row["receipts"]:
            n,e=proof["node"],proof["edge"]
            if not (0<=n<len(nodes) and 0<=e<len(edges)):raise ValueError("station identity receipt index")
            if list(nodes[n])!=proof["coordinate"] or n not in edges[e][:2] or edges[e][-1]&30 or distance_m(nodes[n],row["coordinate"])>1000:
                raise ValueError("station identity receipt geometry")
            candidates.append(n)
        if candidates!=row["candidates"]:raise ValueError("station identity receipt mismatch")
        result[code]={"name":row["name"],"coordinate":row["coordinate"],"candidates":candidates}
    return result

def constrain_named_candidates(code,name,candidates,old,referenced):
    """Restrict independently identified stations to their real facility.
    For ordinary stations preserve the old ranking, but never replace a
    same-code old station with an unreferenced same-name facility >50km away.
    """
    row=exact_identity(code,name)
    if row:
        nearby=[node for node in candidates if distance_m(node["coordinate"],row["coordinate"])<=150]
        if not row.get("coordinateOnly"):return nearby
        # A precise catalogue-only correction must not inherit a conflicting
        # name:zh alias from a different (especially construction) facility.
        # Restrict only this verified identity; ordinary alternate names retain
        # existing matching behavior.
        def is_canonical(node):
            tags=node.get("tags",{})
            if node.get("id")==row.get("rejectedOsmNode") or tags.get("construction") or tags.get("railway") not in ("station","halt"):return False
            names={v.strip().removesuffix("站") for k in ("name","official_name","official_name:zh") if (v:=tags.get(k,"")) and any("\u3400"<=ch<="\u9fff" for ch in v)}
            return names=={name}
        return [node for node in nearby if is_canonical(node)]
    if old and old.get("name")==name and not referenced and candidates:
        if all(distance_m(node["coordinate"],old["coordinate"])>50000 for node in candidates):
            return []
    return candidates
