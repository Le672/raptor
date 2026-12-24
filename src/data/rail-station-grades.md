# Railway station grade snapshot (2026-12-18)

The national timetable contained 3,286 station identities. One non-standard code (徐州东, UUH/) stays unknown: contemporary public references disagree about its class. We queried the other 3,285 station names against the Chinese Wikipedia MediaWiki revisions API in 79 batches. This is a nationwide pass over the timetable, not a complete national railway register.

- 26 records from the pre-existing, separately cited government/public records. These take precedence over conflicting community entries.
- 1,709 public-reference entries with a specific article revision, matched by exact telecode, or an unambiguous name and a mainland national-rail article with an explicit class. Where a class is only in the introduction, require the article's exact telecode and unambiguous present-tense grade as well.
- 1,551 unknown; no rank inferred from service frequency, a station's name, or building size.
- Coverage by rank (special, first, second, third, fourth, fifth): 49, 164, 304, 539, 591, 88.
- The JSON contains factual codes, names, ranks, and links only, not article text. Chinese Wikipedia community sources are offered as references only. See https://creativecommons.org/licenses/by-sa/4.0/ for the terms on linked articles.

Both sets are bundled into the nationwide railway view. No visitor-side station-grade requests.

## 2026-12-23 follow-up

A separate pass over 1,585 unmatched identities in the 3,320-station timetable seeded 130 further rank records: 6 government/public records (including the upgraded Huaihua and Gaoping sources) and 124 fixed Wikipedia references. 62 explicitly undetermined grades are separately indexed as public references, 89 Guangdong intercity-only station identities are labeled grade unpublished, and Hong Kong West Kowloon has a separate MTR grade-unpublished status. These 152 statuses do not count as numeric ranks. Remaining unknowns: 1,303; actual rank coverage: 1,865 on the audited roster. All matching is exact code and name. Guangdong intercity source: https://gzw.gz.gov.cn/qy/qydt/content/post_10911971.html and https://www.gzmtr.com/ygwm/xwzx/gsxw/202610/t20261008_87270.html (operator and line information), roster blob f2b46ed9321fc02c1ce4bbf9c0e55b2cfdb6a079. Counts vary with future timetable snapshots; no rank inferred from service frequency.

