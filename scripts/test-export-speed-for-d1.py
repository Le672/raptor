import importlib.util
from pathlib import Path
import sqlite3
import tempfile
import unittest

spec=importlib.util.spec_from_file_location('exporter',Path(__file__).with_name('export-speed-for-d1.py'))
module=importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ExportSpeedTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.source=Path(self.temp.name)/'snapshot.db'
        self.dest=Path(self.temp.name)/'speed.sql'
        with sqlite3.connect(self.source) as db:
            schema=Path(__file__).resolve().parent.parent/'speed/cloudflare/schema.sql'
            db.executescript(schema.read_text())
            db.execute('INSERT INTO speed_runs VALUES(?,?,?,?,?,?,?)',('abcdef11-1234-4000-8000-123456789012','a'*64,13,5000,1,2,1))

    def test_refuses_wrong_totals_before_creating_export(self):
        with self.assertRaisesRegex(ValueError,'totals'):
            module.run(self.source,self.dest,12,1)
        self.assertFalse(self.dest.exists())

    def test_restores_rows_and_task_hash_to_an_empty_database(self):
        report=module.run(self.source,self.dest,13,1)
        self.assertEqual((report['bytes'],report['sessions'],report['rows']),(13,1,1))
        with sqlite3.connect(':memory:') as target:
            target.executescript(self.dest.read_text())
            self.assertEqual(target.execute('SELECT bytes,token_hash FROM speed_runs').fetchone(),(13,'a'*64))
        with self.assertRaisesRegex(ValueError,'new private file'):
            module.run(self.source,self.dest,13,1)


if __name__=='__main__':
    unittest.main()
