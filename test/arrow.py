import os; ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import sys,json,asyncio,subprocess
from playwright.async_api import async_playwright
subprocess.run('npx esbuild test/arrow.src.js --bundle --format=iife --outfile=test/arrow.js --log-level=warning',shell=True,cwd=ROOT)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg=await b.new_page(viewport={'width':1920,'height':1080}); pg.on('pageerror',lambda e:print('ERR',str(e)[:900]))
        await pg.goto('http://127.0.0.1:8123/test/x.html'); await pg.set_content('<body style="margin:0">'); await pg.add_script_tag(path=ROOT+'/test/arrow.js')
        await pg.evaluate('a=>sheet(...a)',json.loads(sys.argv[1])); await pg.screenshot(path='/tmp/arrow.jpg',type='jpeg',quality=90); await b.close()
asyncio.run(main())
