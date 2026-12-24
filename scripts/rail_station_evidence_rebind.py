"""Exact station evidence migration: neither proximity nor a same-named way is evidence."""
import copy, json, hashlib
from pathlib import Path
from collections import defaultdict
from functools import lru_cache
from rail_guard_rebind import require,digest,point,edge_signature,resolve_certificate
from rail_service_grades import read_asset

FILES=('rail-duck-line-anchor-evidence.json','rail-verified-multi-station-projections.json','rail-guangdong-split-station-fields.json','rail-zhongkai-passenger-platforms.json')
HERE=Path(__file__).parent
CERT=HERE/'rail-station-stable-evidence-certificate.json'
def source():
    import rail_missing_geometry as m
    data={f:json.loads((HERE/f).read_bytes()) for f in FILES}
    data['old17']={k:sorted(v) for k,v in m.PROJECTION_CURRENT_EDGE_EVIDENCE.items()}
    data['old17Evidence']={k:m.STATION_EVIDENCE[k] for k in data['old17']}
    return data

def receipts(v):
    if isinstance(v,dict):
        if {'edge','way','edgeRecord'}<=v.keys():yield v
        for x in v.values():yield from receipts(x)
    elif isinstance(v,list):
        for x in v:yield from receipts(x)

def station_indices(base):
    a,b,c,d=map(base.get,FILES)
    out={k:None for k in a['records']}
    out.update({k:v['expectedIndex'] for k,v in b['records'].items()})
    for pair in c['pairs']:out.update({k:v['expectedIndex'] for k,v in pair.items()})
    out[d['station'][0]]=d['expectedIndex']
    return out

def build_certificate(graph,base):
    ids={r['edge'] for f in FILES for r in receipts(base[f])}
    ids.update(e for ee in base['old17'].values() for e in ee)
    # Watch every audited platform/approach/projection endpoint, including
    # all excluded native station candidates and every adjoining edge.
    indices=station_indices(base)
    for k in base['old17']:indices.setdefault(k,graph.stations.get(k))
    require(all(graph.stations.get(k)==v for k,v in indices.items()),'reference station index mismatch')
    nodes={n for e in ids for n in graph.edges[e][:2]}
    nodes.update(n for v in indices.values() if v for n in v['candidates'])
    for pair in base[FILES[2]]['pairs']:
        nodes.update(n['node'] for r in pair.values() for n in r['nativeNodes'])
    incident={n:[] for n in nodes}
    for e,record in enumerate(graph.edges):
        for n in set(record[:2])&nodes:incident[n].append(e);ids.add(e)
    records={}
    for desc in graph.manifest['geometry']:
        candidates=[e for e in ids if desc['first']<=e<desc['first']+desc['count']]
        if not candidates:continue
        shard=read_asset(graph.root,desc)
        require(shard['version']==graph.version and shard['first']==desc['first'],'reference geometry integrity')
        for e in candidates:
            i=e-shard['first'];way=shard['osmWays'][i];line=shard['lines'][i]
            records[str(e)]=[way,edge_signature(graph.nodes,graph.edges[e],way,line)]
    require(set(map(int,records))==ids,'incomplete station edge evidence')
    ways={v[0] for v in records.values()}
    ident=read_asset(graph.root,graph.manifest['lineIdentity'])
    refs={r[0]:r[1:] for r in ident['ways'] if r[0] in ways}
    for f in FILES:
        for r in receipts(base[f]):
            require(r['edgeRecord']==graph.edges[r['edge']] and records[str(r['edge'])][0]==r['way'],'reference receipt mismatch')
    return {'networkVersion':graph.version,'manifestSha':hashlib.sha256((graph.root/'manifest.json').read_bytes()).hexdigest(),'sourceSha':digest(base),'edges':records,'wayIdentity':{str(w):digest(refs.get(w)) for w in ways},'orderedPaths':{},'pathEndpoints':{},'nodes':{str(n):[graph.nodes[n],incident[n]] for n in sorted(nodes)},'indices':indices}

