"""Keep 84 proven Zhuzhou intercity trains on their actual passenger track.

Station names and codes are shared with conventional railway fields.
Hunan transport authority confirms both the city rail station opening and
separate ordinary railway/intercity fields:
https://jtt.hunan.gov.cn/xxgk/gzdt/szdt1/202101/t20210129_14303812.html
https://jtt.hunan.gov.cn/jtt/jjzdgz/wqzl/cyzl2023/szdt2022n/202301/t20230103_29173307.html
Existing 2014 work describes moving the separate freight track:
https://hn.rednet.cn/c/2014/04/28/3335306.htm

On the pinned railway graph, the wrong path for all 84 specific S train
identities uses 京广货车绕行线 and 京广线 instead of the city rail line.
Only exact current station field endpoints and exact two audited paths are
accepted. All other routes/ordinary train fields and graph edges are unchanged.
"""
import hashlib
from collections import defaultdict
from rail_service_grades import read_asset

VERSION="202612232121-v1"
MANIFEST_SHA256="19e85ee3eb2221fab729758f893828e889414a538ee29851be77134a1eb40ce1"
FIELDS={'ZZQ': {'name': '株洲',
         'coordinate': [113.151682, 27.838836],
         'candidates': [259180, 259179, 258118, 259178, 258148, 269740],
         'city': {269740: ([113.1522809, 27.8387973], {285964: 785611009, 285965: 785611009})}},
 'KVQ': {'name': '株洲南',
         'coordinate': [113.1628275, 27.7719839],
         'candidates': [4090, 259181, 172245, 172247, 172252, 336611],
         'city': {172245: ([113.1626319, 27.7737518], {285884: 638265654, 285885: 638265654}),
                  172247: ([113.1625767, 27.7737595], {285886: 638265655, 285887: 638265655})}}}
ROUTES={
    (('ZZQ', '株洲'), ('KVQ', '株洲南'), 1):('915fd6427740eb3ac2f6ecc12158ef35625e5736c412df033ad0615fae3ddaa3','47d0ae004ed9ae57baebbf51ce16c3ca9a6d18f96ba5055463881ce5ef17935c',frozenset([('S7001', '62000S700102'), ('S7007', '62000S700702'), ('S7009', '62000S700901'), ('S7015', '62000S701502'), ('S7801', '6n000S780105'), ('S7803', '6n000S780308'), ('S7805', '6n000S780505'), ('S7809', '6n000S780904'), ('S7813', '6n000S781301'), ('S7815', '6n000S781500'), ('S7817', '6n000S781702'), ('S7819', '6n000S781902'), ('S7821', '6n000S782104'), ('S7823', '6n000S782300'), ('S7827', '6n000S782700'), ('S7901', '62000S79010A'), ('S7903', '62000S79030F'), ('S7905', '62000S790509'), ('S7907', '62000S79070L'), ('S7909', '62000S79090A'), ('S7913', '62000S79130D'), ('S7915', '62000S79150G'), ('S7917', '62000S79170A'), ('S7919', '62000S791909'), ('S7925', '62000S792508'), ('S7927', '62000S79270C'), ('S7933', '62000S793309'), ('S7935', '62000S79350B'), ('S7937', '62000S793705'), ('S7939', '62000S79390A'), ('S7941', '62000S794108'), ('S7947', '62000S794708'), ('S7953', '62000S795309'), ('S7955', '62000S795508'), ('S7957', '62000S795705'), ('S7961', '62000S796105'), ('S7963', '62000S79630E'), ('S7965', '62000S796506'), ('S7969', '62000S79690E'), ('S7971', '62000S797103'), ('S7975', '62000S79750D'), ('S7979', '62000S797905')])),
    (('KVQ', '株洲南'), ('ZZQ', '株洲'), 1):('f21a98220397b6bfc464f572e1784918133e7dd520b5432be5f90c6aa6d6f8b5','280385fec67e828fab08e3aca79f9ad8828c2872496c3b726dab1a4239f3fa5c',frozenset([('S7004', '6n000S700401'), ('S7012', '6n000S701200'), ('S7016', '6n000S701601'), ('S7018', '6n000S701801'), ('S7802', '6n000S78020D'), ('S7804', '6n000S78040B'), ('S7808', '6n000S78080B'), ('S7810', '6n000S78100A'), ('S7812', '6n000S781207'), ('S7818', '6n000S781810'), ('S7904', '6n000S79040B'), ('S7906', '6n000S79060A'), ('S7908', '6n000S79080F'), ('S7910', '6n000S79100M'), ('S7914', '6n000S79140D'), ('S7916', '6n000S791608'), ('S7918', '6n000S79180B'), ('S7920', '6n000S79200A'), ('S7924', '6n000S79240D'), ('S7928', '6n000S79280G'), ('S7930', '6n000S793008'), ('S7934', '6n000S793408'), ('S7938', '6n000S79380I'), ('S7942', '6n000S79420A'), ('S7944', '6n000S794408'), ('S7946', '6n000S794609'), ('S7948', '6n000S794808'), ('S7950', '6n000S79500J'), ('S7954', '6n000S79540C'), ('S7956', '6n000S79560J'), ('S7958', '6n000S795808'), ('S7962', '6n000S79620E'), ('S7968', '6n000S796804'), ('S7970', '6n000S797007'), ('S7972', '6n000S797206'), ('S7974', '6n000S797406'), ('S7976', '6n000S797608'), ('S7978', '6n000S79780E'), ('S7980', '6n000S798007'), ('S7982', '6n000S798205'), ('S7984', '6n000S798404'), ('S7988', '6n000S798805')])),
}


