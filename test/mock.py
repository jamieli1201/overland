# Stand-in map services for tests: made-up mountains around Lhasa, in the same formats as the real ones.
import numpy as np, cv2, json, re, math, sys, os
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlsplit, parse_qs
W,E,S,N=87.5,93.0,27.6,31.4; NX,NY=5000,3950
C='/tmp/mock_h.npy'
def build():
    rng=np.random.default_rng(7); h=np.zeros((NY,NX),np.float32); amp=1.; f=13; prev=1.
    warp=[cv2.resize(rng.standard_normal((9,12)).astype(np.float32),(NX,NY),interpolation=cv2.INTER_CUBIC)*60 for _ in 'xy']
    gx,gy=np.meshgrid(np.arange(NX,dtype=np.float32),np.arange(NY,dtype=np.float32))
    for o in range(9):
        n=cv2.resize(rng.standard_normal((int(f*NY/NX)+4,f+4)).astype(np.float32),(NX,NY),interpolation=cv2.INTER_CUBIC)
        if o>1: n=cv2.remap(n,gx+warp[0],gy+warp[1],cv2.INTER_LINEAR,borderMode=cv2.BORDER_REFLECT)
        r=(1-np.minimum(np.abs(n)*.9,1.4))**1; r=np.clip(r,0,1)**2
        h+=amp*r*prev; prev=np.clip(r*1.5+.35,0,1); amp*=.56; f=int(f*2.05)
    h=(h-h.min())/(np.percentile(h,99.8)-h.min()); h=3560+3300*np.clip(h,0,1.15)**1.7
    lat=np.linspace(N,S,NY)[:,None]; h+=1100*np.exp(-((lat-28.2)/.35)**2).astype(np.float32)
    np.save(C,h.astype(np.float32))
