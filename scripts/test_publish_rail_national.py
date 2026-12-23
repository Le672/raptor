import json, hashlib, subprocess, tempfile, unittest
from pathlib import Path
from datetime import date
SCRIPT=Path(__file__).with_name("publish-rail-national.py").resolve(); REF="refs/heads/rail-national-data"; DAY=date.today().isoformat()
def cmd(cwd,*args,check=True):return subprocess.run(args,cwd=cwd,check=check,stdout=subprocess.PIPE,stderr=subprocess.PIPE,text=True)
class Tests(unittest.TestCase):
 def setUp(self):
  self.t=tempfile.TemporaryDirectory();self.root=Path(self.t.name);self.remote=self.root/"remote.git";self.repo=self.root/"repo";self.remote.mkdir();self.repo.mkdir()
  cmd(self.remote,"git","init","--bare","-q");cmd(self.repo,"git","init","-q");cmd(self.repo,"git","config","user.name","T");cmd(self.repo,"git","config","user.email","t@example.org");cmd(self.repo,"git","remote","add","origin",str(self.remote));self.snapshot=self.root/"snapshot.json"
 def tearDown(self):self.t.cleanup()
 def write(self,token,feed=DAY,ratio=.95):
  self.snapshot.write_text(json.dumps({"schema":1,"feedDate":feed,"days":[[DAY,1,1]],"routingGraphVersion":"202612212122-v1","geometryCoverage":{"valid":round(ratio*100),"total":100,"ratio":ratio,"minimumRatio":.65},"feedUrl":"https://github.com/wensimehrp/chinese-railway-gtfs/releases/tag/gtfs-20261222-084124","trains":[["G1"]],"paths":[[]],"token":token},separators=(",",":")))
 def publish(self,check=True):
  r=cmd(self.repo,"python",str(SCRIPT),"--snapshot",str(self.snapshot),"--today",DAY,check=False)
  if check:self.assertEqual(r.returncode,0,r.stderr)
  return r
 def head(self):return cmd(self.remote,"git","rev-parse",REF).stdout.strip()
 def get(self,rev,path):return cmd(self.remote,"git","show",rev+":"+path).stdout
 def manifest(self):return json.loads(self.get(self.head(),"manifest.json"))
 def current(self,m):
  a=self.get(m["current"]["commit"],"schedule.json").encode();self.assertEqual(a,self.snapshot.read_bytes());self.assertEqual(hashlib.sha256(a).hexdigest(),m["current"]["sha256"]);self.assertEqual(len(a),m["current"]["bytes"]);self.assertEqual(self.get(self.head(),"schedule.json").encode(),a)
  self.assertEqual(cmd(self.remote,"git","rev-parse",m["current"]["commit"]+":schedule.json").stdout,cmd(self.remote,"git","rev-parse",self.head()+":schedule.json").stdout)
 def test_three_atomic_versions(self):
  self.write("first");self.publish();m1=self.manifest();h1=self.head();self.current(m1);self.assertIsNone(m1["previous"])
  self.write("second");self.publish();m2=self.manifest();self.current(m2);self.assertEqual(m2["previous"],m1["current"])
  self.write("third");self.publish();m3=self.manifest();self.current(m3);self.assertEqual(m3["previous"],m2["current"])
  self.assertEqual(json.loads(self.get(m1["current"]["commit"],"schedule.json"))["token"],"first");self.assertEqual(cmd(self.remote,"git","merge-base","--is-ancestor",h1,self.head(),check=False).returncode,0)
 def test_legacy_and_same_blob(self):
  self.write("legacy");(self.repo/"schedule.json").write_bytes(self.snapshot.read_bytes());cmd(self.repo,"git","add","schedule.json");cmd(self.repo,"git","commit","-qm","legacy");cmd(self.repo,"git","push","-q","origin","HEAD:"+REF)
  first=self.head();self.publish();m=self.manifest();self.current(m);self.assertEqual(m["current"]["commit"],first);self.publish();self.assertEqual(self.manifest()["current"],m["current"])
 def test_bad_input_never_moves_ref(self):
  self.write("first");self.publish();h=self.head();self.write("bad",feed="2000-01-01");self.assertNotEqual(self.publish(False).returncode,0);self.assertEqual(self.head(),h)
  self.write("bad",ratio=.2);self.assertNotEqual(self.publish(False).returncode,0);self.assertEqual(self.head(),h)
if __name__=="__main__":unittest.main()
