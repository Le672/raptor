"""Join operating-speed evidence to explicit OSM infrastructure identity.

A way's maxspeed, coordinates and proximity are never inputs to this join.
The remaining graph can be displayed without misleading speed colors.
"""
from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
import unicodedata
from urllib.parse import urlsplit

THRESHOLDS = (80, 120, 160, 200, 250, 300, 310, 350, 400)
OUT_OF_SCOPE = 2 | 4 | 16  # service tracks, industrial/test, and preserved


def speed_class(speed):
    return 0 if speed is None else 1 + sum(speed >= threshold for threshold in THRESHOLDS)


def normalized(value):
    return " ".join(unicodedata.normalize("NFKC", value).casefold().split())


def identities(values):
    return sorted({value.strip() for value in values if isinstance(value, str) and value.strip()})


def way_identity(tags):
    return (identities(tags.get(key) for key in ("name:zh", "name:zh-Hans", "name:zh-Hant",
             "name", "official_name:zh", "official_name")),
            identities(tags.get(key) for key in ("railway:ref", "ref")))


def positive_int(value):
    return type(value) is int and value > 0


class OperatingSpeedRegistry:
    def __init__(self, payload, as_of=None):
        if payload.get("schema") != 1 or not isinstance(payload.get("lines"), list):
            raise ValueError("Invalid operating speed registry")
        # China Standard Time is UTC+08:00 year round.
        self.as_of = as_of or (datetime.now(timezone.utc) + timedelta(hours=8)).date()
        self.lines = {}
        self.keys = {key: defaultdict(set) for key in ("wayId", "relationId", "exactName", "exactRef")}
        for row in payload["lines"]:
            key, name = row.get("id"), row.get("name")
            status, speed = row.get("status", "verified"), row.get("maxOperatingSpeedKmh")
            source = row.get("sourceUrl")
            if (not isinstance(key, str) or not key.strip() or key in self.lines
                    or not isinstance(name, str) or not name.strip()
                    or status not in {"verified", "disputed", "unverified"}
                    or status == "verified" and (not positive_int(speed) or speed > 600
                        or not isinstance(source, str) or urlsplit(source).scheme not in {"https", "http"}
                        or not urlsplit(source).hostname)):
                raise ValueError(f"Invalid line-specific operating speed evidence: {key}")
            for field in ("effectiveDate", "asOf"):
                if field in row:
                    date.fromisoformat(row[field])
            self.lines[key] = row
            for field, lookup in (("wayIds", "wayId"), ("relationIds", "relationId"), ("aliases", "exactName"), ("refs", "exactRef")):
                values = row.get(field, [])
                numeric = field.endswith("Ids")
                if (not isinstance(values, list)
                        or any(not (positive_int(value) if numeric else isinstance(value, str) and value.strip()) for value in values)):
                    raise ValueError(f"Invalid operating speed registry {field}: {key}")
                for value in values:
                    self.keys[lookup][value if numeric else normalized(value)].add(key)
            self.keys["exactName"][normalized(name)].add(key)

    def resolve(self, way, flags, metadata=((), (), ())):
        if flags & OUT_OF_SCOPE:
            return None, "excluded"
        names, refs, relations = metadata
        matches = {}
        for method, values in (("wayId", (way,)), ("relationId", relations),
                               ("exactName", map(normalized, names)), ("exactRef", map(normalized, refs))):
            found = set().union(*(self.keys[method].get(value, ()) for value in values))
            if found:
                matches[method] = found
        candidates = set().union(*matches.values())
        if not candidates:
            return None, "unmatched"
        if len(candidates) != 1:
            return None, "ambiguous"
        key = next(iter(candidates))
        row = self.lines[key]
        if row.get("status", "verified") != "verified" or ("effectiveDate" in row and date.fromisoformat(row["effectiveDate"]) > self.as_of):
            return None, "unverified"
        return key, next(iter(matches))
