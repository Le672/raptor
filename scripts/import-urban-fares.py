import argparse
import hashlib
import json
from collections import defaultdict
from datetime import datetime, timezone

import openpyxl


def read_matrix(path, header, expected):
    with open(path, "rb") as source:
        digest = hashlib.sha256(source.read()).hexdigest()
    if digest != expected:
        raise ValueError("Official workbook checksum mismatch")
    sheet = openpyxl.load_workbook(path, data_only=True).active
    columns = defaultdict(list)
    for column in range(3, sheet.max_column + 1):
        name = sheet.cell(header, column).value
        if isinstance(name, str) and name.strip():
            columns[name.strip()].append(column)
    rows = defaultdict(list)
    lines = defaultdict(list)
    line = None
    for row in range(header + 1, sheet.max_row + 1):
        name = sheet.cell(row, 2).value
        if not isinstance(name, str) or name.strip() not in columns:
            continue
        line = sheet.cell(row, 1).value or line
        rows[name.strip()].append(row)
        lines[line].append(name.strip())

    def fare(origin, destination):
        values = {sheet.cell(row, column).value for row in rows[origin] for column in columns[destination]}
        reverse = {sheet.cell(row, column).value for row in rows[destination] for column in columns[origin]}
        if len(values) != 1 or values != reverse:
            return None
        value = next(iter(values))
        return int(value) if isinstance(value, (int, float)) and value > 0 and int(value) == value and value < 36 else None

    return rows, lines, fare, {name: [rows[name][0], columns[name][0]] for name in rows}


parser = argparse.ArgumentParser()
parser.add_argument("previous")
parser.add_argument("current")
arguments = parser.parse_args()
old_rows, old_lines, old_fare, old_positions = read_matrix(arguments.previous, 7, "85bfeac45f393dd3590cdc3f4f029b871e32f194bbe6b6274bc297ae0170790f")
new_rows, new_lines, new_fare, new_positions = read_matrix(arguments.current, 3, "67da7c876703552e919284c54cd3d108d2049d9ca097d4a58cd5e0bc12669544")
stations = sorted(set(old_rows) & set(new_rows))
digits = "0123456789abcdefghijklmnopqrstuvwxyz"
matrix = []
for origin in stations:
    values = []
    for destination in stations:
        amount = old_fare(origin, destination)
        values.append(digits[amount] if amount is not None and amount == new_fare(origin, destination) else "_")
    matrix.append("".join(values))
print(json.dumps({"checkedAt": datetime.now(timezone.utc).isoformat(), "stations": stations, "lines": dict(new_lines), "positions": [[old_positions[name], new_positions[name]] for name in stations], "matrix": matrix}, ensure_ascii=False, separators=(",", ":")))
