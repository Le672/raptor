"""Atomically publish a validated timetable and a content-addressed manifest.
Both data and manifest commits enter the branch in one non-forced ref update;
legacy schedule.json and immutable past commit URLs use the same Git blob.
"""
import argparse, hashlib, json, os, re, subprocess, tempfile
from datetime import date, datetime, timezone
from pathlib import Path
MAX_BYTES=24*1024*1024
REF="refs/heads/rail-national-data"
def run(*args, env=None, input=None, check=True):
    return subprocess.run(args, env=env, input=input, check=check, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
def git(*args, **kw):return run("git",*args,**kw).stdout
def now():return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00","Z")
def inspect(blob, today=None):
    if not 0<len(blob)<=MAX_BYTES:raise ValueError("invalid snapshot bytes")
    s=json.loads(blob)
    if s.get("schema")!=1:raise ValueError("invalid snapshot schema")
    feed=date.fromisoformat(s["feedDate"])
    days=[date.fromisoformat(row[0]) for row in s["days"]]
    if today is not None:
        if feed>today or today not in days or len(s.get("trains",[]))==0:
            raise ValueError("snapshot not current")
        if not re.fullmatch(r"20[0-9]{10}-v1",s.get("routingGraphVersion","")):
            raise ValueError("unverified routing graph")
        c=s.get("geometryCoverage",{})
        valid,total=c.get("valid"),c.get("total")
        if not isinstance(valid,int) or not isinstance(total,int) or not 0<=valid<=total or total<=0:
            raise ValueError("invalid geometry counts")
        if abs(valid/total-c.get("ratio",-1))>0.00001 or not 0<=c.get("minimumRatio",-1)<=c.get("ratio",-2)<=1 or c.get("ratio",0)<.45:
            raise ValueError("unverified geometry coverage")
        if not s.get("feedUrl","").startswith("https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/"):
            raise ValueError("unverified timetable source")
    return {"sha256":hashlib.sha256(blob).hexdigest(),"bytes":len(blob),"feedDate":feed.isoformat()},max(days)
def show(commit,path):return git("show",f"{commit}:{path}")
def valid_version(v,metadata=None):
    if not isinstance(v,dict) or not re.fullmatch(r"[0-9a-f]{40}",str(v.get("commit"))) or not re.fullmatch(r"[0-9a-f]{64}",str(v.get("sha256"))):
        return False
    if not isinstance(v.get("bytes"),int) or not 0<v["bytes"]<=MAX_BYTES:
        return False
    try:
        date.fromisoformat(v["feedDate"])
        dt=datetime.fromisoformat(v["publishedAt"].replace("Z","+00:00"))
        if dt.tzinfo is None or dt>datetime.now(timezone.utc):return False
    except (ValueError,KeyError,TypeError,AttributeError):return False
    return metadata is None or all(v.get(k)==metadata[k] for k in metadata)
def publish(path,today,remote="origin",ref=REF):
    blob=path.read_bytes();metadata,latest=inspect(blob,today)
    timestamp=now()
    refs=git("ls-remote",remote,ref).decode().split()
    parent=refs[0] if refs else None;old_blob=None;previous=None;prior_manifest=None
    if parent:
        git("fetch","--depth=2",remote,parent)
        old_blob=show(parent,"schedule.json");old_meta,old_latest=inspect(old_blob)
        if metadata["feedDate"]<old_meta["feedDate"] or latest<old_latest:
            raise ValueError("refusing older timetable data")
        try:prior_manifest=json.loads(show(parent,"manifest.json"))
        except (subprocess.CalledProcessError,ValueError):pass
        if prior_manifest and prior_manifest.get("schema")==1 and valid_version(prior_manifest.get("current"),old_meta):
            candidate=prior_manifest["current"]
            # The previously published manifest already pins an immutable
            # ancestor. A shallow clone may not have that older data commit;
            # fetch it by its exact existing object ID, then compare bytes.
            try:
                if run("git","cat-file","-e",candidate["commit"],check=False).returncode!=0:
                    git("fetch","--depth=1",remote,candidate["commit"])
                if show(candidate["commit"],"schedule.json")==old_blob:previous=candidate
            except subprocess.CalledProcessError:
                # Parent itself is always an equally immutable exact fallback.
                pass
        if previous is None:
            previous={**old_meta,"commit":parent,"publishedAt":timestamp}
    with tempfile.TemporaryDirectory(prefix="rail-publish-") as tmp:
        env={**os.environ,"GIT_INDEX_FILE":str(Path(tmp)/"index")}
        data_blob=git("hash-object","-w",str(path)).decode().strip()
        git("update-index","--add","--cacheinfo",f"100644,{data_blob},schedule.json",env=env)
        data_tree=git("write-tree",env=env).decode().strip()
        if old_blob==blob and previous:
            current=previous
            previous=prior_manifest.get("previous") if prior_manifest and prior_manifest.get("current")==current else None
            # If previous is malformed do not advertise it. Current is validated
            # and immutable; older cache URLs remain reachable in Git history.
            if not valid_version(previous):
                previous=None
            data_commit=parent
        else:
            parents=["-p",parent] if parent else []
            data_commit=git("commit-tree",data_tree,*parents,"-m","Validated nationwide rail timetable snapshot").decode().strip()
            current={**metadata,"commit":data_commit,"publishedAt":timestamp}
        manifest={"schema":1,"current":current,"previous":previous,"checkedAt":timestamp}
        content=(json.dumps(manifest,ensure_ascii=False,separators=(",",":"))+"\n").encode()
        if len(content)>4096:raise ValueError("manifest too large")
        manifest_blob=git("hash-object","-w","--stdin",input=content).decode().strip()
        git("update-index","--add","--cacheinfo",f"100644,{manifest_blob},manifest.json",env=env)
        tree=git("write-tree",env=env).decode().strip()
        if parent and git("rev-parse",parent+"^{tree}").decode().strip()==tree:
            return current
        final=git("commit-tree",tree,"-p",data_commit,"-m","Publish nationwide rail timetable and immutable manifest").decode().strip()
        # Validate immutable and compatibility URLs before one atomic fast-forward.
        if show(current["commit"],"schedule.json")!=blob or show(final,"schedule.json")!=blob:
            raise ValueError("immutable and legacy data mismatch")
        git("push",remote,final+":"+ref)
        print("Published",final,"immutable",current["commit"],"SHA256",current["sha256"],"bytes",current["bytes"])
        return current
if __name__=="__main__":
    p=argparse.ArgumentParser(description=__doc__);p.add_argument("--snapshot",type=Path,required=True);p.add_argument("--today",type=date.fromisoformat,required=True);p.add_argument("--remote",default="origin");p.add_argument("--ref",default=REF);a=p.parse_args()
    publish(a.snapshot,a.today,a.remote,a.ref)
