import unittest
from rail_actual_line_speeds import classify_records, band

class ActualLineSpeedTests(unittest.TestCase):
    def test_published_speed_overrides_mapped_and_whole_line(self):
        records=[('ref:3029',1,15000,350,0,('南广线',)),('ref:3029',2,3000,120,0,('南广线',)),('ref:3021',3,9000,250,0,('广深港高速线',)),('ref:3021',4,2000,200,0,('广深港高速线',))]
        sources={'ref:3029':{'speed':250,'name':'南广线','sourceUrl':'https://example.org/1','kind':'operating_report'},'ref:3021':{'speed':310,'name':'广深港高速线','sourceUrl':'https://example.org/2','kind':'published_reference'}}
        classes,audit=classify_records(records,sources)
        self.assertEqual(classes,[band(250),band(250),band(310),band(310)])
        self.assertEqual(audit['lines']['ref:3029']['speed'],250)
    def test_no_grade_from_train_or_design_and_no_short_junction_upgrade(self):
        rows=[('ref:1234',7,10000,160,0,('某线',)),('ref:1234',8,100,350,0,('某线',)),('ref:1234',9,1000,0,0,('某线',)),(None,10,1000,0,0,()),('ref:5678',11,10000,0,0,('另一线',)),('ref:1234',12,1000,350,2,('某线',))]
        cls,audit=classify_records(rows,{})
        self.assertEqual(cls,[band(160),band(160),band(160),0,0,15])
        self.assertEqual(audit['lines']['ref:1234']['kind'],'mapped_speed')
        self.assertEqual(audit['lines']['ref:1234']['sourceUrl'],'https://www.openstreetmap.org/way/7')
    def test_effective_date_pending_and_reused_ref(self):
        rows=[('ref:1',1,10000,310,0,('甲线',)),('ref:2',2,10000,350,0,('乙线',)),('ref:3',3,10000,160,0,('丙线',))]
        refs={'ref:1':{'names':['甲线'],'speed':310,'kind':'published_reference','future':{'speed':350,'effectiveDate':'2026-12-28'}},
              'ref:2':{'names':['乙线'],'speed':0,'kind':'not_operating_yet'},
              'ref:3':{'names':['丁线'],'speed':350,'kind':'published_reference'}}
        self.assertEqual(classify_records(rows,refs,'2026-12-22')[0],[band(310),0,band(160)])
        self.assertEqual(classify_records(rows,refs,'2026-12-28')[0],[band(350),0,band(160)])
    def test_published_beijing_and_huangdu_identity(self):
        import json
        from pathlib import Path
        refs=json.loads((Path(__file__).resolve().parents[1]/'src/data/rail-line-speed-references.json').read_text(encoding='utf-8'))['lines']
        rows=[('ref:2344',1,16575,0,0,('北京直通线',)),('ref:2648',2,7766,0,0,('黄渡联络线',)),('ref:2344',3,16575,0,0,('无关线路',)),('ref:2648',4,7766,0,0,('不同线路',))]
        cls,audit=classify_records(rows[:2],refs,'2026-12-23')
        self.assertEqual(cls,[band(100),band(160)])
        self.assertEqual(audit['match']['published_reference']['trackKm'],24.341)
        self.assertEqual(classify_records(rows[2:],refs,'2026-12-23')[0],[0,0])
    def test_published_sannong_and_ziling_identity(self):
        import json
        from pathlib import Path
        refs=json.loads((Path(__file__).resolve().parents[1]/'src/data/rail-line-speed-references.json').read_text(encoding='utf-8'))['lines']
        rows=[('ref:1841',510945456,5825,0,0,('三农联络线',)),('ref:7456',1470066506,5345,0,0,('子陵联络线',)),('ref:1841',3,5825,0,0,('不同线路',)),('ref:7456',4,5345,0,0,('无关线路',))]
        cls,audit=classify_records(rows[:2],refs,'2026-12-23')
        self.assertEqual(cls,[band(80),band(80)])
        self.assertEqual(audit['match']['published_reference']['trackKm'],11.17)
        self.assertEqual(classify_records(rows[2:],refs,'2026-12-23')[0],[0,0])
        self.assertEqual(refs['ref:1841']['kind'],'published_reference')
        self.assertEqual(refs['ref:7456']['kind'],'published_reference')
    def test_display_filter_distinguishes_unknown_from_non_operating_tracks(self):
        # Main, unknown passenger/freight/branch track, and narrow gauge stay.
        # All service tracks, industrial/test and preserved are omitted only from display.
        rows=[(None,1,1000,0,0,()),(None,2,1000,120,0,()),(None,3,1000,0,8,()),
              (None,4,300,0,2,()),(None,5,300,0,4,()),(None,6,300,0,16,()),
              (None,7,300,350,3,()),(None,8,300,0,6,())]
        classes,audit=classify_records(rows,{})
        self.assertEqual(classes,[0,band(120),0,15,15,15,15,15])
        self.assertEqual(audit['match']['excluded']['edges'],5)
        self.assertEqual(audit['match']['unidentified_no_speed']['edges'],2)
    def test_band(self):
        self.assertEqual([band(s) for s in (0,80,100,120,140,160,200,250,300,310,350,400)],list(range(12)))
if __name__=='__main__':unittest.main()
