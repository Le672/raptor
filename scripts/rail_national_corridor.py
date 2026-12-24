"""Conservative graph validation of coarse passenger paths. No point snapping."""
import heapq
import math
from collections import Counter, defaultdict
from functools import lru_cache

from rail_national_path_backfill import _read

MAX_GAP = 350
MAX_ALT_GAP = 45
SAMPLE = 180


def _segment_distance(point, segment):
    px,py=point
    ax,ay,dx,dy,span=segment
    f=max(0,min(1,((px-ax)*dx+(py-ay)*dy)/span)) if span else 0
    return math.hypot(px-ax-f*dx,py-ay-f*dy)


def _segment(a,b):
    dx,dy=b[0]-a[0],b[1]-a[1]
    return a[0],a[1],dx,dy,dx*dx+dy*dy


def distance_to_path(point, line):
    return min((_segment_distance(point,_segment(a,b)) for a,b in zip(line,line[1:])),default=math.inf)


def bounded_distances(line, radius, cell=350):
    """Exact segment distance inside radius; never excludes a near segment."""
    cells=defaultdict(list)
    for a,b in zip(line,line[1:]):
        n=max(1,math.ceil(math.dist(a,b)/cell))
        for i in range(n):
            p=tuple(x+(y-x)*i/n for x,y in zip(a,b))
            q=tuple(x+(y-x)*(i+1)/n for x,y in zip(a,b))
            segment=_segment(p,q)
            x0,x1=(math.floor((min(p[0],q[0])-radius)/cell),math.floor((max(p[0],q[0])+radius)/cell))
            y0,y1=(math.floor((min(p[1],q[1])-radius)/cell),math.floor((max(p[1],q[1])+radius)/cell))
            for x in range(x0,x1+1):
                for y in range(y0,y1+1):
                    cells[x,y].append(segment)
    def nearest(point):
        candidates=cells.get((math.floor(point[0]/cell),math.floor(point[1]/cell)),())
        return min((_segment_distance(point,s) for s in candidates),default=math.inf)
    return nearest

def samples(line):
    for a,b in zip(line,line[1:]):
        n=max(1,math.ceil(math.dist(a,b)/SAMPLE))
        for i in range(n):
            yield (a[0]+(b[0]-a[0])*i/n,a[1]+(b[1]-a[1])*i/n)
    yield line[-1]


def path_length(line):
    return sum(math.dist(a,b) for a,b in zip(line,line[1:]))


def discovery_prior(points, tolerance=45):
    """Build a search envelope without mutating the precision source."""
    if len(points)<=2:
        return points
    keep={0,len(points)-1}
    pending=[(0,len(points)-1)]
    while pending:
        a,b=pending.pop()
        if b-a<=1:
            continue
        chord=(points[a],points[b])
        gap,i=max((distance_to_path(points[j],chord),j) for j in range(a+1,b))
        if gap>tolerance:
            keep.add(i)
            pending.extend(((a,i),(i,b)))
    return [points[i] for i in sorted(keep)]