def verified_intercity_fields(graph):
    if graph.version!=VERSION or hashlib.sha256((graph.root/"manifest.json").read_bytes()).hexdigest()!=MANIFEST_SHA256:return {}
    wanted_edges={e:w for f in FIELDS.values() for n,(_,es) in f["city"].items() for e,w in es.items()}
    edge_ways={}
    for desc in graph.manifest["geometry"]:
        selected=[e for e in wanted_edges if desc["first"]<=e<desc["first"]+desc["count"]]
        if not selected:continue
        part=read_asset(graph.root,desc)
        if part.get("version")!=VERSION or part.get("first")!=desc["first"]:return {}
        for e in selected:edge_ways[e]=part["osmWays"][e-desc["first"]]
    if edge_ways!=wanted_edges:return {}
    all_ids=read_asset(graph.root,graph.manifest["lineIdentity"])
    if all_ids.get("version")!=VERSION:return {}
    way_set=set(wanted_edges.values())
    typed={row[0] for row in all_ids["ways"] if row[0] in way_set and row[1:]==[["长株城际线"],["3064"],[6824013]]}
    if typed!=way_set:return {}
    watched={n for f in FIELDS.values() for n in f["city"]}
    incidence=defaultdict(set)
    for i,(a,b,*_) in enumerate(graph.edges):
        if a in watched:incidence[a].add(i)
        if b in watched:incidence[b].add(i)
    fields={}
    for code,f in FIELDS.items():
        record=graph.stations.get(code)
        if not record or any(record.get(key)!=f[key] for key in ("name","coordinate","candidates")):return {}
        for n,(coord,expected) in f["city"].items():
            if not 0<=n<len(graph.nodes) or tuple(graph.nodes[n])!=tuple(coord) or incidence[n]!=set(expected) or any(graph.edges[e][4]&30 for e in expected):return {}
        fields[code]=list(f["city"])
    return fields


def intercity_matches(stations,matches,fields):
    result=list(matches);changed=set()
    for i,(code,name,*_) in enumerate(stations):
        f=FIELDS.get(code)
        if not f or name!=f["name"] or not matches[i] or code not in fields:continue
        station,anchors=matches[i]
        if station.get("name")!=name or station.get("coordinate")!=f["coordinate"] or anchors!=f["candidates"]:continue
        result[i]=(station,fields[code]);changed.add(i)
    return result,changed


def eligible_intercity_group(key,train_identities):
    rule=ROUTES.get(key)
    return bool(rule and train_identities and set(train_identities)==rule[2] and len(train_identities)==len(rule[2]))


def route_fingerprint(path):
    return hashlib.sha256(",".join(map(str,path)).encode("ascii")).hexdigest()


def select_intercity_route(key,baseline,replacement,edges,nodes,geometry,old_start,old_end,new_start,new_end,route_points,distinct_alternate):
    expected=ROUTES.get(key);a,aa=baseline;b,bb=replacement
    if not expected or (route_fingerprint(a),route_fingerprint(b))!=expected[:2] or not set(b)<=set(bb):return baseline,False
    oldpts=route_points(a,edges,nodes,geometry,set(old_start),set(old_end));newpts=route_points(b,edges,nodes,geometry,set(new_start),set(new_end))
    if not oldpts or not newpts:return baseline,False
    delta=sum(edges[i][2] for i in b)-sum(edges[i][2] for i in a)
    if not 0<delta<=1000:return baseline,False
    if distinct_alternate(oldpts,aa,a,geometry) or distinct_alternate(newpts,bb,b,geometry):return baseline,False
    return replacement,True
