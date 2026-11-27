"""Drive the export dialog, button and configure page in headless Chrome against the mock Tableau API.
Run from anywhere:  pip install playwright && python3 test/e2e.py   (outputs go to /tmp/utilization-export-*)"""
import asyncio, os, subprocess, sys, time
from playwright.async_api import async_playwright

EXT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = '/tmp/utilization-export'
os.makedirs(OUT, exist_ok=True)
mock = open(f'{EXT}/test/dashboard-sheets.js').read() + '\n' + open(f'{EXT}/test/mock-tableau.js').read()
srv = subprocess.Popen([sys.executable, '-m', 'http.server', '8766', '-d', EXT], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
time.sleep(1)


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME') or None)
        ctx = await b.new_context(viewport={'width': 960, 'height': 640}, accept_downloads=True)
        await ctx.route('**/lib/tableau.extensions.1.latest.min.js',
                        lambda r: r.fulfill(body=mock, content_type='application/javascript'))
        errs = []
        pg = await ctx.new_page()
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
        await pg.goto('http://localhost:8766/dialog.html?dash=Client%20Utilization')
        await pg.wait_for_timeout(1200)
        await pg.screenshot(path=f'{OUT}-1_dialog_companies.png')
        await pg.click('.item[data-id=users] .lbl'); await pg.wait_for_timeout(500)
        await pg.screenshot(path=f'{OUT}-2_users.png')
        await pg.click('#layout button[data-v=wide]'); await pg.wait_for_timeout(300)
        print('users with wide layout, first header row:', (await pg.inner_text('table.prev thead'))[:120].replace('\n', ' | '))
        await pg.click('.item[data-id=monthly] .lbl'); await pg.wait_for_timeout(500)
        await pg.screenshot(path=f'{OUT}-3_monthly_wide.png')
        await pg.click('#layout button[data-v=long]')
        await pg.click('.item[data-id=definitions] .lbl'); await pg.wait_for_timeout(500)
        await pg.screenshot(path=f'{OUT}-4_definitions.png')
        print('download button:', await pg.inner_text('#download'))
        async with pg.expect_download() as dl:
            await pg.click('#download')
        d = await dl.value
        await d.save_as(f'{OUT}.xlsx')
        print('file:', d.suggested_filename)
        await pg.wait_for_timeout(300)
        print('status:', await pg.inner_text('#status'))
        await pg.screenshot(path=f'{OUT}-5_done.png')

        # CSV of one table
        pg2 = await ctx.new_page()
        await pg2.goto('http://localhost:8766/dialog.html?dash=Client%20Utilization'); await pg2.wait_for_timeout(900)
        await pg2.click('#format button[data-v=csv]')
        print('csv with 4 ticked -> disabled:', await pg2.is_disabled('#download'), '|', await pg2.inner_text('#status'))
        await pg2.click('#none')
        await pg2.locator('.item[data-id=users] input').check()
        async with pg2.expect_download() as dl2:
            await pg2.click('#download')
        d2 = await dl2.value
        await d2.save_as(f'{OUT}.csv')
        print('csv:', d2.suggested_filename)

        # dashboard button + configure
        pz = await b.new_page(viewport={'width': 180, 'height': 44})
        await pz.route('**/lib/tableau.extensions.1.latest.min.js', lambda r: r.fulfill(body=mock, content_type='application/javascript'))
        await pz.goto('http://localhost:8766/index.html'); await pz.wait_for_timeout(500)
        await pz.screenshot(path=f'{OUT}-6_button.png')
        pc = await ctx.new_page(); await pc.set_viewport_size({'width': 860, 'height': 620})
        await pc.goto('http://localhost:8766/configure.html?dash=Client%20Utilization'); await pc.wait_for_timeout(700)
        await pc.screenshot(path=f'{OUT}-7_configure.png')
        await pc.click('#save'); await pc.wait_for_timeout(300)
        print('configure saved:', (await pc.evaluate("tableau.extensions.settings.get('utilizationExport.v1')") or '')[:120])
        print('ERRORS:', errs)
        await b.close()

try:
    asyncio.run(main())
finally:
    srv.terminate()
