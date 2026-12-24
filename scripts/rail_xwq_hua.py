"""Two missing C-train legs on the actual Xintang Guangshan passenger field.

The general station index represents Guangzhou-Shenzhen services. Do not
replace it. Open the confirmed north-side boarding rail only in a scoped
overlay for the two exact full-service itineraries, never in the base graph.
"""
import hashlib,json
from pathlib import Path
from rail_guard_rebind import require,resolve_certificate
from rail_station_evidence_rebind import rebind_nodes,remap_index,remap_receipt
from rail_specific_passenger_legs import service_digest,point_digest

DATA=Path(__file__).with_name('rail-xwq-hua-evidence.json')

def verify_xwq_graph_scope(graph):
    if not hasattr(graph,'root') or not hasattr(graph,'manifest') or graph.version=='202612212122-v1' or len(graph.version)!=15 or not graph.version.startswith('20') or not graph.version.endswith('-v1'):return None
    require('lineIdentity' in graph.manifest,'verified passenger station scope requires actual line identity')
    data=json.loads(DATA.read_bytes());cert=data['certificate'];sha=hashlib.sha256((graph.root/'manifest.json').read_bytes()).hexdigest()
    if graph.version==cert['networkVersion'] and sha==cert['manifestSha']:
        m={int(k):int(k) for k in cert['edges']};n={int(k):int(k) for k in cert['nodes']}
    else:
        m,_=resolve_certificate(graph,cert);n=rebind_nodes(graph,cert,m)
    for k,v in cert['indices'].items():require(graph.stations.get(k)==remap_index(v,n),f'{k}: Xintang Guangshan native field index changed')
    return data,m

def verified_xwq_hua_scope(graph,stations,lines,project):
    scope=verify_xwq_graph_scope(graph)
    if not scope:return None
    data,m=scope
    rec=data['platform'];remap_receipt(rec,graph,m,lines.__getitem__)
    e=rec['edge'];line=lines[e];a,b,meters,tag,flags=graph.edges[e]
    main=m[data['parallelMain']]
    require(flags==2 and graph.edges[main][4]==1 and set((a,b))==set(graph.edges[main][:2]),'Xintang verified passenger siding topology changed')
    j=rec['segment'];q=project(data['anchorCoordinate'],line[j],line[j+1])
    require(q and list(q[2])==rec['projected'],'Xintang verified boarding projection changed')
    rows=[i for i,s in enumerate(stations) if list(s)==data['station']]
    if len(rows)!=1:return None
    allowed={m[i] for i in data['scope']}
    require(len(allowed)==len(data['scope']) and e in allowed,'Xintang Guangshan route scope changed')
    for i in allowed:require(graph.edges[i][4]==2 if i==e else not graph.edges[i][4]&30,'Xintang verified route classification changed')
    return {'allowed':allowed,'opened':{e},'stationIndex':rows[0],'station':data['station'],'anchorStation':[*data['station'][:2],*data['anchorCoordinate']],'projection':(q[0],e,j,q[1],q[2]),'edgeRecord':list(graph.edges[e]),'rules':{(r['serviceSha'],r['legIndex']):r for r in data['rules']},'trainKeys':{(r['code'],r['trainNo']) for r in data['rules']}}

def prepare_xwq_scope(nodes,edges,lines,scope,splitter,split_origins):
    """Insert original-edge boarding point, while keeping all base pieces closed."""
    if not scope:return nodes,edges,lines,None
    e=scope['projection'][1]
    require(list(edges[e])==scope['edgeRecord'],'Xintang side track altered by unrelated split')
    temporary=list(edges);temporary[e]=(*edges[e][:4],0)
    nn,ee,ll,anchors=splitter([scope['anchorStation']],{},nodes,temporary,lines,exact_projections={0:scope['projection']},split_origins=split_origins)
    ids=anchors.get(0,[])
    require(len(ids)==1 and len(ee)==len(edges)+1 and tuple(nn[ids[0]])==scope['projection'][4],'Xintang boarding point not placed on original rail')
    ee[e]=(*ee[e][:4],2);ee[-1]=(*ee[-1][:4],2)
    return nn,ee,ll,ids[0]

def eligible_xwq_member(scope,tr,i,stations,key):
    if not scope or key[2]!=1 or (tr[0],tr[4]) not in scope['trainKeys']:return None
    r=scope['rules'].get((service_digest(tr,stations),i))
    if not r or tuple(key[0])!=tuple(r['from']) or tuple(key[1])!=tuple(r['to']):return None
    a,b=tr[2][i:i+2]
    return r if b[1]-a[2]==r['runtime'] else None

def validate_xwq_member(scope,tr,i,stations,key,limit,path,points,edges,ambiguous):
    r=eligible_xwq_member(scope,tr,i,stations,key)
    if not r or not path or not points or ambiguous:return False
    length=sum(edges[e][2] for e in path)
    return length<=limit and abs(length-r['length'])<0.05 and point_digest(points)==r['pointSha']
