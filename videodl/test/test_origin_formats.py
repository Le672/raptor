import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("agent", Path(__file__).parents[1] / "origin" / "agent.py")
agent = importlib.util.module_from_spec(spec)
spec.loader.exec_module(agent)

class Formats(unittest.TestCase):
    def test_sanitized_errors(self):
        for raw, result in [(b"HTTP Error 412", "source_refused"), (b"Sign in to confirm", "login_required"),
                            (b"password protected", "restricted"), (b"unknown", "no_candidate")]:
            self.assertEqual(agent.extraction_reason(raw + b" https://example.org/?key=private"), result)

    def test_guest_bilibili_candidates_keep_one_usable_pair(self):
        audio = dict(protocol="https", vcodec="none", acodec="aac", ext="m4a", url="https://x.bilivideo.com/a")
        video = dict(protocol="https", vcodec="avc1", acodec="none", ext="mp4", height=720, url="https://x.bilivideo.com/v")
        self.assertEqual({f["kind"] for f in agent.progressive({"formats": [audio,video]}, "哔哩哔哩")}, {"audio","video"})
        self.assertEqual(agent.progressive({"formats": [video]}, "哔哩哔哩"), [])
        self.assertEqual(agent.progressive({"has_drm": True, "formats": [audio,video]}, "哔哩哔哩"), [])
        self.assertEqual(agent.progressive({"formats": [audio,video]}, "YouTube"), [])

if __name__ == "__main__":
    unittest.main()
