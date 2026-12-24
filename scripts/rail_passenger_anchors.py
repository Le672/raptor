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

VERSION="202612232121-v1"
MANIFEST_SHA256="19e85ee3eb2221fab729758f893828e889414a538ee29851be77134a1eb40ce1"
RULES={'BIZ': {'name': '百色',
         'coordinate': [106.6607247, 23.8881479],
         'candidates': [198242, 198886, 198869, 198895, 198827, 198850],
         'lineName': '百色货车联络线',
         'ref': '1792',
         'relation': 19437235,
         'excluded': {198886: {'coordinate': [106.6607799, 23.8893486],
                               'incident': {115725: 718285014, 115726: 718285014}},
                      198895: {'coordinate': [106.6588372, 23.8910977],
                               'incident': {115764: 718320767, 115765: 718320767}}}},
 'AKY': {'name': '安康',
         'coordinate': [109.0122416, 32.7152639],
         'candidates': [550668, 550669, 550658, 154454, 76494, 76496],
         'lineName': '安康枢纽货车疏解线',
         'ref': '6477',
         'relation': 19796827,
         'excluded': {154454: {'coordinate': [109.0098965, 32.7172836],
                               'incident': {170731: 298112383, 170732: 298112383}},
                      76494: {'coordinate': [109.0107677, 32.7179029],
                              'incident': {170739: 298112390, 170740: 298112390}},
                      76496: {'coordinate': [109.0097378, 32.7178028],
                              'incident': {171014: 1105701984, 170734: 298112385}}}}}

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
    (('AKY', '安康'), ('WYY', '万源'), 0):('4d58e002e875d51eb601b03d1bed97d8bdbbe9e19c581bbaac057fde0247a377','13d1b84475f5667c132f58a278fcbaa3f36b29cae02eda1dc9c93a1ce82e8be1'),
    (('AKY', '安康'), ('HQY', '汉阴'), 0):('434151d167f505bb2ef7027970051ee5a7863b893ec4e195ff1225a1f59de15e','0b64f1f51e62c8465ea12362b71393e26908698906c3a2a645237a1291402b20'),
    (('BIZ', '百色'), ('FNM', '富宁'), 1):('1dfbd166f88c93d11f3efbd2547f609b21aac56d9766267a33ea8a58a73b73cd','a17d4ff94242cddd0387cbbba8c5eb56cffdd215048f45599131e0316c678f27'),
    (('BIZ', '百色'), ('GXM', '广南县'), 1):('069530fcc50688c28d49c7de7c43f82509fea007f091a74c209ccbf39e8770c1','dd96dd7d70d967e19d5efd74cbd54ce393bd9fd6206e4b5a6b4ed9adeca941f9'),
    (('FNM', '富宁'), ('BIZ', '百色'), 1):('8f6467e4b39b72539af8c6b9b73d86f80c899ee334be728ba0238415175370d1','e1c6b7c622e4594adb42c22e61e5ddae58354f5f61764d0be22186e1f939d747'),
    (('GXM', '广南县'), ('BIZ', '百色'), 1):('a24a4dfb9df5b82d77dab577960ba19c89259401280a23096b25439b6a4fcd04','95fb4684234ebffa2cea9f597b7b46e591b88f886d335f5e1cec9a0cd602232a'),
    (('AKY', '安康'), ('ZVY', '紫阳'), 0):('f16fb9e035f73d77b192557e6dcad4d85e1adde6edd8b62a49bf3d65645254af','2206ac82adba64688c61dfc54e99c6765fcbf89d0800f4a9d2570f6530f9ec76'),
    (('PZM', '普者黑'), ('BIZ', '百色'), 1):('501e149b227da12b92115c341f8d36c7648f337eb9b21c5bbd76738a02ee019a','ee4f7ccae6b7edbadc0a427662a83b75976782ad2e35006bf715649afb05fdfa'),
    (('WYY', '万源'), ('AKY', '安康'), 0):('f3bb2e07d09d63346bf96a8fbda8886db9bf8e30c2fc15259c08175d8d4d6f38','c3e6510f1a326e1bb4e656b26a7a0def32bb18810b337579c1f3da2eaeacdff9'),
    (('ZVY', '紫阳'), ('AKY', '安康'), 0):('4d22fa9542dc773412b226d3d46f37db3e9a343c2e93a8b21da71345993e6d4c','886a596dfdc61875c88435c3ffdee3c1f6a81bfa2f6c2edcee4dc72c09cba8d5'),
    (('BIZ', '百色'), ('KOM', '昆明南'), 1):('1047ca9faeab83c9683eeb98341dd3c1896485da55b52e96665d7e17c3b62059','c66319ee3c9ef22927ca9d6baa20dc429fcdb77bffdcaeea984e25a8f71a8727'),
    (('WYY', '万源'), ('AKY', '安康'), 1):('f3bb2e07d09d63346bf96a8fbda8886db9bf8e30c2fc15259c08175d8d4d6f38','c3e6510f1a326e1bb4e656b26a7a0def32bb18810b337579c1f3da2eaeacdff9'),
    (('AKY', '安康'), ('WYY', '万源'), 1):('4d58e002e875d51eb601b03d1bed97d8bdbbe9e19c581bbaac057fde0247a377','13d1b84475f5667c132f58a278fcbaa3f36b29cae02eda1dc9c93a1ce82e8be1'),
    (('AKY', '安康'), ('XDY', '西安东'), 1):('9daad4d406a819c6da6a6c37f25830839d81a3191c865a159305160a4707548a','f64f80918ec9bd9a398ab211b119c2f44c8af1a36ca7373701a0de22b793f92a'),
    (('HQY', '汉阴'), ('AKY', '安康'), 0):('16e913f0c9cbf465954897e39f8693412c958b8cac1570f3ca6534aff110594b','faccc33f8d359ae4119e0b1f23102114d95adb0833b4e9979a438f99c76b99da'),
    (('KOM', '昆明南'), ('BIZ', '百色'), 1):('e038114636605eb1b04220ecb7598a0cfa7fa04fa6a706c928eaa885f83427dd','6a37b1269ace4e8f90d00e982cfdc4d47e8cade6dde8e2236e46a02395e865f1'),
    (('RXW', '达州'), ('AKY', '安康'), 0):('f44f97d1f735baf7d14bd3dac9bb1a55062151ece236ef0565287039ee448547','f846da7fd334794656b6e0ba006d04f53e030df6054d47cf958e1098f31b954e'),
    (('ZOM', '珠琳'), ('BIZ', '百色'), 1):('81da016a3cffae701fafc4a061276397c6ee2112d6ff9e2cde8282fa4b64b5d1','fa39092cb3d4b7747585700740c74dbb53bf67f688df6beea8765b3e5c1d2e85'),
    (('AKY', '安康'), ('DZY', '大竹园'), 0):('8e0df9a47ee6faf8139b6bd581baa3a31fb4d185fa252b1fefa030f84ed5ae2a','87a2a60630bfbe99f94a9ea2fe6ed552e84b4694cc2aa5865cf390ef23003967'),
    (('DZY', '大竹园'), ('AKY', '安康'), 0):('3a165c1238af1c317bc2958e163e4801da2b8954db3a211f87085f9e5fcb960b','304aa9f7c65d81c5ccbbedcfcb71f3c120555798734dafd187f4a9fa428b152c'),
    (('SXY', '石泉县'), ('AKY', '安康'), 0):('c619c257e46ee0176960bfb640dd97761f911920c7e5530008b7f98e998bd69b','0a2438ee73fc98dfe06321e7585cf2075c171e1e66b100a5303f85c9a871ac67'),
    (('XDY', '西安东'), ('AKY', '安康'), 1):('b831d2508ddd5fd9e32cab5831c3120b1fb936d3c51b9fd3921d6a797a9d4514','0f577e94e266b3ffb96175a5741bb636eb18f9167c9643e6dcbbfab0e5263068'),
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