def choose_supported_route(prior,nodes,edges,starts,ends):
    """All feasible edges must support one geometric alignment, not one track."""
    if not starts or not ends:
        return None,"unanchored"
    max_len=path_length(prior)*1.12+400
    search_distance=bounded_distances(discovery_prior(prior),MAX_GAP+45)
    fine_distance=bounded_distances(prior,MAX_GAP)
    adj=defaultdict(list)
    for a,b,line in edges:
        if a==b or len(line)<2 or nodes[a]!=line[0] or nodes[b]!=line[-1]:
            continue
        # Fast broad discovery, then exact support against the native path.
        if any(search_distance(p)>MAX_GAP+45 for p in (line[0],line[-1])):
            continue
        if any(fine_distance(p)>MAX_GAP for p in samples(line)):
            continue
        weight=path_length(line)
        adj[a].append((b,weight,line)); adj[b].append((a,weight,line[::-1]))
    def distances(seeds):
        costs=dict.fromkeys(seeds,0.)
        prev={}
        queue=[(0.,a) for a in seeds]
        heapq.heapify(queue)
        while queue:
            cost,a=heapq.heappop(queue)
            if cost!=costs[a]:
                continue
            for b,length,line in adj[a]:
                nc=cost+length
                if nc<=max_len and nc<costs.get(b,math.inf):
                    costs[b]=nc;prev[b]=(a,line);heapq.heappush(queue,(nc,b))
        return costs,prev
    ds,prev=distances(starts)
    goal=min(ends,key=lambda x:ds.get(x,math.inf))
    if goal not in prev:
        return None,"disconnected"
    route=[]
    a=goal
    while a not in starts:
        a,line=prev[a]
        route.append(line)
    aligned=list(route[-1])
    for line in reversed(route[:-1]):
        aligned.extend(line[1:])
    if math.dist(aligned[0],prior[0])>220 or math.dist(aligned[-1],prior[-1])>220:
        return None,"unanchored"
    aligned_distance=bounded_distances(aligned,MAX_GAP)
    deviations=[aligned_distance(p) for p in samples(prior)]
    if max(deviations)>MAX_GAP:
        return None,"mismatch"
    if sum(d>40 for d in deviations)<2:
        return None,"insufficient_difference"
    de,_=distances(ends)
    # Inspect all edges that can be visited on a bounded start-to-end walk,
    # not just the arbitrary second shortest path. Nearby rails count as the
    # same corridor; a competing route or crossover outside it blocks export.
    alternate_distance=bounded_distances(aligned,MAX_ALT_GAP)
    for a,links in adj.items():
        if a not in ds:
            continue
        for b,length,line in links:
            if ds[a]+length+de.get(b,math.inf)>max_len:
                continue
            if any(min(math.dist(p,prior[0]),math.dist(p,prior[-1]))>180
                   and alternate_distance(p)>MAX_ALT_GAP for p in samples(line)):
                return None,"ambiguous"
    return aligned,"corrected"


class BuildGraph:
    def __init__(self,root):
        import json
        self.root=root
        self.manifest=json.loads((root/"manifest.json").read_bytes())
        self.graph=_read(root,self.manifest["graph"])
        self.version=self.manifest["version"]
        if self.graph["version"]!=self.version:
            raise ValueError("graph version mismatch")
        self.nodes=[]
        self.edges=[]
        for kind,rows in (("nodes",self.nodes),("edges",self.edges)):
            for part in self.graph[("node" if kind=="nodes" else "edge")+"Files"]:
                payload=_read(root,part)
                if payload["version"]!=self.version or payload["first"]!=len(rows) or len(payload[kind])!=part["count"]:
                    raise ValueError("invalid graph shard")
                rows.extend(payload[kind])
        from rail_station_identity import corrected_graph_stations
        self.stations=corrected_graph_stations(self.graph["stations"],self.version,self.manifest["graph"]["sha256"],self.nodes,self.edges)

    @lru_cache(maxsize=30)
    def geometry(self,idx):
        desc=self.manifest["geometry"][idx]
        data=_read(self.root,desc)
        if data["version"]!=self.version or data["first"]!=desc["first"] or len(data["lines"])!=desc["count"]:
            raise ValueError("invalid rail polyline shard")
        return data["lines"]

    def local_edges(self,west,south,east,north,project,highspeed_only):
        for i,tile in enumerate(self.manifest["geometry"]):
            a,b,c,d=tile["bounds"]
            if c<west or a>east or d<south or b>north:
                continue
            for j,line in enumerate(self.geometry(i),tile["first"]):
                u,v,_,_,flags=self.edges[j]
                if (highspeed_only and not flags&1) or flags&30 or len(line)<2:
                    continue
                if all(west<=x<=east and south<=y<=north for x,y in line):
                    yield (u,v,[project(p) for p in line])


