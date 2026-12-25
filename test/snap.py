import asyncio,math,random
from lib import App
CX,CY=114.17,22.31; KX=111319.5*math.cos(math.radians(CY)); KY=110750.
P=lambda x,y:[CX+x/KX,CY+y/KY]
async def main():
    async with App() as a:
        g=a.g; random.seed(4)
        await g.evaluate(f"overland.map.map.jumpTo({{center:[{CX},{CY}],zoom:12.9}})"); await g.wait_for_timeout(500)
        px=lambda p:g.evaluate("p=>{const q=overland.map.map.project(p);return[q.x,q.y]}",p)
        info=lambda:g.evaluate("""()=>{const t=overland.trip,K=[%f,%f];const m=(p)=>[(p[0]-%f)*K[0],(p[1]-%f)*K[1]];let on=0,n=0,len=0;for(const l of t.legs){const L=l.line.map(m);for(let i=1;i<L.length;i++){const d=Math.hypot(L[i][0]-L[i-1][0],L[i][1]-L[i-1][1]);len+=d;const c=[(L[i][0]+L[i-1][0])/2,(L[i][1]+L[i-1][1])/2];const near=(v)=>Math.abs(v-Math.round(v/600)*600)<20;n+=d;if(near(c[0])||near(c[1]))on+=d}}return{km:+(len/1000).toFixed(2),avenue:+(on/n*100).toFixed(0)+'%%',legs:t.legs.map(l=>[l.kind,!!l.fit,l.wide]),pts:t.points.length,ends:[t.points[0],t.points.at(-1)].map(p=>m([p.lng,p.lat]).map(Math.round)),toast:document.getElementById('toast').textContent,btn:document.getElementById('snap').className}}"""%(KX,KY,CX,CY))
        async def draw(way,jit):
            pts=[]
            for u,v in zip(way,way[1:]):
                k=max(2,int(math.hypot(v[0]-u[0],v[1]-u[1])/60)); pts+=[(u[0]+(v[0]-u[0])*i/k,u[1]+(v[1]-u[1])*i/k) for i in range(k)]
            pts.append(way[-1]); ph=random.random()*6; Q=[await px(P(x+jit*math.sin(i/6+ph),y+jit*math.cos(i/5+ph))) for i,(x,y) in enumerate(pts)]
            await g.mouse.move(*Q[0]); await g.mouse.down()
            for q in Q[1:]: await g.mouse.move(*q)
            await a.shot('s0'); await g.mouse.up(); await a.idle(); await g.wait_for_timeout(150)
        way=[(-600,-1200),(-600,600),(1200,600),(1200,1800)]
        await g.click('[data-tool=draw]')
        for j in (0,60,120): 
            await draw(way,j); print(f'draw, {j} m off (true 4.8 km):',await info()); 
            if j==120: await a.shot('s1')
            else: await g.click('#clear')
        await g.click('#undo'); await a.idle()
        # raw drawing first, then the button
        await g.click('label:has(#roads)'); await draw(way,110); print('raw:',await info()); await a.shot('s2'); await g.click('#snap'); await a.idle(); await g.wait_for_timeout(200); print('button:',await info()); await a.shot('s3')
        await g.click('#snap'); await a.idle(); print('press again:',await info()); await g.click('#undo'); await a.idle()
        # pull the snapped line onto another avenue
        await g.click('[data-tool=click]'); s=await px(P(300,600)); await g.mouse.move(*s); await g.mouse.down(); t=await px(P(300,1190)); await g.mouse.move((s[0]+t[0])/2,(s[1]+t[1])/2,steps=4); await g.mouse.move(*t,steps=6); await g.mouse.up(); await a.idle(); await g.wait_for_timeout(200); print('pulled:',await info()); await a.shot('s4')
        await g.click('#clear')
        # rough clicks
        for x,y in [(-640,-1150),(-560,-300),(-650,560),(300,660),(1150,560),(1260,1750)]: await g.mouse.click(*await px(P(x,y))); await a.idle(); await g.wait_for_timeout(330)
        print('clicked:',await info()); await g.click('#snap'); await a.idle(); print('clicked + button:',await info()); await a.shot('s5')
asyncio.run(main())
