import sys,json,asyncio,subprocess,base64,os
from playwright.async_api import async_playwright
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
subprocess.run('npx esbuild test/markers.src.js --bundle --format=iife --outfile=test/markers.js --log-level=warning',shell=True,cwd=ROOT,check=True)
async def main():
    o=json.loads(sys.argv[1]); o['ground']='data:image/jpeg;base64,'+base64.b64encode(open(o['ground'],'rb').read()).decode()
    f=lambda w:base64.b64encode(open(f'{ROOT}/node_modules/@fontsource/inter/files/inter-latin-{w}-normal.woff2','rb').read()).decode()
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader']); pg=await b.new_page(viewport={'width':2100,'height':1900})
        pg.on('pageerror',lambda e:print('ERR',str(e)[:900])); pg.on('console',lambda m:print('LOG',m.text[:300]) if m.type=='error' else None)
        await pg.set_content('<style>'+''.join(f'@font-face{{font-family:Inter;font-weight:{w};src:url(data:font/woff2;base64,{f(w)})}}' for w in (500,600))+'body{margin:0}</style><body>'); await pg.add_script_tag(path=ROOT+'/test/markers.js')
        print(await pg.evaluate('o=>sheet(o)',o)); await (await pg.query_selector('canvas')).screenshot(path=sys.argv[2],type='png'); await b.close()
asyncio.run(main())
