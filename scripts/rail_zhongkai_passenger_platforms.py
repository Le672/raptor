"""The two actual passenger arrival/departure rails at Zhongkai, not arbitrary sidings."""
import hashlib,json
from pathlib import Path
from rail_service_grades import read_asset
from rail_station_evidence_rebind import station_table

def verified_zhongkai_platform_scope(graph,stations,lines,project):
    data=json.loads(Path(__file__).with_name('rail-zhongkai-passenger-platforms.json').read_text(encoding='utf8'))
    data=station_table(graph,'rail-zhongkai-passenger-platforms.json') or data
    if graph.version!=data['graphVersion'] or hashlib.sha256((graph.root/'manifest.json').read_bytes()).hexdigest()!=data['graphManifestSHA']:return None
    if graph.manifest['graph']['sha256']!=data['graphSHA'] or graph.manifest['lineIdentity']['sha256']!=data['lineIdentitySHA']:return None
    rows=[(i,s) for i,s in enumerate(stations) if list(s)==data['station']]
    if len(rows)!=1 or graph.stations.get(data['station'][0])!=data['expectedIndex']:return None
    ident=read_asset(graph.root,graph.manifest['lineIdentity'])
    if ident.get('version')!=graph.version:return None
    ways={r[0]:r[2] for r in ident['ways']}; cache={}
    def check(rec,flags):
        eid=rec['edge']
        if not 0<=eid<len(graph.edges) or eid>=len(lines) or list(graph.edges[eid])!=rec['edgeRecord'] or graph.edges[eid][4]!=flags:return None
        if ways.get(rec['way'],[])!=rec['lineRefs']:return None
        desc=next((d for d in graph.manifest['geometry'] if d['first']<=eid<d['first']+d['count']),None)
        if not desc:return None
        k=desc['first']
        if k not in cache:cache[k]=read_asset(graph.root,desc)
        part=cache[k];off=eid-k;line=lines[eid];e=graph.edges[eid]
        if part['version']!=graph.version or part['first']!=k or part['osmWays'][off]!=rec['way'] or part['lines'][off]!=line or not line or tuple(line[0])!=tuple(graph.nodes[e[0]]) or tuple(line[-1])!=tuple(graph.nodes[e[1]]):return None
        return line
    opened={};groups=[];all_junctions=set();all_nodes=set()
    for chain in data['chains']:
        platform,approach,main=[chain[k] for k in ('platform','approach','parallelOperatingMain')]
        line=check(platform,3)
        if not line or not check(approach,3) or not check(main,1) or '3003' not in main['lineRefs']:return None
        p,a,m=[set(x['edgeRecord'][:2]) for x in (platform,approach,main)];shared=p&a
        if len(shared)!=1 or (p|a)-shared!=m or sorted(m)!=chain['junctionNativeNodes'] or [list(graph.nodes[n]) for n in sorted(m)]!=chain['junctionCoordinates'] or all_nodes&(p|a):return None
        all_nodes.update(p|a);all_junctions.update(m)
        j=platform['segment']
        if not 0<=j<len(line)-1 or [list(x) for x in line[j:j+2]]!=platform['segmentEndpoints']:return None
        q=project(data['station'][2:],line[j],line[j+1])
        if not q or list(q[2])!=platform['projected']:return None
        groups.append((q[0],platform['edge'],j,q[1],q[2]));opened.update({r['edge']:r['edgeRecord'] for r in (platform,approach)})
    if len(opened)!=4 or len(groups)!=2 or len(all_junctions)!=4:return None
    return {'stationIndex':rows[0][0],'station':data['station'],'edgeRecords':opened,'projections':groups}

def prepare_zhongkai_overlay(nodes,edges,lines,scope,splitter):
    """Open only the two independently proven platform tracks for stop jobs.

    Original graph remains closed, including subdivided pieces. No side track
    is ever usable by a through train or another station's route. The temporary
    operating overlay retains real topology, physical lengths and coordinates.
    """
    if not scope:return nodes,edges,lines,None,[]
    records=scope['edgeRecords'];projections=scope['projections']
    if len(records)!=4 or len(projections)!=2 or not set(x[1] for x in projections)<=records.keys():return nodes,edges,lines,None,[]
    if any(not 0<=i<len(edges) or list(edges[i])!=v or edges[i][4]!=3 for i,v in records.items()):return nodes,edges,lines,None,[]
    open_edges=list(edges)
    for i in records:open_edges[i]=(*open_edges[i][:4],1)
    new_nodes,opened,new_lines,anchors=splitter([scope['station']],{},nodes,open_edges,lines,exact_projections={0:projections})
    a=anchors.get(0,[])
    if len(a)!=2 or len(opened)!=len(edges)+2 or {tuple(new_nodes[x]) for x in a}!={v[4] for v in projections}:return nodes,edges,lines,None,[]
    base=list(opened)
    # The splitter preserves old edge IDs and appends exactly one piece per
    # verified virtual platform point. Both newly split pieces stay closed in base.
    for i in [*records,*range(len(edges),len(opened))]:base[i]=(*base[i][:4],3)
    return new_nodes,base,new_lines,opened,a
