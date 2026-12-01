"""Rasterize the versioned OSM railway overview for zoom levels 2 through 9.

Run with Pillow installed and the repository root as the working directory.
Detailed track geometry remains in the existing railway-network cache.
"""
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path("public/rail-network")
TILE = 256
SUPERSAMPLE = 2


def projected(lon, lat):
    # Match coordtransform's WGS84-to-GCJ02 conversion used by the map.
    if 73.66 < lon < 135.05 and 3.86 < lat < 53.55:
        x, y = lon - 105, lat - 35
        base = (20 * math.sin(6 * x * math.pi) + 20 * math.sin(2 * x * math.pi)) * 2 / 3
        shift_y = -100 + 2 * x + 3 * y + .2 * y * y + .1 * x * y + .2 * math.sqrt(abs(x))
        shift_y += base + (20 * math.sin(y * math.pi) + 40 * math.sin(y / 3 * math.pi)) * 2 / 3
        shift_y += (160 * math.sin(y / 12 * math.pi) + 320 * math.sin(y / 30 * math.pi)) * 2 / 3
        shift_x = 300 + x + 2 * y + .1 * x * x + .1 * x * y + .1 * math.sqrt(abs(x))
        shift_x += base + (20 * math.sin(x * math.pi) + 40 * math.sin(x / 3 * math.pi)) * 2 / 3
        shift_x += (150 * math.sin(x / 12 * math.pi) + 300 * math.sin(x / 30 * math.pi)) * 2 / 3
        latitude = math.radians(lat)
        magic = 1 - 0.00669342162296594323 * math.sin(latitude) ** 2
        lon += math.degrees(shift_x * math.sqrt(magic) / (6378245 * math.cos(latitude)))
        lat += math.degrees(shift_y * magic ** 1.5 / (6378245 * (1 - 0.00669342162296594323)))
    return (lon + 180) / 360, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2


def build():
    manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
    overview = json.loads((ROOT / manifest["overview"]["file"]).read_text(encoding="utf-8"))
    destination = ROOT / manifest["version"] / "national-overview-v1"
    destination.mkdir(parents=True, exist_ok=True)
    lines = [[projected(*point) for point in line] for line in overview["lines"]]
    coverage = []
    size = TILE * SUPERSAMPLE
    for zoom in range(2, 10):
        world = 2 ** zoom
        images = {}
        for line in lines:
            for (ax, ay), (bx, by) in zip(line, line[1:]):
                ax, ay, bx, by = ax * world, ay * world, bx * world, by * world
                for x in range(math.floor(min(ax, bx)), math.floor(max(ax, bx)) + 1):
                    for y in range(math.floor(min(ay, by)), math.floor(max(ay, by)) + 1):
                        key = (x, y)
                        if key not in images:
                            image = Image.new("L", (size, size))
                            images[key] = image, ImageDraw.Draw(image)
                        _, draw = images[key]
                        draw.line(((round((ax - x) * size), round((ay - y) * size)),
                                   (round((bx - x) * size), round((by - y) * size))), fill=155, width=2)
        for (x, y), (image, _) in sorted(images.items()):
            key = f"{zoom}-{x}-{y}"
            tile = Image.new("RGBA", (TILE, TILE), (162, 186, 196, 0))
            tile.putalpha(image.resize((TILE, TILE), Image.Resampling.BOX))
            tile.save(destination / f"{key}.png", optimize=True)
            coverage.append(key)
        print(f"z{zoom}: {len(images)} tiles", flush=True)
    (destination / "index.json").write_text(json.dumps({
        "version": manifest["version"], "tiles": coverage, "detail": overview["tiles"],
    }, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    build()