if not os.path.exists(C): build()
H=np.load(C); LAKE=3640.; 
gy,gx=np.gradient(H,107.); slope=np.hypot(gx,gy)
rng=np.random.default_rng(3); tex=sum(cv2.resize(rng.random((NY//k,NX//k)).astype(np.float32),(NX,NY),interpolation=cv2.INTER_CUBIC)*a for k,a in ((3,.4),(12,.35),(60,.25)))
def ramp(v,a,b): return np.clip((v-a)/(b-a),0,1)[...,None]
col=np.zeros((NY,NX,3),np.float32)+np.array([112,102,72])
col=col*(1-ramp(H,4000,4700))+np.array([124,106,82])*ramp(H,4000,4700)
col=col*(1-ramp(slope,.35,.9))+np.array([92,82,72])*ramp(slope,.35,.9)
sn=ramp(H+tex*500-slope*350,5750,6100); col=col*(1-sn)+np.array([232,236,242])*sn
col*=(.72+.5*tex[...,None]); wa=H<LAKE; col[wa]=np.array([28,92,112]); H=np.maximum(H,LAKE); col=np.clip(col*.86,0,255).astype(np.uint8)
ll=lambda z,x,y,n:(np.meshgrid(((x+(np.arange(n)+.5)/n)/2**z)*360-180, np.degrees(np.arctan(np.sinh(np.pi*(1-2*(y+(np.arange(n)+.5)/n)/2**z))))))
def grab(a,z,x,y,n,fill):
    lo,la=ll(z,x,y,n); mxx=((lo-W)/(E-W)*NX-.5).astype(np.float32); myy=((N-la)/(N-S)*NY-.5).astype(np.float32)
    k=(360/2**z/n)/((E-W)/NX); src=a
    if k>2: q=int(min(16,k)); src=cv2.resize(a,(NX//q,NY//q),interpolation=cv2.INTER_AREA); mxx/=q; myy/=q
    return cv2.remap(src,mxx,myy,cv2.INTER_CUBIC if k<1 else cv2.INTER_LINEAR,borderMode=cv2.BORDER_CONSTANT,borderValue=fill)
from skimage.graph import route_through_array
Q=8; small=cv2.resize(H,(NX//Q,NY//Q),interpolation=cv2.INTER_AREA); sg=np.hypot(*np.gradient(small,107.*Q)); cost=1+60*sg**1.3+np.maximum(small-4400,0)/250+(small<=LAKE+3)*40
def road(a,b):
    p=lambda q:(int(np.clip((N-q[1])/(N-S)*(NY//Q),0,NY//Q-1)),int(np.clip((q[0]-W)/(E-W)*(NX//Q),0,NX//Q-1)))
    r,_=route_through_array(cost,p(a),p(b),fully_connected=True,geometric=True); r=np.array(r,float)
    if len(r)<3: return [list(a),list(b)]
    k=np.array([1,2,3,2,1.])/9; r2=r.copy()
    if len(r)>6:
        for i in range(2): r2[2:-2,i]=np.convolve(r[:,i],k,'valid')
    t=np.linspace(0,len(r2)-1,len(r2)*4); g=np.stack([np.interp(t,np.arange(len(r2)),r2[:,i]) for i in (0,1)],1)
    return [[W+(q[1]+.5)*Q/NX*(E-W),N-(q[0]+.5)*Q/NY*(N-S)] for q in g]
# A made-up dense city by the coordinates of Kowloon: street grid, avenues split by direction, alleys, and a flyover that touches nothing below it.
import mapbox_vector_tile as mvt
CX,CY=114.17,22.31; KX=111319.5*math.cos(math.radians(CY)); KY=110750.
def P(x,y): return (CX+x/KX,CY+y/KY)
CITY=[]
for i in range(-40,41):
    major=i%5==0; a=i*120.
    for ax in (0,1):
        pts=[(t*60.,a) for t in range(-80,81)]
        f=lambda o:[P(x,y+o) if ax==0 else P(y+o,x) for x,y in pts]
        if major: CITY+=[('primary',1,'',f(8)),('primary',-1,'',f(-8))]
        else: CITY.append(('minor',0,'',f(0)))
for i in range(-38,38,2):
    for j in range(-38,38,3): CITY.append(('service',0,'',[P(i*120.+50,j*120.),P(i*120.+50,j*120.+70)]))
CITY.append(('motorway',0,'bridge',[P(t*50.-3000,t*50.*.8-2300) for t in range(0,121)]))
from shapely.geometry import LineString, box
def road_tile(z,x,y):
    lo,la=[(x/2**z)*360-180,((x+1)/2**z)*360-180],[math.degrees(math.atan(math.sinh(math.pi*(1-2*(y+k)/2**z)))) for k in (0,1)]
    mer=lambda p:((p[0]+180)/360*2**z-x,(0.5-math.log((1+math.sin(math.radians(p[1])))/(1-math.sin(math.radians(p[1]))))/(4*math.pi))*2**z-y)
    B=box(-1/64,-1/64,1+1/64,1+1/64); feats=[]
    for c,o,br,pts in CITY:
        g=LineString([mer(p) for p in pts]).intersection(B)
        for q in getattr(g,'geoms',[g]):
            if q.geom_type!='LineString' or q.is_empty: continue
            q=q.simplify(1/4096); pr={'class':c}
            if o: pr['oneway']=o
            if br: pr['brunnel']=br; pr['layer']=1
            feats.append({'geometry':LineString([(X*4096,Y*4096) for X,Y in q.coords]),'properties':pr})
    return mvt.encode([{'name':'transportation','features':feats}],default_options={'y_coord_down':True,'extents':4096}) if feats else mvt.encode([{'name':'water','features':[]}])
PLACES={'Lhasa':(91.13,29.65),'Shigatse':(88.88,29.27),'Gyantse':(89.60,28.91),'Nagarze':(90.40,28.97),'Nyingchi':(92.6,29.65),'Damxung':(91.10,30.48),'Zhongba':(88.1,29.8)}
class Hd(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(s,*a): pass
    def out(s,b,t,c=200):
        s.send_response(c); s.send_header('Content-Type',t); s.send_header('Access-Control-Allow-Origin','*'); s.send_header('Content-Length',str(len(b))); s.end_headers(); s.wfile.write(b)
    def js(s,o,c=200): s.out(json.dumps(o,ensure_ascii=False).encode(),'application/json',c)
    def do_GET(s):
        u=urlsplit(s.path); q=parse_qs(u.query)
        m=re.match(r'/(dem|sat|plan)/(\d+)/(\d+)/(\d+)',u.path)
        if m:
            k,z,x,y=m[1],int(m[2]),int(m[3]),int(m[4])
            if k=='dem':
                h=grab(H,z,x,y,512,4300.)+32768; v=np.round(h*256).astype(np.int64); im=np.stack([v&255,(v>>8)&255,(v>>16)&255],-1).astype(np.uint8)
                return s.out(cv2.imencode('.webp',im,[cv2.IMWRITE_WEBP_QUALITY,101])[1].tobytes(),'image/webp')
            im=grab(col,z,x,y,256,(98,90,70))
            if k=='plan': im=(im*.25+185).astype(np.uint8)
            return s.out(cv2.imencode('.jpg',im[...,::-1],[1,88])[1].tobytes(),'image/jpeg')
        if u.path.startswith('/route/'):
            if q.get('fail') : return s.js({},500)
            pts=[tuple(map(float,p.split(','))) for p in u.path.split('/')[-1].split(';')]
            if any(not(W<p[0]<E and S<p[1]<N) for p in pts): return s.js({'code':'NoRoute','message':'x'},400)
            line=[]
            for a,b in zip(pts,pts[1:]): g=road(a,b); line+=g[1:] if line else g
            return s.js({'code':'Ok','routes':[{'geometry':{'type':'LineString','coordinates':line},'distance':1}],'waypoints':[{'location':list(p),'distance':20.} for p in pts]})
        if u.path=='/planet': return s.js({'tiles':['http://127.0.0.1:8123/roads/{z}/{x}/{y}'],'maxzoom':14})
        m=re.match(r'/roads/(\d+)/(\d+)/(\d+)',u.path)
        if m: return s.out(road_tile(*map(int,m.groups())),'application/x-protobuf')
        if u.path=='/reverse':
            lo,la=float(q['lon'][0]),float(q['lat'][0]); n=min(PLACES,key=lambda k:math.hypot(PLACES[k][0]-lo,PLACES[k][1]-la))
            return s.js({'type':'FeatureCollection','features':[{'type':'Feature','properties':{'osm_key':'place','osm_value':'neighbourhood','name':'白林社区','city':n,'country':'China'},'geometry':{'type':'Point','coordinates':[lo,la]}}]})
        if u.path=='/search':
            t=q['q'][0].lower(); return s.js({'type':'FeatureCollection','features':[{'type':'Feature','properties':{'osm_key':'place','osm_value':'city','name':n,'state':'Xizang Autonomous Region','country':'China'},'geometry':{'type':'Point','coordinates':list(p)}} for n,p in PLACES.items() if t in n.lower()]})
        if u.path=='/style': return s.js({'version':8,'sources':{'p':{'type':'raster','tiles':['http://127.0.0.1:8123/plan/{z}/{x}/{y}'],'tileSize':256,'maxzoom':13}},'layers':[{'id':'p','type':'raster','source':'p'}]})
        f=os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))),'dist' if not u.path.startswith('/test/') else '',u.path.lstrip('/') or 'index.html')
        if os.path.isfile(f): return s.out(open(f,'rb').read(),'text/html' if f.endswith('html') else 'text/javascript')
        s.out(b'no','text/plain',404)
if __name__=='__main__': ThreadingHTTPServer(('127.0.0.1',8123),Hd).serve_forever()
