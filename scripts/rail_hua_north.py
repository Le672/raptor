"""Verified Jinggang mainline recovery for the exact missing HUA G-train legs.

The railway opening and real crossover OSM receipts establish the physical
corridor. The ordinary route graph stays unchanged. This separate edge view
exists only for the precise full-service identities and adjacent stop legs.
"""
import hashlib,json
from pathlib import Path
from rail_guard_rebind import require,resolve_certificate
from rail_station_evidence_rebind import rebind_nodes,remap_index
from rail_specific_passenger_legs import service_digest,point_digest
from rail_service_grades import physical_distance
DATA=Path(__file__).with_name('rail-hua-north-evidence.json')

def verified_hua_north_scope(graph):
    if not hasattr(graph,'root') or not hasattr(graph,'manifest') or graph.version=='202612212122-v1' or len(graph.version)!=15 or not graph.version.startswith('20') or not graph.version.endswith('-v1'):return None
    require('lineIdentity' in graph.manifest,'verified passenger station scope requires actual line identity')
    data=json.loads(DATA.read_bytes());cert=data['certificate']
    sha=hashlib.sha256((graph.root/'manifest.json').read_bytes()).hexdigest()
    if graph.version==cert['networkVersion'] and sha==cert['manifestSha']:
        mapping={int(k):int(k) for k in cert['edges']}
        nodes={int(k):int(k) for k in cert['nodes']}
    else:
        mapping,_=resolve_certificate(graph,cert);nodes=rebind_nodes(graph,cert,mapping)
    for k,v in cert['indices'].items():
        require(graph.stations.get(k)==remap_index(v,nodes),f'{k}: Jinggang native station index changed')
    allowed={mapping[i] for i in data['scope']};opened={mapping[i] for i in data['crossovers']}
    require(len(allowed)==len(data['scope']) and len(opened)==4 and opened<=allowed,'Jinggang corridor scope mismatch')
    for e in allowed:
        flags=graph.edges[e][4]
        require(flags==2 if e in opened else not flags&30,'Jinggang corridor operating edge class changed')
    return {'allowed':allowed,'opened':opened,'rules':{(r['serviceSha'],r['legIndex']):r for r in data['rules']},'trainKeys':{(r['code'],r['trainNo']) for r in data['rules']}}

def hua_overlay(edges,scope,split_origins):
    """Open four exact real crossovers and exclude every noncorridor edge."""
    if not scope:return None
    allowed,opened=scope['allowed'],scope['opened']
    out=[]
    for i,e in enumerate(edges):
        original=split_origins.get(i,i)
        flags=e[4]
        if original in opened:
            require(flags==2,'Jinggang crossover flags changed')
            flags &= ~2
        elif original not in allowed:
            flags |= 2
        out.append(e if flags==e[4] else (*e[:4],flags))
    return out

def eligible_hua_member(scope,tr,i,stations,key):
    if not scope or key[2]!=2 or (tr[0],tr[4]) not in scope['trainKeys']:return None
    r=scope['rules'].get((service_digest(tr,stations),i))
    if not r or tuple(key[0])!=tuple(r['from']) or tuple(key[1])!=tuple(r['to']):return None
    a,b=tr[2][i:i+2]
    if b[1]-a[2]!=r['runtime']:return None
    return r

def validate_hua_member(scope,tr,i,stations,key,limit,path,points,edges,ambiguous):
    r=eligible_hua_member(scope,tr,i,stations,key)
    if not r or not path or not points or ambiguous:return False
    # Never relax the existing timetable limit, stop order, or exact point
    # identity. A physically different route from this reviewed candidate
    # cannot silently appear after re-binding or a timetable refresh.
    length=sum(edges[e][2] for e in path)
    return length<=limit and abs(length-r['length'])<0.05 and point_digest(points)==r['pointSha']
