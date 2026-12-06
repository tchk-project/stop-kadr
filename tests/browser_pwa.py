"""End-to-end offline PWA and installability tests in real Chromium."""
import os
import re
import threading
import unittest
from functools import partial
from http.server import ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

from browser_reliability import DOCS, QuietHandler


class PwaOfflineTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=DOCS))
        cls.addClassCleanup(server.server_close)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        cls.addClassCleanup(server.shutdown)
        cls.base = f"http://127.0.0.1:{server.server_port}/"
        playwright = sync_playwright().start()
        cls.addClassCleanup(playwright.stop)
        cls.browser = playwright.chromium.launch(executable_path=os.getenv("CHROMIUM_EXECUTABLE_PATH"))
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.errors = []

    def tearDown(self):
        self.assertEqual(self.errors, [])

    def test_full_site_stories_and_audio_work_completely_offline(self):
        ctx = self.browser.new_context(reduced_motion="reduce", viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        page.on("pageerror", lambda err: self.errors.append(str(err)))

        # 1. Online first visit registers Service Worker and caches the entire 2 MB app.
        page.goto(self.base + "index.html")
        page.wait_for_function("() => document.documentElement.dataset.offlineReady === '1'", timeout=30000)
        expect(page.locator(".pwa-offline-ready")).to_have_text("Работает без интернета")

        # 2. Switch browser context completely offline (no network).
        ctx.set_offline(True)

        # Home reloads offline cleanly.
        page.reload()
        expect(page.locator(".start-game")).to_be_visible()
        expect(page.locator(".teaser-card")).to_have_count(4)

        # Catalog opens all 17 stories offline.
        page.goto(self.base + "index.html?view=cases")
        expect(page.locator(".case-card")).to_have_count(17)

        # Play the full 3-step money pilot offline through to an ending and review.
        page.goto(self.base + "focus.html?case=money&role=witness#pressure")
        page.get_by_role("button", name=re.compile("Предложу заплатить")).click()
        page.get_by_role("button", name=re.compile("ничего переводить не буду")).click()
        page.get_by_role("button", name=re.compile("Позову тренера к раздевалке")).click()
        expect(page.locator("#outcome-title")).to_be_visible()
        page.locator("button.inspect").click()
        expect(page.locator(".decision-review")).to_be_visible()

        # Audio recording (.mp3) plays offline via Range 206 Partial Content.
        page.goto(self.base + "focus.html?case=voice&role=self#pressure")
        play = page.locator(".live-voice .play-audio").first
        expect(play).to_be_visible()
        play.click()
        page.wait_for_function("() => { const a = document.querySelector('audio'); return a && !a.paused && a.currentTime > 0; }", timeout=15000)

        # Video + captions and reference articles open offline cleanly.
        page.goto(self.base + "focus.html?case=dubl&role=witness#calm-end")
        expect(page.locator(".chat-media video")).to_be_visible()
        for article, heading in [
            ("cooper.html", "Цветовые коды Купера"),
            ("for-adults.html", "Родителям и учителям"),
            ("stroke.html", "Как распознать инсульт"),
            ("seizures.html", "Как помочь при судорогах"),
            ("comic-infection.html", "Не страшнее лифта"),
        ]:
            page.goto(self.base + article)
            expect(page.locator("h1")).to_contain_text(heading)

    def test_android_install_prompt_and_ios_safari_dialog(self):
        # 1. Android / Chromium beforeinstallprompt path.
        ctx = self.browser.new_context(reduced_motion="reduce", viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        page.on("pageerror", lambda err: self.errors.append(str(err)))
        page.goto(self.base + "index.html")
        expect(page.locator(".pwa-install-btn")).to_have_count(0)
        page.evaluate("""() => {
          window.__promptCalled = false;
          const ev = new Event('beforeinstallprompt', { cancelable: true });
          ev.prompt = () => { window.__promptCalled = true; return Promise.resolve(); };
          ev.userChoice = Promise.resolve({ outcome: 'accepted' });
          window.dispatchEvent(ev);
        }""")
        btn = page.locator(".pwa-install-btn")
        expect(btn).to_be_visible()
        expect(btn).to_have_text("Установить как приложение")
        btn.click()
        self.assertTrue(page.evaluate("() => window.__promptCalled"))
        expect(btn).to_be_hidden()

        # 2. iOS Safari fallback opens the 3-step 'Add to Home Screen' dialog.
        ios_ua = (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) "
            "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1"
        )
        ios_ctx = self.browser.new_context(
            reduced_motion="reduce", viewport={"width": 390, "height": 844}, user_agent=ios_ua
        )
        self.addCleanup(ios_ctx.close)
        ios_page = ios_ctx.new_page()
        ios_page.on("pageerror", lambda err: self.errors.append(str(err)))
        ios_page.goto(self.base + "index.html")
        ios_btn = ios_page.locator(".pwa-install-btn")
        expect(ios_btn).to_be_visible()
        ios_btn.click()
        dialog = ios_page.locator(".pwa-install-dialog")
        expect(dialog).to_be_visible()
        expect(dialog).to_contain_text("На экран")
        dialog.get_by_role("button", name="Понятно").click()
        expect(dialog).to_be_hidden()


if __name__ == "__main__":
    unittest.main(verbosity=2)
