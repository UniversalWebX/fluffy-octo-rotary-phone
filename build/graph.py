import json,re,math,numpy as np,collections
from shapely.geometry import LineString,Point
from shapely.strtree import STRtree
from scipy.ndimage import map_coordinates,gaussian_filter
import networkx as nx
ways=json.load(open('data/ways.json')); M=json.load(open('data/dem.json')); dem=gaussian_filter(np.load('data/dem.npy'),1.0)
KY=111320.; KX=KY*math.cos(math.radians(50.08))
def xy(p): return ((p[1]/1e6-123+122.92)*KX,(p[0]/1e6+50-50.08)*KY)
def elev(x,y):
    lon=x/KX-122.92; lat=y/KY+50.08
    i=(lon-M['lo0'])/(M['lo1']-M['lo0'])*(M['W']-1); j=(M['la1']-lat)/(M['la1']-M['la0'])*(M['H']-1)
    return float(map_coordinates(dem,[[j],[i]],order=1,mode='nearest')[0])
FIX={"Rendevous Drive":"Rendezvous Drive","Excalibur Gondolar Upload":"Excalibur Gondola Upload","7th Heave Express Chairlift Line":"7th Heaven Liftline","Sympohny Glades":"Symphony Glades","Search Ski Areas, Lifts, and Runs Stuie's Slope":"Stuie's Slope","Asian Pussy (AP)":"AP","Secrect Bowl Traverse (High Side)":"Secret Bowl Traverse","kadenwood Gondola Upper Line":"Kadenwood Gondola Upper Line","Garbonzo Express Chairlift Line":"Garbanzo Liftline","Jersey Cream wall":"Jersey Cream Wall","Crabapple Connector":"Crabapple Connector","Wally's World":"Wally World","Upper Whiskey Jack":"Whiskey Jack","Lower Whiskey Jack":"Whiskey Jack","Sylvain / Big Bang":"Sylvain","Blackcomb Glacier Road - Lower":"Blackcomb Glacier Road","Upper McConkeys":"Upper McConkey's","Buzz Cut Connecter":"Buzz Cut Connector","Lower Olympic":"Olympic","Upper Olympic":"Olympic","Diamond Bowl Left Entrance (Helter Skelter)":"Helter Skelter","DOA (Down, Over, and Around)":"DOA"}
def norm(n):
    closed='CLOSED' in n
    n=re.sub(r'\s*\(CLOSED[^)]*\)','',n).strip()
    n=FIX.get(n,n)
    if n not in('Peak to Creek - Lower Access',): n=re.sub(r' - (Upper|Lower|Middle)( Access)?$','',n)
    n=n.replace('Express Chairlift','Express')
    if re.search(r'Chairlift Line|Liftline|Gondola Upper Line',n) : pass
    return n,closed
DIFF={'novice':0,'easy':1,'intermediate':2,'advanced':3,'expert':4,'freeride':5}
# --- lifts
LN={'Whistler Village Gondola Lower':'WVG1','Whistler Village Gondola Upper':'WVG2','Blackcomb Gondola Lower':'BG1','Blackcomb Gondola Upper':'BG2','Excalibur Gondola Lower':'EX1','Excalibur Gondola Upper':'EX2'}
NM={'Emerald 6 Express':'Emerald 6 Express','Harmony 6 Express Chairlift':'Harmony 6 Express','T-Bar 2':'Whistler T-Bar','Olympic Chair':'Olympic Chair','Peak 2 Peak Gondola':'PEAK 2 PEAK Gondola'}
lifts=[]
for w in ways:
    if not w[1] or w[2]=='Kadenwood Gondola' : continue
    if w[1]=='magic_carpet': continue
    g=[xy(p) for p in w[10]]
    e0,e1=elev(*g[0]),elev(*g[-1])
    if e0>e1 and w[2]!='Peak 2 Peak Gondola': g=g[::-1]; e0,e1=e1,e0
    lifts.append(dict(name=NM.get(w[2],w[2]),kind=w[1],dur=float(w[8] or 5),occ=w[9],g=g,e0=e0,e1=e1))
L={l['name']:l for l in lifts}
def comb(a,b,full,low,mid):
    A,B=L[a],L[b]; la,lb=LineString(A['g']).length,LineString(B['g']).length; T=A['dur']
    A['dur']=round(T*la/(la+lb)); B['dur']=round(T-A['dur'])
    lifts.append(dict(name=full,kind='gondola',dur=T,occ=A['occ'],g=A['g']+B['g'],e0=A['e0'],e1=B['e1']))
    A['name'],B['name']=low; 
