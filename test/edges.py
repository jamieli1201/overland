# Things that are easy to do by accident. Usage: python3 edges.py [path to an index.html]
import asyncio,sys,json
from lib import App,U,ROOT
F='file://'+(sys.argv[1] if len(sys.argv)>1 else ROOT+'/dist/index.html')
bad=0
def ok(name,yes,note=''):
    global bad; bad+=not yes; print('ok  ' if yes else 'FAIL',name,note)
ADD="(async()=>{const t=overland.trip;%s})()"%"".join(f"t.append({x},{y},{{name:'{n}',typed:true}});" for n,x,y in (('Lhasa',91.13,29.65),('Nagarze',90.4,28.97),('Shigatse',88.88,29.27)))
names=lambda g:g.evaluate('overland.trip.points.map(p=>p.name).join()')
async def main():
    async with App(url=F) as a:
        g=a.g; await g.evaluate(ADD); await a.idle(); await g.evaluate('overland.map.fit(false)'); await g.wait_for_timeout(400)
        # a video dropped on the list of stops must not shuffle them
        await g.evaluate("""()=>{const d=new DataTransfer();d.items.add(new File(['x'],'google.mp4',{type:'video/mp4'}));const el=document.querySelectorAll('.stop')[2];for(const t of ['dragover','drop'])el.dispatchEvent(new DragEvent(t,{bubbles:true,cancelable:true,dataTransfer:d}))}""")
        await g.wait_for_timeout(600); n=await names(g); ok('video dropped on the stops keeps their order',n=='Lhasa,Nagarze,Shigatse',n)
        await a.idle(); await g.reload(); await g.wait_for_function('overland.map.loaded'); await g.evaluate('overland.trip.clear()'); await g.evaluate(ADD); await a.idle(); await g.evaluate('overland.map.fit(false)'); await g.wait_for_timeout(400)
        # let go of the line over the panel, then move back over the map
        q=await g.evaluate('(()=>{const l=overland.trip.legs[1].line,p=overland.map.map.project(l[l.length>>1]);return[p.x,p.y]})()')
        await g.mouse.move(*q); await g.mouse.down(); await g.mouse.move(q[0]-30,q[1]+60,steps=4); await g.mouse.move(120,700,steps=6); await g.mouse.up(); await a.idle(); await g.wait_for_timeout(200); ok('pulling the line adds a point',await g.evaluate('overland.trip.points.length')==4)
        p0=await g.evaluate('JSON.stringify(overland.trip.points.map(p=>[p.lng,p.lat]))'); await g.mouse.move(900,300,steps=5); await g.mouse.move(1000,500,steps=5); await g.wait_for_timeout(100)
        ok('line lets go when released over the panel',p0==await g.evaluate('JSON.stringify(overland.trip.points.map(p=>[p.lng,p.lat]))'))
        await g.mouse.up(); await a.idle()
        # stops can still be dragged into another order
        await g.evaluate('overland.trip.clear()'); await g.evaluate(ADD); await a.idle(); r=await g.evaluate("[...document.querySelectorAll('.stop')].map(e=>{const b=e.getBoundingClientRect();return[b.left+6,b.top+b.height/2]})")
        await g.mouse.move(*r[2]); await g.mouse.down(); await g.mouse.move(r[1][0]+2,r[1][1]+6,steps=5); await g.mouse.move(*r[1],steps=3); await g.mouse.up(); await a.idle(); n=await names(g); ok('dragging a stop reorders them',n=='Lhasa,Shigatse,Nagarze',n)
    async with App(url=F) as a:
        g=a.g
        # undo while a road is still being found
        await g.evaluate(ADD); await g.evaluate('overland.trip.undo()'); await a.idle(); await g.wait_for_timeout(1200); await a.idle()
        n=await g.evaluate('overland.trip.legs.map(l=>l.line.length)'); ok('undo while searching still finds the road',n[0]>10,n)
        # a point that wasn't near a road, moved onto one
        await g.evaluate("overland.trip.clear();overland.trip.append(91.13,29.65,{name:'A',typed:true});overland.trip.append(60,-40,{name:'B',typed:true})"); await a.idle(); k0=await g.evaluate('overland.trip.legs[0].kind')
        await g.evaluate('overland.trip.move(overland.trip.points[1],88.88,29.27)'); await a.idle(); l=await g.evaluate('[overland.trip.legs[0].kind,overland.trip.legs[0].line.length]'); ok('moving a point back to a road follows it again',l[0]=='road' and l[1]>10,[k0]+l)
        # drawing on the next copy of the world map
        await g.evaluate("overland.trip.clear();overland.trip.draw([[451.1,29.6],[451.0,29.5],[450.8,29.3],[450.4,29.0]],false,300)"); await a.idle(); x=await g.evaluate('overland.trip.points.map(p=>p.lng)'); ok('drawing past the edge of the map stays on Earth',all(-180<=v<=180 for v in x),x)
        # first stop removed: the new first stop gets its name back
        await g.evaluate("overland.trip.clear();const t=overland.trip;t.append(91.13,29.65,{name:'A'});t.append(90.4,28.97,{name:'B',show:false});t.append(88.88,29.27,{name:'C'});t.remove(t.points[0])"); await a.idle(); ok('new first stop is shown',await g.evaluate('overland.trip.points[0].show'))
    S=json.dumps(json.dumps({"seconds":5,"size":1080,"fps":30}))
    async with App(url=F,init=U+f";localStorage.setItem('overland.settings',{S})") as a:
        g=a.g; await g.evaluate(ADD); await a.idle(); await g.click('#go'); await g.wait_for_function('overland.player.playing',timeout=90000); await g.evaluate('overland.player.toggle()')
        # change the camera and export straight away: the project must match what was asked for
        await g.click('#camera [data-v=overview]'); await g.click('#go')
        async with g.expect_download(timeout=60000) as d: await g.click('#doEarth')
        await (await d.value).save_as('/tmp/out/edge.esp'); ok('export right after a change uses the change',await g.evaluate('overland.player.fl.wide')); await g.click('#closeExport')
        # an export problem has to be readable, not hidden behind the window
        await g.click('#go'); await g.set_input_files('#choose .drop input',{'name':'notes.mp4','mimeType':'video/mp4','buffer':b'nope'}); await g.wait_for_selector('#toast.on',timeout=20000); await g.wait_for_timeout(300)
        ok('export errors show on top',await g.evaluate("(()=>{const t=document.getElementById('toast'),r=t.getBoundingClientRect();t.style.pointerEvents='auto';const e=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);t.style.pointerEvents='';return e===t})()"),await g.inner_text('#toast'))
        await a.shot('edge')
    print('all good' if not bad else f'{bad} problems'); sys.exit(bool(bad))
asyncio.run(main())
