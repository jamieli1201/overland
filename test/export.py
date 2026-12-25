import asyncio,time,sys,json
from lib import App
async def main():
    kind=sys.argv[1]; size=sys.argv[2]; secs=int(sys.argv[3])
    init_set=json.dumps(json.dumps({"seconds":secs,"size":int(size),"fps":30,"camera":sys.argv[4] if len(sys.argv)>4 else "follow"}))
    from lib import U
    async with App(init=U+f";localStorage.setItem('overland.settings',{init_set})") as a:
        g=a.g
        await g.evaluate("(async()=>{const t=overland.trip;t.append(91.13,29.65,{name:'Lhasa',typed:true});t.append(90.4,28.97,{name:'Nagarze',typed:true});t.append(88.88,29.27,{name:'Shigatse',typed:true})})()"); await a.idle(); await g.wait_for_timeout(300)
        await g.click('#go'); await g.wait_for_function('overland.player.playing',timeout=90000); await g.click('#go'); await g.wait_for_timeout(200)
        t=time.time(); n=2 if kind=='doEarth' else 1; dl=[]; g.on('download',lambda d:dl.append(d)); await g.click('#'+kind)
        await g.wait_for_timeout(3000); await a.shot('e_work')
        for _ in range(900):
            if len(dl)>=n: break
            await g.wait_for_timeout(500)
        for d in dl: await d.save_as('/tmp/out/'+d.suggested_filename); print(d.suggested_filename)
        print('took',round(time.time()-t,1)); await g.wait_for_timeout(300); await a.shot('e_done')
        open('/tmp/out/route.json','w').write(json.dumps(await g.evaluate("(()=>{const f=overland.player.fl;return{N:f.N,lng:[...f.lng],lat:[...f.lat],h:[...f.h],prog:Array.from({length:f.frames},(_,i)=>f.progress(i))}})()")))
asyncio.run(main())
