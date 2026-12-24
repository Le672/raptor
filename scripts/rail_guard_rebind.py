"""Recertify numerical graph indices against the complete stable route evidence.

A new published graph is never accepted on approximate coordinates, a nearby
way, or a version string. All previously audited passenger route edges, full
station candidate ordering and incident topology must still be exact. A
mismatch yields an explicit error, so the release workflows can stop before
publishing geometry with any silently disabled repair.
"""
import collections
import copy
import hashlib
import json
from pathlib import Path
from rail_service_grades import read_asset

CERTIFICATE_PATH=Path(__file__).with_name("rail-passenger-stable-route-certificate.json")
class GuardRecertificationError(ValueError):
    pass

def require(test,detail):
    if not test:raise GuardRecertificationError(detail)

def digest(value):
    return hashlib.sha256(json.dumps(value,separators=(",",":"),ensure_ascii=False).encode()).hexdigest()

def route_digest(path):
    return hashlib.sha256(",".join(map(str,path)).encode("ascii")).hexdigest()

def point(point):
    return tuple(round(x*1e7) for x in point)

def edge_signature(nodes,edge,way,geometry):
    coords=tuple(map(point,geometry))
    ends=sorted(point(nodes[n]) for n in edge[:2])
    require(len(coords)>=2 and ends==sorted((coords[0],coords[-1])),"edge endpoint discrepancy")
    return digest([way,min(coords,coords[::-1]),ends,edge[2:]])

def resolve_certificate(graph,cert):
    """Produce current index mappings only after exact complete asset checks."""
    expected={int(k):tuple(v) for k,v in cert["edges"].items()}
    require(len(expected)==len(set(expected.values())),"ambiguous reference evidence")
    by_signature={v:k for k,v in expected.items()}
    ways={v[0] for v in expected.values()}
    identity=read_asset(graph.root,graph.manifest["lineIdentity"])
    observed={row[0]:row[1:] for row in identity["ways"] if row[0] in ways}
    require(identity["version"]==graph.version,"line-identity version")
    require(all(digest(observed.get(w))==cert["wayIdentity"][str(w)] for w in ways),"OSM way name/ref/relation identity changed")
    matches=collections.defaultdict(list)
    for f in graph.manifest["geometry"]:
        shard=read_asset(graph.root,f)
        require(shard["version"]==graph.version and shard["first"]==f["first"],"geometry descriptor mismatch")
        for i,way in enumerate(shard["osmWays"]):
            if way not in ways:continue
            eid=f["first"]+i
            sig=edge_signature(graph.nodes,graph.edges[eid],way,shard["lines"][i])
            previous=by_signature.get((way,sig))
            if previous is not None:matches[previous].append(eid)
    invalid=[k for k in expected if len(matches[k])!=1]
    require(not invalid,f"changed/missing/ambiguous audited rail edges: {len(invalid)}; first {invalid[:8]}")
    mapped={k:v[0] for k,v in matches.items()}
    require(len(set(mapped.values()))==len(expected),"noninjective route map")
    paths={}
    for h,edges in cert["orderedPaths"].items():
        require(route_digest(edges)==h,"invalid reference ordered path digest")
        new=[mapped[e] for e in edges]
        require(len(set(new))==len(new),"repeated certified rail edge")
        # Equal individual evidence must still form the same ordered connected
        # route, including the exact graph-node identity at every seam.
        start,end=map(point,cert["pathEndpoints"][h])
        initial=[n for n in graph.edges[new[0]][:2] if point(graph.nodes[n])==start]
        require(len(initial)==1,"route start no longer unique")
        node=initial[0]
        for eid in new:
            u,v=graph.edges[eid][:2]
            require(node in (u,v) and u!=v,"route no longer has a continuous oriented seam")
            node=v if node==u else u
        require(point(graph.nodes[node])==end,"route no longer terminates at the certified endpoint")
        paths[h]=(route_digest(new),new)
    return mapped,paths

