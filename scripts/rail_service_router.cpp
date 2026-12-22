// Offline A* routing across exact infrastructure graph nodes. No network.
#include <algorithm>
#include <cmath>
#include <iostream>
#include <limits>
#include <queue>
#include <vector>
using namespace std;
struct Node{double lon,lat;};
struct Edge{int a,b;double m;int tag,flags;};
struct Item{double f,g;int n;bool operator<(const Item& o)const{return f>o.f;}};
int main(){ios::sync_with_stdio(false);cin.tie(nullptr); int nn,ne,nj;if(!(cin>>nn>>ne>>nj)||nn<=0||ne<=0)return 1;
vector<Node> nodes(nn);for(auto &n:nodes)cin>>n.lon>>n.lat;
vector<Edge> edges(ne);vector<vector<int>> adj(nn);for(int i=0;i<ne;i++){auto &e=edges[i];cin>>e.a>>e.b>>e.m>>e.tag>>e.flags;if(e.a<0||e.a>=nn||e.b<0||e.b>=nn||e.m<=0)return 2;if(!(e.flags& (4|8|16))){adj[e.a].push_back(i);if(e.a!=e.b)adj[e.b].push_back(i);}}
vector<double> costs(nn);vector<int> stamp(nn),prior(nn),target(nn);const double rad=3.141592653589793/180.;
for(int j=1;j<=nj;j++){int profile,na,nb;double lim;cin>>profile>>lim>>na>>nb;if(!cin||na<1||nb<1)return 3;vector<int> starts(na),ends(nb);for(int &i:starts){cin>>i;if(i<0||i>=nn)return 3;}for(int &i:ends){cin>>i;if(i<0||i>=nn)return 3;target[i]=j;}
const auto dst=nodes[ends[0]];double spread=0;for(int t:ends)spread=max(spread,111200.0*hypot(nodes[t].lat-dst.lat,nodes[t].lon-dst.lon));
// Conservative straight-line distance lower bound; longitude decreases with latitude.
auto h=[&](int x){const auto v=nodes[x];double k=cos(max(abs(v.lat),abs(dst.lat))*rad);return max(0.0,111000.0*hypot(v.lat-dst.lat,(v.lon-dst.lon)*k)-spread-200.0);};
priority_queue<Item> q;for(int x:starts){stamp[x]=j;costs[x]=0;prior[x]=-1;q.push({h(x),0,x});}int end=-1;int visits=0;
while(!q.empty()){auto cur=q.top();q.pop();if(stamp[cur.n]!=j||cur.g!=costs[cur.n])continue;if(target[cur.n]==j){end=cur.n;break;}if(++visits>350000)break;
for(int ix:adj[cur.n]){auto e=edges[ix];int to=e.a==cur.n?e.b:e.a;double factor=(e.flags&2)?20.:1.;if(profile==2&&!(e.flags&1))factor*=1.8;else if(profile==1&&e.tag>0&&e.tag<160)factor*=1.25;else if(profile==0&&(e.flags&1))factor*=3.;double next=cur.g+factor*e.m;if(next>lim*(profile==0?3.0:2.5)|| (stamp[to]==j&&next>=costs[to]))continue;stamp[to]=j;costs[to]=next;prior[to]=ix;q.push({next+h(to),next,to});}}
if(end<0){cout<<'\n';continue;}vector<int> path;double length=0;int x=end;while(prior[x]>=0){int id=prior[x];auto e=edges[id];path.push_back(id);length+=e.m;x=e.a==x?e.b:e.a;if(path.size()>size_t(nn))return 4;}
if(length<=lim){reverse(path.begin(),path.end());for(int i:path)cout<<i<<' ';}cout<<'\n';}
}
