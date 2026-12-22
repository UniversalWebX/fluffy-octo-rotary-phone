import json,math,pickle,collections,numpy as np,networkx as nx,base64
from shapely.geometry import LineString
from scipy.ndimage import map_coordinates,gaussian_filter
lifts,runs,E,pos=pickle.load(open('data/graph.pkl','rb')); P=json.load(open('data/proj.json')); M=json.load(open('data/dem.json'))
raw=np.load('data/dem.npy'); dem=gaussian_filter(raw,.7); dg=gaussian_filter(raw,1.0)
KY=111320.; KX=KY*math.cos(math.radians(50.08)); B=math.radians(P['B']); F=(math.sin(B),math.cos(B)); R=(math.cos(B),-math.sin(B))
def el(x,y,d=dem):
    lon=x/KX-122.92; lat=y/KY+50.08
    return float(map_coordinates(d,[[(M['la1']-lat)/(M['la1']-M['la0'])*(M['H']-1)],[(lon-M['lo0'])/(M['lo1']-M['lo0'])*(M['W']-1)]],order=1,mode='nearest')[0])
def pr(p,z=None):
    z=el(*p) if z is None else z
    return ((p[0]*R[0]+p[1]*R[1]-P['U0'])*P['S'],(P['V1']-((p[0]*F[0]+p[1]*F[1])*P['CF']+z*P['CZ']))*P['S'])
def line(e):
    g=e['g']; l=LineString(g)
    if e['t']=='l' and '2 PEAK' in e['name']:
        z0,z1=el(*g[0]),el(*g[-1]); L=l.length; pts=[]
        for i in range(25):
            t=i/24; q=l.interpolate(t*L); pts.append(pr((q.x,q.y),z0+(z1-z0)*t-150*4*t*(1-t)))
    else:
        k=max(2,int(l.length/20)+1)
        pts=[pr((q.x,q.y)) for q in (l.interpolate(i/(k-1)*l.length) for i in range(k))]
    s=LineString(pts).simplify(.6) if len(pts)>2 else LineString(pts)
    return [round(v,1) for c in s.coords for v in c]
SHUT={'Dogleg','West Ridge',"Monday's",'Elevator','Escalator','Whistler Bowl','Whistler Bowl Shoulder','Whistler Bowl Access','West Cirque','The Coffin','Sneaky Pete','East Ridge'}
closed=[];K=[]
for e in E:
    e['kind']=lifts[e['li']]['kind'] if e['t']=='l' else ''
    if e['t']=='r' and (e['closed'] or e['name'] in SHUT): closed.append(e); continue
    if e['t']=='r' and e['d']==5: continue
    K.append(e)
SK=nx.DiGraph([(e['a'],e['b']) for e in K]); 
st=lambda n:('S',[i for i,l in enumerate(lifts) if l['name']==n][0],0)
starts=[('Whistler Village','Whistler Village Gondola','Gondolas and Fitzsimmons Express'),('Blackcomb Base','Blackcomb Gondola','Upper Village: Blackcomb Gondola and Magic Chair'),('Creekside','Creekside Gondola','South side of Whistler'),('Base II','Excalibur Gondola (from Base II)','Blackcomb parking lots')]
fwd=set()
for s in starts: fwd|=nx.descendants(SK,st(s[1]))|{st(s[1])}
ski=nx.DiGraph([(e['a'],e['b']) for e in K if e['t']!='l']); rev=ski.reverse(); ok=set()
for i in range(len(lifts)):
    for s in (0,1):
        n=('S',i,s)
        if s==1 and lifts[i]['kind']!='gondola': continue
        if n in rev: ok|=nx.descendants(rev,n)
        ok.add(n)
K=[e for e in K if e['a'] in fwd and (e['t']=='l' or e['b'] in ok)]
# dedupe parallel w
seen=set();K2=[]
for e in K:
    k=(e['a'],e['b'],e['t'],e['name'])
    if e['t']=='w' and k in seen: continue
    seen.add(k);K2.append(e)
K=K2
nodes={};
def ni(n): return nodes.setdefault(n,len(nodes))
names=[''];nm={'':0};out=[]
for e in K:
    if e['name'] not in nm: nm[e['name']]=len(names); names.append(e['name'])
    ln=LineString(e['g']).length; dr=el(*e['g'][0],dg)-el(*e['g'][-1],dg)
    up=1
    if e['t']=='l': up=1 if e['a'][2]==0 else 0
    d=e['d'] if e['d']>=0 else (2)
    out.append([ni(e['a']),ni(e['b']),'rwl'.index(e['t']),nm[e['name']],max(1,d) if e['t']=='r' else 0,round(ln),round(dr),line(e),e.get('li',-1),up])
deg=collections.Counter(o[0] for o in out); print('nodes',len(nodes),'edges',len(out),'maxdeg',max(deg.values()))
Lz=[[l['name'],l['kind'],l['dur'],int(l['occ'] or 0),nodes.get(('S',i,0),-1),nodes.get(('S',i,1),-1),round(l['e0']),round(l['e1'])] for i,l in enumerate(lifts)]
g=raw[::5,::5]; gz=base64.b64encode(np.clip(g,0,65535).astype('<u2').tobytes()).decode()
geo=dict(la0=M['la0'],la1=M['la1'],lo0=M['lo0'],lo1=M['lo1'],W=M['W'],H=M['H'],st=5,gw=g.shape[1],gh=g.shape[0],z=gz,KX=KX,KY=KY,R=R,F=F,U0=P['U0'],V1=P['V1'],S=P['S'],CF=P['CF'],CZ=P['CZ'])
json.dump(dict(v=1,w=P['W'],h=P['H'],names=names,edges=out,lifts=Lz,starts=[[a,nodes[st(b)],c] for a,b,c in starts],closed=[[e['name'],line(e)] for e in closed],geo=geo),open('site/data.json','w'),separators=(',',':'))
import os; print(os.path.getsize('site/data.json')); print(sorted({l[0] for l in Lz if l[4]<0 or l[5]<0}))