The 2026 National Railway Administration report (https://www.nra.gov.cn/images/P020260703623743684752.pdf#page=7) explicitly identifies Kunming South as first class. This replaces the older community special-class reference (KOM, 昆明南), with no change to total grade coverage.

Hubei provincial government public materials confirm Gaoping (GGN, 高坪) as fourth class; its fixed community reference was removed to avoid a duplicate identity.

## 2026-12-23 second evidence pass

An additional 42 timetable identities have explicit numeric grades, 25 older community grades were corrected using newer public official railway statements (23 from the Hohhot Railway Bureau passenger station maintenance procurement table, 2 separately documented), and 77 unchanged grades were upgraded from community entries to cited official railway/government materials. Existing official Zhengxiangbaiqi (ZXC) was retained. Five new grades are reference-only (including three dated media reports: Futian 2020, Datong South 2019, Suzhou North 2020); such sources do not establish a current official register. Conflicting historical grades for Chenggu and Mianxian have not been incorporated. The 2026 Hohhot table: https://cg.95306.cn/baseinfor/notice/informationShow?id=876fd480dd9a73d99e69c24ec3a607b2 . The latest audited timetable a1f6707 contains 3320 unique identities, 1907 numeric grades (172 public official/government records and 1735 reference grades), 152 separate documented statuses and 1261 unknown. Every correction, addition, and promotion was matched by exact code and station name. No ranks inferred from service volume or related stations.

## 2026-12-23 third through ninth evidence passes

Independent review of current published railway/government material and explicit reference-grade sources added 32 exact timetable identities with a numeric grade (15 direct public railway/government sources, 17 reference-only sources). The review also replaced 59 unchanged community grades with direct source links and corrected six older reference grades. Nine distinct passenger-halt identities are separately labeled as public references rather than a numeric station rank. The three conflicting status candidates (成吉思汗, 黑井, 龙塘坝) and other disputed grades remain unclassified. No rank is inferred from train frequency, passenger volume, a name, or station appearance.

The audited schedule SHA256 is `6d18cd8db8005b2b2e900533f072d3b798fd285e1e823965a54b4f122b22acbd` (3,321 station identities): 1,939 numeric ranks (252 direct-source and 1,687 reference entries), 161 independent documented statuses, 1,221 still unknown. Previous direct-source records and status entries are preserved. New reference websites are individually allowlisted rather than accepting arbitrary third-party pages; fixed Wikipedia revisions remain reference-only. Passenger-halt references include 2024 published tariff-table change notices cited in fixed article revisions and corroborated timetable records. They are not a claim that a technical railway station grade is five.

## 2026-12-23 tenth through twelfth evidence passes

4 further exact numeric grades and 16 same-grade direct public-source promotions; two additional distinct passenger-halt statuses (BDO and YSO) from the China Railway announcement dated Dec 2025. Commercial references remain references and are individually allowlisted. New Xi’an East refers to the operating passenger station (TMIS 40399), not the former freight station now called Chanba; Nanchang, Wuhan and Hengyang East have conflicting grade sources and remain unresolved; Wuhan’s 2021 railway group yearbook identifies it as first grade, not the special grade claimed by commercial sources. The roster snapshot SHA256 is `a4a46bdd8f1d1d10cb1a21d32b354769520bca4002eb87805203e9fd15b87a45`. Total 1943 numeric grades (270 direct-source, 1673 references), 163 independent statuses, 1215 unknown.

## 2026-12-23 thirteenth evidence pass

Added cross-checked reference-only numeric grades for Zhaoqing East (FCQ, grade 2), Yangjiang (WRQ, grade 2), and Guangning (FBQ, grade 3); all exact timetable identities. Discordant sources for Xiaolan, Xinhui, Guzhen, Zhongshan North, Longchuan, Sanshui South, and code-swapped Qidong/Qiyang are excluded. The same audited schedule now records 1,946 numeric grades (270 direct-source, 1,676 reference), 163 independent statuses, and 1,212 unknown.

## 2026-12-23 fourteenth evidence pass

Added seven exact timetable identities: Deqing (DRH, third class, the existing station expressly differentiated from Deqing West in the Huzhou government-hosted 2022 forest park document); six reference-only grades (Dezhou East DIP first, Chengde South IVP first, Anshun West ASE first, Puning PEQ second, Gaobeidian GBP second, Hepu HVZ third). Dezhou East is explicitly described as first class in a dated 2026 Shandong Broadcasting retrospective of 2016; the other five are cross-checked station-specific references, not certified current station registers. Ninghai, disputed Wuhan/Nanchang/Hengyang East, and ambiguous alternative station identities remain unresolved. No grade inferred from traffic, location, or nearby station rank.

For the same audited roster, 1,953 numeric grades (271 direct-source, 1,682 references), 163 separately documented statuses, and 1,205 unknown.

## 2026-12-23 fifteenth evidence pass

Funing East (FDU) explicitly described as second class in the 2023 county government-hosted environmental impact report for its freight connection road. Five additional rank entries are reference-only: Dingzhou East DOP second, Tongcheng East TOU second, Funing South FNU second, Siping East PPT first, Ya'an YAE second. Each is matched to the exact current operating station and cross-checked against multiple station-specific references rather than the grade of a parent station or nearby station. In particular the former Siyang station (now Zhuangwei) is not the modern Siyang and its fourth-class grade has not been copied. No ranking inferred from design scale alone.

Combined with the fourteenth evidence pass the same timetable has 1,959 numeric grades (272 direct-source, 1,687 references), 163 separate documented statuses, 1,199 unknown.

## 2026-12-23 sixteenth evidence pass

Added five reference-only grades: Chaoyanghu CYE fourth, Dayi DEE third, Shucheng East SDU third, Shaoyang West SXA third, Dongkou DKA third. Chaoyanghu is explicitly reported as an existing fourth-class passenger station in the September 2024 Chengdu government account republished by Jiemian; the later/current source outweighs construction-era references. Shucheng East has the same explicit grade in the 2019 county planning document and current published timetable reference. The remaining three are cross-checked station-specific references. Chongzhou has incompatible reports and remains unresolved; the rebuilt Pujiang is not given a pre-expansion rank, and Yangqiao under the Huaiheng line cannot receive the closed older Jingguang station's grade.

Combined with passes fourteen and fifteen the same 3321 identities have 1964 numeric ranks (272 direct-source, 1692 references), 163 documented statuses and 1194 unknown.

## 2026-12-23 eighteenth evidence pass (independent northern batch)

Added the explicitly published current third-class grade for Pingyao Old Town (PDV); the 2026 China Railway official account text is supplied by the People's Railway newspaper Shanxi bureau and Taiyuan Railway Bureau media center. Ten further current station-specific references are corroborated by another identifiable source: Tieling West (PXT 1), Haicheng West (HXT 2), Tianjin South (TIP 2), Changtu West (CPT 2), Kaiyuan West (KXT 2), Gongzhuling South (GBT 2), Wafangdian West (WXT 2), Tongyuanpu West (TST 3), Jiexiu East (JDV 3) and Xinzhou West (IXV 1). These are not certified official rank records. The rank conflicts at Yingkou East, Xiong'an, Yuanping West, Gaizhou West and Songyuan remain unresolved pending an authoritative source. The historical Wulateqianqi station, renamed Wulashan West, is not the current same-name high-speed station and its station grade has not been copied. Tianjin South specifically means the operating high-speed passenger station, not the demolished old freight station.

Against the 7e06a0d baseline (excluding the separate seventeenth batch) the same schedule has 1975 numeric ranks (273 direct-source, 1702 reference), 163 separate statuses, 1183 unknown.

## 2026-12-23 complementary seventeenth/eighteenth passes

Independent source audits add five further exact current identities: JYH Jinyun second class (not Jinyun West), LBM Longtangba fourth class, HTY Heyang North fourth class, SNW Sanjiang fourth class, JRN Jianshi third class as reference only. The first four have directly attributable government or railway organization records, including explicit rank and known station identity. For five prior grades (WOX, THB, JLS, AGM, XBW), the grade itself is unchanged but prior reference entries are removed and replaced by direct railway/government source records. Combined with the northern batch the 3321 stations comprise 1980 numeric grades (282 direct-source, 1698 reference), 163 independent statuses, and 1178 unknown.

## 2026-12-23 northern/northwestern evidence pass after round 22

Fourteen further exact current timetable identities: XIR Xinhe third grade is directly described in the People's Railway Daily report published June 4, 2026 and republished by the Aksu news outlet. The report is newer direct field reporting than conflicting older community fourth-grade descriptions. Thirteen cross-checked, reference-only ranks: GMP Gaobeidian East 2, UDP Luanhe 2, FOP Bazhou West 3, IRP Xinglongxian West 3, ZRK Zibo North 1, BCR Bachu 3, ATR Atushi 4, YIR Yingjisha 3, PEY Pucheng East 3, ZHY Zichang 2, JTJ Jingtai 3, MBJ Minle 3, JAJ Jingchuan 4. Each is matched by the exact present station code and name, with source distinctions preserved. Conflicting Hetian, Xiahuayuan North, and old name identities Laixi/Huangling are not inferred.

On the 7d0db57 baseline before the separate nineteenth through twenty-second batches, 1994 numeric grades (283 direct-source, 1711 references), 163 independent statuses and 1164 unknown out of 3321.

## 2026-12-23 combined rounds 19–23

Nine additional unknown station identities receive directly sourced ranks (including Chengjisihan); 39 previously reference-only ranks receive operator/government source records, of which Shiquan County SXY is corrected from fourth to third on the explicit published station-rank table. Three former undetermined-reference status identities (DYC, KBF and LUF) receive directly sourced ranks and those outdated status records are removed. Existing independent statuses and direct-source grades outside the enumerated identities are not changed. The northern round lists another 14 previously unknown ranks, independently checked against the separate sources. Combined actual totals: 2006 numeric ranks (334 direct-source, 1672 references), 160 independent statuses and 1155 unknown.

## 2026-12-23: ring terminal identities and source review

Eleven exact technical ring-terminal records inherit the canonical station grade only when the current timetable preserves same station name and coordinates and every occurrence matches the documented final-stop route. The canonical record and source layer remain authoritative. No separate physical station is created. Six older references have been verified from railway/government yearbook or operator-authored articles; ZNK 枣庄东 corrected to class 3, and QOL 青沟子 recorded as passenger halt. See `rail-station-grade-aliases.json` for source-linked identity and timetable evidence.

## 2026-12-23: checks 26–31

Seven documented passenger halts (DHB, KBB, QIB, ULB, YMB, BJJ, HMW) have no invented numeric grade; TQX and PGX have stronger primary sources. Two new direct grades (DJW and HBV), seven same-grade upgrades, and AEW/VZW corrections are supported by railway operator published reports or government sources. Existing technical grades remain independent of the passenger service designation: AKW 迤那 (5), WPB 乌伊岭 (3 reference), JHX 金河 (4) retain the grade. WPB passenger status change: https://m.thepaper.cn/newsDetail_forward_34008099; JHX source: https://zh.wikipedia.org/wiki/%E9%87%91%E6%B2%B3%E7%AB%99; AKW source: https://www.sohu.com/a/1019215144_121123869. These status observations do not imply formal grade rescission. Round 26 technical aliases remain audited only, not new classifications.

## 2026-12-23: 126 exact passenger service identities

Checks 32–35 reconcile 126 currently served station identities against the official 12306 passenger-halt directories and a 2026 fare-mile station code cross-reference. Each has the same exact code/name/coordinates and current scheduled services, recorded in `rail-station-passenger-halt-evidence.json`. These are passenger service status, not numeric technical grades. Twelve ambiguous, renamed or conflicted candidates remain documented as advisory, with no invented grade. BLW 柏林 appears in both lists because its passenger-halt status is confirmed even though its numeric-grade reports conflict. No existing grade/status or ring alias was replaced.

## 2026-12-23: rounds 36–41

New direct ranks: HVU 杭州西 special, LHA 隆回 3, NRH 绩溪北 2, PXQ 恩平 3, PBP 平泉北 2, PQP 平泉 2. SRH 宿州东 class 2 is retained as reference from two independent studies/provider records. QVH 青田 changes from the previous class 3 reference (https://zh.wikipedia.org/w/index.php?oldid=95569143) to class 2 reference from the 2025现场 government-related report; no official classification is asserted from that report alone. JOX 劲松 and XXX 新天 administrative identity conflict is reconciled by the government source, exact current coordinates/codes, and two sources for passenger-halt status; numeric technical rank remains unknown.

## 2026-12-23: checks 42–46

Seven additional precisely matched station identities: UBE 荔波 and QXE 黔西 class 3, VZH 湖州 class 1 (reference only); XHH 杭州南 special, XQH 新桥 class 3, VON 黄州 and VJW 广安 class 2 (government/direct sources). R42's commercial tender listing and all other advisory records were not used as rank evidence. No station of another physical identity was modified.

## 2026-12-23: checks 47–51

New stronger-source grades LZE 阆中3, DGY 丹凤3, HMY 神木3, OLY 商洛2, HUN 花园3; QAY 岐山 and TGY 潼关 remain grade 3, upgraded to directly published railway sources. Historical station-authored yearbook and modern identity cross-check support JUK 嘉祥3 as reference. MGH 明光3 is reference only: the 2020 modernized station report was located via search index but the article itself could not be directly opened, and consistent modern same-identity material is supplementary; the 2019 expected upgrade was not used. No historic/planning assertion is treated as today’s official rank.

## 2026-12-23: checks 52–55

New direct railway-published grades GPP 广平3 (2020 Beijing railway report), MAH 马鞍山2 (2026 Shanghai bureau report; not Maanshan East), LJX 龙江3 (2026 Qiqihar station division). VVX 恒地营 changes from a historical class 5 reference (https://zh.wikipedia.org/w/index.php?oldid=95561133) to class 4 according to the December 2026 responsible station division report; LHX 拉哈 remains class 3 with contemporary stronger railway source (previous reference https://zh.wikipedia.org/w/index.php?oldid=95653410). Identity and scheduled service checked, no inference from station traffic.

## 2026-12-23: checks 56–57 (northern independent review)

Nine new exact identities: WKT 五棵树 class 4 from China Railway's primary published account; XPX 新林4, NCD 宁城3, TID 台安4, MGB 孟家岗4, VTR 和田2, SYL 三源浦4, DLD 大林4, DXV 定襄3 remain reference grades, supported by reviewed public sources. CRO 察尔汗 3→1: a Golmud station-division manager's account directly describes the grade, consistent with 2026 reporting (old https://zh.wikipedia.org/w/index.php?oldid=95499185). QYS 泉州, HYT 花园口, OYN 信阳东 and SCF 三门峡南 retain their numeric grade, moving to stronger government or railway official interviews. Previous refs QYS https://zh.wikipedia.org/w/index.php?oldid=95125737, HYT https://zh.wikipedia.org/w/index.php?oldid=95368241, OYN https://zh.wikipedia.org/w/index.php?oldid=92425428 and SCF https://zh.wikipedia.org/w/index.php?oldid=94650517 remain historical provenance. No disputed grade is assigned to WGB 王岗, 喀左, OTB 石头 or LLF 洛阳龙门 based on these findings.

## 2026-12-23: checks 58–64

Seven additional exact station grades: ZZY 子洲4, YEB 依兰3, UNY 礼泉南3, FPY 富平3 (original Xiantong station; no current-day passenger service asserted), SAY 三原3 from direct railway releases or station official interviews; EHQ 新化3 from a dated railway yearbook citation whose original page was not directly available, and CUL 长白山3 from matching 2022/2023 official reports retained only as historical reference because the line opened subsequently and current reclassification is unconfirmed. TVW 潼南 changes from historical reference class 2 (https://zh.wikipedia.org/w/index.php?oldid=95367726) to class 3 per 2026 railway division opening report. SPF 商丘南3, BNN 野三关3 and EUG 兴国3 upgraded to stronger primary sources (previous reference revisions 95126006, 95368485 and 95126322). RWQ 岳阳南 retains class 4 as historical reference only, from the county government's response about the same station then named 荣家湾; the 2026 reopening/renaming is not a fresh rating. The previous source https://zh.wikipedia.org/w/index.php?oldid=95336070 remains historical. Advisory/conflicting identities are not assigned a grade.

## 2026-12-24: checks 65–73

Ten precise new grades: CNG 茶陵南4, TOK 桃村北3, BLT 八里甸子4 (railway station identity independently matched, erroneous source county wording not reproduced); YGT 营口东1, XQB 新青3, WWB 五营3, VXB 红星4, KHX 克一河4, XST 小市3, SYB 绥阳3 remain reference, not current official rating. A planned red-star upgrade and disputed 茫崖 rank remain excluded. Existing source-strengthened stations retain their rank; LXK 莱西南 remains historical reference. Previously documented sources: AAP https://zh.wikipedia.org/w/index.php?oldid=95367732, ARG https://zh.wikipedia.org/w/index.php?oldid=95150770, QVP https://zh.wikipedia.org/w/index.php?oldid=84583039, DFZ https://zh.wikipedia.org/w/index.php?oldid=93224970, EXP https://zh.wikipedia.org/w/index.php?oldid=93683578, KCN https://zh.wikipedia.org/w/index.php?oldid=95126056, LXK https://zh.wikipedia.org/w/index.php?oldid=94534842, AER https://zh.wikipedia.org/w/index.php?oldid=95368492, YBS https://zh.wikipedia.org/w/index.php?oldid=95368107, DYG https://zh.wikipedia.org/w/index.php?oldid=95368165, SIN https://zh.wikipedia.org/w/index.php?oldid=95139759, CTY https://zh.wikipedia.org/w/index.php?oldid=95368516, DLB https://zh.wikipedia.org/w/index.php?oldid=86633921, YVH https://zh.wikipedia.org/w/index.php?oldid=96034985.

## 2026-12-24: checks 74–81

Three precise additional grades: LVU 龙泉市3 and QYU 庆元3 (2022 Shanghai railway operator interview), ASY 永寿3 (2025 railway original report; not 永寿西). EMQ 溆浦南3 and DWT 登沙河3 retain their grades with stronger government and station police published sources. LIY 临潼3→4 reference per 2021 report of the 2017 downgrade. AHT 叆河, VGT 天桥沟, SIL 水洞, GSL 果松, HBL 黄柏 receive passenger-use status only, not a technical grade. Advisory-only sources excluded. Previous sources: EMQ https://zh.wikipedia.org/w/index.php?oldid=95342336, DWT https://zh.wikipedia.org/w/index.php?oldid=87274050, LIY https://zh.wikipedia.org/w/index.php?oldid=93894450.

## 2026-12-24: checks 85–87

LWJ 绿化 class 2 from the 2024 official railway news original (same railway station identity). HIM 黑井, JJW 江津, SMM 三家寨, YWX 原林 are precise current passenger-halt statuses, independently checked against the current fare-mile table and operation reporting. Historical numeric technical grades are not inferred from current ticketing status. Other advisory findings excluded.

## 2026-12-24: checks 88–93

COW 长寿北2 and AJM 元江4 are source-indexed government/public station-profile references (original webpages could not be directly read; corroborating identity material is retained separately). JZH 金寨4 is a dated historical Xinhua site report plus current same-facility identity, not a fresh 2026 official rating. WAM 威箐 and JPW 甲猫 are current passenger-halt references corroborated by the rail fare-mile table and operation evidence; neither receives inferred numeric grade.

## 2026-12-24: checks 94, 100 and 101

MJM 墨江 class 4 from railway-related contemporary report; HKH 黄山 class 2 from government environmental supervision site inspection (Tunxi existing station, not 黄山北); NDG 南城 class 4 from a 2024 railway station report, exact actual passenger station identity. MHM 磨憨 class 2 from the 2021 source retained as historical reference only. WTO 乌图美仁 passenger-use status corroborated with the current fare-mile table and actual station entity; numerical technical rating remains unassigned. Advisory-only records excluded.

## 2026-12-24: check 104

ZQH 庄桥 class 3 remains reference only: the 2013 Ningbo railway construction authority published reply corroborated by 2024 same-station renovation reports, with the resumed railway station identity verified in current timetable. The conflicting undetermined classification is not treated as a formal current grade, and the city metro station is not conflated.

## 2026-12-24: check 105

OLH 乐清东 class 4 (government yearbook records the renaming of the existing 绅坊 station, grade confirmed); SVS 三明 class 3 (2021 district media center account of the new 南龙 railway facility, distinct from SMS old 三明 station). Current exact station code and coordinates verified; unrelated station grades unchanged.

## 2026-12-24: checks 108–109

BBN 巴东 class 2 retained as reference: the 2022 official renaming notice for the new high-speed station (previous 巴东北) and post-opening Enshi newspaper account, whose PDF text extraction has limitations. No fresh current formal rank claimed; 野三关 remains a separate historic station. LKT 牛河梁 class 3 is directly supported by a 2021 China Railway official original article and exact operating identity; contradictory unsourced claims not used.

## 2026-12-24: check 119

HQF 红旗渠 class 3: railway news original report on the January 2023 passenger opening, independently supported by Linzhou public records and exact existing railway station identity. No unrelated station grade inferred.

## 2026-12-24: check 120

WHK 威海北 class 3 as a historical reference only (2019 railway police site interview and later government confirmation of the same operating railway facility). Exact current identity matched; no new official 2026 rank asserted.

## 2026-12-24: check 125

NAE 南彭 class 4 as a historical reference only: 2023-07-12 Upstream News on opening freight, reporting the Chongqing North Railway Train Depot information and interviewing named railway officials, preserved in the Phoenix article https://news.ifeng.com/c/8RMBTorRpSJ and its Eastmoney mirror https://wap.eastmoney.com/a/202307122778153595.html. The actual same site remains operating in the 2026 municipal record; no later formal reclassification identified. No new official 2026 class determination is claimed.

## 2026-12-24: check 127

YVK 阳信 recorded as passenger-halt-reference only. The fixed public encyclopedia revision https://zh.wikipedia.org/w/index.php?oldid=92710424 identifies the 2024 railway passenger tariff notice (客价电〔2024〕29号, Railway Passenger/Freight Transport Special Issue 2024 issue 5 p.34, ISBN 978-7-113-31881-9), stating that passenger service is classified as a halt from April 10, 2024. The published 2026-10-22 tariff distance transcription https://www.jprailfan.com/toolst/stat/index.php?statinfo=16239 corroborates the same YVK/TMIS16239 location on the Deda line at kilometre 126. The current 2b8a927d roster retains the exact station coordinate and V1785/V1786 actual scheduled stops (masks 63 and 16 respectively). The printed original has not been inspected, no technical class is asserted, and the passenger classification does not imply discontinuation of freight service.
