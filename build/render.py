import json,math,pickle,numpy as np,cv2,cairocffi as cairo
from scipy.ndimage import map_coordinates,gaussian_filter
from shapely.geometry import LineString
lifts,runs,E,pos=pickle.load(open('data/graph.pkl','rb'))
M=json.load(open('data/dem.json')); dem=gaussian_filter(np.load('data/dem.npy'),0.7)
KY=111320.; KX=KY*math.cos(math.radians(50.08)); B=math.radians(168)
F=(math.sin(B),math.cos(B)); R=(math.cos(B),-math.sin(B)); CF,CZ=.70,1.0
def el(x,y,o=3):
    lon=np.asarray(x)/KX-122.92; lat=np.asarray(y)/KY+50.08
    i=(lon-M['lo0'])/(M['lo1']-M['lo0'])*(M['W']-1); j=(M['la1']-lat)/(M['la1']-M['la0'])*(M['H']-1)
    return map_coordinates(dem,[j,i],order=o,mode='nearest')
P=np.array([p for r in runs for p in r['g']]+[p for l in lifts for p in l['g']])
u=P@np.array(R); v=P@np.array(F)*CF+el(P[:,0],P[:,1],1)*CZ
U0,U1=u.min()-350,u.max()+350; V0,V1=v.min()-420,v.max()+330
W=2800; S=W/(U1-U0); H=int((V1-V0)*S); print(W,H,'m/px',1/S)
json.dump(dict(U0=U0,V1=V1,S=S,W=W,H=H,B=168,CF=CF,CZ=CZ),open('data/proj.json','w'))
us=U0+np.arange(W)/S
f=np.arange(-9000,9000,4.) 
WX=np.zeros((H,W),np.float32);WY=WX.copy()
ys=V1-np.arange(H)/S
UU,FF=np.meshgrid(us,f)
X=UU*R[0]+FF*F[0]; Y=UU*R[1]+FF*F[1]
Z=el(X,Y,1); V=np.maximum.accumulate(FF*CF+Z*CZ,axis=0)
D=np.zeros((H,W),np.float32)
for c in range(W): D[:,c]=np.interp(ys,V[:,c],f)
UU=np.tile(us,(H,1)); X=UU*R[0]+D*F[0]; Y=UU*R[1]+D*F[1]; Z=el(X,Y)
h=12; gx=(el(X+h,Y)-el(X-h,Y))/(2*h); gy=(el(X,Y+h)-el(X,Y-h))/(2*h)
gu=gx*R[0]+gy*R[1]; gf=gx*F[0]+gy*F[1]
n=np.sqrt(gu**2+gf**2+1); slope=np.sqrt(gu**2+gf**2)
lx,lf,lz=-.62,-.38,.68  # light from left, toward viewer
sh=(-gu*lx-gf*lf+lz)/n
sh=np.clip((sh-.15)/.85,0,1)
rng=np.random.default_rng(7)
noise=gaussian_filter(rng.standard_normal((H,W)).astype(np.float32),3)*6
lit=np.array([255,253,248.]);dark=np.array([126,158,200.])
t=(sh**.8)[...,None]; img=dark*(1-t)+lit*t
rock=np.clip((slope+noise*.12-1.0)/.35,0,1)*np.clip((Z-1650)/150,0,1)
rc=(np.array([92,98,112.])*(1-t)+np.array([176,172,170.])*t)
img=img*(1-.8*rock[...,None])+rc*.8*rock[...,None]
forest=np.clip((1880+noise*60-Z)/160,0,1)
fc=np.array([48,84,86.])*(1-t)+np.array([116,152,136.])*t
# corridor mask
def proj(p):
    p=np.asarray(p,float); z=el(p[:,0],p[:,1],1)
    return np.c_[(p@np.array(R)-U0)*S,(V1-(p@np.array(F)*CF+z*CZ))*S]
def dens(g):
    l=LineString(g); k=max(2,int(l.length/15)); return [l.interpolate(i/(k-1),True).coords[0] for i in range(k)]
mask=np.zeros((H,W),np.uint8)
WID={0:46,1:34,2:42,3:34,4:22,5:8,-1:20}
for r in runs: cv2.polylines(mask,[np.int32(proj(dens(r['g']))*8)],False,255,max(2,int(WID[r['d']]*S)),cv2.LINE_AA,3)
for l in lifts:
    if '2 PEAK' in l['name']: continue
    cv2.polylines(mask,[np.int32(proj(dens(l['g']))*8)],False,255,int(18*S)+1,cv2.LINE_AA,3)
mk=cv2.GaussianBlur(mask,(5,5),0).astype(np.float32)/255
a=(forest*(1-mk)*.92)[...,None]; img=img*(1-a)+fc*a
# groomed runs brighter
g=(mk*forest*.55)[...,None]; img=img*(1-g)+np.array([250,252,255.])*g
base=np.clip(img,0,255).astype(np.uint8)
surf=cairo.ImageSurface(cairo.FORMAT_ARGB32,W,H)
buf=np.frombuffer(surf.get_data(),np.uint8).reshape(H,W,4); buf[...,:3]=base[...,::-1]; buf[...,3]=255
ctx=cairo.Context(surf)
N=150000; tx=rng.integers(0,W,N); ty=rng.integers(0,H,N); o=np.argsort(ty); cnt=0
for x,y in zip(tx[o],ty[o]):
    if rng.random()>forest[y,x]**1.5 : continue
    y2=max(0,y-5)
    if mask[y,x]>20 or mask[y2,x]>90: continue
    s=(4.6+rng.random()*3.4)*(.65+.35*forest[y,x]); q=sh[y,x]*.75+rng.random()*.25
    c=(np.array([26,58,64])*(1-q)+np.array([88,128,108])*q)/255
    ctx.set_source_rgb(*c); ctx.move_to(x,y-s*1.5); ctx.line_to(x+s*.5,y+s*.25); ctx.line_to(x-s*.5,y+s*.25); ctx.close_path(); ctx.fill()
    ctx.set_source_rgba(.93,.97,1,.28+.45*q); ctx.move_to(x,y-s*1.5); ctx.line_to(x-s*.36,y-s*.15); ctx.line_to(x-s*.05,y-s*.35); ctx.close_path(); ctx.fill(); cnt+=1
print('trees',cnt)
out=buf[...,:3].copy()
# haze at far edge
hz=np.clip(1-np.arange(H)/(H*.16),0,1)[:,None,None]**1.4
out=(out*(1-.85*hz)+np.array([238,222,205])*.85*hz).astype(np.uint8)
import os; os.makedirs('site',exist_ok=True)
cv2.imwrite('site/map.webp',out,[cv2.IMWRITE_WEBP_QUALITY,80]); cv2.imwrite('/tmp/m.jpg',cv2.resize(out,(1400,int(H/2)),interpolation=cv2.INTER_AREA))
print(os.path.getsize('site/map.webp'))