def rebind_tables(graph,cert,mapped,paths,base):
    """Check station fields against current graph and rebuild every guarded SHA."""
    passenger=copy.deepcopy(base["passenger"])
    city=copy.deepcopy(base["city"])
    history=copy.deepcopy(base["history"])
    pc=copy.deepcopy(base["passengerCorridors"])
    cr=copy.deepcopy(base["cityRoutes"])
    cross=copy.deepcopy(base["crossovers"])
    xr=copy.deepcopy(base["crossoverRoutes"])
    nine=copy.deepcopy(base["nine"])
    coords={int(k):point(v) for k,v in cert["nodes"].items()}
    nodes=graph.nodes
    edges=graph.edges
    node_map={}
    checks=[]
    for kind,table in (("passenger",passenger),("city",city)):
        for code,rule in table.items():
            st=graph.stations.get(code)
            require(st and st.get("name")==rule["name"] and st.get("coordinate")==rule["coordinate"],f"{code}: station identity/coordinate")
            ids=st.get("candidates",[])
            require(len(ids)==len(rule["candidates"]),f"{code}: station candidate set changed")
            for a,b in zip(rule["candidates"],ids):
                require(coords[a]==point(nodes[b]),f"{code}: ordered station field candidate changed")
                require(a not in node_map or node_map[a]==b,"ambiguous station node")
                node_map[a]=b
            rule["candidates"]=list(ids)
            field="excluded" if kind=="passenger" else "city"
            renewed={}
            for a,data in rule[field].items():
                b=node_map[a]
                co,inc=(data["coordinate"],data["incident"]) if kind=="passenger" else data
                require(point(co)==point(nodes[b]),f"{code}: audited anchor moved")
                wanted={mapped[e]:way for e,way in inc.items()}
                checks.append((code,b,set(wanted)))
                renewed[b]={"coordinate":co,"incident":wanted} if kind=="passenger" else (co,wanted)
            rule[field]=renewed
    watched={b for _,b,_ in checks};actual=collections.defaultdict(set)
    for eid,e in enumerate(edges):
        for n in e[:2]:
            if n in watched:actual[n].add(eid)
    for code,b,eids in checks:
        require(actual[b]==eids,f"{code}: complete incident topology changed")
    for k,v in pc.items():pc[k]=tuple(paths[h][0] for h in v)
    for k,v in cr.items():cr[k]=(paths[v[0]][0],paths[v[1]][0],v[2])
    for k,v in xr.items():xr[k]=tuple(paths[h][0] for h in v)
    for k,v in history.items():history[k]=(v[0],paths[v[1]][0],paths[v[2]][0],v[3])
    cross={mapped[e]:w for e,w in cross.items()}
    for identity,r in nine.items():
        r["oldEdgeSha"]=paths[r["oldEdgeSha"]][0]
        new_hash,new_ids=paths[r["newEdgeSha"]]
        r["newEdgeSha"]=new_hash;r["newEdges"]=new_ids
        for label,eid,station in (("fromNode",new_ids[0],r["line"][0]),("toNode",new_ids[-1],r["line"][1])):
            code,name=station;st=graph.stations.get(code)
            require(st and st["name"]==name,f"{identity}: exact station name")
            target=coords[r[label]]
            match=[n for n in edges[eid][:2] if point(nodes[n])==target and n in st["candidates"]]
            require(len(match)==1,f"{identity}: exact passenger anchor")
            r[label]=match[0]
    return {"passenger":passenger,"city":city,"history":history,"passengerCorridors":pc,"cityRoutes":cr,"crossovers":cross,"crossoverRoutes":xr,"nine":nine}

def verify_reference_scope(cert,base):
    """Source rule edits may not silently escape the complete certificate."""
    expected={h for table in (base["passengerCorridors"],base["crossoverRoutes"]) for value in table.values() for h in value}
    expected.update(h for value in base["history"].values() for h in value[1:3])
    expected.update(h for value in base["cityRoutes"].values() for h in value[:2])
    expected.update(rule[k] for rule in base["nine"].values() for k in ("oldEdgeSha","newEdgeSha"))
    require(expected==set(cert["orderedPaths"])==set(cert["pathEndpoints"]),"certificate does not cover all exact source route rules")
    for rule in base["nine"].values():
        require(rule["newEdges"]==cert["orderedPaths"][rule["newEdgeSha"]],"individual route sequence not in stable certificate")
    ids={e for arr in cert["orderedPaths"].values() for e in arr}|set(base["crossovers"])
    ids.update(e for rule in base["passenger"].values() for data in rule["excluded"].values() for e in data["incident"])
    ids.update(e for rule in base["city"].values() for _,inc in rule["city"].values() for e in inc)
    require(ids==set(map(int,cert["edges"])),"certificate does not cover the complete source incident and route edges")
    nodeids={n for rule in (*base["passenger"].values(),*base["city"].values()) for n in rule["candidates"]}
    nodeids.update(rule[k] for rule in base["nine"].values() for k in ("fromNode","toNode"))
    require(nodeids==set(map(int,cert["nodes"])),"certificate does not cover every source station node")

_BASE=None
def configure_route_guards(graph):
    """Atomically configure the real router from immutable source evidence."""
    # Imported here to avoid a circular dependency in rail_missing_geometry.
    import rail_passenger_anchors as p
    import rail_intercity_field as c
    import rail_history_prior_guard as h
    import rail_specific_passenger_legs as n
    import rail_missing_geometry as g
    global _BASE
    holders={"passenger":p.RULES,"city":c.FIELDS,"history":h.RULES,"passengerCorridors":p.VERIFIED_PASSENGER_CORRIDORS,"cityRoutes":c.ROUTES,"crossovers":g.ROUTE_CROSSOVER_WAYS,"crossoverRoutes":g.ROUTE_CROSSOVER_CORRIDORS,"nine":n.RULES}
    if _BASE is None:_BASE=copy.deepcopy(holders)
    cert=json.loads(CERTIFICATE_PATH.read_bytes())
    verify_reference_scope(cert,_BASE)
    manifest_sha=hashlib.sha256((graph.root/"manifest.json").read_bytes()).hexdigest()
    if graph.version==cert["networkVersion"] and manifest_sha==cert["manifestSha"]:
        # The exact immutable release is already independently verified.
        rebound=copy.deepcopy(_BASE)
    else:
        mapped,paths=resolve_certificate(graph,cert)
        rebound=rebind_tables(graph,cert,mapped,paths,_BASE)
    # No partial publish of changes: all route/field selectors share these
    # same dictionaries, updated only after complete successful resolution.
    for k,table in holders.items():table.clear();table.update(rebound[k])
    for module in (p,c,h,n):
        module.VERSION=graph.version;module.MANIFEST_SHA256=manifest_sha
    n.MANIFEST=manifest_sha
    g.ROUTE_CROSSOVER_VERSION=graph.version;g.ROUTE_CROSSOVER_MANIFEST_SHA256=manifest_sha
    return {"graphVersion":graph.version,"manifestSha":manifest_sha,"edgeCount":len(cert["edges"]),"pathCount":len(cert["orderedPaths"]),"exactReference":graph.version==cert["networkVersion"] and manifest_sha==cert["manifestSha"]}
