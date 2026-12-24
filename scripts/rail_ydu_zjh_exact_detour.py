"""A 69 km documented local detour, not a new global straight-line allowance.

Only exact current missing passenger trips between Yangzhou East and Zhenjiang
may use the certified double-track 3089/7653 corridor and original passenger
platform leads. Normal lines remain closed; no graph edge is added or opened
for another route. The resulting position is a low-confidence timetable estimate.
"""
import collections
import hashlib
import json
from pathlib import Path
from rail_guard_rebind import digest,edge_signature,resolve_certificate,require,route_digest,point
from rail_service_grades import read_asset,service_grade
from rail_specific_passenger_legs import service_digest,prior_digest
from rail_national_corridor import BuildGraph
CERT=Path(__file__).with_name('rail-ydu-zjh-exact-detour.json')
NORTH_CERT=Path(__file__).with_name('rail-ydu-gongxing-exact-north.json')

def read_routes(graph,cert,project,physical_distance):
    same=graph.version==cert['graphVersion'] and hashlib.sha256((graph.root/'manifest.json').read_bytes()).hexdigest()==cert['manifestSHA']
    if same:
        mapping={int(k):int(k) for k in cert['edges']}; mapped={k:(k,v) for k,v in cert['orderedPaths'].items()}
    else:mapping,mapped=resolve_certificate(graph,cert)
    for code,station in cert['stations'].items():
        idx=graph.stations.get(code)
        require(idx and idx['name']==station['name'] and idx['coordinate']==station['indexedCoordinate'] and [graph.nodes[n] for n in idx['candidates']]==station['indexedCandidates'],f'{code} station field changed')
    identity=read_asset(graph.root,graph.manifest['lineIdentity']); observed={r[0]:r[1:] for r in identity['ways']}; require(identity['version']==graph.version,'detour line identity version')
    old_by_current={v:k for k,v in mapping.items()}; lines={};ways={}
    for d in graph.manifest['geometry']:
        ids=[n for n in old_by_current if d['first']<=n<d['first']+d['count']]
        if not ids:continue
        shard=read_asset(graph.root,d);require(shard['version']==graph.version and shard['first']==d['first'],'detour geometry manifest')
        for n in ids:
            off=n-d['first'];line=shard['lines'][off];way=shard['osmWays'][off];old=old_by_current[n];expected=cert['edges'][str(old)]
            require([way,edge_signature(graph.nodes,graph.edges[n],way,line)]==expected and digest(observed.get(way))==cert['wayIdentity'][str(way)],f'detour original rail edge changed: {old}')
            lines[n]=line;ways[n]=way
    require(set(lines)==set(old_by_current),'incomplete old rail geometry')
    out={}
    for r in cert['paths']:
        key=r['pathHash']; original=cert['orderedPaths'][key];require(route_digest(original)==key,'detour source sequence')
        path=mapped[key][1]; require(path==[mapping[e] for e in original] and len(set(path))==len(path),'detour current sequence')
        service={mapping[i] for i in r['platformEdgeIDs']}; shared={mapping[i] for i in r.get('sharedLeadEdgeIDs',[])}; require(len(service)==r.get('serviceCount',2) and not service&shared,'complete original audited platform/switch edges expected')
        allowed=set(r.get('allowedRefs',cert.get('allowedRefs',['3089','7653']))); expected_flag=cert.get('serviceFlags',3); used_shared=set()
        endpoints=cert['pathEndpoints'][key];start,end=map(point,endpoints)
        nodes=[n for n in graph.edges[path[0]][:2] if point(graph.nodes[n])==start];require(len(nodes)==1,'detour origin orientation'); node=nodes[0]
        packed=[]; length=0.; actual_service=set();vertices=set()
        for i,eid in enumerate(path):
            a,b,weight,tag,flags=graph.edges[eid];raw=lines[eid]; require(node in (a,b) and tuple(raw[0])==tuple(graph.nodes[a]) and tuple(raw[-1])==tuple(graph.nodes[b]),'detour disconnected seam')
            vertices.update((a,b));forward=node==a;node=b if forward else a; l=raw if forward else raw[::-1]
            if eid in service:
                require(flags==expected_flag,'detour original platform/switch flags changed');actual_service.add(eid)
            elif eid in shared:
                require(flags==1 and observed.get(ways[eid],[None])[0]==cert.get('sharedLeadNames') and not observed[ways[eid]][1],'detour exact Huanglou shared entrance changed');used_shared.add(eid)
            else:require(not flags&30 and allowed.intersection(observed.get(ways[eid],[None,[],None])[1]),'detour route left verified lines')
            if i in (0,len(path)-1):
                which='start' if i==0 else 'end'; code=r['direction'][0 if i==0 else 1]; q=tuple(r[which+'Point']); station=cert['stations'][code]['coordinate']
                choices=[j for j,(x,y) in enumerate(zip(l,l[1:])) if (p:=project(station,x,y)) and p[2]==q]
                require(len(choices)==1,'detour original station projection changed');j=choices[0]
                section=[q,*l[j+1:]] if i==0 else [*l[:j+1],q]
                denominator=sum(physical_distance(x,y) for x,y in zip(l,l[1:]));numerator=sum(physical_distance(x,y) for x,y in zip(section,section[1:]));require(0<numerator<denominator,'invalid detour projected partial rail')
                length+=weight*numerator/denominator;l=section
            else:length+=weight
            require(not packed or tuple(packed[-1])==tuple(l[0]),'detour disconnected geometry'); packed.extend(l[1:] if packed else l)
        require(point(graph.nodes[node])==end and actual_service==service and used_shared==shared,'detour destination/field incomplete')
        values=[[round(x*10000,3),round(y*10000,3)] for x,y in packed];require(prior_digest(values)==r['pointSHA'] and abs(length-r['lengthM'])<.1,'detour geometry or length differs from actual verified route')
        out[r['alternative']]={'direction':r['direction'],'length':length,'points':values,'nodes':vertices}
    return out

