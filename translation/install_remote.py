"""Run on the existing lab VPS with SOURCE_B64 supplied by the release uploader."""
from pathlib import Path
import base64
import datetime
import json
import shutil
import subprocess
import time

root = Path('/opt/yukino-translate')
lab = Path('/opt/yukino-lab')
assert root.is_dir() and (root / 'venv/bin/python').exists()
assert json.loads((lab / 'project.json').read_text())['project'] == 'yukino-lab'
backup = Path('/var/backups/yukino-lab') / ('translation-' + datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ'))
backup.mkdir(mode=0o700, parents=True)
files = [lab/'nginx.conf', lab/'compose.pinned.json', root/'service.py', Path('/etc/systemd/system/yukino-translate.service')]
existing = {}
for i, path in enumerate(files):
    if path.exists():
        existing[str(path)] = True
        shutil.copy2(path, backup / str(i))
    else:
        existing[str(path)] = False


def run(args, timeout=80):
    r = subprocess.run([str(x) for x in args], capture_output=True, text=True, timeout=timeout)
    if r.returncode:
        raise RuntimeError((r.stderr or r.stdout)[-800:])
    return r.stdout


compose = ['docker', 'compose', '-p', 'yukino-lab', '-f', lab/'compose.pinned.json']
try:
    source = base64.b64decode(SOURCE_B64)
    compile(source, 'service.py', 'exec')
    (root/'service.py').write_bytes(source)
    unit = files[-1]
    if unit.exists():
        assert 'Yukino self-hosted translation' in unit.read_text()
    unit.write_text('''[Unit]
Description=Yukino self-hosted translation
After=network.target

[Service]
Type=simple
DynamicUser=yes
StateDirectory=yukino-translate
StateDirectoryMode=0700
RuntimeDirectory=yukino-translate
RuntimeDirectoryMode=0755
RuntimeDirectoryPreserve=yes
WorkingDirectory=/opt/yukino-translate
ExecStart=/opt/yukino-translate/venv/bin/python /opt/yukino-translate/service.py
Environment=PYTHONDONTWRITEBYTECODE=1
Environment=OPENBLAS_NUM_THREADS=1
Environment=OMP_NUM_THREADS=1
Restart=on-failure
RestartSec=4
MemoryMax=1536M
CPUQuota=60%
TasksMax=32
NoNewPrivileges=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectSystem=strict
ProtectHome=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictAddressFamilies=AF_UNIX
CapabilityBoundingSet=
UMask=0077

[Install]
WantedBy=multi-user.target
''')
    run(['systemctl', 'daemon-reload'])
    run(['systemctl', 'enable', 'yukino-translate'])
    run(['systemctl', 'restart', 'yukino-translate'])
    for _ in range(20):
        try:
            health = json.loads(run(['curl', '-sSf', '--max-time', '2', '--unix-socket', '/run/yukino-translate/service.sock', 'http://localhost/health']))
            if health.get('ok'):
                break
        except (RuntimeError, ValueError):
            time.sleep(0.5)
    else:
        raise RuntimeError('translation did not become healthy')
    data = json.loads(files[1].read_text())
    volumes = data['services']['edge'].setdefault('volumes', [])
    mount = '/run/yukino-translate:/run/yukino-translate:ro'
    if mount not in volumes:
        volumes.append(mount)
    files[1].write_text(json.dumps(data, indent=2)+'\n')
    nginx = files[0].read_text()
    marker = '        # Self-hosted page translation. No external translation API.\n'
    if marker not in nginx:
        point = 'server_name tools.yukino.bond;'
        assert nginx.count(point) == 1
        nginx = nginx.replace(point, point+'''
        # Self-hosted page translation. No external translation API.
        location = /lab/api/translate {
            client_max_body_size 18k;
            access_log off;
            proxy_read_timeout 60s;
            proxy_send_timeout 15s;
            proxy_set_header X-Translate-Client $http_cf_connecting_ip;
            proxy_pass http://unix:/run/yukino-translate/service.sock:;
        }
''')
        files[0].write_text(nginx)
    run(compose+['run', '--rm', '--no-deps', '--entrypoint', 'nginx', 'edge', '-t'])
    run(compose+['up', '-d', '--no-deps', 'edge'])
    run(compose+['exec', '-T', 'edge', 'nginx', '-t'])
    print('translation service and gateway ready; rollback', backup.name)
except Exception:
    for i, path in enumerate(files):
        if existing[str(path)]:
            shutil.copy2(backup / str(i), path)
        elif path in [files[2],files[3]] and path.exists():
            path.unlink()
    run(['systemctl', 'daemon-reload'])
    if existing[str(files[-1])]:
        run(['systemctl', 'restart', 'yukino-translate'])
    else:
        subprocess.run(['systemctl', 'stop', 'yukino-translate'], capture_output=True)
    run(compose+['up', '-d', '--no-deps', 'edge'])
    raise
