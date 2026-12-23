// Conservative offline routing for missing timetable geometry. Input exact published graph.
// Output: ordered shortest edge IDs; all candidate edges on near-optimal walks.
// Empty output means disconnected, over-budget, or unresolved search.
#include <algorithm>
#include <cmath>
#include <iostream>
#include <iomanip>
#include <limits>
#include <queue>
#include <vector>
using namespace std;
struct Node{double lon,lat;};
struct Edge{int a,b;double m;int tag,flags;};
struct Item{double f,g;int n; bool operator<(const Item&o)const{return f>o.f;}};
struct Search{vector<double> cost;vector<int> stamp,previous,touched;int job=0;Search(int n):cost(n),stamp(n),previous(n){} double get(int i)const{return stamp[i]==job?cost[i]:numeric_limits<double>::infinity();}};
int main(){ios::sync_with_stdio(false);cin.tie(nullptr);int nn,ne,nj;if(!(cin>>nn>>ne>>nj)||nn<=0||ne<=0)return 1;
vector<Node> nodes(nn);for(auto &n:nodes)cin>>n.lon>>n.lat;
vector<Edge> edges(ne);vector<vector<int>> adj(nn);for(int i=0;i<ne;i++){auto &e=edges[i];cin>>e.a>>e.b>>e.m>>e.tag>>e.flags;if(e.a<0||e.a>=nn||e.b<0||e.b>=nn||e.m<=0)return 2;if(!(e.flags&30)&&e.a!=e.b){adj[e.a].push_back(i);adj[e.b].push_back(i);}}
Search forward(nn),back(nn),best(nn); vector<int> seen(nn);int token=0;const double rad=3.141592653589793/180.;
for(int j=1;j<=nj;j++){int profile,na,nb;double limit;cin>>profile>>limit>>na>>nb;if(!cin||na<1||nb<1)return 3;vector<int>A(na),B(nb);for(int&i:A)cin>>i;for(int&i:B)cin>>i;for(int x:A)if(x<0||x>=nn)return 3;for(int x:B)if(x<0||x>=nn)return 3;
auto weight=[&](const Edge&e){return e.m*(profile==2&&!(e.flags&1)?1.8:profile==1&&e.tag>0&&e.tag<160?1.25:profile==0&&(e.flags&1)?3.0:1.0);};
auto search=[&](Search&s,const vector<int>&orig,const vector<int>&dest,double cutoff,bool stop)->int{
 ++s.job;s.touched.clear();priority_queue<Item>q;
 auto h=[&](int x){double mn=numeric_limits<double>::infinity();auto v=nodes[x];for(int z:dest){auto t=nodes[z];double k=cos(max(abs(v.lat),abs(t.lat))*rad);mn=min(mn,110900.*hypot(v.lat-t.lat,(v.lon-t.lon)*k));}return max(0.,mn-100.);};
 auto put=[&](int x,double c,int p){if(s.stamp[x]!=s.job)s.touched.push_back(x);s.stamp[x]=s.job;s.cost[x]=c;s.previous[x]=p;q.push({c+h(x),c,x});};
 for(int x:orig)put(x,0,-1);int visits=0;int goal=-1;
 while(!q.empty()){auto cur=q.top();q.pop();if(cur.f>cutoff)break;if(cur.g!=s.get(cur.n))continue;if(++visits>300000)return -2;
 if(find(dest.begin(),dest.end(),cur.n)!=dest.end()){if(goal<0)goal=cur.n;if(stop)return goal;}
 for(int ix:adj[cur.n]){auto e=edges[ix];int to=e.a==cur.n?e.b:e.a;double next=cur.g+weight(e);if(next+h(to)>cutoff||next>=s.get(to))continue;put(to,next,ix);}}
 return goal;};
 int end=search(best,A,B,limit*3.0,true);if(end<0){cout<<"|\n";continue;}vector<int>path;double length=0;for(int x=end;best.previous[x]>=0;){int i=best.previous[x];auto e=edges[i];path.push_back(i);length+=e.m;x=(e.a==x?e.b:e.a);if(path.size()>size_t(nn))return 4;}if(path.empty()||length>limit){cout<<"|\n";continue;}reverse(path.begin(),path.end());
 double threshold=best.get(end)*1.08+500.; if(search(forward,A,B,threshold,false)<0||search(back,B,A,threshold,false)<0){cout<<"|\n";continue;}
 vector<int>alternatives=path;
 auto simple_witness=[&](int a,int b){++token;
   for(int x=a;;){seen[x]=token;int id=forward.previous[x];if(id<0)break;auto e=edges[id];x=e.a==x?e.b:e.a;}
   for(int x=b;;){if(seen[x]==token)return false;int id=back.previous[x];if(id<0)break;auto e=edges[id];x=e.a==x?e.b:e.a;}
   return true;
 };
 // A short branch-and-return walk does not constitute a competing route.
 // Include only edges with a demonstrated simple terminal-to-terminal witness.
 for(int a:forward.touched){double fa=forward.get(a);for(int i:adj[a]){auto e=edges[i];int b=e.a==a?e.b:e.a;double total=fa+weight(e)+back.get(b);if(total<=threshold&&simple_witness(a,b))alternatives.push_back(i);}}sort(alternatives.begin(),alternatives.end());alternatives.erase(unique(alternatives.begin(),alternatives.end()),alternatives.end());if(alternatives.size()>20000){cout<<"|\n";continue;}
 for(int i:path)cout<<i<<' ';cout<<"| ";for(int i:alternatives)cout<<i<<' ';cout<<"\n";
}}

