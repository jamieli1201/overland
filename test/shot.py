import sys,json,asyncio
from playwright.async_api import async_playwright
async def main():
    o=json.loads(sys.argv[1]); W,H=o.get('W',1280),o.get('H',720)
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        pg=await b.new_page(viewport={'width':W,'height':H}); pg.on('console',lambda m:print('LOG',m.text[:300])); pg.on('pageerror',lambda e:print('ERR',str(e)[:900]))
        await pg.goto('http://127.0.0.1:8123/test/frame.html'); print(await pg.evaluate('o=>setup(o)',o))
        for f in o['at']:
            n=await pg.evaluate('fl.frames'); k=round(f*n); print(k,await pg.evaluate(f'shot({k},{W},{H})')); await pg.screenshot(path=f"/tmp/f_{o['tag']}_{int(f*100):03d}.jpg",type='jpeg',quality=88)
        await b.close()
asyncio.run(main())
