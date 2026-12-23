"""Whole-line actual-speed references, never a train-number or design-speed estimate.

Published operating reports/technical references override OSM speed tags. Where
independent operating evidence is absent, OSM explicit maxspeed is a reference
only (not an assertion of commercial operating speed). Unknown remains neutral.
"""
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone
from pathlib import Path
import json
import hashlib
import re
from rail_line_operating_speeds import OUT_OF_SCOPE, OperatingSpeedRegistry, normalized
from rail_service_grades import LineGroups, read_asset

BASIS = 'whole-line-source-speed-v2'
DISPLAY_SCOPE = 'operating-network-v1'
HIDDEN_TRACK_CLASS = 15  # Hex f: not drawn. 0 remains a visible operating line of unknown speed.
BANDS = (80,100,120,140,160,200,250,300,310,350,400)


def band(speed):
    return 0 if not speed else 1+sum(speed >= x for x in BANDS[1:])


def classify_records(records, sources, today=None):
    today = today or (datetime.now(timezone.utc)+timedelta(hours=8)).date().isoformat()
    lengths=Counter(); names=defaultdict(Counter); tags=defaultdict(Counter); ways={}; first_ways={}
    for key,way,length,speed,flags,labels in records:
        if not key or flags & OUT_OF_SCOPE:continue
        lengths[key]+=length
        first_ways.setdefault(key,way)
        for label in labels:names[key][label]+=length
        if 0 < speed <= 350:
            tags[key][speed]+=length
            if (key,speed) not in ways:ways[key,speed]=way
    lines={}
    for key,length in lengths.items():
        row=sources.get(key)
        # An OSM ref may be reused. Require agreement with its actual mapped
        # infrastructure name before applying an archived reference.
        if row and row.get('names') and not (set(map(normalized,row['names'])) & set(map(normalized,names[key]))):row=None
        if row:
            row=dict(row); future=row.pop('future',None)
            if future and today>=future['effectiveDate']:
                row.update(future)
        else:
            # Avoid a tiny station/junction track setting the class of a long
            # main line. Preserve the actual highest consistently tagged speed.
            minimum=min(length,10000,max(100,min(500,length*.1),length*.02))
            candidates=[s for s,n in tags[key].items() if n>=minimum]
            if candidates:
                speed=max(candidates)
                row={'speed':speed,'kind':'mapped_speed','sourceUrl':f'https://www.openstreetmap.org/way/{ways[key,speed]}','taggedAtSpeedKm':round(tags[key][speed]/1000,3)}
            else:
                row={'speed':0,'kind':'no_public_speed','sourceUrl': f'https://www.openstreetmap.org/relation/{key.split(":",1)[1]}' if key.startswith('relation:') else f'https://www.openstreetmap.org/way/{first_ways[key]}'}
        lines[key]={**row,'name':row.get('name') or next(iter(names[key].most_common(1)),(key,0))[0],'names':list(names[key]),'trackKm':round(length/1000,3),'mappedSpeedKm':{str(s):round(n/1000,3) for s,n in sorted(tags[key].items())}}
    classes=[]; counts=defaultdict(Counter)
    for key,way,length,speed,flags,labels in records:
        if flags&OUT_OF_SCOPE:
            kind,value='excluded',0
        elif key:
            row=lines[key];kind,value=row['kind'],row['speed']
        elif 0<speed<=350:
            kind,value='unidentified_mapped_speed',speed
        else:
            kind,value='unidentified_no_speed',0
        classes.append(HIDDEN_TRACK_CLASS if kind=='excluded' else band(value));counts[kind]['edges']+=1;counts[kind]['meters']+=length
    return classes,{'basis':BASIS,'asOf':today,'lines':lines,'lineCount':len(lines),'match':{k:{'edges':v['edges'],'trackKm':round(v['meters']/1000,3)} for k,v in counts.items()}}


def scope_fingerprint(records, edges, geometry, parent, way_ids, names):
    """Exact selected ways, geometry and graph topology; fail closed on changes."""
    selected = []
    seen = set()
    accepted_names = {normalized(n) for n in names}
    for i, (key, way, length, speed, flags, labels) in enumerate(records):
        if way not in way_ids or flags & OUT_OF_SCOPE:
            continue
        if key != parent or not accepted_names.intersection(map(normalized, labels)):
            return None, []
        line = geometry.get(i)
        if not line or len(line) < 2:
            return None, []
        points = tuple((round(x*10000000), round(y*10000000)) for x,y in line)
        signature = (way, length, flags, min(points, points[::-1]))
        selected.append((i, signature, points))
        seen.add(way)
    if seen != way_ids or not selected:
        return None, []
    nodes = {}
    incidence = defaultdict(list)
    for i, signature, points in selected:
        u,v = edges[i][:2]
        for node, point in ((u,points[0]),(v,points[-1])):
            if node in nodes and nodes[node] != point:
                return None, []
            nodes[node] = point
            incidence[node].append(signature)
    selected_indices = {i for i, _, _ in selected}
    external = defaultdict(list)
    for i, (key,way,length,speed,flags,labels) in enumerate(records):
        if i in selected_indices or flags & OUT_OF_SCOPE:
            continue
        u,v = edges[i][:2]
        for node in (u,v):
            if node in nodes:
                external[node].append((key or '',way,flags))
    node_entries = sorted((point, sorted(incidence[node]), sorted(external[node]))
                          for node,point in nodes.items())
    payload = [sorted(signature for _,signature,_ in selected),node_entries]
    digest = hashlib.sha256(json.dumps(payload,separators=(',',':')).encode()).hexdigest()
    return digest, sorted(selected_indices)


