"""Bounded, self-hosted page translation. No text or credentials are logged."""
from contextlib import closing
from collections import OrderedDict, deque
from hashlib import sha256
from http.server import BaseHTTPRequestHandler
from pathlib import Path
import json
import os
import re
import socketserver
import sqlite3
import threading
import time

LANGUAGES = {'zh', 'en', 'ja'}
ORIGIN = re.compile(r'https://(?:[a-z0-9-]+\.)?yukino\.bond\Z')


def validate(payload):
    if not isinstance(payload, dict) or not isinstance(payload.get('items'), list):
        raise ValueError('invalid items')
    items = payload['items']
    if not 1 <= len(items) <= 16:
        raise ValueError('invalid batch size')
    total = 0
    for item in items:
        if not isinstance(item, dict) or not isinstance(item.get('source'), str) or not isinstance(item.get('target'), str) or item['source'] not in LANGUAGES or item['target'] not in LANGUAGES:
            raise ValueError('invalid language')
        text = item.get('text')
        if not isinstance(text, str) or not text.strip() or len(text) > 1200:
            raise ValueError('invalid text')
        total += len(text)
    if total > 3600:
        raise ValueError('batch too large')
    return items


class Engine:
    def __init__(self, root):
        self.root = Path(root)
        self.models = OrderedDict()

    def model(self, pair):
        if pair in self.models:
            self.models.move_to_end(pair)
            return self.models[pair]
        # Two loaded models cover every pivot route, with a bounded resident set.
        if len(self.models) >= 2:
            _, (translator, _) = self.models.popitem(last=False)
            translator.unload_model()
            del translator
        import ctranslate2
        import sentencepiece
        model_root = next((self.root / pair).glob('*/metadata.json')).parent
        translator = ctranslate2.Translator(str(model_root / 'model'), device='cpu',
            compute_type='int8', inter_threads=1, intra_threads=1)
        tokenizer = sentencepiece.SentencePieceProcessor(model_file=str(model_root / 'sentencepiece.model'))
        self.models[pair] = (translator, tokenizer)
        return translator, tokenizer

    def translate(self, text, source, target):
        if source == target:
            return text
        route = [source, target] if 'en' in (source, target) else [source, 'en', target]
        for a, b in zip(route, route[1:]):
            translator, tokenizer = self.model(a + '_' + b)
            tokens = tokenizer.encode(text, out_type=str)
            result = translator.translate_batch([tokens], beam_size=1,
                max_input_length=1024, max_decoding_length=512)[0]
            text = tokenizer.decode(result.hypotheses[0]).replace('▁', ' ').strip()
        return text


class Translation:
    def __init__(self, database, engine):
        self.database = str(database)
        self.engine = engine
        self.lock = threading.Lock()
        with closing(sqlite3.connect(self.database)) as db, db:
            db.execute('CREATE TABLE IF NOT EXISTS translations (key TEXT PRIMARY KEY, text TEXT NOT NULL, used_at INTEGER NOT NULL)')

    def batch(self, items):
        if not self.lock.acquire(timeout=25):
            raise TimeoutError('busy')
        try:
            output = []
            with closing(sqlite3.connect(self.database, timeout=5)) as db, db:
                now = int(time.time())
                for item in items:
                    if item['source'] == item['target']:
                        output.append(item['text'])
                        continue
                    key = sha256(json.dumps([item['source'], item['target'], item['text']], ensure_ascii=False).encode()).hexdigest()
                    row = db.execute('SELECT text FROM translations WHERE key=?', (key,)).fetchone()
                    if row:
                        text = row[0]
                        db.execute('UPDATE translations SET used_at=? WHERE key=?', (now, key))
                    else:
                        text = self.engine.translate(item['text'], item['source'], item['target'])
                        if not isinstance(text, str) or not text.strip() or len(text) > 6000:
                            raise ValueError('translation unavailable')
                        db.execute('INSERT INTO translations VALUES (?,?,?)', (key, text, now))
                    output.append(text)
                db.execute('DELETE FROM translations WHERE used_at < ?', (now - 60 * 86400,))
                db.execute('DELETE FROM translations WHERE key IN (SELECT key FROM translations ORDER BY used_at DESC LIMIT -1 OFFSET 50000)')
            return output
        finally:
            self.lock.release()


class Handler(BaseHTTPRequestHandler):
    server_version = 'YukinoTranslate/1'
    protocol_version = 'HTTP/1.1'
    slots = threading.BoundedSemaphore(4)
    rates = {}
    rate_lock = threading.Lock()

    def log_message(self, *_):
        pass

    def origin_allowed(self):
        origin = self.headers.get('Origin', '')
        return not origin or bool(ORIGIN.fullmatch(origin))

    def send_json(self, value, status=200):
        data = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        origin = self.headers.get('Origin', '')
        if origin and ORIGIN.fullmatch(origin):
            self.send_header('Access-Control-Allow-Origin', origin)
        self.send_header('Vary', 'Origin')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Max-Age', '3600')
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_json({}, 200 if self.origin_allowed() else 403)

    def do_GET(self):
        self.send_json({'ok': True, 'languages': ['zh', 'en', 'ja'], 'engine': 'self-hosted'})

    def do_POST(self):
        self.close_connection = True
        if not self.origin_allowed():
            self.send_json({'error': 'origin'}, 403)
            return
        # Nginx replaces this header using its trusted incoming Cloudflare IP.
        client = self.headers.get('X-Translate-Client', 'local')[:80]
        now = time.monotonic()
        with self.rate_lock:
            if len(self.rates) > 4096:
                self.rates.clear()
            bucket = self.rates.setdefault(client, deque())
            while bucket and now - bucket[0] > 60:
                bucket.popleft()
            permitted = len(bucket) < 120
            if permitted:
                bucket.append(now)
        if not permitted or not self.slots.acquire(blocking=False):
            self.send_json({'error': 'busy'}, 429)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 18000:
                self.send_json({'error': 'request too large'}, 413)
                return
            self.connection.settimeout(12)
            items = validate(json.loads(self.rfile.read(length)))
            translated = self.server.translation.batch(items)
            self.send_json({'translations': translated, 'machineTranslated': True})
        except (ValueError, json.JSONDecodeError):
            self.send_json({'error': 'invalid request'}, 400)
        except TimeoutError:
            self.send_json({'error': 'busy'}, 503)
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as error:
            print('translation failed', type(error).__name__, flush=True)
            self.send_json({'error': 'translation unavailable'}, 503)
        finally:
            self.slots.release()


if __name__ == '__main__':
    class Server(socketserver.ThreadingMixIn, socketserver.UnixStreamServer):
        daemon_threads = True

    path = Path(os.environ.get('TRANSLATION_SOCKET', '/run/yukino-translate/service.sock'))
    if path.exists():
        path.unlink()
    state = Path(os.environ.get('STATE_DIRECTORY', '/var/lib/yukino-translate'))
    with Server(str(path), Handler) as server:
        os.chmod(path, 0o666)
        server.translation = Translation(state / 'cache.sqlite3', Engine('/opt/yukino-translate/models'))
        print('translation ready', flush=True)
        server.serve_forever()
