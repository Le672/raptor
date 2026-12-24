"""Reject 51 independently audited false historic Wuhan cargo connector priors.

No geometry is copied or synthesized, no global line weight altered. The
official Han-Yi passenger mainline connects Hankou to the four exact existing
passenger stations. The separate Wujiashan freight connector was commissioned
for the container yard. In the 2026-12-20 native timetable's sparse paths
the existing prior-fitting algorithm incorrectly reroutes these exact 51
train identities via 6.873km of that freight connector. The primary current
real-rail path is entirely Han-Yi route 3005. Reject only when the current
published graph, dated sparse historical coordinates, original selected
wrong edge sequence, replacement primary edge sequence, station identities,
profile and train identity all exactly match the audited evidence.

https://fgw.wuhan.gov.cn/xwzx/fgyw/202001/t20200115_857809.html
https://www.hbbidcloud.cn/hubei/jyxx/004001/004001004/20260303/77d7e1bc-1cc7-4939-8608-570c60fe1b5e.html
https://news.cntv.cn/china/20120108/105482.shtml
"""
import hashlib
import json

VERSION="202612232121-v1"
MANIFEST_SHA256="19e85ee3eb2221fab729758f893828e889414a538ee29851be77134a1eb40ce1"
RULES={
    (('HKN', '汉口'), ('HAN', '宜昌东'), 1):('e0e2bb16c7a9de8f39cf3acd15daf945227e126c2d8339cfcdc04cf5954fa4a3','18c89ed2d4a02b09357de2872c2651563f746c794703d443d56cec34707154e5','acf567d69398f54f34f5e12aa10b4acbd3b0c3786c081087272da196fe5a4a03',frozenset([('D49', '2400000D4907'), ('D5991', '39000D59910F'), ('D95', '2400000D9502'), ('D952', '550000D95204'), ('D956', '550000D956A0')])),
    (('HKN', '汉口'), ('QJN', '潜江'), 1):('250390d48bf013819a6a703909d41094f706be5e3a4938fd776620e98a740620','fe2038a36d9c17202649a90015e8f0fca9555fe669520827a02d9fca5c2ae03d','c45404ee5b9ae8faf840f89be630ee781cc8e12f52626f921e5824e5962d2970',frozenset([('D2259', '39000D22590P'), ('D2272', '54000D227202'), ('D2376', '58000D23760N'), ('D3076', '55000D307604'), ('D5963', '39000D596309'), ('D5995', '39000D599505'), ('D5999', '39000D599905'), ('D631', '390000D63104'), ('D7065', '39000D706551')])),
    (('HKN', '汉口'), ('HCN', '汉川'), 1):('c4ebce50296f703cd2963aa17c5112d8b7d945f27fdae49bbe7858d6e227fceb','7dd19cdcfb8bde0c5f68656bda4c8807091d7e797571acd5dcf1478e291daf9a','17367019e2c18ede6e88a93b7b6ba39048c406e1cec25c37751fc673e0e82c49',frozenset([('D2196', '5e000D21960C'), ('D2222', '56000D22220C'), ('D2232', '5n000D223217'), ('D2262', '56000D226208'), ('D2277', '39000D227706'), ('D3056', '55000D305606'), ('D5201', '39000D520107'), ('D5782', '39000D57820C'), ('D5811', '39000D581104'), ('D5846', '4e000D584601'), ('D5941', '39000D59410B'), ('D5971', '39000D59710A'), ('D618', '4e0000D6180A')])),
    (('HCN', '汉川'), ('HKN', '汉口'), 1):('a4da79c5c020ad075508562244342f9de33da7452ea4285d1a0188377504ad4e','bbdaa057d234f7497cfbc1b1bf71220c5f181e7e2623a5594468b26212a13a29','1c4f34b508fd9467ccee90a1e2916a0581b0fe149285317576e08996cacf04e5',frozenset([('D2274', '77000D227404'), ('D3078', '76000D307808'), ('D3254', '77000D32540B'), ('D5202', '39000D52020H'), ('D5962', '42000D59620E'), ('D5972', '42000D59720C'), ('D5992', '42000D59920I'), ('D7066', '42000D70660Q')])),
    (('HAN', '宜昌东'), ('HKN', '汉口'), 1):('799517987eacd3fe67bb85b2ccdd15f252b73ee7f843761f8b3464844890c766','3ae5e20d8d0420617252b389fffa7a5640b81112087a96b5a0e12e03254f4f80','4f70bb472581a4f5820e0ae1ece5a6889716c60739b03f6549283fc6491ff48a',frozenset([('D5976', '42000D597600'), ('D954', '760000D95406'), ('D958', '770000D9580H'), ('D96', '7700000D9601')])),
    (('XAN', '仙桃西'), ('HKN', '汉口'), 1):('b8c5daa6afa2049ba7092fb3ee2f3509fbcddc267fdc51231c4a7fa2cc42eee2','3c120874738cef5c24d8045b45fbb48cc9c794472249e2b99aa88f8edbb512e4','a894bb5f722758eb7004f8c0d5e7928605e76c0484b0f74672b40701d315dddc',frozenset([('D2245', '76000D224502'), ('D2278', '77000D22780E'), ('D5980', '42000D598007'), ('D632', '760000D63203'), ('D658', '770000D6580E')])),
    (('QJN', '潜江'), ('HKN', '汉口'), 1):('820d07ef8b66f3d5e55b1bb7195f125f4b900c37f95580e50569fc08697bb0f3','8fb846f57e88ec2d6c3e0fc7023617fec980737eadb39e2f44a7090b389b6348','77c3502a0bb6a06d6a524d581f88a502b4a1b306e17c89e39333185c27abcf23',frozenset([('D3058', '76000D30580D'), ('D5986', '42000D598609')])),
    (('HKN', '汉口'), ('XAN', '仙桃西'), 1):('4506d12a274a4ab60e0c632063d44ef2fc5decd2f0521dfbeb5a6107b9192cdd','3f01fe1e9d6d5c9af3777a39f3cdfba4cabf50837029e7781307f66dcb5ba7d0','9291fc4f3fc8ea09784ba74e9024fb47f62e5bdd69562e6f124e74afeef0f807',frozenset([('D2216', '55000D221602'), ('D2236', '5u000D223610'), ('D2242', '58000D224210'), ('D2246', '56000D224608'), ('D2373', '5l000D237304')])),
}

def verified_graph_scope(graph):
    return graph.version==VERSION and hashlib.sha256((graph.root/"manifest.json").read_bytes()).hexdigest()==MANIFEST_SHA256

def prior_fingerprint(prior):
    return hashlib.sha256(json.dumps(prior,separators=(",",":")).encode("ascii")).hexdigest()

def route_fingerprint(path):
    return hashlib.sha256(",".join(map(str,path)).encode("ascii")).hexdigest()

def reject_verified_bad_prior(graph_verified,feed_date,route_key,prior,wrong_path,correct_path,train_identity):
    if not graph_verified or feed_date!="2026-12-20":return False
    rule=RULES.get(route_key)
    if not rule or train_identity not in rule[3]:return False
    return (prior_fingerprint(prior),route_fingerprint(wrong_path),route_fingerprint(correct_path))==rule[:3]
