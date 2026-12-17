"""Convert a consistent, private Speed SQLite backup into an import for a new D1 database."""
import argparse
import hashlib
import os
from pathlib import Path
import re
import sqlite3

COLUMNS = ('id','token_hash','bytes','duration_ms','created_at','updated_at','finished')
UUID = re.compile(r'[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}')
HASH = re.compile(r'[0-9a-f]{64}')


def run(source: Path, destination: Path, expected_bytes: int, expected_sessions: int):
    source = source.resolve(strict=True)
    if source == destination.resolve() or destination.exists() or destination.is_symlink():
        raise ValueError('Destination must be a new private file')
    if Path(str(source)+'-wal').exists() or Path(str(source)+'-shm').exists():
        raise ValueError('Use a consistent online-backup copy, not a live SQLite file')
    with sqlite3.connect(source.as_uri()+'?mode=ro', uri=True) as db:
        if db.execute('PRAGMA quick_check').fetchone() != ('ok',):
            raise ValueError('Source backup failed integrity check')
        columns = tuple(row[1] for row in db.execute('PRAGMA table_info(speed_runs)'))
        if columns != COLUMNS:
            raise ValueError('Unexpected Speed schema')
        totals = db.execute('SELECT coalesce(sum(bytes),0),count(CASE WHEN bytes>0 THEN 1 END),count(*) FROM speed_runs').fetchone()
        if totals[:2] != (expected_bytes, expected_sessions):
            raise ValueError('Backup totals do not match the drained live API')
        digest = hashlib.sha256()
        descriptor = os.open(destination, os.O_CREAT|os.O_EXCL|os.O_WRONLY, 0o600)
        try:
            with os.fdopen(descriptor,'wb') as output:
                def write(sql):
                    raw=sql.encode('utf-8');output.write(raw);digest.update(raw)
                write('CREATE TABLE IF NOT EXISTS speed_runs (id TEXT PRIMARY KEY,token_hash TEXT NOT NULL,bytes INTEGER NOT NULL DEFAULT 0,duration_ms INTEGER NOT NULL DEFAULT 0,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,finished INTEGER NOT NULL DEFAULT 0);\n')
                for identity, token_hash, size, duration, created, updated, finished in db.execute('SELECT '+','.join(COLUMNS)+' FROM speed_runs ORDER BY id'):
                    if not isinstance(identity,str) or not UUID.fullmatch(identity) or not isinstance(token_hash,str) or not HASH.fullmatch(token_hash):
                        raise ValueError('Unexpected Speed task identifier or hash')
                    if not all(isinstance(i,int) and i>=0 for i in (size,duration,created,updated,finished)) or finished not in (0,1) or updated<created:
                        raise ValueError('Invalid numeric values in backup')
                    write(f"INSERT INTO speed_runs VALUES('{identity}','{token_hash}',{size},{duration},{created},{updated},{finished});\n")
        except BaseException:
            destination.unlink(missing_ok=True)
            raise
    return {'bytes':totals[0],'sessions':totals[1],'rows':totals[2],'sql_sha256':digest.hexdigest()}


if __name__=='__main__':
    import json
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('snapshot', type=Path)
    parser.add_argument('private_sql', type=Path)
    parser.add_argument('--expected-bytes', type=int, required=True)
    parser.add_argument('--expected-sessions', type=int, required=True)
    args=parser.parse_args()
    print(json.dumps(run(args.snapshot,args.private_sql,args.expected_bytes,args.expected_sessions)))
