"""Offline smoke test. Uses a fresh browser context, never emits the key."""
import io, json, wave, zipfile, pathlib
from playwright.sync_api import sync_playwright
root=pathlib.Path(__file__).resolve().parents[1]
with zipfile.ZipFile(root/'WTW-ABCD.zip') as z:
    assert len(z.namelist())==16
    for i in range(1,5):
        group=[z.read(f'{i:02}/{l}.wav') for l in 'ABCD']
        assert len(set(group))==4 and len(set(g[:44] for g in group))==1
        for blob in group:
            with wave.open(io.BytesIO(blob)) as w:
                assert w.getparams()[:3]==(1,2,24000)
                assert i==4 or w.getnframes()==72000
with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path='/usr/bin/chromium',args=['--disable-dev-shm-usage','--disable-gpu','--disk-cache-size=1'])
    p=b.new_page(viewport={'width':390,'height':810},offline=True)
    errors=[]
    p.on("pageerror",lambda exc:errors.append(str(exc)))
    p.route('http://localhost/ballot', lambda route: route.fulfill(content_type='text/html',body=(root/'listen.html').read_text()))
    p.goto('http://localhost/ballot')
    assert not errors,errors
    def wait(expr):
        for _ in range(100):
            if p.evaluate(expr):return
            p.wait_for_timeout(60)
        raise AssertionError(expr)
    for i in range(4):
        assert p.locator('#finish').is_disabled()
        p.locator('#nav button').nth(i).click()
        wait("players.length===4 && players.every(q=>q.readyState>=1)")
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert p.locator('#reveal').is_hidden()
        assert not any(s in p.locator('body').inner_text() for s in ['WORLD','Astra','Carbon'])
        assert p.evaluate('players.every(p=>Math.abs(p.duration-(times[i][1]-times[i][0]))<.001)')
        p.locator('#switch button').nth(0).click()
        wait('players[0].currentTime>0.18')
        p.locator('#switch button').nth(1).click()
        wait('players[0].paused && !players[1].paused && players[1].currentTime>.15')
        p.locator('.track button').nth(1).click()
        assert p.locator('#marks button').count()==1
        p.locator('#real button').nth(i).click()
        p.locator('#want button').last.click()
        p.locator('#notes').fill('local test')
    assert p.locator('#finish').is_enabled()
    p.locator('#finish').click()
    assert p.locator('#reveal').is_visible()
    assert p.locator('#reveal table').count()>=15
    assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
    with p.expect_download() as info:
        p.locator('#save').click()
    data=json.loads(info.value.path().read_text())
    key=json.loads((root/'private/key.json').read_text())
    assert data['order']==key['order'] and len(data['markReview'])==4
    assert all(sorted(k)==sorted(['ref','World','Carbon','Astra']) for k in data['order'])
    assert len(set(map(tuple,data['order'])))==4
    assert data['measurements']==key['report']
    p.reload()
    assert p.locator('#reveal').is_visible()
    assert not errors,errors
    b.close()
print('PASS offline audio playback, switching, mobile layout, marks, all votes, reveal, download, reload')
