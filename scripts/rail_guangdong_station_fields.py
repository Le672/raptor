"""Precisely identified Guangzhou Baiyun / Huizhoubei passenger fields.

This is a graph-scoped code-specific routing index, not a same-name alias.
A whole national/intercity pair is accepted only when every station, native
stop and physical edge receipt matches. No service/yard track is opened.
"""
import hashlib,json
from pathlib import Path
from rail_service_grades import read_asset
from rail_station_evidence_rebind import station_table

def verify_field_pair(graph,rows,pair,edge_check,project):
    index={};groups={};corrections={};all_nodes=set()
    for code,record in pair.items():
        current=rows.get(code)
        if not current:return None
        i,station=current;old=[code,record['name'],*record['previousCoordinate']];new=[code,record['name'],*record['coordinate']]
        if list(station) not in (old,new) or graph.stations.get(code)!=record['expectedIndex']:return None
        candidates=[]
        for v in record['nativeNodes']:
            n=v['node']
            if n in all_nodes or not 0<=n<len(graph.nodes) or list(graph.nodes[n])!=v['coordinate'] or not v['edges']:return None
            if any(n not in e['edgeRecord'][:2] or not edge_check(e) for e in v['edges']):return None
            candidates.append(n);all_nodes.add(n)
        if not candidates:return None
        approved=[]
        for rec in record['projections']:
            line=edge_check(rec)
            if not line:return None
            j=rec['segment']
            if not 0<=j<len(line)-1 or [list(v) for v in line[j:j+2]]!=rec['segmentEndpoints']:return None
            q=project(record['coordinate'],line[j],line[j+1])
            if not q or list(q[2])!=rec['projected']:return None
            approved.append((q[0],rec['edge'],j,q[1],q[2]))
        if approved:
            if len(approved)!=len(record['projections']) or len({v[1] for v in approved})!=len(approved):return None
            groups[i]=approved
        index[code]={'name':record['name'],'coordinate':record['coordinate'],'candidates':candidates}
        if list(station)==old and old!=new:corrections[code]={'name':record['name'],'previous':record['previousCoordinate'],'corrected':record['coordinate'],'source':record['sources'][0],'reason':'同名综合交通枢纽国铁场与城际场分开，使用实际运营站台的独立公开位置证据'}
    return index,groups,corrections

def verified_guangdong_station_fields(graph,stations,lines,project):
    data=json.loads(Path(__file__).with_name('rail-guangdong-split-station-fields.json').read_text(encoding='utf8'))
    data=station_table(graph,'rail-guangdong-split-station-fields.json') or data
    if graph.version!=data['graphVersion'] or hashlib.sha256((graph.root/'manifest.json').read_bytes()).hexdigest()!=data['graphManifestSHA']:return {},{},{}
    if graph.manifest['graph']['sha256']!=data['graphSHA'] or graph.manifest['lineIdentity']['sha256']!=data['lineIdentitySHA']:return {},{},{}
    identity=read_asset(graph.root,graph.manifest['lineIdentity'])
    if identity.get('version')!=graph.version:return {},{},{}
    way_records={r[0]:r for r in identity['ways']};rows={s[0]:(i,s) for i,s in enumerate(stations)};shards={};cache={}
    def check(rec):
        e=rec['edge'];way=rec['way']
        if not 0<=e<len(graph.edges) or e>=len(lines) or graph.edges[e]!=rec['edgeRecord'] or graph.edges[e][4]&30:return None
        if way not in way_records or way_records[way][2]!=rec['lineRefs']:return None
        if e not in cache:
            desc=next((d for d in graph.manifest['geometry'] if d['first']<=e<d['first']+d['count']),None)
            if not desc:return None
            k=desc['first']
            if k not in shards:shards[k]=read_asset(graph.root,desc)
            part=shards[k];off=e-k;line=lines[e];ed=graph.edges[e]
            if part['version']!=graph.version or part['first']!=k or not line or part['lines'][off]!=line or tuple(line[0])!=tuple(graph.nodes[ed[0]]) or tuple(line[-1])!=tuple(graph.nodes[ed[1]]):return None
            cache[e]=(part['osmWays'][off],line)
        actual,line=cache[e];return line if actual==way else None
    index={};groups={};corrections={}
    for pair in data['pairs']:
        result=verify_field_pair(graph,rows,pair,check,project)
        if not result:continue
        idx,g,c=result;index.update(idx);groups.update(g);corrections.update(c)
    return index,groups,corrections
