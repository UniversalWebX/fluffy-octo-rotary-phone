import json,sys,glob,os,numpy as np
def load(p):
    t=json.load(open(p))[0]['text']
    d=json.JSONDecoder()
    s=t.lstrip(); v,_=d.raw_decode(s)
    return json.loads(v) if isinstance(v,str) else v
D='/tmp/claude-tool-results/5f722260-4da1-55db-9998-1ff6db761538/'
w=load(glob.glob(D+'*skmigxszjbky*')[0]); print(len(w),w[0][:10])
json.dump(w,open('data/ways.json','w'))
r=load(glob.glob(D+'*cwczmmqfvuqw*')[0]); W,H=r['W'],r['H']; print(W,H,len(r['s']),(W-1)*H)
a=np.zeros((H,W),np.float32); d=np.array([ord(c)-92 for c in r['s']]).reshape(H,W-1)
a[:,0]=r['first']; a[:,1:]=np.array(r['first'])[:,None]+np.cumsum(d,1)
np.save('data/dem.npy',a); json.dump({k:r[k] for k in('la0','la1','lo0','lo1','W','H')},open('data/dem.json','w')); print(a.min(),a.max())
