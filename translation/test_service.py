from pathlib import Path
import tempfile
import unittest
from service import Translation, validate


class Translations(unittest.TestCase):
    def test_bounded_language_requests(self):
        valid = {'text': '新しいニュース', 'source': 'ja', 'target': 'zh'}
        self.assertEqual(validate({'items': [valid]}), [valid])
        for body in [{'items': []}, {'items': [valid] * 17}, {'items': [{**valid, 'target': 'file:///etc/passwd'}]}, {'items': [{**valid, 'text': 'a' * 1201}]}]:
            with self.assertRaises(ValueError):
                validate(body)

    def test_cache_reuses_translation_and_keeps_language_pairs_separate(self):
        calls = []

        class Engine:
            def translate(self, text, source, target):
                calls.append((text, source, target))
                return target + ':' + text

        with tempfile.TemporaryDirectory() as directory:
            service = Translation(Path(directory) / 'cache.sqlite3', Engine())
            item = {'text': '今日のニュース', 'source': 'ja', 'target': 'en'}
            self.assertEqual(service.batch([item]), ['en:今日のニュース'])
            service.batch([item])
            self.assertEqual(len(calls), 1)
            self.assertEqual(service.batch([{**item, 'target': 'zh'}]), ['zh:今日のニュース'])
            self.assertEqual(len(calls), 2)
            self.assertEqual(service.batch([{**item, 'target': 'ja'}]), ['今日のニュース'])
            self.assertEqual(len(calls), 2)


if __name__ == '__main__':
    unittest.main()
