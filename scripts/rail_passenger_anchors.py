"""Evidence-gated exclusion of freight-only stopping anchors, not rail edges.

Current graph's nearest-node index includes independently documented freight
bypass/technical-yard tracks for Baise and Ankang passenger stations. The
underlying railway geometry must remain intact; only the station candidates
are narrowed after all pinned identity/topology checks pass.

Sources:
Baise: railway engineering paper by the Nanning Bureau signal department:
https://m.fx361.com/news/2018/0209/19725076.html
Baise passenger/freight fields in railway environmental assessment:
https://www.6300.net/info/detail_232627.html
Ankang: official transport yearbook:
https://jtyst.shaanxi.gov.cn/static/home/nianjian/2018/07.pdf#page=8
"""
import hashlib
from collections import defaultdict
from rail_service_grades import read_asset

VERSION="202612212122-v1"
MANIFEST_SHA256="4c8b92a4c7330b81f351420d37b25951a9fd115b048f539f8e5677839c976bdf"
RULES={
    "BIZ":{
        "name":"百色","coordinate":[106.6607247,23.8881479],
        "candidates":[198269,198913,198896,198922,198854,198877],
        "lineName":"百色货车联络线","ref":"1792","relation":19437235,
        "excluded":{
            198913:{"coordinate":[106.6607799,23.8893486],"incident":{115702:718285014,115703:718285014}},
            198922:{"coordinate":[106.6588372,23.8910977],"incident":{115741:718320767,115742:718320767}},
        }},
    "AKY":{
        "name":"安康","coordinate":[109.0122416,32.7152639],
        "candidates":[550675,550676,550665,154474,76501,76503],
        "lineName":"安康枢纽货车疏解线","ref":"6477","relation":19796827,
        "excluded":{
            154474:{"coordinate":[109.0098965,32.7172836],"incident":{170705:298112383,170706:298112383}},
            76501:{"coordinate":[109.0107677,32.7179029],"incident":{170713:298112390,170714:298112390}},
            76503:{"coordinate":[109.0097378,32.7178028],"incident":{170708:298112385,170988:1105701984}},
        }},
}

def restrict_station_index(indexed,nodes,edges,edge_ways,identities,rules=RULES):
    """Only remove a node whose entire incident graph is verified freight."""
    watched={n for rule in rules.values() for n in rule["excluded"]}
    incidence=defaultdict(set)
    for i,(u,v,*_) in enumerate(edges):
        if u in watched:incidence[u].add(i)
        if v in watched:incidence[v].add(i)
    result=dict(indexed);removed=0
    for code,rule in rules.items():
        indexed_station=indexed.get(code)
        if not indexed_station or any(indexed_station.get(k)!=rule[k] for k in ("name","coordinate","candidates")):
            continue
        rejected=rule["excluded"]
        survivors=[n for n in indexed_station["candidates"] if n not in rejected]
        if not survivors or not set(rejected)<=set(indexed_station["candidates"]):
            continue
        for n,details in rejected.items():
            expected=details["incident"]
            if not 0<=n<len(nodes) or tuple(nodes[n])!=tuple(details["coordinate"]) or incidence[n]!=set(expected):
                break
            for eid,wid in expected.items():
                identity=identities.get(wid)
                if edge_ways.get(eid)!=wid or not identity or identity[1]!=[rule["ref"]] or identity[2]!=[rule["relation"]] or (rule.get("lineName") and rule["lineName"] not in identity[0]) or edges[eid][4]!=0:
                    break
            else:
                continue
            break
        else:
            result[code]={**indexed_station,"candidates":survivors};removed+=len(rejected)
    return (result,removed) if removed else (indexed,0)


def passenger_station_index(graph):
    """Read existing integrity-verified assets; never alter original graph."""
    if graph.version!=VERSION or hashlib.sha256((graph.root/"manifest.json").read_bytes()).hexdigest()!=MANIFEST_SHA256:
        return graph.stations,0
    required={eid for rule in RULES.values() for n in rule["excluded"].values() for eid in n["incident"]}
    requested_ways={w for rule in RULES.values() for n in rule["excluded"].values() for w in n["incident"].values()}
    edge_ways={}
    for desc in graph.manifest["geometry"]:
        subset=[eid for eid in required if desc["first"]<=eid<desc["first"]+desc["count"]]
        if not subset:continue
        part=read_asset(graph.root,desc)
        if part.get("version")!=VERSION or part.get("first")!=desc["first"]:
            return graph.stations,0
        for i in subset:edge_ways[i]=part["osmWays"][i-desc["first"]]
    identity=read_asset(graph.root,graph.manifest["lineIdentity"])
    if identity.get("version")!=VERSION:return graph.stations,0
    identities={way[0]:way[1:] for way in identity["ways"] if way[0] in requested_ways}
    if set(edge_ways)!=required or set(identities)!=requested_ways:
        return graph.stations,0
    return restrict_station_index(graph.stations,graph.nodes,graph.edges,edge_ways,identities)