def source_scopes(source_rows):
    """Validate optional sub-line references before they can classify any edge."""
    scopes = {}
    occupied = set()
    for key,row in source_rows.items():
        scope = row.get('scope')
        if scope is None:
            continue
        parent = scope.get('parentKey')
        ids = scope.get('wayIds')
        fingerprint = scope.get('geometryTopologySha256')
        if not isinstance(parent,str) or key != parent+'#current' or parent in source_rows or not row.get('names') or not isinstance(ids,list) or not ids or any(type(w) is not int or w <= 0 for w in ids) or len(ids) != len(set(ids)) or not isinstance(fingerprint,str) or re.fullmatch('[0-9a-f]{64}',fingerprint) is None or not isinstance(scope.get('networkVersion'),str):
            raise ValueError(f'Invalid scoped railway speed source {key}')
        ways=set(ids)
        if occupied.intersection(ways):
            raise ValueError(f'Overlapping scoped railway speed source {key}')
        occupied.update(ways)
        scopes[key]=(parent,ways,fingerprint,row['names'])
    return scopes,occupied


def classify_network(root,manifest,catalog,registry_data,today=None):
    if catalog.get('schema')!=1:raise ValueError('Invalid railway speed source catalog')
    source_rows=catalog['lines']; scopes,scoped_ids=source_scopes(source_rows); today=today or (datetime.now(timezone.utc)+timedelta(hours=8)).date().isoformat()
    for key,row in source_rows.items():
        if not (0<row['speed']<=400 or row['speed']==0 and row['kind']=='not_operating_yet') or not row['sourceUrl'].startswith(('https://','http://')):
            raise ValueError(f'Invalid line speed source {key}')
    version=manifest['version']; graph=read_asset(root,manifest['graph']);edges=[]
    for desc in graph['edgeFiles']:
        part=read_asset(root,desc)
        if part['version']!=version or part['first']!=len(edges) or len(part['edges'])!=desc['count']:raise ValueError('Incomplete speed graph')
        edges.extend(part['edges'])
    if len(edges)!=manifest['counts']['edges']:raise ValueError('Missing edges')
    identity=read_asset(root,manifest['lineIdentity']);
    if identity['version']!=version:raise ValueError('Wrong line identity')
    metadata={w:(n,r,l) for w,n,r,l in identity['ways']};groups=LineGroups(metadata)
    # Only exact, specific names without a contradictory reference/relation
    # may receive an identity. Generic line labels are not merged nationally.
    name_to_keys=defaultdict(set)
    for w,m in metadata.items():
        k=groups.key(m)
        if k:
            for n in m[0]:name_to_keys[normalized(n)].add(k)
    reg=OperatingSpeedRegistry(registry_data); legacy=defaultdict(set);records=[];scope_geometry={}
    for desc in manifest['geometry']:
        part=read_asset(root,desc)
        if part['version']!=version or part['first']!=len(records) or len(part['osmWays'])!=desc['count']:raise ValueError('Incomplete speed geometry')
        for offset,w in enumerate(part['osmWays']):
            _,_,length,speed,flags=edges[len(records)];m=metadata.get(w,((),(),()));key=groups.key(m)
            if not key and not m[1] and not m[2] and m[0]:
                candidates=set().union(*(name_to_keys[normalized(n)] for n in m[0]))
                if len(candidates)==1:key=next(iter(candidates))
                elif not candidates and len(m[0])==1 and len(m[0][0])>=3 and (m[0][0].endswith('线') or m[0][0].endswith('铁路')) and m[0][0] not in {'联络线','铁路正线','铁路支线','西干线','东干线','南干线','北干线'}:key='name:'+m[0][0]
            if key and key not in source_rows:
                rid,_=reg.resolve(w,flags,m)
                if rid:legacy[key].add(rid)
            if w in scoped_ids:
                scope_geometry[len(records)]=part['lines'][offset]
            records.append((key,w,length,speed,flags,m[0]))
    if len(records)!=len(edges):raise ValueError('Geometry/graph length mismatch')
    scope_audit={}
    for key,(parent,ways,expected,names) in scopes.items():
        actual,indices=scope_fingerprint(records,edges,scope_geometry,parent,ways,names)
        if actual!=expected:
            scope_audit[key]={'status':'scope_changed_or_unmatched','expectedSha256':expected,'actualSha256':actual}
            continue
        for i in indices:
            records[i]=(key,*records[i][1:])
        scope_audit[key]={'status':'verified','sha256':actual,'edgeCount':len(indices),'trackKm':round(sum(records[i][2] for i in indices)/1000,3)}
    merged=dict(source_rows)
    for key,ids in legacy.items():
        if len(ids)==1:
            row=reg.lines[next(iter(ids))];merged[key]={'speed':row['maxOperatingSpeedKmh'],'name':row['name'],'sourceUrl':row['sourceUrl'],'kind':'operating_report','note':row.get('sectionNote')}
    classes,audit=classify_records(records,merged,today)
    if scope_audit:audit['scopeVerification']=scope_audit
    audit['version']=version;audit['geometrySnapshotAt']=manifest.get('snapshotAt');audit['source']='Line-specific public operating/technical evidence and explicit OSM maxspeed records; no timetable category or design-speed inference.'
    return classes,audit
