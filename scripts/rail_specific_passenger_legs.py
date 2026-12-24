"""Nine evidence-verified passenger corrections, bound to one exact graph.

Do not change the global routing weights, train grade, or shared station fields.
D195/196: the current full timetable and published service mileage, railway
engineering comparison of ordinary and high-speed Zhuzhou-Hengyang line, and
CR200J operation evidence establish the conventional 0001 corridor. The native
historical sparse source had falsely supported a route using a cargo bypass.
D76/78: Shaanxi transport yearbook documents separation of Ankang passenger and
freight corridors; these exact current paths entered ref6477 despite using the
passenger station anchor. Reconstruct the exact verified ordinary rail edges.
D90: keep the exact genuine Chenzhou passenger-station departure prefix
(38m from station), follow verified conventional route avoiding freight.
Z1288/Z1286/Z56/V458:
operator timetable changes and official island rail corridor notices establish
western high-speed 3059 use. The old station field was freight and included
0723. Both true platform routes have no geometrical ambiguity.
All other members of a routing group are unaffected. No synthetic geometry.
"""
import hashlib
import json
from pathlib import Path

PAYLOAD=json.loads(Path(__file__).with_suffix('.json').read_text(encoding='utf-8'))
VERSION=PAYLOAD['networkVersion']; MANIFEST=PAYLOAD['manifestSha256']
RULES={(r['code'],r['trainNo']):{**r,'line':tuple(tuple(x) for x in r['line'])} for r in PAYLOAD['rules']}

def path_digest(path):
    return hashlib.sha256(','.join(map(str,path)).encode('ascii')).hexdigest()

def prior_digest(points):
    return hashlib.sha256(json.dumps(points,separators=(',',':'),ensure_ascii=False).encode()).hexdigest()

def point_digest(points):
    return prior_digest([[round(x*10000,3),round(y*10000,3)] for x,y in points])

def service_digest(train,stations):
    if any(not 0<=i<len(stations) for i,*_ in train[2]):return None
    return prior_digest([train[0],train[4],[[list(stations[i][:2]),arrival,departure] for i,arrival,departure in train[2]]])

def verified_specific_passenger_legs(graph):
    if graph.version!=VERSION:return {}
    if hashlib.sha256((graph.root/'manifest.json').read_bytes()).hexdigest()!=MANIFEST:return {}
    return RULES

def select_specific_passenger_leg(*,rules,key,tr,index,limit,path,coords,historical,low,prior_points,prior_date,stations,matches,edges,nodes,geometry,route_points,follows_stop_order):
    r=rules.get((tr[0],tr[4]))
    if not r or key!=(r['line'][0],r['line'][1],r['profile']):return None
    if service_digest(tr,stations)!=r['scheduleSha'] or not 0<=index<len(tr[2])-1:return None
    p,_,depart=tr[2][index];q,arrive,_=tr[2][index+1]
    if arrive-depart!=r['runtime'] or not matches[p] or not matches[q]:return None
    if path_digest(path)!=r['oldEdgeSha'] or point_digest(coords)!=r['oldPointSha'] or low!=r['oldLow']:return None
    expected=r['oldHistoricalPriorSha']; available=r['availablePriorSha']
    if historical!=bool(expected) or (expected and expected!=available):return None
    if prior_date!=r['priorDate']:return None
    if available and (prior_points is None or prior_digest(prior_points)!=available):return None
    if not available and prior_points is not None:return None
    if sum(edges[i][2] for i in path)>limit or not follows_stop_order(tr,index,path,edges,matches):return None
    if r['fromNode'] not in matches[p][1] or r['toNode'] not in matches[q][1]:return None
    replacement=r['newEdges']
    if not replacement or any(not isinstance(i,int) or not 0<=i<len(edges) for i in replacement):return None
    if path_digest(replacement)!=r['newEdgeSha'] or len(set(replacement))!=len(replacement):return None
    length=sum(edges[i][2] for i in replacement)
    if round(length*1000)!=r['newLengthMillimeters'] or length>limit:return None
    pts=route_points(replacement,edges,nodes,geometry,{r['fromNode']},{r['toNode']})
    if not pts or point_digest(pts)!=r['newPointSha'] or not follows_stop_order(tr,index,replacement,edges,matches):return None
    return replacement,pts
