import asyncio
from lib import App
async def main():
    async with App() as a:
        g=a.g; await a.shot('u0')
        await g.click('#stop-new'); await g.keyboard.type('lhasa',delay=30); await g.wait_for_selector('#results li'); await a.shot('u1'); await g.keyboard.press('Enter')
        await g.wait_for_timeout(200); await g.keyboard.type('shigatse',delay=30); await g.wait_for_selector('#results li'); await g.keyboard.press('Enter'); await a.idle(); await g.wait_for_timeout(1500); await a.shot('u2')
        print('typed', await g.evaluate('overland.trip.points.map(p=>[p.name,p.show]).concat(overland.trip.legs.map(l=>[l.kind,l.line.length]))'))
        # drag the line
        q=await g.evaluate('(()=>{const l=overland.trip.legs[0].line,p=overland.map.map.project(l[l.length>>1]);return[p.x,p.y]})()')
        await g.mouse.move(*q); await g.mouse.down(); await g.mouse.move(q[0]+30,q[1]+40,steps=5); await g.mouse.move(q[0]+60,q[1]+120,steps=8); await g.mouse.up(); await a.idle(); await g.wait_for_timeout(500); await a.shot('u3')
        print('pulled', await g.evaluate('overland.trip.points.map(p=>[p.name,p.show])'))
        await g.keyboard.press('Escape'); await g.click('#undo'); await a.idle(); print('undo', await g.evaluate('overland.trip.points.length'))
        # draw onward from the end
        await g.click('[data-tool=draw]'); e=await g.evaluate('(()=>{const l=overland.trip.points.at(-1),p=overland.map.map.project([l.lng,l.lat]);return[p.x,p.y]})()')
        import math
        await g.mouse.move(e[0]+3,e[1]+16); await g.mouse.down()
        for i in range(1,50): await g.mouse.move(e[0]+3+i*7,e[1]+20+60*math.sin(i/9)+i*2)
        await a.shot('u4'); await g.mouse.up(); await a.idle(); await g.wait_for_timeout(500); await a.shot('u5')
        print('drawn', await g.evaluate('overland.trip.legs.map(l=>[l.kind,!!l.sketch,l.line.length])'), await g.evaluate('overland.trip.points.map(p=>[p.name,p.show])'), await g.inner_text('#length'))
        await g.click('label:has(#roads)'); await a.idle(); print('free', await g.evaluate('overland.trip.legs.map(l=>[l.kind,!!l.sketch,l.line.length])')); await g.click('label:has(#roads)'); await a.idle()
        print('roads again', await g.evaluate('overland.trip.legs.map(l=>[l.kind,!!l.sketch,l.line.length])'))
asyncio.run(main())