def _fill_verified(trains,stations,paths,network,days,meta,report,max_bytes=None,used=0,cert_path=None):
    from rail_missing_geometry import verified_interior_projection,physical_distance
    cert=json.loads(cert_path.read_bytes()); by_identity={(r['code'],r['trainNo'],r['serviceSha'],r['legIndex']):r for r in cert['members']}; codes=cert['stations']; work=[]
    for tr in trains:
        if not any(k[0]==tr[0] and k[1]==tr[4] for k in by_identity):continue
        key=service_digest(tr,stations)
        for i,(a,b) in enumerate(zip(tr[2],tr[2][1:])):
            r=by_identity.get((tr[0],tr[4],key,i))
            if not r or i<len(tr[3]) and 0<=tr[3][i]<len(paths):continue
            pair=[stations[a[0]][0],stations[b[0]][0]]
            if pair!=r['pair'] or any(stations[j]!=[c,codes[c]['name'],*codes[c]['coordinate']] for j,c in zip((a[0],b[0]),pair)):continue
            runtime=b[1]-a[2];grades={service_grade(tr[0],day[0]) for j,day in enumerate(days) if tr[1]&(1<<j)}
            if runtime!=r['runtime'] or len(grades)!=1:continue
            speed,profile=grades.pop()
            if profile!=r['profile'] or not speed:continue
            work.append((tr,i,r,runtime/3600*speed*1100))
    if not work:return used
    graph=BuildGraph(network);routes=read_routes(graph,cert,verified_interior_projection,physical_distance);cache={}
    for tr,i,r,limit in work:
        choices=[]
        for a in r['candidates']:
            v=routes.get(a)
            if not v or v['direction']!=r['pair'] or v['length']>limit:continue
            if any(graph.stations.get(stations[st][0]) and v['nodes'].intersection(graph.stations[stations[st][0]]['candidates']) for st,*_ in tr[2] if stations[st][0] not in r['pair']):continue
            choices.append((v['length'],a,v))
        if not choices:continue
        _,a,v=min(choices); pid=cache.get(a)
        if pid is None:
            cost=len(json.dumps(v['points'],separators=(',',':')))+160
            if max_bytes is not None and used+cost>max_bytes:continue
            pid=len(paths);cache[a]=pid;paths.append(v['points']);used+=cost;meta[str(pid)]={'source':'osm-inferred','networkVersion':graph.version,'corridor':'铁路网推算（低置信，非实时定位）','confidence':'low','anchorEvidence':'verified-station-original-edge-projection'}
        if len(tr[3])<len(tr[2])-1:tr[3].extend([-1]*(len(tr[2])-1-len(tr[3])))
        tr[3][i]=pid; report['routed']+=1;report['lowConfidence']+=1;report[r.get('reportMetric',cert.get('reportMetric','verifiedYangzhouZhenjiangDetourLegs'))]+=1
    return used


def fill_verified_ydu_zjh(trains,stations,paths,network,days,meta,report,max_bytes=None,used=0):
    return _fill_verified(trains,stations,paths,network,days,meta,report,max_bytes,used,CERT)

def fill_verified_ydu_north(trains,stations,paths,network,days,meta,report,max_bytes=None,used=0):
    return _fill_verified(trains,stations,paths,network,days,meta,report,max_bytes,used,NORTH_CERT)


def verify_ydu_graph_scope(graph):
    """Validate both exact passenger corridor certificates before any weekly publish."""
    from rail_missing_geometry import verified_interior_projection,physical_distance
    first=read_routes(graph,json.loads(CERT.read_bytes()),verified_interior_projection,physical_distance)
    second=read_routes(graph,json.loads(NORTH_CERT.read_bytes()),verified_interior_projection,physical_distance)
    require(bool(first) and bool(second),"missing certified Yangzhou local passenger corridors")
    return {"yangzhouZhenjiang":len(first),"yangzhouNorthernWestern":len(second)}
