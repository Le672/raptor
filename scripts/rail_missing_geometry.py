"""Infer only plausible, unambiguous missing paths on the published railway graph.

No straight lines, old timetables, or claims of live train telemetry. Every
exported coordinate belongs to an integrity-checked OSM edge; station
coordinates are only used to validate already indexed station anchors.
"""
import json
import heapq
import hashlib
import math
import subprocess
import tempfile
from collections import Counter, defaultdict
from pathlib import Path
from datetime import date, timedelta

from rail_national_corridor import BuildGraph, bounded_distances, samples
from rail_service_grades import physical_distance, service_grade, read_asset
from rail_passenger_anchors import passenger_station_index, restrict_routing_matches, VERIFIED_PASSENGER_CORRIDORS, select_verified_passenger_route
from rail_history_prior_guard import verified_graph_scope, reject_verified_bad_prior
from rail_intercity_field import verified_intercity_fields, intercity_matches, eligible_intercity_group, select_intercity_route
from rail_specific_passenger_legs import verified_specific_passenger_legs, select_specific_passenger_leg
from rail_guangdong_station_fields import verified_guangdong_station_fields
from rail_zhongkai_passenger_platforms import verified_zhongkai_platform_scope, prepare_zhongkai_overlay
from rail_station_evidence_rebind import station_table
from rail_hua_north import verified_hua_north_scope,hua_overlay,eligible_hua_member,validate_hua_member
from rail_xwq_hua import verified_xwq_hua_scope,prepare_xwq_scope,eligible_xwq_member,validate_xwq_member

# In the integrity-checked 2026-12-21 OSM snapshot, these two standard-
# gauge electrified crossover ways were verified directly against public OSM
# way tags (service=crossover). Both connect actual passenger mainline tracks:
# https://www.openstreetmap.org/way/1595537903
# https://www.openstreetmap.org/way/1595537905
# The Fujian DRC railway overview independently establishes that the
# Yongpu passenger corridor connects the existing Fuxia line at Putian:
# https://fgw.fujian.gov.cn/ztzl/tljsbgs/tlfg/201802/t20180202_808028.htm
# Keep the original service bits in the published graph for the display layer.
ROUTE_CROSSOVER_VERSION="202612232121-v1"
ROUTE_CROSSOVER_MANIFEST_SHA256="19e85ee3eb2221fab729758f893828e889414a538ee29851be77134a1eb40ce1"
ROUTE_CROSSOVER_WAYS={504868: 1595537903, 504870: 1595537905}


def verified_current_route_crossovers(graph, geometry):
    """Resolve only the two original public OSM ways in the pinned graph."""
    if graph.version != ROUTE_CROSSOVER_VERSION:
        return {}
    if hashlib.sha256((graph.root/"manifest.json").read_bytes()).hexdigest()!=ROUTE_CROSSOVER_MANIFEST_SHA256:
        return {}
    found={}
    for desc in graph.manifest["geometry"]:
        requested=[i for i in ROUTE_CROSSOVER_WAYS if desc["first"]<=i<desc["first"]+desc["count"]]
        if not requested:
            continue
        part=read_asset(graph.root,desc)
        if part["version"]!=graph.version or part["first"]!=desc["first"]:
            return {}
        for i in requested:
            off=i-part["first"]
            if part["osmWays"][off]!=ROUTE_CROSSOVER_WAYS[i] or geometry[i]!=part["lines"][off]:
                return {}
            found[i]=part["osmWays"][off]
    return found if found==ROUTE_CROSSOVER_WAYS else {}


def apply_verified_route_crossovers(nodes, edges, geometry, ways, approved):
    """Create a route-only edge view. Refuse the entire set on a mismatch.

    Do not allow generic service yards, spurs, preserved, or industrial
    railway edges, and do not alter geometry or station anchoring.
    """
    if not approved or any(ways.get(i) != way for i, way in approved.items()):
        return edges
    main_nodes={n for edge in edges if edge[4]&1 and not edge[4]&30 for n in edge[:2]}
    for i in approved:
        if type(i) is not int or not 0<=i<len(edges) or i>=len(geometry):
            return edges
        a,b,length,tag,flags=edges[i]
        line=geometry[i]
        if flags!=2 or a==b or not(0<length<=300) or a not in main_nodes or b not in main_nodes:
            return edges
        if len(line)<2 or tuple(line[0])!=tuple(nodes[a]) or tuple(line[-1])!=tuple(nodes[b]):
            return edges
        if any(len(pt)!=2 or not all(math.isfinite(v) for v in pt) for pt in line):
            return edges
        measured=sum(physical_distance(p,q) for p,q in zip(line,line[1:]))
        if not math.isfinite(measured) or not .95*length<=measured<=1.05*length:
            return edges
    routed=list(edges)
    for i in approved:
        e=edges[i]
        routed[i]=tuple(e[:4])+(e[4]&~2,)
    return routed


# The pinned current graph's three observed long freight reversals. The full
# ordered original and replacement path fingerprints are independently audited
# against both current passenger mainline tracks, not just a shared relation.
# An unfamiliar route or station pair must follow ordinary conservative routing.
ROUTE_CROSSOVER_CORRIDORS={
    (("XWS","仙游"),("YTS","永泰"),1):("0a73ff1488bcc63492d005e685a1f11103b1d7c58dd4b5e691cec7fb40727322","27b6648de0b2d8460c502abffbdd1bc3a9e6c51c9cce3dbde6244fd16a58d0f8"),
    (("YTS","永泰"),("HNS","惠安"),1):("a6d2aaac66157bb3d85026cda0dbcad85c1de309c22a7c9dd8f3d858aa6daeca","59e8c4853be0b4dcf199ae80a5c11c45846bf5bb168a36cd14ccc708e6bb2962"),
    (("YTS","永泰"),("XWS","仙游"),1):("ff2cfb118b7d756479dc009d62104ad82cbe66bcb0cfd9730b83b5b1c14d284c","2eb07f6336595dd5a908814074014a4de3abff46e86f6eb2811febb1977068c5"),
}


def route_fingerprint(path):
    return hashlib.sha256(",".join(map(str,path)).encode("ascii")).hexdigest()


def select_verified_crossover(route_key,baseline,replacement,original_edges,overlay_edges,nodes,geometry,starts,ends):
    """Use only the three audited long freight loops; keep all other results."""
    expected=ROUTE_CROSSOVER_CORRIDORS.get(route_key)
    ids,alternatives=baseline; new_ids,new_alternatives=replacement
    if not expected or (route_fingerprint(ids),route_fingerprint(new_ids))!=expected:
        return baseline,original_edges
    if not set(new_ids)&ROUTE_CROSSOVER_WAYS.keys() or not set(new_ids)<=set(new_alternatives):
        return baseline,original_edges
    if sum(original_edges[i][2] for i in ids)-sum(overlay_edges[i][2] for i in new_ids)<12000:
        return baseline,original_edges
    before=route_points(ids,original_edges,nodes,geometry,starts,ends)
    after=route_points(new_ids,overlay_edges,nodes,geometry,starts,ends)
    if not before or not after or (not distinct_alternate(before,alternatives,ids,geometry) and distinct_alternate(after,new_alternatives,new_ids,geometry)):
        return baseline,original_edges
    return replacement,overlay_edges


def route_jobs(nodes, edges, jobs):
    source=Path(__file__).with_name("rail_missing_router.cpp")
    with tempfile.TemporaryDirectory(prefix="rail-missing-router-") as temporary:
        root=Path(temporary); exe=root/"router"
        subprocess.run(["g++","-O3","-std=c++17",str(source),"-o",str(exe)],check=True)
        inp=root/"request.txt"; out=root/"response.txt"
        with inp.open("w",encoding="utf-8") as stream:
            print(len(nodes),len(edges),len(jobs),file=stream)
            for n in nodes: print(*n,file=stream)
            for e in edges: print(*e,file=stream)
            for a,b,limit,profile in jobs: print(profile,limit,len(a),len(b),*a,*b,file=stream)
        with inp.open("r") as src,out.open("w") as dst:
            subprocess.run([str(exe)],stdin=src,stdout=dst,check=True)
        with out.open() as src:
            for line in src:
                a,b=line.split("|")
                yield [int(v) for v in a.split()],[int(v) for v in b.split()]

def route_points(path, edges, nodes, geometry, starts, ends):
    if not path or len(set(path))!=len(path): return None
    current=None; result=[]
    for idx in path:
        a,b,_,_,flags=edges[idx]
        if flags&30: return None
        if current is None:
            # If both nodes are plausible origins, disambiguate by connected order.
            if len(path)>1:
                following=edges[path[1]][:2]
                choices=[v for v in (a,b) if v in starts and (b if v==a else a) in following]
            else: choices=[v for v in (a,b) if v in starts and (b if v==a else a) in ends]
            if len(choices)!=1:return None
            current=choices[0]
        line=geometry(idx)
        if len(line)<2 or tuple(line[0])!=tuple(nodes[a]) or tuple(line[-1])!=tuple(nodes[b]):return None
        if current==b: line=line[::-1];current=a
        elif current==a: current=b
        else:return None
        if result and tuple(result[-1])!=tuple(line[0]):return None
        result.extend(line[1:] if result else line)
    return result if current in ends else None

def distinct_alternate(points, possible, original, geometry):
    lon,lat=points[0];sx=111195*math.cos(math.radians(lat))
    def project(p):return ((p[0]-lon)*sx,(p[1]-lat)*111195)
    line=[project(p) for p in points]
    # Neighbouring parallel tracks represent the same corridor. If a plausible
    # near-optimal path departs from it away from terminal yards, leave unknown.
    distance=bounded_distances(line,550)
    far_meters=0
    for idx in set(possible)-set(original):
        other=[project(p) for p in geometry(idx)]
        for a,b in zip(other,other[1:]):
            n=max(1,math.ceil(math.dist(a,b)/180))
            for i in range(n):
                p=(a[0]+(b[0]-a[0])*(i+.5)/n,a[1]+(b[1]-a[1])*(i+.5)/n)
                if min(math.dist(p,line[0]),math.dist(p,line[-1]))>min(1000,math.dist(line[0],line[-1])*.15) and distance(p)>550:
                    far_meters+=math.dist(a,b)/n
        if far_meters>=600:
            return True
    return False

def path_coverage(snapshot):
    counts=[0]*len(snapshot["days"])
    for tr in snapshot["trains"]:
        for i in range(len(counts)):
            if tr[1]&(1<<i):
                counts[i]+=sum(0<=p<len(snapshot["paths"]) for p in tr[3])
    return counts

