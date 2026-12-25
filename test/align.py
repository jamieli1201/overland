# Rebuilds the Earth Studio camera from the .esp alone and checks the overlay line sits where that camera sees the road.
import json,sys,glob,subprocess,numpy as np
esp=json.load(open(glob.glob('/tmp/out/*.esp')[0])); R=json.load(open('/tmp/out/route.json')); mov=glob.glob('/tmp/out/*overlay.mov')[0]
W,H=esp['settings']['dimensions'].values(); T=esp['settings']['duration']; g=esp['scenes'][0]['attributes'][0]['attributes']
find=lambda n,t:next(x for x in n if x['type']==t)
pos=find(find(g,'cameraPositionGroup')['attributes'],'position')['attributes']; poi=find(find(g,'cameraTargetEffect')['attributes'],'poi')['attributes']
fov=1+178*find(find(g,'cameraLensGroup')['attributes'],'fov')['value']['relative']
def val(a,f): k=a['keyframes']; return np.interp(f/T,[x['time'] for x in k],[x['value'] for x in k])
def ecef(lo,la,h):
    lo,la=np.radians(lo),np.radians(la); a,b=6378137.,6356752.314245; e=1-b*b/a/a; N=a/np.sqrt(1-e*np.sin(la)**2)
    return np.stack([(N+h)*np.cos(la)*np.cos(lo),(N+h)*np.cos(la)*np.sin(lo),(N*(1-e)+h)*np.sin(la)],-1)
conv=lambda p,f:(val(p[0],f)*360-180,val(p[1],f)*180-90,val(p[2],f)*65130844.36517137+.5924511869714024)
u=lambda v:v/np.linalg.norm(v)
lng,lat,h=map(np.array,(R['lng'],R['lat'],R['h'])); P=ecef(lng,lat,h)
print('project',W,H,T,'frames, fov',round(fov,3),'keyframes',len(pos[0]['keyframes']))
for f in [int(x*T) for x in (.35,.6,.95)]:
    c=conv(pos,f); C=ecef(*c); A=ecef(*conv(poi,f)); lo,la=np.radians(c[0]),np.radians(c[1]); up=np.array([np.cos(la)*np.cos(lo),np.cos(la)*np.sin(lo),np.sin(la)])
    fw=u(A-C); r=u(np.cross(fw,up)); v=np.cross(r,fw); d=P[:int(R['prog'][f]*(len(P)-1))]-C; z=d@fw; k=H/2/np.tan(np.radians(fov/2)); x=W/2+k*(d@r)/z; y=H/2-k*(d@v)/z
    raw=subprocess.run(['ffmpeg','-v','error','-i',mov,'-vf',f"select=eq(n\\,{f})",'-frames:v','1','-pix_fmt','rgba','-f','rawvideo','-'],capture_output=True).stdout
    im=np.frombuffer(raw,np.uint8).reshape(H,W,4).astype(int); blue=(im[...,2]>200)&(im[...,0]<90)&(im[...,3]>200)
    m=(z>0)&(x>30)&(x<W-30)&(y>30)&(y<H-30); x,y=x[m],y[m]
    hit=lambda dx,dy:blue[np.round(y+dy).astype(int).clip(0,H-1),np.round(x+dx).astype(int).clip(0,W-1)].mean()
    best=max(((hit(dx,dy),dx,dy) for dx in range(-12,13) for dy in range(-12,13)))
    c0=[(dx,dy) for dx in range(-12,13) for dy in range(-12,13) if hit(dx,dy)>=best[0]-.01]
    print(f'frame {f}: {m.sum()} road points, on the line {hit(0,0):.0%}, best {best[0]:.0%}, centre offset {np.mean(c0,axis=0).round(1)} px, 8 px off {hit(8,8):.0%}')
