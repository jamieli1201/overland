import asyncio,math,time,json
from lib import App
async def main():
    async with App() as a:
        g=a.g
        for n in ('lhasa','shigatse'):
            await g.click('#stop-new'); await g.keyboard.type(n,delay=20); await g.wait_for_selector('#results li'); await g.keyboard.press('Enter'); await g.wait_for_timeout(300)
        await a.idle(); await g.wait_for_timeout(1200)
        q=await g.evaluate('(()=>{const l=overland.trip.legs[0].line,p=overland.map.map.project(l[l.length>>1]);return[p.x,p.y]})()')
        await g.mouse.move(*q); await g.mouse.down(); await g.mouse.move(q[0]+30,q[1]+90,steps=6); await g.mouse.up(); await a.idle()
        print('via pin',await g.evaluate('(()=>{const r=document.querySelector(".pin.via").getBoundingClientRect();return[r.width,r.height]})()'))
        await g.click('[data-tool=draw]'); e=await g.evaluate('(()=>{const l=overland.trip.points.at(-1),p=overland.map.map.project([l.lng,l.lat]);return[p.x,p.y]})()')
        await g.mouse.move(e[0]+3,e[1]+3); await g.mouse.down()
        for i in range(1,40): await g.mouse.move(e[0]+3+i*5,e[1]+4+50*math.sin(i/9)+i*4)
        await a.shot('v0'); await g.mouse.up(); await a.idle(); await g.wait_for_timeout(400); await a.shot('v1')
        print('drawn', await g.evaluate('overland.trip.legs.map(l=>[l.kind,!!l.sketch,l.line.length])'), await g.evaluate('overland.trip.points.map(p=>[p.name,p.show])'), await g.inner_text('#length'))
        await g.click('label:has(#roads)'); await a.idle(); print('free', await g.evaluate('overland.trip.legs.map(l=>[l.kind,!!l.sketch,l.line.length])')); await g.click('#undo'); await a.idle(); print('undo', await g.evaluate('[overland.trip.roads,overland.trip.legs.map(l=>l.kind)]'))
        t=time.time(); await g.click('#go'); await g.wait_for_function('overland.player.playing',timeout=60000); print('playing after',round(time.time()-t,1)); await g.wait_for_timeout(5000); await g.evaluate('overland.player.playing&&overland.player.toggle()')
        await g.evaluate('overland.player.f=200;overland.player.draw()'); await g.wait_for_function('document.getElementById("loading").hidden',timeout=60000); await g.wait_for_timeout(500); await a.shot('v2')
        await g.click('#camera [data-v=overview]'); await g.wait_for_timeout(2500); await g.evaluate('overland.player.f=250;overland.player.draw()'); await g.wait_for_timeout(500); await g.wait_for_function('document.getElementById("loading").hidden',timeout=60000); await a.shot('v3')
        await g.click('#go'); await g.wait_for_timeout(300); await a.shot('v4')
asyncio.run(main())