def backfill_missing_geometry(trains, stations, paths, network, days, max_bytes=None, route_function=route_jobs, native_prior=None, station_corrections=None):
    report=Counter(); groups=defaultdict(list); meta={}
    if not any(len(t[3])<len(t[2])-1 or -1 in t[3] for t in trains):return meta,report
    graph=BuildGraph(network)
    # Re-certify stable OSM way/geometry/topology before any route guard
    # resolves graph indices. Pinned historical unit-test fixture graphs use
    # their original conservative behavior; production is strictly validated.
    if len(graph.version)==15 and graph.version.startswith("20") and graph.version.endswith("-v1"):
        from rail_guard_rebind import configure_route_guards
        stable_scope=configure_route_guards(graph)
        report["stableRouteGuardEdges"]=stable_scope["edgeCount"]
        report["stableRouteGuardPaths"]=stable_scope["pathCount"]
    history_guard_scope=verified_graph_scope(graph)
    specific_scope=verified_specific_passenger_legs(graph)
    changes=correct_station_coordinates(stations,graph.stations)
    if station_corrections is not None:station_corrections.update(changes)
    history={}
    if native_prior and native_prior.get("schema")==1 and native_prior.get("feedDate"):
        # Historical source is independent evidence only if native, recent,
        # and fully matches the exact current service identity and all times.
        age=(date.fromisoformat(days[0][0])+timedelta(days=4)-date.fromisoformat(native_prior["feedDate"])).days
        if 0<=age<=10:
            for old in native_prior.get("trains",[]):
                key=prior_key(old,native_prior["stations"])
                if key is not None:
                    history.setdefault(key,[]).append(old)
    priors={};anchor_hints=defaultdict(dict)
    if history:
        for tr in trains:
            key=prior_key(tr,stations)
            old=history.get(key,[])
            if len(old)!=1:continue
            hints={}
            for i,pid in enumerate(old[0][3]):
                if 0<=pid<len(native_prior["paths"]) and str(pid) not in native_prior.get("pathProvenance",{}):
                    value=native_prior["paths"][pid]
                    if isinstance(value,list) and len(value)>=2 and i+1<len(tr[2]):
                        hints[i]=pid
                        for index,point in ((tr[2][i][0],value[0]),(tr[2][i+1][0],value[-1])):
                            anchor_hints[index][pid]=(point[0]/10000,point[1]/10000)
            if hints:priors[id(tr)]=hints
    passenger_index,removed_freight_anchors=passenger_station_index(graph)
    city_fields=verified_intercity_fields(graph)
    report["verifiedFreightAnchorExclusions"]=removed_freight_anchors
    all_lines=[]
    for ordinal in range(len(graph.manifest["geometry"])): all_lines.extend(graph.geometry(ordinal))
    if len(all_lines)!=len(graph.edges):raise ValueError("incomplete rail geometry")
    crossover_ways=verified_current_route_crossovers(graph,all_lines)
    hua_scope=verified_hua_north_scope(graph)
    xwq_scope=verified_xwq_hua_scope(graph,stations,all_lines,verified_interior_projection)
    zhongkai_scope=verified_zhongkai_platform_scope(graph,stations,all_lines,verified_interior_projection)
    projection_receipts={}
    field_index,field_projections,field_coordinates=verified_guangdong_station_fields(graph,stations,all_lines,verified_interior_projection)
    routing_index=graph.stations if not field_index else {**graph.stations,**field_index}
    if field_coordinates:
        for station in stations:
            if station[0] in field_coordinates:station[2:]=field_coordinates[station[0]]["corrected"]
        if station_corrections is not None:station_corrections.update(field_coordinates)
    if field_index:report["verifiedGuangdongStationFields"]=len(field_index)
    duck_projections=verified_duck_line_projections(graph,stations,all_lines)
    multi_projections=verified_multi_station_projections(graph,stations,all_lines)
    exact_projections={**duck_projections,**multi_projections,**field_projections}
    split_origins={}
    graph.nodes,graph.edges,all_lines,virtual_anchors=split_verified_station_vertices(
        stations,routing_index,graph.nodes,graph.edges,all_lines,projection_edges_for_graph(graph),projection_receipts,exact_projections,split_origins)
    graph.nodes,graph.edges,all_lines,zhongkai_overlay,zhongkai_anchors=prepare_zhongkai_overlay(
        graph.nodes,graph.edges,all_lines,zhongkai_scope,split_verified_station_vertices)
    graph.nodes,graph.edges,all_lines,xwq_anchor=prepare_xwq_scope(graph.nodes,graph.edges,all_lines,xwq_scope,split_verified_station_vertices,split_origins)
    geometry=all_lines.__getitem__
    matches,low_anchors=station_anchors(stations,routing_index,graph.nodes,graph.edges,{i:list(v.values()) for i,v in anchor_hints.items()},geometry,virtual_anchors,exact_projections)
    zhongkai_station=None
    if zhongkai_overlay is not None:
        zhongkai_station=zhongkai_scope["stationIndex"]
        station=stations[zhongkai_station]
        matches[zhongkai_station]=({"name":station[1],"coordinate":station[2:]},zhongkai_anchors)
        low_anchors.add(zhongkai_station);report["verifiedZhongkaiPlatformAnchors"]=len(zhongkai_anchors)
    if duck_projections:report["verifiedDuckLineAnchors"]=sum(i in virtual_anchors for i in duck_projections)
    if multi_projections:report["verifiedMultiStationAnchors"]=sum(i in virtual_anchors for i in multi_projections)
    passenger_matches,passenger_changed=restrict_routing_matches(stations,matches,passenger_index)
    city_matches,city_changed=intercity_matches(stations,matches,city_fields)
    overlay_edges=apply_verified_route_crossovers(graph.nodes,graph.edges,all_lines,crossover_ways,ROUTE_CROSSOVER_WAYS)
    original_edges=graph.edges
    report["verifiedRouteCrossovers"]=sum(a[4]!=b[4] for a,b in zip(original_edges,overlay_edges))
    report["verifiedVertexAnchors"]=len(virtual_anchors)-len(projection_receipts)
    report["verifiedProjectedAnchors"]=len(projection_receipts)
    report["inferredAnchors"]=len(low_anchors)
    for tr in trains:
        code,mask,stops,legs,*_=tr
        dates=[day[0] for i,day in enumerate(days) if mask&(1<<i)]
        if not dates: continue
        # If the date cutover changes the interpretation, use the most
        # restrictive nominal speed/profile instead of asserting the new grade.
        limits={service_grade(code,d) for d in dates}
        if len(limits)!=1:continue
        speed,profile=limits.pop()
        if not speed and not code.startswith("Y"):continue
        for i,(a,b) in enumerate(zip(stops,stops[1:])):
            if i<len(legs) and 0<=legs[i]<len(paths):continue
            p,q=a[0],b[0]
            if not (0<=p<len(matches) and 0<=q<len(matches) and p!=q and matches[p] and matches[q]):
                report["unanchored"]+=1;continue
            secs=b[1]-a[2]
            if secs<=0:report["implausible_runtime"]+=1;continue
            origin,dest=matches[p][0],matches[q][0]
            direct=physical_distance(origin["coordinate"],dest["coordinate"])
            if speed:
                limit=min(max(3000,direct*2.5+2500),secs/3600*speed*1100)
            else:
                # Tourism services lack a published uniform speed band. Only
                # the same full historical trip may furnish a length envelope.
                hint=priors.get(id(tr),{}).get(i)
                if hint is None:
                    report["unknownGrade"]+=1;continue
                prior=native_prior["paths"][hint]
                limit=sum(physical_distance((x/10000,y/10000),(u/10000,v/10000)) for (x,y),(u,v) in zip(prior,prior[1:]))*1.18+500
            if direct>limit:report["implausible_runtime"]+=1;continue
            groups[(p,q,profile)].append((tr,i,limit))
    ordered=sorted(groups.items(),key=lambda v:(-len(v[1]),v[0]))
    jobs=[(matches[p][1],matches[q][1],max(v[2] for v in members),profile) for (p,q,profile),members in ordered]
    route_keys=[(tuple(stations[p][:2]),tuple(stations[q][:2]),profile) for (p,q,profile),members in ordered]
    candidates={}
    if overlay_edges is not original_edges:
        positions=[i for i,key in enumerate(route_keys) if key in ROUTE_CROSSOVER_CORRIDORS]
        if positions:
            results=list(route_function(graph.nodes,overlay_edges,[jobs[i] for i in positions]))
            if len(results)!=len(positions):raise ValueError("incomplete verified crossover response")
            candidates=dict(zip(positions,results))
    passenger_candidates={}
    positions=[i for i,((p,q,profile),members) in enumerate(ordered) if (p in passenger_changed or q in passenger_changed) and route_keys[i] in VERIFIED_PASSENGER_CORRIDORS]
    if positions:
        targeted=[(passenger_matches[p][1],passenger_matches[q][1],max(v[2] for v in members),profile) for (p,q,profile),members in (ordered[i] for i in positions)]
        options=list(route_function(graph.nodes,original_edges,targeted))
        if len(options)!=len(positions):raise ValueError("incomplete verified passenger anchor response")
        passenger_candidates=dict(zip(positions,options))
    city_candidates={}
    positions=[i for i,((p,q,profile),members) in enumerate(ordered) if p in city_changed and q in city_changed and eligible_intercity_group(route_keys[i],[(tr[0],tr[4]) for tr,j,limit in members])]
    if positions:
        targeted=[(city_matches[p][1],city_matches[q][1],max(v[2] for v in members),profile) for (p,q,profile),members in (ordered[i] for i in positions)]
        options=list(route_function(graph.nodes,original_edges,targeted))
        if len(options)!=len(positions):raise ValueError("incomplete verified intercity field response")
        city_candidates=dict(zip(positions,options))
    zhongkai_candidates={}
    if zhongkai_station is not None:
        # Absolutely no ordinary/through train job can traverse these platform siding edges.
        positions=[i for i,((p,q,profile),members) in enumerate(ordered) if zhongkai_station in (p,q)]
        if positions:
            options=list(route_function(graph.nodes,zhongkai_overlay,[jobs[i] for i in positions]))
            if len(options)!=len(positions):raise ValueError("incomplete verified Zhongkai passenger platform response")
            zhongkai_candidates=dict(zip(positions,options))
    hua_candidates={};hua_edges=None
    if hua_scope:
        positions=[i for i,(key,(_,members)) in enumerate(zip(route_keys,ordered))
                   if any(eligible_hua_member(hua_scope,tr,j,stations,key) for tr,j,limit in members)]
        if positions:
            hua_edges=hua_overlay(original_edges,hua_scope,split_origins)
            options=list(route_function(graph.nodes,hua_edges,[jobs[i] for i in positions]))
            if len(options)!=len(positions):raise ValueError("incomplete Jinggang passenger corridor response")
            hua_candidates=dict(zip(positions,options))
    xwq_candidates={};xwq_edges=None;xwq_matches=None
    if xwq_scope and xwq_anchor is not None:
        xwq_station=xwq_scope["stationIndex"]
        positions=[i for i,(key,(_,members)) in enumerate(zip(route_keys,ordered))
                   if any(eligible_xwq_member(xwq_scope,tr,j,stations,key) for tr,j,limit in members)]
        if positions:
            xwq_matches=list(matches)
            xwq_matches[xwq_station]=({"name":stations[xwq_station][1],"coordinate":stations[xwq_station][2:]},[xwq_anchor])
            xwq_edges=hua_overlay(original_edges,xwq_scope,split_origins)
            target_jobs=[(xwq_matches[p][1],xwq_matches[q][1],max(v[2] for v in members),profile)
                         for (p,q,profile),members in (ordered[i] for i in positions)]
            options=list(route_function(graph.nodes,xwq_edges,target_jobs))
            if len(options)!=len(positions):raise ValueError("incomplete Xintang Guangshan passenger corridor response")
            xwq_candidates=dict(zip(positions,options))
    used=0; total=0
    for ((p,q,profile),members),baseline in zip(ordered,route_function(graph.nodes,original_edges,jobs)):
        selected,edge_view=baseline,original_edges
        if total in zhongkai_candidates:
            selected,edge_view=zhongkai_candidates[total],zhongkai_overlay
            report["verifiedZhongkaiPlatformJobs"]+=1
        elif total in candidates:
            selected,edge_view=select_verified_crossover(route_keys[total],baseline,candidates[total],original_edges,overlay_edges,graph.nodes,geometry,set(matches[p][1]),set(matches[q][1]))
            if edge_view is overlay_edges:report["verifiedCrossoverJobs"]+=1
        used_passenger=False
        if total in passenger_candidates and edge_view is original_edges:
            selected,used_passenger=select_verified_passenger_route(route_keys[total],baseline,passenger_candidates[total],original_edges,graph.nodes,geometry,matches[p][1],matches[q][1],passenger_matches[p][1],passenger_matches[q][1],route_points,distinct_alternate)
        used_city=False
        if total in city_candidates and edge_view is original_edges and not used_passenger:
            selected,used_city=select_intercity_route(route_keys[total],baseline,city_candidates[total],original_edges,graph.nodes,geometry,matches[p][1],matches[q][1],city_matches[p][1],city_matches[q][1],route_points,distinct_alternate)
        active_matches=city_matches if used_city else passenger_matches if used_passenger else matches
        if used_city:report["verifiedIntercityFieldJobs"]+=1
        if used_passenger:report["verifiedPassengerAnchorJobs"]+=1
        ids,alternatives=selected
        hua_used=False
        if not ids and total in hua_candidates:
            candidate,possible=hua_candidates[total]
            pts=route_points(candidate,hua_edges,graph.nodes,geometry,set(active_matches[p][1]),set(active_matches[q][1])) if candidate else None
            ambiguous_hua=not pts or not set(candidate)<=set(possible) or distinct_alternate(pts,possible,candidate,geometry)
            accepted=[member for member in members if validate_hua_member(hua_scope,member[0],member[1],stations,route_keys[total],member[2],candidate,pts,hua_edges,ambiguous_hua) and follows_stop_order(member[0],member[1],candidate,hua_edges,active_matches)]
            if accepted:
                report["disconnected_or_bounded"]+=len(members)-len(accepted)
                members=accepted;ids,alternatives=candidate,possible;edge_view=hua_edges;hua_used=True
        xwq_used=False
        if not ids and total in xwq_candidates:
            candidate,possible=xwq_candidates[total]
            pts=route_points(candidate,xwq_edges,graph.nodes,geometry,set(xwq_matches[p][1]),set(xwq_matches[q][1])) if candidate else None
            ambiguous_xwq=not pts or not set(candidate)<=set(possible) or distinct_alternate(pts,possible,candidate,geometry)
            accepted=[member for member in members if validate_xwq_member(xwq_scope,member[0],member[1],stations,route_keys[total],member[2],candidate,pts,xwq_edges,ambiguous_xwq) and follows_stop_order(member[0],member[1],candidate,xwq_edges,xwq_matches)]
            if accepted:
                report["disconnected_or_bounded"]+=len(members)-len(accepted)
                members=accepted;ids,alternatives=candidate,possible;edge_view=xwq_edges;active_matches=xwq_matches;xwq_used=True
        total+=1
        if not ids:report["disconnected_or_bounded"]+=len(members);continue
        points=route_points(ids,edge_view,graph.nodes,geometry,set(active_matches[p][1]),set(active_matches[q][1]))
        if not points or not set(ids)<=set(alternatives):
            report["invalid_geometry"]+=len(members);continue
        ambiguous=distinct_alternate(points,alternatives,ids,geometry)
        choices=[]
        anchor_low=p in low_anchors or q in low_anchors
        if not ambiguous:
            choices.append((ids,points,members,False,anchor_low))
        else:
            # History is only an independent corridor constraint; even the
            # supported alternative is re-routed on current exact graph edges.
            old_groups=defaultdict(list); uncertain=[]
            for tr,i,limit in members:
                old_id=priors.get(id(tr),{}).get(i)
                if old_id is None:uncertain.append((tr,i,limit))
                else:old_groups[old_id].append((tr,i,limit))
            chosen={}
            for old_id,eligible in old_groups.items():
                prior=native_prior["paths"][old_id]
                if matches_native_prior(points,prior):
                    path,coords=ids,points
                else:
                    path,coords=route_with_prior(alternatives,edge_view,graph.nodes,geometry,
                      set(active_matches[p][1]),set(active_matches[q][1]),prior,max(v[2] for v in eligible))
                if not path:
                    uncertain.extend(eligible);continue
                kept=[]
                for tr,i,limit in eligible:
                    if reject_verified_bad_prior(history_guard_scope,native_prior["feedDate"],(tuple(stations[p][:2]),tuple(stations[q][:2]),profile),prior,path,ids,(tr[0],tr[4])):
                        # The historic evidence is demonstrably wrong here. Use
                        # the current continuous railway corridor but retain the
                        # original ambiguity disclosure, never certify it by prior.
                        uncertain.append((tr,i,limit));report["rejectedVerifiedHistoricFreightPrior"]+=1
                    else:kept.append((tr,i,limit))
                if not kept:continue
                eligible=kept
                key=tuple(path)
                if key not in chosen:chosen[key]=[coords,[]]
                chosen[key][1].extend(eligible)
            for key,(coords,eligible) in chosen.items():choices.append((list(key),coords,eligible,True,anchor_low))
            # The best real graph corridor is useful as an explicitly low-
            # confidence timetable estimate where no evidence resolves alternatives.
            if uncertain:choices.append((ids,points,uncertain,False,True))
        # Narrow correction only to eight exact proven passenger members. The
        # normal path and its independent provenance for other members survive.
        if specific_scope and edge_view is original_edges:
            expanded=[]
            for path,coords,leg_members,historical,low in choices:
                unaffected=[]
                for member in leg_members:
                    tr,i,limit=member
                    if (tr[0],tr[4]) not in specific_scope:
                        unaffected.append(member);continue
                    prior_id=priors.get(id(tr),{}).get(i)
                    prior_points=native_prior["paths"][prior_id] if prior_id is not None else None
                    corrected=select_specific_passenger_leg(rules=specific_scope,key=route_keys[total-1],tr=tr,index=i,limit=limit,path=path,coords=coords,historical=historical,low=low,prior_points=prior_points,prior_date=native_prior.get("feedDate") if prior_id is not None else None,stations=stations,matches=active_matches,edges=edge_view,nodes=graph.nodes,geometry=geometry,route_points=route_points,follows_stop_order=follows_stop_order)
                    if corrected is None:
                        unaffected.append(member);continue
                    # Never transfer a wrong historical corridor claim. Each
                    # exact replacement has its own verified confidence policy.
                    newpath,newpoints=corrected
                    expanded.append((newpath,newpoints,[member],False,specific_scope[(tr[0],tr[4])]["newLow"]))
                    report["verifiedSpecificPassengerLegs"]+=1
                if unaffected:expanded.append((path,coords,unaffected,historical,low))
            choices=expanded
        for path,coords,members,history_supported,confidence_low in choices:
            length=sum(edge_view[i][2] for i in path)
            timed=[(tr,i) for tr,i,limit in members if length<=limit]
            report["implausible_runtime"]+=len(members)-len(timed)
            viable=[(tr,i) for tr,i in timed if follows_stop_order(tr,i,path,edge_view,active_matches)]
            report["wrongStopOrder"]+=len(timed)-len(viable)
            if not viable:continue
            packed=[[round(x*10000,3),round(y*10000,3)] for x,y in coords]
            # Production retains every validated route; optional test budget is explicit.
            cost=len(json.dumps(packed,separators=(",",":")))+160
            if max_bytes is not None and used+cost>max_bytes:report["budget"]+=len(viable);continue
            pid=len(paths);paths.append(packed);used+=cost
            meta[str(pid)]={"source":"osm-inferred","networkVersion":graph.version,"corridor":"铁路网连通径路（时刻表推定，非官方）"}
            if history_supported:
                meta[str(pid)]["historicalCorridorDate"]=native_prior["feedDate"]
                report["priorSupported"]+=len(viable)
            if p in projection_receipts or q in projection_receipts:
                meta[str(pid)]["anchorEvidence"]="verified-station-original-edge-projection"
            if confidence_low:
                meta[str(pid)]["confidence"]="low"
                meta[str(pid)]["corridor"]="铁路网推算（低置信，非实时定位）"
                report["lowConfidence"]+=len(viable)
            for tr,i in viable:
                legs=tr[3]
                if len(legs)<len(tr[2])-1:legs.extend([-1]*(len(tr[2])-1-len(legs)))
                legs[i]=pid
            report["routed"]+=len(viable)
            if hua_used:report["verifiedHuaNorthLegs"]+=len(viable)
            if xwq_used:report["verifiedXwqHuaLegs"]+=len(viable)
    if total!=len(jobs):raise ValueError("incomplete railway routing response")
    from rail_ydu_zjh_exact_detour import fill_verified_ydu_zjh,fill_verified_ydu_north
    used=fill_verified_ydu_zjh(trains,stations,paths,network,days,meta,report,max_bytes,used)
    fill_verified_ydu_north(trains,stations,paths,network,days,meta,report,max_bytes,used)
    return meta,report


