"""Exercise an offline Genesis Radio build with optional Playwright and Chromium.

Supply the player and a directory rendered by dialogues.mjs with the same rules.
An optional output directory receives one edited speech plan and WAV per locale.
"""
import argparse
import json
from pathlib import Path

from playwright.sync_api import sync_playwright


def check(page, locale, pairs, output):
    def download(selector):
        with page.expect_download() as event:
            page.click(selector)
        data = event.value.path().read_bytes()
        event.value.delete()
        return data

    def plan():
        return json.loads(download("#plan"))

    def sample(name):
        assert download("#save") == (pairs / name).read_bytes(), name

    def stop():
        page.wait_for_selector('#play[aria-pressed="true"]')
        page.click("#play")
        page.wait_for_selector('#play[aria-pressed="false"]')

    def word(i, j):
        return page.locator("#turns .line").nth(i).locator(".word").nth(j)

    def layout(selector="html"):
        assert page.locator(selector).evaluate("el=>el.scrollWidth<=el.clientWidth")

    def compare(tone, pace):
        page.locator("#useContrast" if tone else "#noContrast").check()
        page.locator(f'input[value="{pace}"]').check()
        page.click("#applyRules")
        stop()
        page.click("#rules")
        new = plan()
        assert new["useContrast"] == tone and new["pace"] == pace
        layout("#ruleEditor")
        return new

    page.wait_for_selector("#scene:enabled")
    assert page.locator("html").get_attribute("lang") == ("ja" if locale == "ja-JP" else "en")
    manifest = json.loads((pairs / "manifest.json").read_text())
    assert page.locator("#scene option").count() == len(manifest)
    assert page.locator("#play").get_attribute("aria-pressed") == "false"
    layout()
    if output:
        page.screenshot(path=output / f"radio-{locale}.png", full_page=True)
    if page.locator("#compare").is_visible():
        def voice(name):
            page.click(name)
            stop()
            assert page.locator(name).get_attribute("aria-pressed") == "true"

        connected = download("#save")
        assert connected != (pairs / "live-acted.wav").read_bytes()
        voice("#originalVoice")
        sample("live-acted.wav")
        page.select_option("#scene", "note")
        page.locator("#seek").evaluate(
            "(e)=>{e.value=2020;e.dispatchEvent(new Event('input'))}")
        voice("#connectedVoice")
        assert page.locator('#turns .line[aria-current=true] .name').inner_text().lower() == "max"
        page.click("#showWords")
        word(1, 1).click()
        assert "EH → D" in page.inner_text("#adjacent")
        page.fill("#phones", "R IY1 D")
        page.click("#hear")
        stop()
        edited = download("#save")
        page.click("#rules")
        active = plan()
        assert active["motion"] and active["pace"] == "clock"
        match = active["turns"][1]["words"][1]
        assert match["source"] == "edited" and match["timing"][1]["contrast"]["matches"]
        page.click("#cancelRules")
        voice("#originalVoice")
        assert word(1, 1).locator(".reading").inner_text() == "R IY1 D"
        page.click("#rules")
        page.set_input_files("#planFile", {"name": "connected.json", "mimeType": "application/json",
                                          "buffer": json.dumps(active).encode()})
        page.wait_for_selector("#ruleEditor", state="hidden")
        assert download("#save") == edited
        assert page.locator("#connectedVoice").get_attribute("aria-pressed") == "true"
        # Start the legacy tests with a fresh scene and no reading edits.
        page.select_option("#scene", "note")
        if page.locator("#turns .word[data-edited]").count():
            word(1, 1).click()
            page.click("#resetReading")
            stop()
        page.click("#showWords")
        page.select_option("#scene", "live")
        assert download("#save") == connected
        voice("#originalVoice")
    sample("live-acted.wav")
    assert not page.locator("#autoplay").is_checked()
    page.check("#autoplay")
    page.eval_on_selector("#seek", """el => {
      el.value = Number(el.max)-500;
      el.dispatchEvent(new Event("input"));
    }""")
    page.click("#play")
    page.wait_for_function("document.getElementById('scene').selectedIndex===1")
    stop()
    sample(manifest[1]["acted"])
    page.uncheck("#autoplay")
    page.click("#prev")
    page.click("#play")
    page.locator("#turns .line").nth(4).click()
    page.wait_for_selector('#turns .line:nth-child(5)[aria-current="true"]')
    stop()
    page.click("#plain")
    sample("live-plain.wav")
    page.select_option("#scene", "shop")
    sample("shop-plain.wav")
    page.click("#acted")
    page.select_option("#scene", "note")
    page.click("#showWords")
    assert word(0, 2).locator(".reading").inner_text() == "R IY1 D"
    red = word(1, 1)
    assert red.locator(".reading").inner_text() == "R EH1 D"
    hit = json.loads((pairs / "note-acted.json").read_text())[1]["words"][1]
    page.locator("#seek").evaluate(
        "(el,t)=>{el.value=t;el.dispatchEvent(new Event('input'));}",
        (hit["startMs"] + hit["endMs"]) / 2,
    )
    assert page.locator(".word[data-playing] .reading").inner_text() == "R EH1 D"
    layout()
    red.click()
    assert page.locator("#phones").input_value() == "R EH1 D"
    assert page.locator("#choices button").count() == 2
    page.fill("#phones", "R EH D")
    page.click("#hear")
    assert page.locator("#phoneError").is_visible()
    layout("#wordEditor")
    page.locator("#choices button").filter(has_text="R IY1 D").click()
    stop()
    assert red.locator(".reading").inner_text() == "R IY1 D"
    assert page.locator("#turns .word[data-edited]").count() == 1
    assert word(0, 2).locator(".reading").inner_text() == "R IY1 D"
    assert download("#save") != (pairs / "note-acted.wav").read_bytes()
    page.click("#plain")
    page.select_option("#scene", "live")
    page.select_option("#scene", "note")
    page.click("#acted")
    assert red.locator(".reading").inner_text() == "R IY1 D"
    page.click("#rules")
    saved = compare(True, "fixed")
    assert saved["turns"][1]["words"][1]["source"] == "edited"
    page.click("#cancelRules")
    audio = download("#save")
    if output:
        (output / f"{locale}.json").write_text(json.dumps(saved))
        (output / f"{locale}.wav").write_bytes(audio)
    red.click()
    page.fill("#phones", "r eh1 d")
    page.click("#hear")
    stop()
    assert red.locator(".reading").inner_text() == "R EH1 D"
    red.click()
    page.click("#resetReading")
    stop()
    assert page.locator("#turns .word[data-edited]").count() == 0
    page.click("#rules")
    ref = compare(True, "plain")
    assert ref["acted"] and "contrast" in ref["turns"][1]["words"][1]["timing"][1]
    captions = download("#captions").decode("utf-8-sig")
    assert "00:00:00,080 --> 00:00:01,420" in captions
    assert "June — Did you read my note?" in captions
    assert "Max — I read it yesterday." in captions
    fixed = compare(True, "fixed")
    assert download("#captions").decode("utf-8-sig").count(" --> ") == len(fixed["turns"])
    bounds = lambda obj: [(t["startMs"], t["endMs"]) for t in obj["turns"]]
    assert bounds(fixed) == bounds(ref)
    assert fixed["turns"][0]["words"][0]["timing"][0]["rhythm"]["matches"]
    free = compare(False, "clock")
    assert bounds(free) != bounds(ref)
    assert "contrast" not in free["turns"][1]["words"][1]["timing"][1]
    assert compare(True, "plain") == ref
    if page.locator("#useContour").is_visible():
        page.check("#useContour")
        page.click("#applyRules")
        stop()
        varied = download("#save")
        assert varied != (pairs / "note-acted.wav").read_bytes()
        page.click("#rules")
        trace = plan()
        assert trace["motion"] and trace["useContrast"]
        times = lambda p: [(e["phone"], e["startMs"], e["endMs"]) for line in p["turns"]
                           for word in line["words"] for e in word["timing"]]
        assert times(ref) == times(trace)
        assert trace["turns"][1]["words"][1]["timing"][1]["contrast"]["contour"]
        if output:
            (output / f"motion-{locale}.json").write_text(json.dumps(trace))
            (output / f"motion-{locale}.wav").write_bytes(varied)
        assert compare(True, "plain") == ref
        page.set_input_files("#planFile", {"name": "motion.json", "mimeType": "application/json",
                                          "buffer": json.dumps(trace).encode()})
        page.wait_for_selector("#ruleEditor", state="hidden")
        assert download("#save") == varied
        page.click("#rules")
        assert page.locator("#useContour").is_checked()
        compare(True, "plain")
        page.click("#cancelRules")
        page.select_option("#scene", "note")
        page.click("#rules")
    if output:
        page.screenshot(path=output / f"{locale}.png", full_page=True)
    page.click("#cancelRules")
    sample("note-acted.wav")
    page.click("#showWords")
    page.select_option("#scene", "tip")
    page.click("#showWords")
    assert "nine dollars and ninety nine cents" in page.locator(".reading").all_inner_texts()
    page.click("#showWords")
    assert "$9.99." in page.locator("#turns .line").first.inner_text()
    page.click("#edit")
    page.fill("#script", "Test")
    page.click("#apply")
    assert page.locator("#error").is_visible()
    page.fill("#script", "A: Zirilander?\nB: At 7:05.")
    page.click("#apply")
    assert page.locator("#estimated").is_visible()
    assert "7:05" in page.locator("#turns .line").nth(1).inner_text()
    page.click("#next")
    assert page.locator("#scene").input_value() == "live"
    page.click("#rules")
    upload = {"name": "test.json", "mimeType": "application/json"}
    page.set_input_files("#planFile", dict(**upload, buffer=b"{}"))
    page.wait_for_selector("#planError:visible")
    assert page.locator("#scene").input_value() == "live"
    page.set_input_files("#planFile", dict(**upload, buffer=json.dumps(saved).encode()))
    page.wait_for_selector("#ruleEditor", state="hidden")
    assert page.locator("#scene").input_value() == "custom"
    assert download("#save") == audio
    page.click("#rules")
    assert plan() == saved
    compare(True, "plain")
    page.click("#cancelRules")
    page.select_option("#scene", "shop")
    sample("shop-acted.wav")
    page.click("#rules")
    assert not page.is_checked("#linking")
    page.check("#linking")
    linked = compare(True, "plain")
    assert linked["linking"] is True
    assert linked["turns"][0]["words"][1]["timing"][-1]["link"]["movedMs"] == 20
    assert "need → a · 20 ms" in page.locator("#linkDetail").inner_text()
    if output:
        page.screenshot(path=output / f"link-{locale}.png", full_page=True)
    page.click("#cancelRules")
    joined = download("#save")
    assert joined != (pairs / "shop-acted.wav").read_bytes()
    page.click("#rules")
    page.uncheck("#linking")
    assert "linking" not in compare(True, "plain")
    page.click("#cancelRules")
    sample("shop-acted.wav")
    page.click("#rules")
    page.set_input_files("#planFile", dict(**upload, buffer=json.dumps(linked).encode()))
    page.wait_for_selector("#ruleEditor", state="hidden")
    assert download("#save") == joined
    page.click("#rules")
    assert page.is_checked("#linking")
    page.uncheck("#linking")
    compare(True, "plain")
    page.click("#cancelRules")
    if locale == "en-US":
        for item in manifest:
            page.select_option("#scene", item["id"])
            sample(item["acted"])
            page.click("#plain")
            sample(item["plain"])
            page.click("#acted")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("html", type=Path)
    parser.add_argument("pairs", type=Path)
    parser.add_argument("--chromium")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    if args.output:
        args.output.mkdir(mode=0o700)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=args.chromium, headless=True,
                                    args=["--disable-dev-shm-usage", "--mute-audio"])
        for locale, w, h in [("en-US", 1260, 835), ("ja-JP", 390, 844), ("fr-FR", 320, 740)]:
            page = browser.new_page(locale=locale, viewport={"width": w, "height": h},
                                    offline=True, accept_downloads=True)
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.set_default_timeout(90000)
            page.set_content(args.html.read_text(encoding="utf-8"))
            check(page, locale, args.pairs, args.output)
            assert not errors, errors
            print(locale, "OK", flush=True)
            page.close()
        browser.close()


if __name__ == "__main__":
    main()
