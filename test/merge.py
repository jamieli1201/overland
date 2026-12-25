import asyncio,json,glob
from lib import App,U
S=json.dumps(json.dumps({"seconds":5,"size":1080,"fps":30,"camera":"follow"}))
MK="(async()=>{const t=overland.trip;t.append(91.13,29.65,{name:'Lhasa',typed:true});t.append(88.88,29.27,{name:'Shigatse',typed:true})})()"
async def get(g,act,out):
    async with g.expect_download(timeout=240000) as d: await act()
    v=await d.value; await v.save_as('/tmp/out/'+out); return v.suggested_filename
async def main():
    async with App(init=U+f";localStorage.getItem('overland.settings')||localStorage.setItem('overland.settings',{S})") as a:
        g=a.g; await g.evaluate(MK); await a.idle(); await g.wait_for_timeout(300)
        await g.click('#go'); await g.wait_for_function('overland.player.playing',timeout=90000); await g.click('#go'); await g.wait_for_timeout(200); await a.shot('m0')
        # the older version left no record of the export: only the saved route and settings
        print('old export ->',await get(g,lambda:g.set_input_files('#choose .drop input','/tmp/g/google.mp4'),'old.mp4')); await g.wait_for_timeout(300); await a.shot('m2')
        await g.click('#closeExport'); await g.click('#go')
        print('project ->',await get(g,lambda:g.click('#doEarth'),'p.esp')); await g.wait_for_timeout(300); await a.shot('m1')
        print('clip ->',await get(g,lambda:g.click('text=Make a transparent clip instead'),'clip.mov'))
        await g.click('#closeExport'); await g.click('#back')
        # change the route, reload, come back later with the video
        await g.evaluate("overland.trip.append(91.10,30.48,{name:'Damxung',typed:true})"); await a.idle(); await g.reload(); await g.wait_for_function('overland.map.loaded'); await a.shot('m3')
        print('later ->',await get(g,lambda:g.set_input_files('#waiting input','/tmp/g/google.mp4'),'new.mp4')); await g.click('#closeExport')
        await g.set_input_files('#waiting input','/tmp/g/short.mp4'); await g.wait_for_selector('#toast.on'); print('wrong video:',await g.inner_text('#toast'))
        print('pictures ->',await get(g,lambda:g.set_input_files('#waiting input',sorted(glob.glob('/tmp/g/footage/*'),reverse=True)),'pics.mp4'))
asyncio.run(main())