comb('Whistler Village Gondola Lower','Whistler Village Gondola Upper','Whistler Village Gondola',('Whistler Village Gondola (to Olympic Station)','Whistler Village Gondola (from Olympic Station)'),0)
comb('Blackcomb Gondola Lower','Blackcomb Gondola Upper','Blackcomb Gondola',('Blackcomb Gondola (to mid-station)','Blackcomb Gondola (from mid-station)'),0)
comb('Excalibur Gondola Lower','Excalibur Gondola Upper','Excalibur Gondola',('Excalibur Gondola (to Base II)','Excalibur Gondola (from Base II)'),0)
# --- runs
runs=[]
for w in ways:
    if w[1] or w[4]=='yes' or len(w[10])<2: continue
    g=[xy(p) for p in w[10]]
    if g[0]==g[-1]: continue
    n,c=norm(w[2] or ''); 
    d=DIFF.get(w[3],-1)
    dz=elev(*g[0])-elev(*g[-1]); ln=LineString(g).length
    flip=dz<-15 and dz/ln<-.05
    if flip: g=g[::-1]
    if ln>200 and abs(dz)<0: pass
    runs.append(dict(name=n,closed=c,d=d,g=g,flip=flip,dz=abs(dz) if flip else dz,ln=ln))
print('runs',len(runs),'flipped',[(r['name'],round(r['ln'])) for r in runs if r['flip']])
print('uphill',[(r['name'],round(r['dz']),round(r['ln'])) for r in runs if r['dz']<-8])
# geometric crossings -> insert vertices
key=lambda p:(round(p[0],1),round(p[1],1))
ls=[LineString(r['g']) for r in runs]; tree=STRtree(ls)
ins=collections.defaultdict(list); shared=0
verts=[set(map(key,r['g'])) for r in runs]
nx_=0
for i,a in enumerate(ls):
    for j in tree.query(a):
        if j<=i: continue
        I=a.intersection(ls[j])
        if I.is_empty: continue
        for q in getattr(I,'geoms',[I]):
            if q.geom_type!='Point': continue
            k=(q.x,q.y)
            near=[v for v in verts[i]&verts[j] if math.hypot(v[0]-k[0],v[1]-k[1])<12]
            if near: continue
            ins[i].append(k); ins[j].append(k); nx_+=1
print('crossings added',nx_)
def insert(i,pts):
    l=ls[i]; g=[(l.project(Point(p)),p) for p in runs[i]['g']]
    # monotone param for original vertices
    acc=0;gg=[(0,runs[i]['g'][0])]
    for a,b in zip(runs[i]['g'],runs[i]['g'][1:]): acc+=math.dist(a,b); gg.append((acc,b))
    gg+=[(l.project(Point(p)),p) for p in pts]; gg.sort(key=lambda t:t[0])
    out=[]
    for _,p in gg:
        if not out or key(out[-1])!=key(p): out.append(p)
    runs[i]['g']=out
# station & dangling links: project onto lines
links=[] # (from,to,kind)
def snap(p,R,exclude=()):
    res=[]
    for j in tree.query(Point(p).buffer(R)):
        if j in exclude: continue
        l=ls[j]; s=l.project(Point(p)); q=l.interpolate(s); d=q.distance(Point(p))
        if d<=R: res.append((d,int(j),(q.x,q.y)))
    return sorted(res)
allends=collections.Counter()
occ=collections.defaultdict(set)
for i,r in enumerate(runs):
    for p in r['g']: occ[key(p)].add(i)
def use(j,q):
    # reuse vertex if near
    v=min(runs[j]['g'],key=lambda p:math.dist(p,q))
    if math.dist(v,q)<4: return v
    ins[j].append(q); return q
dang=0
for i,r in enumerate(runs):
    e=r['g'][-1]
    if len(occ[key(e)])==1:
        for d,j,q in snap(e,60,{i})[:3]:
            if elev(*q)<=elev(*e)+6: links.append((e,use(j,q),'c')); dang+=1
    s=r['g'][0]
    if len(occ[key(s)])==1:
        for d,j,q in snap(s,60,{i})[:3]:
            if elev(*q)>=elev(*s)-6: links.append((use(j,q),s,'c')); dang+=1