def rebind_nodes(graph,cert,mapped):
    out={}
    watchers={}
    for key,(coord,incident) in cert['nodes'].items():
        old=int(key);want={mapped[e] for e in incident}
        require(want,'unconnected certified node')
        cand=set.intersection(*(set(graph.edges[e][:2]) for e in want))
        cand={n for n in cand if point(graph.nodes[n])==point(coord)}
        require(len(cand)==1,f'changed/ambiguous station topology at {key}')
        n=cand.pop();out[old]=n;watchers[n]=want
    require(len(set(out.values()))==len(out),'noninjective station mapping')
    observed=defaultdict(set)
    for e,record in enumerate(graph.edges):
        for n in set(record[:2])&watchers.keys():observed[n].add(e)
    require(all(observed[n]==v for n,v in watchers.items()),'complete station incident topology changed')
    return out

def remap_index(v,nodes):
    if v is None:return None
    return {**v,'candidates':[nodes[n] for n in v['candidates']]}

def remap_receipt(r,graph,mapped,geometry):
    e=mapped[r['edge']]
    r['edge']=e;r['edgeRecord']=list(graph.edges[e])
    if 'segment' in r:
        ends=[tuple(p) for p in r['segmentEndpoints']];line=geometry(e)
        matches=[i for i,(a,b) in enumerate(zip(line,line[1:])) if [tuple(a),tuple(b)] in (ends,ends[::-1])]
        require(len(matches)==1,'station projection segment changed or ambiguous')
        j=matches[0];r['segment']=j;r['segmentEndpoints']=[list(p) for p in line[j:j+2]]

def remap_tables(graph,cert,base,mapped,nodes,geometry):
    require(digest(base)==cert['sourceSha'],'station evidence source changed')
    for k,v in cert['indices'].items():
        require(graph.stations.get(k)==remap_index(v,nodes),f'{k}: precise indexed station candidate identity changed')
    result=copy.deepcopy(base)
    for f in FILES:
        data=result[f]
        for r in receipts(data):remap_receipt(r,graph,mapped,geometry)
        data['graphVersion']=graph.version
        data['graphManifestSHA']=hashlib.sha256((graph.root/'manifest.json').read_bytes()).hexdigest()
        data['lineIdentitySHA']=graph.manifest['lineIdentity']['sha256']
        if 'graphSHA' in data:data['graphSHA']=graph.manifest['graph']['sha256']
    for v in result[FILES[1]]['records'].values():v['expectedIndex']=remap_index(v['expectedIndex'],nodes)
    for pair in result[FILES[2]]['pairs']:
        for v in pair.values():
            v['expectedIndex']=remap_index(v['expectedIndex'],nodes)
            for n in v['nativeNodes']:n['node']=nodes[n['node']]
    for chain in result[FILES[3]]['chains']:
        chain['junctionNativeNodes']=sorted(nodes[n] for n in chain['junctionNativeNodes'])
        chain['junctionCoordinates']=[list(graph.nodes[n]) for n in chain['junctionNativeNodes']]
    result['old17']={k:sorted(mapped[e] for e in v) for k,v in base['old17'].items()}
    return result

def verify_station_evidence_scope(graph):
    """Return complete tables, or fail the release; reference graph is immutable."""
    if not hasattr(graph,'root') or not hasattr(graph,'manifest') or graph.version=='202612212122-v1' or len(graph.version)!=15 or not graph.version.startswith('20') or not graph.version.endswith('-v1'):return None
    require('lineIdentity' in graph.manifest,'verified passenger station scope requires actual line identity')
    # Cached only until the caller starts splitting this instance's graph.
    cached=getattr(graph,'_station_evidence_certified',None)
    if cached is not None:return cached
    base=source();cert=json.loads(CERT.read_bytes())
    require(digest(base)==cert['sourceSha'],'station certificate source coverage changed')
    sha=hashlib.sha256((graph.root/'manifest.json').read_bytes()).hexdigest()
    if graph.version==cert['networkVersion'] and sha==cert['manifestSha']:
        result=base
    else:
        mapped,_=resolve_certificate(graph,cert);nodes=rebind_nodes(graph,cert,mapped)
        by_edge={}
        for desc in graph.manifest['geometry']:
            eids=[e for e in mapped.values() if desc['first']<=e<desc['first']+desc['count']]
            if eids:
                part=read_asset(graph.root,desc)
                for e in eids:by_edge[e]=part['lines'][e-desc['first']]
        result=remap_tables(graph,cert,base,mapped,nodes,by_edge.__getitem__)
    graph._station_evidence_certified=result
    return result

def station_table(graph,name):
    result=verify_station_evidence_scope(graph)
    return result[name] if result else None