# Exact original and replacement ordered edge fingerprints of the 22 verified
# passenger corridors. This permits corrected endpoint routing only when the
# original path demonstrably uses a false freight-only station anchor. Other
# existing correct routes and their uncertainty assessments remain unchanged.
VERIFIED_PASSENGER_CORRIDORS={
    (('AKY', '安康'), ('WYY', '万源'), 0):('26531d864de9c62b0503d95fbc2d8cb97adb9bb77fcbbea603969f0f29db5296','e82143a8a79ba73031c8c23a68437df57b512f66ccb95b95667d6bc3594dda64'),
    (('AKY', '安康'), ('HQY', '汉阴'), 0):('3051f82de4350bf4c2a9b8b9fb78a30d48f474972243749e6f0192103b082f59','741da6ec74561018f678cbc7876fa418d486caf7d2ae3abe8abe22e492aecf06'),
    (('BIZ', '百色'), ('FNM', '富宁'), 1):('1e54b4eb30292841f89a70596e5a9d30b50fddf7bdfbfc4a3a36a8c0c29ebad1','f498aae03e8879912fcdf5e7bb907fa7aad9dd9eac4f58b6feadbf4f6d464b42'),
    (('BIZ', '百色'), ('GXM', '广南县'), 1):('1eebc76627183277079562364ef6af300c81f519f7d7f3a9c8c221f5766a5601','6d9e38c83f7bea539a040bc75685f81851ca98d2739bb4af55ae7cd793ee88e6'),
    (('FNM', '富宁'), ('BIZ', '百色'), 1):('bb37d60e656c90a11d9fe8f0a13e410492c21449d87599521e013ecfd7c42755','d6e2d40cee04d2f67f9691b249854b5f8aca075d17958f104b8c6bc7a61f1d3e'),
    (('GXM', '广南县'), ('BIZ', '百色'), 1):('f37ed700894e65f2d8595c9e631ed5b958b3c9389c3abacf1a204b87e15cbdf7','08e164039346161570494c6782d63dc0c941772d75c45788fdafbe939126df96'),
    (('AKY', '安康'), ('ZVY', '紫阳'), 0):('68cd7158c10e393d198b5eadca191f390b8af62d8372e51ca0d487f34d96752e','5ed10f6ce92c22371e78bf03dfc5749d90f1557affcda475f21dc58cb422c14b'),
    (('PZM', '普者黑'), ('BIZ', '百色'), 1):('71d44bae88b8d9947901ce03574e7a0f8ad05689956d86972146aa9a9da95abe','2e3986263ffa73ad78372505fc37853c31d88f3d600a37af71e49cd7c60a661e'),
    (('WYY', '万源'), ('AKY', '安康'), 0):('fe3dd5f8d3d32d5de9ba0b255f4b9d98117460779ca3e6518b1436fb928642a6','2b1c62c47cb38db0aa9830d14de45e0f8901160880531d5b51f90f1797d24350'),
    (('ZVY', '紫阳'), ('AKY', '安康'), 0):('696ea051c3c1447938753b3384c85e8339e840cd404ef2620d08a1d96b29f344','6a39204fb895d85e435f315a63ed7621f5896a17d87cc8f1a07145c8ea5a6da8'),
    (('BIZ', '百色'), ('KOM', '昆明南'), 1):('b92b5c99bb82b8f23dd2884832f343bcaa48f95f981c50edc749f8400e09cb1d','92fa98e978d0032588ae1481cbfffd62ba6e72a33cde7b6782f60ae9af7d8a85'),
    (('WYY', '万源'), ('AKY', '安康'), 1):('fe3dd5f8d3d32d5de9ba0b255f4b9d98117460779ca3e6518b1436fb928642a6','2b1c62c47cb38db0aa9830d14de45e0f8901160880531d5b51f90f1797d24350'),
    (('AKY', '安康'), ('WYY', '万源'), 1):('26531d864de9c62b0503d95fbc2d8cb97adb9bb77fcbbea603969f0f29db5296','e82143a8a79ba73031c8c23a68437df57b512f66ccb95b95667d6bc3594dda64'),
    (('AKY', '安康'), ('XDY', '西安东'), 1):('64cadf6d93b841ac73b92cd4f1239353d56350163dbcc503abd674ff476155c8','06601a9ea0ae6868652b2b7ab64a4a8900ad147826b640a47a61977e5633ad78'),
    (('HQY', '汉阴'), ('AKY', '安康'), 0):('094986ddfbd57a388870c3eca7c966356e53a7de94f4c15bdea2a65856669183','f95fbb75e52a0780f697b89e7e387fa6440c0e459754983baf4935a5c83215db'),
    (('KOM', '昆明南'), ('BIZ', '百色'), 1):('99afcb76395ba9c93196291c2d0c0967e9b764792e61518cf1276742a7f2976e','0f6cf5d54e86c076ec1afe865b4689dc90e17db6d597000f7c7ff97cb648756c'),
    (('RXW', '达州'), ('AKY', '安康'), 0):('c2ae88ec1637e8226eb3c991d7b68d515be836dde070321a9db8d7aa8c9a4d8c','b61435e570c3e7d7d2db80696de92ed1cc19202f20730844a5360d999745afeb'),
    (('ZOM', '珠琳'), ('BIZ', '百色'), 1):('8ba258b522beb27991cf5338c8f55b65c33dbb21a92ec0ce052c5cc8a0624805','b310904638233f47471481cac1c760b12e33a492b57d6ef0a1a144afc5b34e45'),
    (('AKY', '安康'), ('DZY', '大竹园'), 0):('3206db3033f51c91ca937e5b24ec112ec0ff63e0398af039c844aba743b0aa40','6184c48a092a778ee171bd22380f4b2941d176ff07e509f7bd313d4f3b498cce'),
    (('DZY', '大竹园'), ('AKY', '安康'), 0):('e89d867e5b8083cd2b084eb72156088cfbcfe47ecadaf30cd92b5a57cf74d17c','1f99b9f8aa643f6392c87fac7d3a2a8c7d5c874e4c47becc2cae7351baa489bb'),
    (('SXY', '石泉县'), ('AKY', '安康'), 0):('077dc3349e61305a27c6ed7f1e12ca2b201bb12fe49c0db4a6e9ccba4777f871','bf251b793d168db599d0e91a7e776e1da4d1a4ad43c0e2e86193b30f1a67f420'),
    (('XDY', '西安东'), ('AKY', '安康'), 1):('3341edaaddce3cbe6e64c99e91343c14a3056c582f86b57abd1ed616feaaf111','a5509b20fbc3e7a6c95d6b7de5ee9ebea1ac88dc34c47425f04b4167e83cb22f'),
}


