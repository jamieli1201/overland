import os; ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
import asyncio
from playwright.async_api import async_playwright
from lib import U
C=[["Lhasa-Shigatse",[[91.13,29.65],[88.88,29.27]],{}],["same, 5 s",[[91.13,29.65],[88.88,29.27]],{"seconds":5}],["same, 40 s",[[91.13,29.65],[88.88,29.27]],{"seconds":40}],["same, 60 fps",[[91.13,29.65],[88.88,29.27]],{"fps":60}],
["3 km",[[91.13,29.65],[91.15,29.665]],{}],["40 km close",[[91.13,29.65],[91.4,29.8]],{"distance":0.48}],["loop",[[91.13,29.65],[90.4,28.97],[89.6,28.91],[91.10,30.48],[91.131,29.651]],{}],["loop overview",[[91.13,29.65],[90.4,28.97],[89.6,28.91],[91.10,30.48],[91.131,29.651]],{"camera":"overview"}],
["there and back",[[91.13,29.65],[90.4,28.97],[91.13,29.65]],{}],["cross-country no roads",[[-122.4,37.77],[-104.99,39.74],[-87.63,41.88],[-74,40.71]],{},False],["cross-country overview",[[-122.4,37.77],[-74,40.71]],{"camera":"overview"},False],["dateline",[[178.4,-18.1],[-171.8,-13.8]],{},False],["southward",[[91.1,30.48],[91.13,28.2]],{}],["no route server answer",[[10,50],[12,51]],{}],["same place",[[91.13,29.65],[91.13,29.65]],{}]]
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome'); g=await b.new_page(); g.on('pageerror',lambda e:print('ERR',str(e)[:600])); await g.add_init_script(U)
        await g.goto('http://127.0.0.1:8123/test/frame.html'); await g.add_script_tag(path=ROOT+'/test/stress.js')
        for c in C:
            for l in await g.evaluate('c=>stress([c])',c): print(l)
        await b.close()
asyncio.run(main())
