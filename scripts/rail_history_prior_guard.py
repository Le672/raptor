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

VERSION="202612212122-v1"
MANIFEST_SHA256="4c8b92a4c7330b81f351420d37b25951a9fd115b048f539f8e5677839c976bdf"
RULES={
    (('HKN', '汉口'), ('HAN', '宜昌东'), 1):('e0e2bb16c7a9de8f39cf3acd15daf945227e126c2d8339cfcdc04cf5954fa4a3','dca92b8ee0773da66702e6af91ab611d4b8d126e0ae9edac98ed766d71ef5b97','89863cb41050787a5767a8bd0339f83b38efa4192d1ccaeb14406df6c95452e4',frozenset([('D49', '2400000D4907'), ('D5991', '39000D59910F'), ('D95', '2400000D9502'), ('D952', '550000D95204'), ('D956', '550000D956A0')])),
    (('HKN', '汉口'), ('QJN', '潜江'), 1):('250390d48bf013819a6a703909d41094f706be5e3a4938fd776620e98a740620','c9d957e71f9e68ef41741edffa58a01106851cb348eaf697c4a790840c5f3405','1535c2c6798d14fed6d894d815277b40f7a55b800aaf902d8f565d44c5fe6004',frozenset([('D2259', '39000D22590P'), ('D2272', '54000D227202'), ('D2376', '58000D23760N'), ('D3076', '55000D307604'), ('D5963', '39000D596309'), ('D5995', '39000D599505'), ('D5999', '39000D599905'), ('D631', '390000D63104'), ('D7065', '39000D706551')])),
    (('HKN', '汉口'), ('HCN', '汉川'), 1):('c4ebce50296f703cd2963aa17c5112d8b7d945f27fdae49bbe7858d6e227fceb','4701eb3634c3c37ecfb58c529da03d7132cf79d2db9b8a89a25a6fcc3b4bef23','e8ddac7673e03040e717d50f29779763832af25b51f9112cc180e6e3c3da2ccf',frozenset([('D2196', '5e000D21960C'), ('D2222', '56000D22220C'), ('D2232', '5n000D223217'), ('D2262', '56000D226208'), ('D2277', '39000D227706'), ('D3056', '55000D305606'), ('D5201', '39000D520107'), ('D5782', '39000D57820C'), ('D5811', '39000D581104'), ('D5846', '4e000D584601'), ('D5941', '39000D59410B'), ('D5971', '39000D59710A'), ('D618', '4e0000D6180A')])),
    (('HCN', '汉川'), ('HKN', '汉口'), 1):('a4da79c5c020ad075508562244342f9de33da7452ea4285d1a0188377504ad4e','9d0838ca32b9a9ebe0a72f0e8ec68998cc25cbf36764c522518f04aac8c365e8','20b75a54d1211cae3e3206fe0d1cb69d3a0e3dc1a2ae0849ffbcd07b6b0b6922',frozenset([('D2274', '77000D227404'), ('D3078', '76000D307808'), ('D3254', '77000D32540B'), ('D5202', '39000D52020H'), ('D5962', '42000D59620E'), ('D5972', '42000D59720C'), ('D5992', '42000D59920I'), ('D7066', '42000D70660Q')])),
    (('HAN', '宜昌东'), ('HKN', '汉口'), 1):('799517987eacd3fe67bb85b2ccdd15f252b73ee7f843761f8b3464844890c766','6554b07946bb0f0d836820ea0ae98b834462e0ca012f2097d5e0b7feab528e43','8bd503e7d69d248c5470fd1da915ebd97e85127b70ba069c3b5488f00927d47c',frozenset([('D5976', '42000D597600'), ('D954', '760000D95406'), ('D958', '770000D9580H'), ('D96', '7700000D9601')])),
    (('XAN', '仙桃西'), ('HKN', '汉口'), 1):('b8c5daa6afa2049ba7092fb3ee2f3509fbcddc267fdc51231c4a7fa2cc42eee2','60bdd5b170ee2ea367e9a04f9edd717b879952a6a56fbb6d6a625eb2fdbda052','88d7f0d53c90262411b9034d2ff1077703ce7368b08a3e8208dad7088bfd86d6',frozenset([('D2245', '76000D224502'), ('D2278', '77000D22780E'), ('D5980', '42000D598007'), ('D632', '760000D63203'), ('D658', '770000D6580E')])),
    (('QJN', '潜江'), ('HKN', '汉口'), 1):('820d07ef8b66f3d5e55b1bb7195f125f4b900c37f95580e50569fc08697bb0f3','bd83c92d4c5bd3785678634172da15f6b60d425477c4df78b3660330244959ff','76f2150e05b05dd4ff32ca044e286bcf5e7ce2fc8aed9096a1db5be68c55e52c',frozenset([('D3058', '76000D30580D'), ('D5986', '42000D598609')])),
    (('HKN', '汉口'), ('XAN', '仙桃西'), 1):('4506d12a274a4ab60e0c632063d44ef2fc5decd2f0521dfbeb5a6107b9192cdd','75f57fdd29e93f440fdc3b46764f26480403abfeefb042a699b7916a5894f5be','c80986d5a1f30003be9e257dd959201d0039f01bd5ce89b27026549bf81ad9cf',frozenset([('D2216', '55000D221602'), ('D2236', '5u000D223610'), ('D2242', '58000D224210'), ('D2246', '56000D224608'), ('D2373', '5l000D237304')])),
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