def coverage_ratio(snapshot, day_idx):
    paths=snapshot["paths"]
    def usable(pid):
        if not isinstance(pid,int) or not 0<=pid<len(paths):return False
        row=paths[pid]
        if isinstance(row,str) and row.startswith(("P:","R:")):
            token=row[2:]
            if not token.isdecimal() or not 0<=int(token)<pid:return False
            row=paths[int(token)]
        return (isinstance(row,list) and len(row)>=2 or isinstance(row,str) and (row.startswith("E7:") and len(row)>5 or row.startswith("S:") and len(row)>2 and bool(snapshot.get("pathSegments"))))
    active=[tr for tr in snapshot["trains"] if tr[1]&(1<<day_idx)]
    total=sum(len(tr[2])-1 for tr in active)
    valid=sum(sum(usable(pid) for pid in tr[3][:len(tr[2])-1]) for tr in active)
    return valid,total

def ensure_geometry_coverage(snapshot, today, minimum=0.45, previous=None, native_prior=None):
    """Require absolute coverage and prohibit severe healthy-baseline regression."""
    idx=next((i for i,d in enumerate(snapshot["days"]) if d[0]==today),None)
    if idx is None:raise ValueError("National railway geometry coverage date is absent")
    valid,total=coverage_ratio(snapshot,idx)
    healthy=[]
    for source in (previous,native_prior):
        if not source or not source.get("days") or not source.get("trains"):continue
        matching=next((i for i,d in enumerate(source["days"]) if d[0]==today),None)
        candidates=[matching] if matching is not None else list(range(len(source["days"])-3 if len(source["days"])>3 else 0,len(source["days"])))
        ratios=[]
        for j in candidates:
            before,all_=coverage_ratio(source,j)
            if all_ and before/all_>=minimum:ratios.append(before/all_)
        if ratios:
            ordered=sorted(ratios);healthy.append(ordered[len(ordered)//2])
    baseline=max(healthy,default=0.)
    threshold=max(minimum, baseline*.8)
    if total<=0 or valid/total<threshold:
        raise ValueError(f"National railway geometry coverage too low: {valid}/{total} legs; minimum {threshold:.2%}")
    low_ids={int(pid) for pid,row in snapshot.get("pathProvenance",{}).items()
             if pid.isdecimal() and row.get("confidence")=="low"}
    low=sum(sum(pid in low_ids for pid in tr[3][:len(tr[2])-1])
            for tr in snapshot["trains"] if tr[1]&(1<<idx))
    return {"valid":valid,"total":total,"ratio":round(valid/total,5),
            "lowConfidenceLegs":low,"otherLocatedLegs":valid-low,
            "minimumRatio":round(threshold,5),"healthyBaselineRatio":round(baseline,5)}

def encode_path(points):
    """Lossless E7 signed delta encoding of existing packed coordinates."""
    if len(points)<2 or len(points)>200000 or len(set(map(tuple,points)))<2:
        raise ValueError("path is empty, degenerate, or exceeds decoder point limit")
    if any(not (650000<=x<=1450000 and 100000<=y<=580000) for x,y in points):
        raise ValueError("path coordinates out of supported bounds")
    result=["E7:"]
    previous=[0,0]
    for point in points:
        for i,value in enumerate(point):
            integer=round(value*1000)
            if abs(integer/1000-value)>1e-7:
                raise ValueError("path exceeds seven decimal place coordinate precision")
            delta=integer-previous[i];previous[i]=integer
            n=2*delta if delta>=0 else -2*delta-1
            while n>=32:
                result.append(chr(63+(n&31)+32));n>>=5
            result.append(chr(63+n))
    encoded="".join(result)
    if len(encoded)>1_000_000:raise ValueError("path exceeds decoder byte limit")
    return encoded

def prior_key(tr, stations):
    if len(tr)!=5 or any(not 0<=stop[0]<len(stations) for stop in tr[2]):return None
    if not tr[4]:return None
    return (tr[0],tr[4],tuple((stations[i][0],stations[i][1],a,b) for i,a,b in tr[2]))

def matches_native_prior(points, packed_prior):
    # A historical, independent native path must mutually support the complete
    # newly routed alignment. Station yards are tolerated but not synthesized.
    old=[[x/10000,y/10000] for x,y in packed_prior]
    if max(physical_distance(points[0],old[0]),physical_distance(points[-1],old[-1]))>1500:return False
    lon,lat=points[0];sx=111195*math.cos(math.radians(lat))
    def project(p):return ((p[0]-lon)*sx,(p[1]-lat)*111195)
    a=[project(p) for p in points];b=[project(p) for p in old]
    la=sum(math.dist(p,q) for p,q in zip(a,a[1:]));lb=sum(math.dist(p,q) for p,q in zip(b,b[1:]))
    if not .84*lb<=la<=1.18*lb:return False
    for first,second in ((a,b),(b,a)):
        close=bounded_distances(second,350)
        for p in samples(first):
            if min(math.dist(p,first[0]),math.dist(p,first[-1]))>min(1000,la*.15) and close(p)>350:return False
    return True

def encode_paths(paths):
    """A canonical earlier path may be referenced exactly, preserving direction."""
    seen={};result=[]
    for i,path in enumerate(paths):
        encoded=encode_path(path)
        if encoded in seen:result.append("P:"+str(seen[encoded]));continue
        reverse=encode_path(path[::-1])
        if reverse in seen:result.append("R:"+str(seen[reverse]));continue
        seen[encoded]=i;result.append(encoded)
    return result

def route_with_prior(possible,edges,nodes,geometry,starts,ends,packed_prior,limit):
    """Find a real alternate within the independent native corridor, or refuse."""
    old=[[x/10000,y/10000] for x,y in packed_prior]
    lon,lat=old[0];sx=111195*math.cos(math.radians(lat))
    def project(p):return ((p[0]-lon)*sx,(p[1]-lat)*111195)
    line=[project(p) for p in old];close=bounded_distances(line,350)
    endpoint=min(600,math.dist(line[0],line[-1])*.12)
    adj=defaultdict(list)
    for idx in possible:
        a,b,meters,_,flags=edges[idx]
        if flags&30 or meters>limit:continue
        coords=[project(p) for p in geometry(idx)]
        if not coords:continue
        if any(min(math.dist(p,line[0]),math.dist(p,line[-1]))>endpoint and close(p)>350 for p in samples(coords)):
            continue
        adj[a].append((b,idx,meters));adj[b].append((a,idx,meters))
    origins={x for x in starts if physical_distance(nodes[x],old[0])<=1500}
    goals={x for x in ends if physical_distance(nodes[x],old[-1])<=1500}
    queue=[(0.,x) for x in origins];heapq.heapify(queue)
    costs=dict.fromkeys(origins,0.);prev={}
    while queue:
        c,x=heapq.heappop(queue)
        if c!=costs[x]:continue
        if x in goals:
            path=[]
            while x in prev:
                parent,idx=prev[x];path.append(idx);x=parent
            path.reverse()
            points=route_points(path,edges,nodes,geometry,origins,goals)
            if points and matches_native_prior(points,packed_prior):return path,points
            return None,None
        for y,idx,meters in adj[x]:
            nc=c+meters
            if nc<=limit and nc<costs.get(y,math.inf):
                costs[y]=nc;prev[y]=x,idx;heapq.heappush(queue,(nc,y))
    return None,None

# Verified exact station identities. Independent public station-opening/
# location evidence plus mapped coordinates; never propagate to similar names.
STATION_EVIDENCE={
 "CEE":("成都龙泉驿",(104.19149,30.59746),"https://static.cdsb.com/micropub/Articles/202610/d03a5ce2aaac362f2528b0cfa30a99ec.html"),
 "NWH":("南通东",(120.95141,31.99886),"https://finance.sina.cn/2026-10-22/detail-iniwcafi5913312.d.html"),
 "QMB":("庆安南",(127.50161,46.85349),"https://hlj.people.com.cn/n2/2026/0828/c220005-41680310.html"),
 "HOI":("衡水南",(115.6342972,37.6974389),"https://zh.wikipedia.org/wiki/衡水南站"),
 "DOP":("定州东",(115.06906,38.50777),"https://mapcarta.com/N8401357513"),
 "GGN":("高坪",(110.08491,30.66667),"https://mapcarta.com/N10120263998"),
 "TIE":("天府机场",(104.4415694,30.3136),"https://www.sctyzx.gov.cn/scyw/202312/54301809.html"),
 # 2026-09-28 officially opened 西康高铁 stations:
 # https://esb.sxdaily.com.cn/pad/content/202609/27/content_2588466.html
 "NGY":("牛背梁",(109.0470083,33.8549222),"https://zh.wikipedia.org/wiki/牛背梁站"),
 "ZCY":("柞水西",(109.0953861,33.6605694),"https://zh.wikipedia.org/wiki/柞水西站"),
 "ZTY":("镇安西",(109.1075722,33.4412944),"https://zh.wikipedia.org/wiki/镇安西站"),
 # 2026-09-28 actual opened Xiong'an-Shangqiu HSR station sequence:
 # https://www.beijing.gov.cn/fuwu/bmfw/sy/jrts/202609/t20260929_4884722.html
 "QQI":("清河西",(115.6052806,37.0723972),"https://zh.wikipedia.org/w/index.php?oldid=95556079"),
 "VVK":("临清东",(115.7570583,36.8230056),"https://zh.wikipedia.org/w/index.php?oldid=95556313"),
 "ZQI":("枣强南",(115.6660111,37.3245306),"https://zh.wikipedia.org/w/index.php?oldid=96029922"),
 "SGB":("绥化南",(126.9985839,46.6114468),"https://mapcarta.com/zh/N12750145341"),
 "TGP":("塘沽",(117.634889,39.0264297),"https://mapcarta.com/N2349729514"),
 "KYB":("呼兰北",(126.5932139,46.0077111),"https://www.zgjtb.com/2026-09/28/content_539105.html"),
 # Independently identified public rail station entities. These locations are
 # used only to validate a nearby original polyline vertex; never invent a
 # connector or change a discrepant graph station position using a name alone.
 "YKE":("宜宾",(104.63066,28.73087),"https://mapcarta.com/N9878566698"),
 "YZF":("禹州",(113.5657917,34.1258778),"https://commons.wikimedia.org/wiki/File:20240820_Yuzhou_Railway_Station_01.jpg"),
 "NEE":("南溪",(104.95269,28.88202),"https://mapcarta.com/W1319038607"),
 "WRQ":("阳江",(111.98599,21.8131),"https://mapcarta.com/N5485730495"),
 "JXF":("郏县",(113.26441,33.94671),"https://mapcarta.com/N5575721523"),
 "LZA":("龙镇",(126.70941,48.68424),"https://mapcarta.com/W1033904862"),
 "LVO":("海东",(102.3893889,36.4671361),"https://zh.wikipedia.org/wiki/海东站"),
 "UDP":("滦河",(118.66645,39.85289),"https://mapcarta.com/W519375354"),
 "HRJ":("哈尔盖",(100.4161,37.18259),"https://mapcarta.com/N1602495967"),
 "JHQ":("锦和",(109.594203,27.718010),"https://mapcarta.com/N7245028947"),
 "MYX":("牧原",(121.1264,49.40657),"https://mapcarta.com/zh/N1595119272"),
 "MTX":("煤田",(121.31337,49.47761),"https://mapcarta.com/zh/W1117600129"),
 "TOO":("天峻",(99.192358,37.191758),"https://commons.wikimedia.org/wiki/Category:Tianjun_Railway_Station"),
 "GSW":("赶水",(106.70745,28.75013),"https://mapcarta.com/zh/N2327990930"),
 "MEW":("木竹河",(106.865044,28.638325),"https://zh.wikipedia.org/wiki/木竹河站"),
 "TIW":("太白",(106.849555,28.397175),"https://zh.wikipedia.org/wiki/太白站"),
 "MUW":("蒙渡",(106.839275,28.436143),"https://zh.wikipedia.org/wiki/蒙渡站"),
 "YCW":("永川",(105.89726,29.3441),"https://mapcarta.com/zh/N1586701917"),
 "LNW":("临江场",(105.94651611,29.23332694),"https://zh.wikipedia.org/wiki/临江场站"),
 "YQL":("永庆",(128.237111,42.705694),"https://zh.wikipedia.org/wiki/永庆站"),
 "WEI":("成都东",(104.13892,30.6313),"https://zh.wikipedia.org/wiki/成都东站"),
 # Confirmed national audit by railway opening announcement and station entity.
 "APY":("安康西",(108.9465361,32.732725),"https://zh.wikipedia.org/wiki/安康西站"),
 "AXB":("伊春西",(128.7349333,47.7205625),"https://hlj.gov.cn/hlj/c107856/202609/c00_31980095.shtml"),
 "KBU":("淮北西",(116.7314532,33.9431703),"https://www.nra.gov.cn/xwzx/xwxx/xwlb/202611/t20261127_352428.shtml"),
 "OZU":("宿州西",(116.9177643,33.5987355),"https://www.nra.gov.cn/xwzx/xwxx/xwlb/202611/t20261127_352428.shtml"),
 "OJU":("双堆集",(116.9531686,33.4383152),"https://www.nra.gov.cn/xwzx/xwxx/xwlb/202611/t20261127_352428.shtml"),
 "SJI":("肃宁河间",(115.9346822,38.4144607),"https://zh.wikipedia.org/wiki/肃宁河间站"),
 "XWB":("兴隆镇西",(126.9385998,46.4068043),"https://hlj.gov.cn/hlj/c107856/202609/c00_31980095.shtml"),
 "YQU":("颍泉北",(115.8742246,33.0760329),"https://mapcarta.com/N12178090169"),
 "SZI":("深州东",(115.671929,38.0048927),"https://www.beijing.gov.cn/fuwu/bmfw/sy/jrts/202609/t20260929_4884722.html"),
 "RYB":("日月峡",(128.3501917,47.2075796),"https://hlj.gov.cn/hlj/c107856/202609/c00_31980095.shtml"),
 "RQI":("任丘西",(116.0212588,38.7029368),"https://www.beijing.gov.cn/fuwu/bmfw/sy/jrts/202609/t20260929_4884722.html"),
 "MCU":("蒙城",(116.5935557,33.210541),"https://www.nra.gov.cn/xwzx/xwxx/xwlb/202611/t20261127_352428.shtml"),
 "TWK":("台前东",(115.9239382,36.0067065),"https://www.beijing.gov.cn/fuwu/bmfw/sy/jrts/202609/t20260929_4884722.html"),
 "AGK":("阳谷东",(115.8871176,36.1971101),"https://www.beijing.gov.cn/fuwu/bmfw/sy/jrts/202609/t20260929_4884722.html"),
 "GZU":("固镇南",(117.3032867,33.2526255),"https://www.nra.gov.cn/xwzx/xwxx/xwlb/202611/t20261127_352428.shtml"),
 "KAW":("开江南",(107.7965626,30.9162375),"https://mapcarta.com/zh/N1763859669"),
 "LPU":("利辛",(116.1826777,33.1062831),"https://www.nra.gov.cn/xwzx/xwxx/xwlb/202611/t20261127_352428.shtml"),
 "MNU":("马鞍山南",(118.4987174,31.5946489),"https://www.nra.gov.cn/xwzx/xwxx/xwlb/202611/t20261127_352428.shtml"),
 "ZPU":("郑蒲港",(118.3332727,31.5988469),"https://www.nra.gov.cn/xwzx/xwxx/xwlb/202611/t20261127_352428.shtml"),
 "CCK":("曹县西",(115.4995082,34.847835),"https://www.beijing.gov.cn/fuwu/bmfw/sy/jrts/202609/t20260929_4884722.html"),
 "CPP":("昌平",(116.1882919,40.1887146),"https://mapcarta.com/16421982"),
 "AOP":("燕山",(115.9521142,39.7477611),"https://mapcarta.com/N1938418680"),
 "KJU":("含山",(118.0662308,31.6586556),"https://www.nra.gov.cn/xwzx/xwxx/xwlb/202611/t20261127_352428.shtml"),
 "XNP":("新市区",(114.2103401,36.425491),"https://mapcarta.com/N9258877063"),
 "SME":("寿安",(103.5844542,30.2704202),"https://api.openstreetmap.org/api/0.6/node/10598598288.json"),
 "TTE":("天河潭",(106.5675876,26.42602),"https://api.openstreetmap.org/api/0.6/node/3740822572.json"),
 "LIP":("临水",(114.2361167,36.433225),"https://commons.wikimedia.org/wiki/Category:Linshui_Railway_Station"),
 "CXT":("陈相屯",(123.531838,41.5592856),"https://syxh.crsc.cn/news/tsi_1426_4245_97279.html"),
 "KNJ":("惠农南",(106.7026583,39.208125),"https://zh.wikipedia.org/wiki/惠农南站"),
 "ZUM":("竹园",(103.3963,24.1141694),"https://zh.wikipedia.org/wiki/竹园站"),
 "MEY":("米脂",(110.1671343,37.7471529),"https://mapcarta.com/zh/N1606443999"),
 # Wrong feed position identified independently of any same-name map index.
 "LIJ":("李家坪",(104.32464,35.66082),"https://mapcarta.com/N3182230198"),
 "MZJ":("庙庄",(106.83779,35.43516),"https://kyfw.12306.cn/mormhweb/kyyyz/lanzhou/201001/t20100124_1191.html"),
 "VQT":("天桥",(124.5017222,40.8122222),"https://zh.wikipedia.org/wiki/天桥站_(凤城市)"),
 "QOL":("青沟子",(127.06782,42.0155),"https://www.12306.cn/%2Fmormhweb/kyyyz/shenyang/201001/t20100124_1163.html"),
 "YRO":("大柴旦东",(95.87117,37.32337),"https://mapcarta.com/W310651113"),
 "XQH":("新桥",(121.31914,31.06139),"https://mapcarta.com/W561190479"),
 "XZH":("莘庄",(121.3804196,31.1114602),"https://www.openstreetmap.org/node/7168565706"),
 # Shanghai Jinshan Railway: government operating stations list and exact OSM
 # national railway station nodes, not Shanghai urban metro facilities.
 "BGH":("金山卫",(121.3580596,30.7301085),"https://www.openstreetmap.org/node/7171384791"),
 "CWH":("春申",(121.3496831,31.0813561),"https://www.openstreetmap.org/node/7168518929"),
 "MIH":("车墩",(121.3161555,31.0074204),"https://www.openstreetmap.org/node/7171343532"),
 "TVH":("亭林",(121.3540551,30.8971291),"https://www.openstreetmap.org/node/7171384790"),
 "REH":("金山园区",(121.3635716,30.8321923),"https://www.openstreetmap.org/node/7161813537"),
 "YOH":("叶榭",(121.3249853,30.9421696),"https://www.openstreetmap.org/node/7171384792"),
}

# Use the same verified identity registry as graph generation and clients.
from rail_station_identity import RECORDS as VERIFIED_STATION_IDENTITIES
STATION_EVIDENCE.update({code:(row["name"],tuple(row["coordinate"]),row["sources"][0]) for code,row in VERIFIED_STATION_IDENTITIES.items() if not row.get("coordinateOnly")})

# Only replace a feed location independently proven wrong; never modify an
# unrelated/new unverified location or trust a contradictory same-name index.
EXTERNAL_BAD_FEED_COORDINATES={
    "LIJ":(104.4551,35.69386),
    "MZJ":(106.85555,35.39799),
    "VQT":(124.50561,40.82859),
    "QOL":(126.44208,42.0164),
    "YRO":(96.50782,37.28608),
    "XQH":(121.38947,31.02607),
    "XZH":(121.38086,31.11301),
    "SOP":(116.65118,40.12886),  # Previously the same-name Beijing metro station.
}

def correct_station_coordinates(stations,indexed):
    corrections={}
    for station in stations:
        code,name,lon,lat=station
        evidence=STATION_EVIDENCE.get(code)
        if not evidence or evidence[0]!=name:continue
        _,point,source=evidence
        mapped=indexed.get(code)
        if code in EXTERNAL_BAD_FEED_COORDINATES:
            if physical_distance((lon,lat),EXTERNAL_BAD_FEED_COORDINATES[code])>100:continue
        elif mapped:
            if mapped.get("name")!=name or physical_distance(mapped["coordinate"],point)>150:continue
            point=tuple(mapped["coordinate"])
        elif code not in ("DOP","GGN"):continue
        if physical_distance((lon,lat),point)<=100:continue
        station[2:]=list(point)
        corrections[code]={"name":name,"previous":[lon,lat],"corrected":list(point),"source":source,
                           "reason":"公开车站实体、站码及独立位置证据；不覆盖同名异站"}
    return corrections


# Each entry is an independently verified same-code, same-name operating
# station. Do not extend by geographic proximity alone. In particular GZA
# (广清场) and GBA (国铁场) must not be conflated.
VIRTUAL_ANCHOR_EVIDENCE=frozenset((
    "DOP","GGN","TIE","YKE","YZF","NEE","WRQ","JXF","LZA","LVO","UDP",
    "HRJ","JHQ","MYX","MTX","TOO","GSW","MEW","TIW","MUW","YCW","LNW","YQL","WEI",
    "LIJ","MZJ","VQT","QOL","YRO","XQH","XZH",
    "BGH","CWH","MIH","TVH","REH","YOH",
))


# Projection edge IDs are valid only for the exact integrity-checked 12/21
# release, with each original OSM way's lineIdentity verified separately.
PROJECTION_MANIFEST_VERSION="202612212122-v1"
PROJECTION_MANIFEST_SHA256="4c8b92a4c7330b81f351420d37b25951a9fd115b048f539f8e5677839c976bdf"
STRICT_EDGE_ANCHOR_CODES=frozenset(EXTERNAL_BAD_FEED_COORDINATES)|frozenset(("BGH","CWH","MIH","TVH","REH","YOH","JXF"))
PROJECTION_EDGE_EVIDENCE={
    "BGH":frozenset([556407,556452]),  # 金山0630 ways544350249/561150793
    "CWH":frozenset([559306]),  # 金山0630 way454885887
    "MIH":frozenset([559492,558151]),  # 金山0630 ways561190454/128613133
    "TVH":frozenset([556471,556472]),  # 金山0630 ways561166202/561166203
    "REH":frozenset([556569,556570]),  # 金山0630 ways767510880/767510881
    "YOH":frozenset([556479,556277]),  # 金山0630 ways561166210/128683070
    "LIJ":frozenset([78569,78499]),  # 陇海0003 ways558708492/407946722
    "MZJ":frozenset([128293]),  # 宝中0061 way181859035
    "VQT":frozenset([609795]),  # 凤上0241 way200602842
    "QOL":frozenset([628496]),  # 浑白0217 way205663139
    "YRO":frozenset([26363,26292]),  # 青藏0907 ways627809913/312306599
    "XQH":frozenset([559511,559512]),  # 金山0630 ways561190477/561203974
    "XZH":frozenset((559550,558316)), # 沪春0615 ways561214076/289589648, national railway not metro
    "YKE":frozenset((83564,83560)),   # 渝昆高速线 3123, ways 917657524/917657523; NOT 宜宾西联络线
    "YZF":frozenset((310404,309728)), # 郑渝高速线 3063, ways 1246323597/757255748
    "NEE":frozenset((84219,83637)),   # 渝昆高速线 3123, ways 1558133488/1216782901
    "WRQ":frozenset((226399,226393)), # 深湛线 3071, ways 627789208/570573123
    "JXF":frozenset((291419,292179)), # 郑渝高速线 3063, ways 757255749/1337012214
    "LVO":frozenset((46085,46226)),   # 兰新客专线 3032, ways 229269648/1293711412
}
# 12/23 release: all 30 original operational edges were independently
# re-identified by OSM way, complete geometry, line identity, weight/speed/flags.
# LIJ now uses the correct native station index; JXF requires separate split-edge
# verification and is not enabled as a stale whole-edge equivalent.
PROJECTION_CURRENT_VERSION="202612232121-v1"
PROJECTION_CURRENT_MANIFEST_SHA256="19e85ee3eb2221fab729758f893828e889414a538ee29851be77134a1eb40ce1"
PROJECTION_CURRENT_EDGE_EVIDENCE={
    "BGH":frozenset((556569,556614)),  # 金山卫; 544350249,561150793
    "CWH":frozenset((559468,)),  # 春申; 454885887
    "MIH":frozenset((558313,559654)),  # 车墩; 128613133,561190454
    "TVH":frozenset((556633,556634)),  # 亭林; 561166202,561166203
    "REH":frozenset((556731,556732)),  # 金山园区; 767510880,767510881
    "YOH":frozenset((556439,556641)),  # 叶榭; 128683070,561166210
    "MZJ":frozenset((128316,)),  # 庙庄; 181859035
    "VQT":frozenset((609961,)),  # 天桥; 200602842
    "QOL":frozenset((628663,)),  # 青沟子; 205663139
    "YRO":frozenset((26311,26382)),  # 大柴旦东; 312306599,627809913
    "XQH":frozenset((559673,559674)),  # 新桥; 561190477,561203974
    "XZH":frozenset((558478,559712)),  # 莘庄; 289589648,561214076
    "YKE":frozenset((83581,83585)),  # 宜宾; 917657523,917657524
    "YZF":frozenset((309820,310496)),  # 禹州; 757255748,1246323597
    "NEE":frozenset((83658,84240)),  # 南溪; 1216782901,1558133488
    "WRQ":frozenset((226454,226460)),  # 阳江; 570573123,627789208
    "LVO":frozenset((46102,46243)),  # 海东; 229269648,1293711412
}
def projection_edges_for_graph(graph):
    if graph.version==PROJECTION_MANIFEST_VERSION:
        expected,edges=PROJECTION_MANIFEST_SHA256,PROJECTION_EDGE_EVIDENCE
    elif graph.version==PROJECTION_CURRENT_VERSION:
        expected,edges=PROJECTION_CURRENT_MANIFEST_SHA256,PROJECTION_CURRENT_EDGE_EVIDENCE
    else:
        data=station_table(graph,"old17")
        return {k:frozenset(v) for k,v in data.items()} if data else {}
    if hashlib.sha256((graph.root/"manifest.json").read_bytes()).hexdigest()!=expected:
        data=station_table(graph,"old17")
        return {k:frozenset(v) for k,v in data.items()} if data else {}
    return edges

def verified_interior_projection(point,a,b):
    """A quantized point on an existing segment, never a new connector."""
    scale=111195*math.cos(math.radians(point[1]))
    def xy(p):return ((p[0]-point[0])*scale,(p[1]-point[1])*111195)
    ax,ay=xy(a);bx,by=xy(b);dx=bx-ax;dy=by-ay
    span=dx*dx+dy*dy
    if span<=0:return None
    t=-(ax*dx+ay*dy)/span
    if not 0<t<1:return None
    distance=math.hypot(ax+t*dx,ay+t*dy)
    if distance>80:return None
    projected=(round(a[0]+(b[0]-a[0])*t,7),round(a[1]+(b[1]-a[1])*t,7))
    if projected in (tuple(a),tuple(b)):return None
    qx,qy=xy(projected)
    qt=((qx-ax)*dx+(qy-ay)*dy)/span
    error=math.hypot(qx-ax-qt*dx,qy-ay-qt*dy)
    if not 0<qt<1 or error>0.02 or math.hypot(qx,qy)>80:return None
    return distance,t,projected

def exact_duck_station_projection(code,station,indexed,proof,edge,line,way):
    """Accept only the exact unindexed current passenger station and receipt."""
    if list(station)!=[code,proof["name"],*proof["coordinate"]] or code in indexed:return None
    if list(edge)!=proof["edgeRecord"] or edge[4]&30 or edge[0]==edge[1] or edge[2]<=0:return None
    if way[0]!=proof["way"] or proof["lineRef"]!="0216" or "0216" not in way[2]:return None
    j=proof["segment"]
    if not 0<=j<len(line)-1 or [list(p) for p in line[j:j+2]]!=proof["segmentEndpoints"]:return None
    projected=verified_interior_projection(proof["coordinate"],line[j],line[j+1])
    if not projected or list(projected[2])!=proof["projected"]:return None
    return projected[0],proof["edge"],j,projected[1],projected[2]


def duck_line_way_records(identity,requested):
    # The line-identity table is keyed by original OSM way, not graph edge.
    return {row[0]:row for row in identity.get("ways",[]) if row[0] in requested}


def verified_duck_line_projections(graph,stations,lines):
    """Five current 鸭大线 stations only; no future-graph or same-name guesses."""
    data=json.loads(Path(__file__).with_name("rail-duck-line-anchor-evidence.json").read_text(encoding="utf8"))
    data=station_table(graph,"rail-duck-line-anchor-evidence.json") or data
    if graph.version!=data["graphVersion"] or hashlib.sha256((graph.root/"manifest.json").read_bytes()).hexdigest()!=data["graphManifestSHA"]:return {}
    desc=graph.manifest.get("lineIdentity",{})
    if desc.get("sha256")!=data["lineIdentitySHA"]:return {}
    identity=read_asset(graph.root,desc)
    if identity.get("version")!=graph.version:return {}
    ways=duck_line_way_records(identity,{proof["way"] for proof in data["records"].values()})
    out={};shards={}
    for i,station in enumerate(stations):
        code=station[0];proof=data["records"].get(code)
        if not proof:continue
        eid=proof["edge"]
        if not 0<=eid<len(graph.edges) or eid>=len(lines):continue
        e=graph.edges[eid];line=lines[eid]
        if not line or tuple(line[0])!=tuple(graph.nodes[e[0]]) or tuple(line[-1])!=tuple(graph.nodes[e[1]]):continue
        desc=next((d for d in graph.manifest["geometry"] if d["first"]<=eid<d["first"]+d["count"]),None)
        if not desc or proof["way"] not in ways:continue
        if desc["first"] not in shards:shards[desc["first"]]=read_asset(graph.root,desc)
        part=shards[desc["first"]];off=eid-desc["first"]
        if part["version"]!=graph.version or part["first"]!=desc["first"] or part["osmWays"][off]!=proof["way"] or part["lines"][off]!=line:continue
        receipt=exact_duck_station_projection(code,station,graph.stations,proof,e,line,ways[proof["way"]])
        if receipt:out[i]=receipt
    return out


def verify_exact_multi_receipt(station,index_entry,proof,receipt,edge,line,way):
    if list(station[1:])!=[proof["name"],*proof["coordinate"]] or index_entry!=proof["expectedIndex"]:return None
    if list(edge)!=receipt["edgeRecord"] or edge[4]&30 or edge[0]==edge[1] or edge[2]<=0:return None
    if way[0]!=receipt["way"] or receipt["lineRef"] not in way[2]:return None
    j=receipt["segment"]
    if not 0<=j<len(line)-1 or [list(p) for p in line[j:j+2]]!=receipt["segmentEndpoints"]:return None
    point=verified_interior_projection(proof["coordinate"],line[j],line[j+1])
    if not point or list(point[2])!=receipt["projected"]:return None
    return point[0],receipt["edge"],j,point[1],point[2]

def verified_multi_station_projections(graph,stations,lines):
    """Exact current physical station receipts; two parallel rails never share a node."""
    data=json.loads(Path(__file__).with_name("rail-verified-multi-station-projections.json").read_text(encoding="utf8"))
    data=station_table(graph,"rail-verified-multi-station-projections.json") or data
    if graph.version!=data["graphVersion"] or hashlib.sha256((graph.root/"manifest.json").read_bytes()).hexdigest()!=data["graphManifestSHA"]:return {}
    if graph.manifest["graph"]["sha256"]!=data["graphSHA"]:return {}
    desc=graph.manifest.get("lineIdentity",{})
    if desc.get("sha256")!=data["lineIdentitySHA"]:return {}
    identity=read_asset(graph.root,desc)
    if identity.get("version")!=graph.version:return {}
    ways=duck_line_way_records(identity,{v["way"] for r in data["records"].values() for v in r["receipts"]})
    out={};shards={}
    for i,station in enumerate(stations):
        proof=data["records"].get(station[0])
        if not proof or not proof["receipts"]:continue
        verified=[]
        for r in proof["receipts"]:
            eid=r["edge"]
            if not 0<=eid<len(graph.edges) or eid>=len(lines) or r["way"] not in ways:break
            e=graph.edges[eid];line=lines[eid]
            if not line or tuple(line[0])!=tuple(graph.nodes[e[0]]) or tuple(line[-1])!=tuple(graph.nodes[e[1]]):break
            desc=next((d for d in graph.manifest["geometry"] if d["first"]<=eid<d["first"]+d["count"]),None)
            if not desc:break
            if desc["first"] not in shards:shards[desc["first"]]=read_asset(graph.root,desc)
            part=shards[desc["first"]];off=eid-desc["first"]
            if part["version"]!=graph.version or part["first"]!=desc["first"] or part["osmWays"][off]!=r["way"] or part["lines"][off]!=line:break
            receipt=verify_exact_multi_receipt(station,graph.stations.get(station[0]),proof,r,e,line,ways[r["way"]])
            if not receipt:break
            verified.append(receipt)
        # An incomplete receipt cannot silently convert a dual-track station to one track.
        if len(verified)==len(proof["receipts"]) and len({v[1] for v in verified})==len(verified):out[i]=verified
    return out

def exact_projection_group(receipt):
    # The original carefully validated 鸭大 single-track receipts remain accepted.
    return (receipt,) if isinstance(receipt,tuple) else tuple(receipt)


def expand_verified_projections(stations,evidence_points,hits,nodes,edges,lines,projection_edges,exact_projections=None):
    """Insert an interior point only for a version-specific approved edge."""
    insertions=defaultdict(dict);projected_hits=defaultdict(list)
    for i,point in evidence_points.items():
        if hits.get(i) or i in (exact_projections or {}):continue # a pinned group is checked atomically below
        allowed=projection_edges.get(stations[i][0],())
        candidates=[]
        for eid in allowed:
            if not isinstance(eid,int) or not 0<=eid<len(edges):continue
            a,b,meters,tag,flags=edges[eid];line=lines[eid]
            if flags&30 or a==b or meters<=0 or len(line)<2 or tuple(line[0])!=tuple(nodes[a]) or tuple(line[-1])!=tuple(nodes[b]):continue
            best=None
            for j,(u,v) in enumerate(zip(line,line[1:])):
                projected=verified_interior_projection(point,u,v)
                if projected:
                    distance,t,coordinate=projected
                    candidate=(distance,eid,j,t,coordinate)
                    if best is None or candidate<best:best=candidate
            if best:candidates.append(best)
        for distance,eid,j,t,coordinate in sorted(candidates)[:8]:
            token=(j,coordinate)
            insertions[eid][token]=t
            projected_hits[i].append((distance,eid,token))
    # Exact receipts bypass all proximity-based searches, including nearby
    # vertices, so the verified interior point must remain on its own edge.
    for i,receipt in (exact_projections or {}).items():
        group=exact_projection_group(receipt);accepted=[]
        for distance,eid,j,t,coordinate in group:
            if not 0<=eid<len(edges):break
            a,b,meters,tag,flags=edges[eid];line=lines[eid]
            if flags&30 or a==b or meters<=0 or not 0<=j<len(line)-1 or tuple(line[0])!=tuple(nodes[a]) or tuple(line[-1])!=tuple(nodes[b]):break
            verified=verified_interior_projection(stations[i][2:],line[j],line[j+1])
            if verified!=(distance,t,coordinate):break
            accepted.append((distance,eid,j,t,coordinate))
        if not accepted or len(accepted)!=len(group):continue
        for distance,eid,j,t,coordinate in accepted:
            token=(j,coordinate);insertions[eid][token]=t
            projected_hits[i].append((distance,eid,token))
    if not insertions:return lines,{}
    expanded=list(lines);original_indices={};projected_indices={}
    for eid,inserted in insertions.items():
        line=lines[eid];result=[];by_segment=defaultdict(list)
        for token,t in inserted.items():by_segment[token[0]].append((t,token))
        for j,point in enumerate(line):
            original_indices[eid,j]=len(result);result.append(point)
            for t,token in sorted(by_segment.get(j,())):
                projected_indices[eid,token]=len(result)
                result.append(token[1])
        expanded[eid]=result
    for i,options in hits.items():
        hits[i]=[(distance,eid,original_indices.get((eid,j),j)) for distance,eid,j in options]
    receipts={}
    for i,options in projected_hits.items():
        hits[i]=[(distance,eid,projected_indices[eid,token]) for distance,eid,token in options]
        receipts[i]=[{"edge":eid,"segment":token[0],"point":list(token[1])} for distance,eid,token in options]
    return expanded,receipts

def split_verified_station_vertices(stations,indexed,nodes,edges,lines,projection_edges=None,projection_report=None,exact_projections=None,split_origins=None):
    """Subdivide only original operating edges at verified existing vertices.

    Keep separate nodes for different original edges, even when their
    interior coordinates coincide. No new inter-edge links or interpolated
    points. Original edge weight is distributed by physical subline length.
    """
    search=defaultdict(list); evidence_points={}
    for i,(code,name,lon,lat) in enumerate(stations):
        evidence=STATION_EVIDENCE.get(code)
        if code not in VIRTUAL_ANCHOR_EVIDENCE or not evidence or evidence[0]!=name:
            continue
        point=evidence[1]
        if code in STRICT_EDGE_ANCHOR_CODES and code not in (projection_edges or {}):continue
        if physical_distance(point,(lon,lat))>400:continue
        mapped=indexed.get(code)
        if mapped and mapped.get("name")==name and physical_distance(mapped["coordinate"],point)<=150 and any(
            physical_distance(nodes[n],mapped["coordinate"])<=1000 for n in mapped.get("candidates",[]) if 0<=n<len(nodes)):
            continue
        evidence_points[i]=point
        cx,cy=math.floor(point[0]*100),math.floor(point[1]*100)
        for x in range(cx-1,cx+2):
            for y in range(cy-1,cy+2):search[(x,y)].append(i)
    if not evidence_points and not exact_projections:return nodes,edges,lines,{}
    hits=defaultdict(list)
    for eid,(a,b,meters,tag,flags) in enumerate(edges):
        if flags&30 or a==b or meters<=0:continue
        line=lines[eid]
        if len(line)<2 or tuple(line[0])!=tuple(nodes[a]) or tuple(line[-1])!=tuple(nodes[b]):continue
        best={}
        for j,point in enumerate(line):
            for i in search.get((math.floor(point[0]*100),math.floor(point[1]*100)),()):
                code=stations[i][0]
                if code in STRICT_EDGE_ANCHOR_CODES and eid not in (projection_edges or {}).get(code,()):continue
                distance=physical_distance(point,evidence_points[i])
                if distance<=80 and (i not in best or (distance,j)<best[i]):
                    best[i]=(distance,j)
        for i,(distance,j) in best.items():hits[i].append((distance,eid,j))
    lines,projection_receipts=expand_verified_projections(stations,evidence_points,hits,nodes,edges,lines,projection_edges or {},exact_projections)
    # Bound per-station anchors; a nearby parallel railway remains a possible
    # candidate only after exact operational edge and original vertex checks.
    chosen=defaultdict(set)
    for i,options in hits.items():
        for distance,eid,j in sorted(options)[:8]:chosen[eid].add(j)
    if not chosen:return nodes,edges,lines,{}
    new_nodes=list(nodes);new_edges=list(edges);new_lines=list(lines)
    vertex_nodes={}
    for eid,indices in chosen.items():
        a,b,meters,tag,flags=edges[eid];line=lines[eid]
        last=len(line)-1
        vertex_nodes[eid,0]=a;vertex_nodes[eid,last]=b
        cuts=sorted({j for j in indices if 0<j<last})
        if not cuts:continue
        boundaries=[0,*cuts,last]
        lengths=[sum(physical_distance(u,v) for u,v in zip(line[left:right],line[left+1:right+1]))
                 for left,right in zip(boundaries,boundaries[1:])]
        total=sum(lengths)
        if total<=0 or any(length<=0 for length in lengths):continue
        weights=[meters*length/total for length in lengths]
        weights[-1]=meters-sum(weights[:-1])
        if any(weight<=0 for weight in weights):continue
        for j in cuts:
            vertex_nodes[eid,j]=len(new_nodes)
            new_nodes.append(tuple(line[j]))
        for piece,(left,right,weight) in enumerate(zip(boundaries,boundaries[1:],weights)):
            edge=(vertex_nodes[eid,left],vertex_nodes[eid,right],weight,tag,flags)
            geom=line[left:right+1]
            if piece==0:new_edges[eid]=edge;new_lines[eid]=geom
            else:
                if split_origins is not None:split_origins[len(new_edges)]=eid
                new_edges.append(edge);new_lines.append(geom)
    anchors={}
    for i,options in hits.items():
        ns=[]
        for distance,eid,j in sorted(options)[:8]:
            node=vertex_nodes.get((eid,j))
            if node is not None and node not in ns:ns.append(node)
        if ns:
            anchors[i]=ns
            if projection_report is not None and i in projection_receipts:
                projection_report[i]=projection_receipts[i]
    return new_nodes,new_edges,new_lines,anchors

# Exact published alternate codes for ring-service termini at the same
# physical railway station. Keep scheduled identity; only use same graph station.
STATION_GRAPH_ALIASES={
    "KEQ":("HMQ","海口东","https://zh.wikipedia.org/wiki/海口东站"),
    "NCI":("HAN","宜昌东","https://zh.wikipedia.org/wiki/宜昌东站"),
    "JUQ":("SEQ","三亚","https://zh.wikipedia.org/wiki/三亚站"),
    "KAI":("QHK","青岛北","https://zh.wikipedia.org/wiki/青岛北站"),
    "WEI":("ICW","成都东","https://zh.wikipedia.org/wiki/成都东站"),
}

def station_anchors(stations,indexed,nodes,edges,hints,geometry=None,virtual_anchors=None,exact_projections=None):
    """Exact graph anchors; repair only with station identity + native evidence."""
    matches=[];low=set();search=defaultdict(list)
    verified_candidates=defaultdict(set)
    usable={int(i) for edge in edges if not edge[4]&30 for i in edge[:2]}
    for i in usable:
        lon,lat=nodes[i];search[(math.floor(lon*100),math.floor(lat*100))].append(i)
    for i,(code,name,lon,lat) in enumerate(stations):
        station=indexed.get(code)
        alias_entry=STATION_GRAPH_ALIASES.get(code)
        if station is None and alias_entry and alias_entry[1]==name:
            alias=indexed.get(alias_entry[0])
            if alias and alias.get("name")==name and physical_distance(alias["coordinate"],(lon,lat))<=150:
                station=alias
        if code=="UUH/" and name=="徐州东":
            alias=indexed.get("UUH")
            if alias and alias["name"]==name and physical_distance(alias["coordinate"],(lon,lat))<=100:
                station=alias
        evidence=STATION_EVIDENCE.get(code)
        if evidence and evidence[0]==name:
            # A changed feed and graph can agree with one another while both
            # describe the wrong facility. The independent station entity is
            # the guard, not merely the distance between the two new inputs.
            if physical_distance(evidence[1],(lon,lat))>400:
                matches.append(None);continue
            if station and (station.get("name")!=name or physical_distance(station["coordinate"],evidence[1])>150):
                station=None
        if exact_projections and i in exact_projections and virtual_anchors and virtual_anchors.get(i):
            group=exact_projection_group(exact_projections[i]);coordinates={v[4] for v in group}
            anchors=[n for n in virtual_anchors[i] if n in usable and tuple(nodes[n]) in coordinates]
            if len(anchors)==len(group) and {tuple(nodes[n]) for n in anchors}==coordinates:
                # JXF's exact current index is independently checked: its former distant native
                # vertices are replaced only by the two close, verified original-track projections.
                matches.append(({"name":name,"coordinate":[lon,lat]},anchors));low.add(i);continue
        if station and station.get("name")==name and physical_distance(station["coordinate"],(lon,lat))<=1500:
            anchors=[n for n in station["candidates"] if 0<=n<len(nodes) and (not (evidence or alias_entry) or n in usable) and physical_distance(nodes[n],station["coordinate"])<=1000]
            if anchors:matches.append((station,anchors));continue
        if virtual_anchors and virtual_anchors.get(i):
            evidence=STATION_EVIDENCE.get(code)
            if code in VIRTUAL_ANCHOR_EVIDENCE and evidence and evidence[0]==name and physical_distance(evidence[1],(lon,lat))<=400:
                anchors=[n for n in virtual_anchors[i] if n in usable and physical_distance(nodes[n],evidence[1])<=80]
                if anchors:
                    matches.append(({"name":name,"coordinate":list(evidence[1])},anchors))
                    low.add(i);continue
        if code in STRICT_EDGE_ANCHOR_CODES:
            matches.append(None);continue
        # Only multiple native path endpoints from exact unchanged whole-trip
        # identities may establish an anchor near the current scheduled station.
        nearby=[p for p in hints.get(i,[]) if physical_distance(p,(lon,lat))<=400]
        candidates=[]
        if len(nearby)>=2:
            cx,cy=math.floor(lon*100),math.floor(lat*100)
            for x in range(cx-2,cx+3):
                for y in range(cy-2,cy+3):
                    for n in search.get((x,y),()):
                        if physical_distance(nodes[n],(lon,lat))<=350 and sum(physical_distance(nodes[n],p)<=300 for p in nearby)>=2:
                            candidates.append(n)
        if candidates:
            matches.append(({"name":name,"coordinate":[lon,lat]},sorted(candidates,key=lambda n:physical_distance(nodes[n],(lon,lat)))[:8]))
            low.add(i)
        else:
            matches.append(None)
            evidence=STATION_EVIDENCE.get(code)
            if geometry and evidence and evidence[0]==name and code in ("DOP","GGN","TIE") and physical_distance(evidence[1],(lon,lat))<=400:
                cx,cy=math.floor(lon*100),math.floor(lat*100)
                for x in range(cx-2,cx+3):
                    for y in range(cy-2,cy+3):
                        for node in search.get((x,y),()):
                            if physical_distance(nodes[node],(lon,lat))<=350:
                                verified_candidates[node].add(i)
    # Independent public station point and actual adjoining passenger-track
    # geometry must agree: do not synthesize a connection or use another code.
    verified=defaultdict(set)
    if geometry and verified_candidates:
        for eid,(a,b,_,_,flags) in enumerate(edges):
            if flags&30:continue
            for node in (a,b):
                for i in verified_candidates.get(node,()):
                    point=stations[i][2:];lon,lat=point
                    scale=111195*math.cos(math.radians(lat))
                    coords=[((u-lon)*scale,(v-lat)*111195) for u,v in geometry(eid)]
                    if not coords:continue
                    close=bounded_distances(coords,80)
                    # Both the actual endpoint and actual track must be close.
                    if close((0,0))<=80:verified[i].add(node)
        for i,ns in verified.items():
            _,name,lon,lat=stations[i]
            matches[i]=({"name":name,"coordinate":[lon,lat]},sorted(ns,key=lambda n:physical_distance(nodes[n],(lon,lat)))[:8])
            low.add(i)
    return matches,low

def follows_stop_order(tr,i,path,edges,matches):
    """Reject a routed leg that visits another scheduled station out of order."""
    a,b=tr[2][i][0],tr[2][i+1][0]
    origin=matches[a][0]["coordinate"];dest=matches[b][0]["coordinate"]
    vertices={n for edge in path for n in edges[edge][:2]}
    for station,*_ in tr[2]:
        if station in (a,b) or not 0<=station<len(matches) or not matches[station]:continue
        anchor,nodes=matches[station]
        point=anchor["coordinate"]
        if min(physical_distance(point,origin),physical_distance(point,dest))<=1500:continue
        if vertices.intersection(nodes):return False
    return True

def unsigned_varint(n):
    if n<0:raise ValueError("negative segment reference")
    out=[]
    while n>=32:
        out.append(chr(63+(n&31)+32));n>>=5
    out.append(chr(63+n))
    return "".join(out)

def decode_unsigned(text):
    values=[];acc=shift=0
    for ch in text:
        n=ord(ch)-63
        if n<0 or n>63 or shift>=35:raise ValueError("invalid packed integer")
        acc|=(n&31)<<shift
        if n&32:shift+=5
        else:values.append(acc);acc=shift=0
    if shift:raise ValueError("truncated packed integer")
    return values

def decode_e7(row):
    if not row.startswith("E7:"):raise ValueError("invalid segment marker")
    values=decode_unsigned(row[3:])
    if len(values)%2:raise ValueError("incomplete point")
    point=[0,0];points=[]
    for j in range(0,len(values),2):
        for i,x in enumerate(values[j:j+2]):
            point[i]+=-(x//2)-1 if x&1 else x//2
        points.append([point[0]/1000,point[1]/1000])
    return points

def encode_segment_paths(paths,mod=16):
    """Content-defined path boundaries share exact common subpaths in either direction.

    A path = S: + unsigned 5-bit ASCII varints (2*segment ID + reverse flag).
    Each dictionary entry is E7. Boundaries overlap by one point; no point may
    be dropped except that identical shared join. P/R alias complete paths only.
    """
    aliases={};segments=[];segment_index={};rows=[]
    for i,path in enumerate(paths):
        key=encode_path(path)
        if key in aliases:rows.append("P:"+str(aliases[key]));continue
        reverse=encode_path(path[::-1])
        if reverse in aliases:rows.append("R:"+str(aliases[reverse]));continue
        aliases[key]=i
        cuts=[0];last=0
        for j,(x,y) in enumerate(path):
            if j<=last or j==len(path)-1:continue
            if ((round(x*1000)*73856093)^(round(y*1000)*19349663))%mod:continue
            if path[j]==path[last] and all(point==path[last] for point in path[last:j+1]):continue
            cuts.append(j);last=j
        if all(point==path[last] for point in path[last:]) and len(cuts)>1:cuts.pop()
        cuts.append(len(path)-1);refs=[]
        for a,b in zip(cuts,cuts[1:]):
            seg=path[a:b+1]
            forward=encode_path(seg);reverse=encode_path(seg[::-1])
            if forward in segment_index:refs.append(2*segment_index[forward])
            elif reverse in segment_index:refs.append(2*segment_index[reverse]+1)
            else:
                k=len(segments)
                if k>=250000:raise ValueError("segment dictionary exceeds decoder limit")
                segments.append(forward);segment_index[forward]=k;refs.append(2*k)
        if not refs or len(refs)>200000:raise ValueError("path segment references exceed decoder limit")
        row="S:"+"".join(unsigned_varint(x) for x in refs)
        if len(row)>1_000_000:raise ValueError("packed segment row exceeds decoder limit")
        rows.append(row)
    return rows,segments

def verify_segment_paths(paths,rows,segments):
    """Verify exact full point-by-point roundtrip before publishing."""
    if len(paths)!=len(rows):raise ValueError("incomplete path encoding")
    def decode_row(i):
        row=rows[i]
        if row.startswith(("P:","R:")):
            token=row[2:]
            if not token.isdecimal():raise ValueError("invalid path alias")
            k=int(token)
            if not 0<=k<i or not rows[k].startswith("S:"):raise ValueError("forward or nested path alias")
            points=decode_row(k)
            return points[::-1] if row.startswith("R:") else points
        if not row.startswith("S:"):raise ValueError("invalid path marker")
        out=[]
        for code in decode_unsigned(row[2:]):
            if code//2>=len(segments):raise ValueError("invalid segment reference")
            points=decode_e7(segments[code//2]);points=points[::-1] if code&1 else points
            if out:
                if out[-1]!=points[0]:raise ValueError("disconnected packed segment")
                out.extend(points[1:])
            else:out.extend(points)
        if len(out)>200000 or len(out)<2:raise ValueError("invalid reconstructed points")
        return out
    for i,path in enumerate(paths):
        if decode_row(i)!=path:raise ValueError(f"Lossless path roundtrip failed at {i}")