def backfill_supported_corridors(trains,stations,paths,network,max_shapes=None,max_vertices=50000,protected_path_ids=None):
    """Audit bounded passenger corridors; leave unmatched rows byte-for-byte unchanged."""
    requests=defaultdict(list)
    report=Counter()
    protected=protected_path_ids or {}
    for tr in trains:
        code,_,stops,legs,*_=tr
        highspeed_only=code.startswith(("G","X"))
        for i,(a,b) in enumerate(zip(stops,stops[1:])):
            pid=legs[i] if i<len(legs) else -1
            if not 0<=pid<len(paths) or len(paths[pid])<2:
                report["missing_geometry"]+=1
                continue
            if str(pid) in protected:
                report["graph_paths_preserved"]+=1
                continue
            if not 0<=a[0]<len(stations) or not 0<=b[0]<len(stations):
                report["unanchored"]+=1
                continue
            ja,jb=stations[a[0]],stations[b[0]]
            old=paths[pid]
            requests[(pid,tuple(ja[:2]),tuple(jb[:2]),highspeed_only)].append((legs,i,b[1]-a[2]))
    meta={}
    pending=[]
    if not requests:
        return meta,report
    graph=BuildGraph(network)
    ordered=sorted(requests.items(),key=lambda obj:(-len(obj[1]),obj[0]))
    max_shapes=len(ordered) if max_shapes is None else max_shapes
    vertex_count=0
    for (pid,origin,destination,highspeed_only),members in ordered[:max_shapes]:
        old=paths[pid]
        o,d=graph.stations.get(origin[0]),graph.stations.get(destination[0])
        if not o or not d or o["name"]!=origin[1] or d["name"]!=destination[1]:
            report["unanchored"]+=len(members);continue
        lon,lat=old[0][0]/10000,old[0][1]/10000
        sx=111195*math.cos(math.radians(lat))
        project=lambda p: ((p[0]-lon)*sx,(p[1]-lat)*111195)
        prior=[project((x/10000,y/10000)) for x,y in old]
        length=path_length(prior)
        if not 5000<=length<=80000:
            report["outside_length_scope"]+=len(members);continue
        acceptable=[(legs,i,secs) for legs,i,secs in members if 60<=secs<=3600 and length/secs<=110]
        report["implausible_runtime"]+=len(members)-len(acceptable)
        if not acceptable:
            continue
        starts=[i for i in o["candidates"] if math.dist(project(graph.nodes[i]),prior[0])<=180]
        ends=[i for i in d["candidates"] if math.dist(project(graph.nodes[i]),prior[-1])<=180]
        if not starts or not ends:
            report["unanchored"]+=len(acceptable);continue
        xs,ys=zip(*old)
        bounds=(min(xs)/10000-.009,min(ys)/10000-.009,max(xs)/10000+.009,max(ys)/10000+.009)
        edges=list(graph.local_edges(*bounds,project,highspeed_only))
        projected={k:project(graph.nodes[k]) for k in {x for edge in edges for x in edge[:2]}}
        routed,reason=choose_supported_route(prior,projected,edges,starts,ends)
        if not routed:
            report[reason]+=len(acceptable)
            continue
        new_length=path_length(routed)
        viable=[(legs,i) for legs,i,secs in acceptable if new_length/secs<=110]
        report["implausible_runtime"]+=len(acceptable)-len(viable)
        if not viable:
            continue
        if vertex_count+len(routed)>max_vertices:
            report["not_screened_output_budget"]+=len(viable)
            continue
        report["corrected"]+=len(viable)
        if len(old)>6:
            report["corrected_from_dense"]+=len(viable)
        vertex_count+=len(routed)
        index=len(paths)+len(pending)
        packed=[[round((x/sx+lon)*10000,3),round((y/111195+lat)*10000,3)] for x,y in routed]
        pending.append((index,packed,viable))
        meta[str(index)]={"source":"osm-inferred","networkVersion":graph.version,"corridor":"铁路网连通径路（非官方）"}
    report["not_screened_budget"]=sum(len(x[1]) for x in ordered[max_shapes:])
    # No partially corrected snapshot without provenance if a late asset fails.
    for index,packed,viable in pending:
        paths.append(packed)
        for legs,i in viable:
            legs[i]=index
    return meta,report