def route_fingerprint(path):
    return hashlib.sha256(",".join(map(str,path)).encode("ascii")).hexdigest()


def restrict_routing_matches(stations,matches,restricted_index):
    result=list(matches); changed=set()
    for i,(code,name,*_) in enumerate(stations):
        rule=RULES.get(code)
        if not rule or name!=rule["name"] or not matches[i]:continue
        original,anchors=matches[i]
        item=restricted_index.get(code)
        if not item or item.get("name")!=name or item.get("coordinate")!=rule["coordinate"] or original.get("name")!=name or anchors!=rule["candidates"]:
            continue
        survivors=[n for n in anchors if n in item["candidates"]]
        if survivors and set(anchors)-set(survivors)==set(rule["excluded"]):
            result[i]=(original,survivors);changed.add(i)
    return result,changed


def select_verified_passenger_route(key,baseline,replacement,edges,nodes,geometry,old_start,old_end,new_start,new_end,route_points,distinct_alternate):
    expected=VERIFIED_PASSENGER_CORRIDORS.get(key)
    old_ids,old_alt=baseline;new_ids,new_alt=replacement
    if not expected or (route_fingerprint(old_ids),route_fingerprint(new_ids))!=expected:
        return baseline,False
    if not old_ids or not new_ids or not set(new_ids)<=set(new_alt):return baseline,False
    lost_start=set(old_start)-set(new_start);lost_end=set(old_end)-set(new_end)
    old_first=set(edges[old_ids[0]][:2]);old_last=set(edges[old_ids[-1]][:2])
    if not (old_first&lost_start or old_last&lost_end):return baseline,False
    old_points=route_points(old_ids,edges,nodes,geometry,set(old_start),set(old_end))
    new_points=route_points(new_ids,edges,nodes,geometry,set(new_start),set(new_end))
    if not old_points or not new_points:return baseline,False
    delta=sum(edges[i][2] for i in new_ids)-sum(edges[i][2] for i in old_ids)
    if abs(delta)>800:return baseline,False
    if not distinct_alternate(old_points,old_alt,old_ids,geometry) and distinct_alternate(new_points,new_alt,new_ids,geometry):return baseline,False
    return replacement,True