print('gap links',dang)
stations=[]
TOPR={'Showcase Quad':260,'Peak Express':170}
for li,l in enumerate(lifts):
    b,t=l['g'][0],l['g'][-1]
    bi=('S',li,0); ti=('S',li,1)
    def arrive(p,nid,R):
        for d,j,q in snap(p,R):
            if elev(*q)>=elev(*p)-14: links.append((use(j,q),nid,'s'))
    def leave(p,nid,R):
        seen=collections.Counter()
        for d,j,q in snap(p,R):
            if elev(*q)<=elev(*p)+14:
                links.append((nid,use(j,q),'s'))
    arrive(b,bi,90); 
    leave(t,ti,TOPR.get(l['name'],120))
    if l['kind']=='gondola' : arrive(t,ti,90); leave(b,bi,90)
for i,p in ins.items(): insert(i,p)
G=nx.DiGraph(); pos={}
def nid(p):
    if p[0]=='S': 
        l=lifts[p[1]]; pos[p]=l['g'][-p[2]]; return p
    k=key(p); pos.setdefault(k,p); return k
junc=collections.Counter()
for r in runs:
    for k in {key(p) for p in r['g']}: junc[k]+=1
    junc[key(r['g'][0])]+=9; junc[key(r['g'][-1])]+=9
for a,b,_ in links:
    for p in(a,b):
        if p[0]!='S': junc[key(p)]+=9
E=[]
def flat(g):
    es=[elev(*p) for p in g]; ln=LineString(g).length
    return (es[0]-es[-1])/max(ln,1)
for ri,r in enumerate(runs):
    cur=[r['g'][0]]
    for p in r['g'][1:]:
        cur.append(p)
        if junc[key(p)]>1:
            if LineString(cur).length>.5: E.append(dict(a=nid(cur[0]),b=nid(p),g=cur,name=r['name'],d=r['d'],closed=r['closed'],t='r'))
            cur=[p]
for a,b,k in links:
    A,B=nid(a),nid(b)
    if A!=B: E.append(dict(a=A,b=B,g=[pos[A],pos[B]],name='',d=0,closed=False,t='w'))
# walks between stations
S=[(li,s) for li in range(len(lifts)) for s in(0,1)]
for u in S:
    for v in S:
        if u==v or u[0]==v[0]: continue
        p,q=lifts[u[0]]['g'][-u[1]],lifts[v[0]]['g'][-v[1]]
        d=math.dist(p,q)
        if d<(330 if v[1]==0 else 220) and elev(*q)-elev(*p)<12 and not(v[1]==1 and lifts[v[0]]['kind']!='gondola'):
            E.append(dict(a=nid(('S',)+u),b=nid(('S',)+v),g=[p,q],name='',d=0,closed=False,t='w',walk=1))
for li,l in enumerate(lifts):
    E.append(dict(a=nid(('S',li,0)),b=nid(('S',li,1)),g=l['g'],name=l['name'],d=0,closed=False,t='l',li=li))
    if l['kind']=='gondola': E.append(dict(a=nid(('S',li,1)),b=nid(('S',li,0)),g=l['g'][::-1],name=l['name'],d=0,closed=False,t='l',li=li))
import pickle; pickle.dump((lifts,runs,E,pos),open('data/graph.pkl','wb'))
D=nx.DiGraph()
for e in E:
    if not e['closed']: D.add_edge(e['a'],e['b'])
W0=('S',[i for i,l in enumerate(lifts) if l['name']=='Whistler Village Gondola'][0],0)
R=nx.descendants(D,W0)|{W0}
print('nodes',len(D),'edges',len(E),'reachable',len(R))
unr=collections.Counter(e['name'] for e in E if e['t']=='r' and e['a'] not in R); print('UNREACHABLE',dict(unr))
SK=nx.DiGraph([(e['a'],e['b']) for e in E if e['t']!='l' and not e['closed']])
for li,l in enumerate(lifts):
    t=('S',li,1); ds=nx.descendants(SK,t) if t in SK else set()
    starts=sorted({e['name'] for x in [n for n in SK.successors(t)] for e in E if e['a']==x and e['t']=='r'} if t in SK else [])
    print('\n#',l['name'],round(l['e0']),round(l['e1']),l['dur'],'->',[lifts[x[1]]['name'] for x in ds if x[0]=='S' and x[2]==0]); print('   starts',starts)
C=nx.condensation(SK); 
sinks=[n for n in D if D.out_degree(n)==0 and n in R]
names=collections.defaultdict(list)
for e in E:
    if e['b'] in sinks: names[e['name']].append([round(v) for v in pos[e['b']]]+[round(elev(*pos[e['b']]))])
print('DEADENDS',dict(names))
