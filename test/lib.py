import os; ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
from playwright.async_api import async_playwright
U="window.OVERLAND_URLS={search:'http://127.0.0.1:8123/search',reverse:'http://127.0.0.1:8123/reverse',route:['http://127.0.0.1:8123/route/v1/driving/'],terrain:'http://127.0.0.1:8123/dem/{z}/{x}/{y}',satellite:'http://127.0.0.1:8123/sat/{z}/{x}/{y}',map:'http://127.0.0.1:8123/style',roads:'http://127.0.0.1:8123/planet'}"
class App:
    def __init__(s,w=1440,h=860,url='file://'+ROOT+'/dist/index.html',init=U): s.w,s.h,s.url,s.init=w,h,url,init
    async def __aenter__(s):
        s.p=await async_playwright().start(); s.b=await s.p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist'])
        s.c=await s.b.new_context(viewport={'width':s.w,'height':s.h},accept_downloads=True); s.g=await s.c.new_page(); await s.g.add_init_script(s.init); s.err=[]
        s.g.on('pageerror',lambda e:s.err.append('ERR '+str(e)[:500])); s.g.on('console',lambda m:s.err.append('LOG '+m.text[:300]) if m.type=='error' else None)
        await s.g.goto(s.url); await s.g.wait_for_function('overland.map.loaded'); return s
    async def __aexit__(s,*a): print('errors:',s.err); await s.b.close(); await s.p.stop()
    async def shot(s,n): await s.g.screenshot(path=f'/tmp/{n}.jpg',type='jpeg',quality=85)
    async def idle(s): await s.g.wait_for_function('!overland.trip.busy')
