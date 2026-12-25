import asyncio
from lib import App,U
async def main():
    async with App() as a:
        g=a.g
        await g.mouse.click(700,300); await g.wait_for_timeout(500); await g.mouse.click(900,420); await a.idle(); await g.wait_for_timeout(500)
        print('click far from any road:',await g.evaluate('[overland.trip.points.length,overland.trip.legs.map(l=>l.kind),document.getElementById("toast").textContent]'))
        await g.click('#clear'); 
        for n in ('lhasa','nagarze','gyantse','shigatse'):
            await g.click('#stop-new'); await g.keyboard.type(n,delay=15); await g.wait_for_selector('#results li'); await g.keyboard.press('Enter'); await g.wait_for_timeout(250)
        await a.idle(); await g.wait_for_timeout(300)
        await g.click('.pin >> nth=1',force=True); await g.wait_for_selector('.pop input'); await g.keyboard.press('Control+A'); await g.keyboard.type('Yamdrok Lake'); await a.shot('w0'); await g.keyboard.press('Enter')
        print('names',await g.evaluate('overland.trip.points.map(p=>p.name)'))
        await g.reload(); await g.wait_for_function('overland.map.loaded'); await g.wait_for_timeout(400); print('after reload',await g.evaluate('[overland.trip.points.map(p=>p.name),document.getElementById("go").disabled]'))
        await g.set_viewport_size({'width':390,'height':800}); await g.wait_for_timeout(600); await a.shot('w1')
        await g.set_viewport_size({'width':1180,'height':700}); await g.click('#go'); await g.wait_for_function('overland.player.playing',timeout=90000); await g.evaluate('overland.player.toggle();overland.player.f=170;overland.player.draw()'); await g.wait_for_timeout(800); await g.wait_for_function('document.getElementById("loading").hidden',timeout=60000); await a.shot('w2')
    bad=U.replace("/route/v1/driving/","/nope/").replace("/dem/","/nodem/").replace("8123/search","8123/nosearch")
    async with App(init=bad) as a:
        g=a.g; await g.click('#stop-new'); await g.keyboard.type('lhasa',delay=15); await g.wait_for_selector('#results li',timeout=20000); print('search down:',await g.inner_text('#results')); await g.keyboard.press('Escape')
        await g.evaluate("overland.trip.append(91.13,29.65,{name:'A',typed:true});overland.trip.append(90.4,28.97,{name:'B',typed:true})"); await a.idle(); print('roads down:',await g.inner_text('#toast'))
asyncio.run(main())
