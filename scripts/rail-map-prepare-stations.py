"""Refresh the static station roster from the documented public 12306 file."""
from datetime import datetime
import json
from pathlib import Path
import re
import sys
from zoneinfo import ZoneInfo

source, output = map(Path, sys.argv[1:3])
old = json.loads(output.read_text(encoding="utf-8"))
stations = {}
for row in source.read_text(encoding="utf-8-sig").split("@")[1:]:
    fields = row.split("|")
    if len(fields) >= 3 and re.fullmatch(r"[A-Z]{3}", fields[2]) and fields[1]:
        if fields[2] in stations and stations[fields[2]] != fields[1]:
            raise ValueError("Conflicting official station codes")
        stations[fields[2]] = fields[1]
if len(stations) < max(3000, len(old["stations"]) * .98):
    raise ValueError("Official station roster unexpectedly small; existing roster preserved")
new = dict(old, checkedOn=datetime.now(ZoneInfo("Asia/Shanghai")).date().isoformat(),
           stations=[{"code": code, "name": name} for code, name in stations.items()])
output.write_text(json.dumps(new, ensure_ascii=False, separators=(",", ":"))+"\n", encoding="utf-8")
