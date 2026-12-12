"""Outbound-only VideoDL metadata agent. Never downloads media."""
import json
import os
import re
import socket
import ssl
import subprocess
import sys
import time
import urllib.request
from urllib.error import HTTPError, URLError
from pathlib import Path
from urllib.parse import urlsplit

API = "https://videodl.yukino.bond"
PROVIDERS = {
    "哔哩哔哩": ("bilibili", "bilibili.com", r"/video/(?:BV[\w]{10}|av\d{1,18})/?"),
    "YouTube": ("youtube", "youtube.com", r"/(?:watch|shorts/[\w-]{11}|live/[\w-]{11})/?"),
    "TikTok": ("tiktok", "tiktok.com", r"/@[\w.]+/video/\d{8,24}/?"),
    "抖音": ("douyin", "douyin.com", r"/video/\d{10,24}/?"),
    "Vimeo": ("vimeo", "vimeo.com", r"/\d{1,15}/?"),
    "Dailymotion": ("dailymotion", "dailymotion.com", r"/video/[A-Za-z0-9]+/?"),
}
FORMATS = {"mp4", "webm"}
VALID_ID = re.compile(r"^[0-9a-f-]{36}$")


def allowed(platform, url):
    if platform not in PROVIDERS or not isinstance(url, str) or len(url) > 1024:
        return False
    _, domain, path = PROVIDERS[platform]
    try:
        u = urlsplit(url)
        return (u.scheme == "https" and not u.port and not u.username and not u.password
                and (u.hostname == domain or u.hostname in {"www." + domain, "m." + domain})
                and re.fullmatch(path, u.path, re.ASCII) is not None)
    except ValueError:
        return False


def progressive(metadata, platform=None):
    if not isinstance(metadata, dict) or metadata.get("has_drm") or metadata.get("is_live"):
        return []
    if metadata.get("availability") in {"needs_auth", "private", "subscriber_only", "premium_only"}:
        return []
    found, tracks = [], {"video": [], "audio": []}
    for f in metadata.get("formats", []):
        if not isinstance(f, dict) or f.get("has_drm") or f.get("protocol") != "https":
            continue
        url, ext = f.get("url"), f.get("ext")
        if not isinstance(url, str) or not url.startswith("https://") or len(url) > 6000:
            continue
        video, audio = f.get("vcodec"), f.get("acodec")
        height = f.get("height")
        item = {"url": url, "height": height if type(height) is int else None, "ext": ext}
        if video not in (None, "none") and audio not in (None, "none") and ext in FORMATS:
            found.append(item)
        elif platform == "哔哩哔哩" and not f.get("fragments"):
            if video not in (None, "none") and audio == "none" and ext in FORMATS:
                tracks["video"].append({**item, "kind": "video"})
            elif audio not in (None, "none") and video == "none" and ext in {"m4a", "webm"}:
                tracks["audio"].append({**item, "height": None, "kind": "audio"})
    found.sort(key=lambda f: f["height"] or 0, reverse=True)
    unique = {}
    for f in found:
        unique.setdefault((f["height"], f["ext"]), f)
    if unique:
        return list(unique.values())[:3]
    if tracks["video"] and tracks["audio"]:
        return [max(tracks["video"], key=lambda f: f["height"] or 0), tracks["audio"][-1]]
    return []


def extraction_reason(error):
    # Only send fixed labels. Extractor messages may contain signed URLs.
    text = (error or b"")[-4096:].decode("utf-8", "replace").lower()
    if "password" in text or "private video" in text:
        return "restricted"
    if any(word in text for word in ("sign in", "log in", "login required", "authentication required")):
        return "login_required"
    if any(word in text for word in ("http error 412", "http error 403", "http error 429")):
        return "source_refused"
    return "no_candidate"


def extract(platform, url, diagnostics=None):
    if not allowed(platform, url):
        return []
    exe = PROVIDERS[platform][0]
    args = [sys.executable, "-m", "yt_dlp", "--ignore-config", "--no-cache-dir",
            "--no-playlist", "--skip-download", "--dump-single-json", "--socket-timeout", "7",
            "--retries", "0", "--extractor-retries", "0", "--use-extractors", exe, "--", url]
    try:
        run = subprocess.run(args, capture_output=True, timeout=24, check=True)
        if len(run.stdout) > 2_000_000:
            return []
        return progressive(json.loads(run.stdout), platform)
    except subprocess.CalledProcessError as error:
        if diagnostics is not None:
            diagnostics["reason"] = extraction_reason(error.stderr)
        return []
    except subprocess.TimeoutExpired:
        if diagnostics is not None:
            diagnostics["reason"] = "resolver_timeout"
        return []
    except (OSError, subprocess.SubprocessError, ValueError, TypeError):
        return []


def api(path, token, data=None):
    request = urllib.request.Request(API + path, data=data,
                                     headers={"Authorization": "Bearer " + token, "Content-Type": "application/json",
                                              "User-Agent": "VideoDL-Resolver/1.0"})
    with urllib.request.urlopen(request, timeout=17) as response:
        if response.status == 204:
            return None
        return json.loads(response.read(26000))


def failure_type(error):
    # Do not log URLs, credentials, response bodies or extracted links.
    if isinstance(error, HTTPError):
        return "HTTP " + str(error.code)
    reason = error.reason if isinstance(error, URLError) else error
    if isinstance(reason, socket.gaierror):
        return "DNS lookup"
    if isinstance(reason, TimeoutError):
        return "timeout"
    if isinstance(reason, ssl.SSLError):
        return "TLS handshake"
    if isinstance(reason, (ValueError, TypeError)):
        return "invalid response"
    return "network/IO"


def main():
    # The credential is presented via systemd, never a public config or command argument.
    token = (Path(os.environ["CREDENTIALS_DIRECTORY"]) / "agent-token").read_text().strip()
    last_error, last_log = None, 0
    while True:
        phase = "claim"
        try:
            job = api("/api/agent/take", token)
            if last_error is not None and last_error[0] == phase:
                print("VideoDL queue connection restored", file=sys.stderr, flush=True)
                last_error = None
            if job and isinstance(job.get("id"), str) and VALID_ID.fullmatch(job["id"]):
                platform = job.get("platform")
                diagnostics = {}
                formats = extract(platform, job.get("url"), diagnostics)
                phase = "report"
                api("/api/agent/result?id=" + job["id"], token,
                    json.dumps({"platform": platform, "formats": formats, **diagnostics}, separators=(",", ":")).encode())
                if last_error is not None and last_error[0] == phase:
                    print("VideoDL queue reporting restored", file=sys.stderr, flush=True)
                    last_error = None
                continue
        except (OSError, ValueError, TypeError) as error:
            now = time.monotonic()
            failure = (phase, failure_type(error))
            if failure != last_error or now - last_log >= 60:
                print(f"VideoDL queue {phase} failed: {failure[1]}", file=sys.stderr, flush=True)
                last_error, last_log = failure, now
        time.sleep(16)


if __name__ == "__main__":
    main()
