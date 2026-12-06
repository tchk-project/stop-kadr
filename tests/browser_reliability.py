"""Run with python tests/browser_reliability.py after installing Playwright Chromium."""
import base64
import json
import os
import re
import threading
import unittest
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urljoin, urlsplit

from playwright.sync_api import expect, sync_playwright


DOCS = Path(__file__).resolve().parents[1] / "docs"


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class BrowserReliabilityTest(unittest.TestCase):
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
        context = self.browser.new_context(reduced_motion="reduce", viewport={"width": 390, "height": 844})
        self.addCleanup(context.close)
        self.page = context.new_page()
        self.errors = []
        self.page.on("pageerror", lambda err: self.errors.append(str(err)))

    def tearDown(self):
        self.assertEqual(self.errors, [])

    def retry(self, failed_asset, *, url=None):
        """Interrupt one resource, then restore it and retry using the visible control."""
        page = self.page
        page.route(failed_asset, lambda route: route.abort())
        if url:
            page.goto(url)
        else:
            page.reload()
        button = page.get_by_role("button", name="Повторить загрузку")
        expect(button).to_be_visible()
        failed_url = page.url
        page.unroute(failed_asset)
        with page.expect_navigation(wait_until="load"):
            button.click()
        expect(page).to_have_url(failed_url)

    def test_reader_follows_the_choice_and_shows_only_prior_signals(self):
        page = self.page
        page.goto(self.base + "read-story.html?case=money#witness-pressure")
        choice = page.locator('#witness-pressure a[href="#witness-pay"]')
        choice.click()
        expect(page).to_have_url(re.compile(r"#witness-pay$"))
        result = page.locator("#witness-pay")
        expect(result).to_contain_text("Я не просил платить")
        cue = result.locator(".review a").last
        cue.click()
        expect(page.locator(":target")).to_contain_text("Побудешь со мной")
        page.locator("select").select_option("rumour")
        page.get_by_role("button", name="Открыть").click()
        expect(page.locator("#self")).to_be_visible()
        expect(page.get_by_role("heading", level=1)).to_have_text("Скрин в личке")

    def test_reader_labels_the_pressure_take_in_both_dance_roles(self):
        page = self.page
        page.goto(self.base + "read-story.html?case=dance")
        for role in ("self", "witness"):
            link = page.locator(f'#{role}-start a[href="#{role}-pressure"]')
            expect(link).to_have_text("Напряжённый дубль")
            link.click()
            expect(page.locator(":target h3")).to_contain_text("Напряжённый дубль")

    def test_home_retry(self):
        self.retry("**/catalog-home.js*", url=self.base + "index.html")
        expect(self.page.get_by_role("button", name="Начать игру")).to_be_visible()
        self.page.get_by_role("button", name="Начать игру").click()
        expect(self.page.locator(".action.coded").first).to_be_visible()

    def test_editor_character_help_and_handoff(self):
        page = self.page
        page.goto(self.base + "editor.html")
        help_button = page.get_by_role("button", name="Справка. Работа с историями")
        help_button.focus()
        page.keyboard.press("Enter")
        expect(page.locator("#help-home")).to_be_visible()
        page.keyboard.press("Space")
        expect(page.locator("#help-home")).to_be_hidden()
        page.locator("summary", has_text="Кто есть кто").click()
        expect(page.locator("main .cast-list li")).to_have_count(9)
        expect(page.locator("main .cast-list")).to_contain_text("Даня")
        page.get_by_role("button", name=re.compile("Кот под голосовым")).click()
        page.get_by_role("button", name="Читать дальше →").click()
        page.get_by_role("button", name="Кто есть кто").click()
        expect(page.get_by_role("dialog").locator(".cast-list li")).to_have_count(9)
        page.get_by_role("button", name="Вернуться к истории").click()
        page.locator(".group.private").get_by_role("button", name="Изменить реплику").first.click()
        line = page.get_by_role("dialog").get_by_label("Реплика", exact=True)
        changed = line.input_value() + " Проверка передачи."
        line.fill(changed)
        page.get_by_role("button", name="Сохранить", exact=True).click()
        page.reload()
        expect(page.locator(".group.private")).to_contain_text(changed)
        with page.expect_download() as transfer:
            page.get_by_role("button", name="Скачать для передачи").click()
        expect(page.get_by_role("status")).to_contain_text("Отправь скачанный файл")
        other = self.browser.new_context()
        self.addCleanup(other.close)
        recipient = other.new_page()
        recipient.goto(self.base + "editor.html")
        recipient.locator("#import-file").set_input_files(str(transfer.value.path()))
        expect(recipient.locator(".group.private")).to_contain_text(changed)

    def test_editor_can_download_when_browser_storage_is_blocked(self):
        page = self.page
        page.add_init_script("Object.defineProperty(window, 'localStorage', {get(){throw Error('blocked')}})")
        page.goto(self.base + "editor.html")
        page.get_by_role("button", name=re.compile("Кот под голосовым")).click()
        expect(page.get_by_text("Черновик в памяти", exact=False)).to_be_visible()
        with page.expect_download() as download:
            page.get_by_role("button", name="Скачать для передачи", exact=True).click()
        self.assertTrue(download.value.suggested_filename.endswith(".stop-kadr.json"))

    def test_editor_draft_survives_reload_and_only_appears_in_preview(self):
        page = self.page
        page.goto(self.base + "editor.html")
        page.get_by_role("button", name=re.compile("Кот под голосовым")).click()
        page.get_by_role("button", name="Читать дальше →").click()
        page.locator(".group.private").get_by_role("button", name="Изменить реплику").first.click()
        box = page.get_by_role("dialog").get_by_label("Реплика", exact=True)
        text = box.input_value() + " Пробная редакторская правка."
        box.fill(text)
        page.get_by_role("button", name="Сохранить", exact=True).click()
        page.reload()
        expect(page.locator(".group.private")).to_contain_text(text)
        cards = page.locator(".choice[data-code]")
        expect(cards.first).to_be_visible()
        editor_levels = [(card.get_attribute("data-code"), card.locator(".choice-level").inner_text())
                         for card in cards.all()]
        page.get_by_role("button", name="Проверить в игре").click()
        frame = page.frame_locator("#preview iframe")
        expect(frame.locator("#messages")).to_contain_text(text)
        options = frame.locator(".coded")
        expect(options).to_have_count(len(editor_levels))
        for option, (code, caption) in zip(options.all(), editor_levels):
            self.assertEqual(option.get_attribute("data-code"), code)
            expect(option.locator(".code-tag")).to_contain_text(caption)
        page.get_by_role("button", name="Вернуться к тексту", exact=True).click()
        page.goto(self.base + "focus.html?case=sticker&role=self#pressure")
        expect(page.locator(".coded").first).to_be_visible()
        expect(page.locator("#messages")).not_to_contain_text(text)

    def test_self_catalog_retry(self):
        self.retry("**/game/catalog.js*", url=self.base + "self.html?view=cases")
        card = self.page.locator('.case-card[href*="case=voice&role=self"]')
        card.click()
        expect(self.page.locator(".action.coded").first).to_be_visible()
        self.assertIn("role=self", self.page.url)

    def test_link_to_a_story_keeps_its_explicit_role(self):
        for role, person, entry in (("self", "Саша", ""), ("witness", "Миша", "self.html")):
            self.page.goto(self.base + entry + "?case=money&role=" + role + "#pressure")
            expect(self.page.locator(".coded").first).to_be_visible()
            expect(self.page).to_have_url(re.compile(r"focus\.html\?case=money&role="+role+r"[^#]*#pressure$"))
            expect(self.page.locator("main")).to_contain_text("Ты — " + person)

    def test_recordings_have_distinct_names_in_player_and_reader(self):
        for story, label in (("sticker", "Голосовое"), ("voice", "Реплика в голосовом канале")):
            self.page.goto(self.base + "focus.html?case=" + story + "&role=witness#pressure")
            rows = self.page.locator(".voice .play-audio")
            expect(rows.first).to_be_visible()
            names = [button.get_attribute("aria-label") for button in rows.all()]
            self.assertGreater(len(names), 1)
            self.assertEqual(len(set(names)), len(names))
            self.assertTrue(all(label in name for name in names))
            rows.first.press("Enter")
            expect(self.page.locator("audio").first).to_have_attribute("aria-label", names[0].removeprefix("Прослушать · "))
            self.page.goto(self.base + "read-story.html?case=" + story + "#witness-start")
            expect(self.page.locator("#witness-start em").first).to_have_text(label + " · ")

    def test_saved_ending_retry(self):
        url = self.base + "focus.html?case=money&role=witness#meet"
        self.retry("**/game/stories/money.js*", url=url)
        expect(self.page.locator("#outcome-title")).to_be_visible()
        self.assertEqual(self.page.url, url)

    def test_review_retry_restores_step_answer_and_history(self):
        # Exercise the uncached reload-retry path without Service Worker interception.
        ctx = self.browser.new_context(
            reduced_motion="reduce", viewport={"width": 390, "height": 844}, service_workers="block"
        )
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        page.on("pageerror", lambda err: self.errors.append(str(err)))
        self.page = page
        page.goto(self.base + "focus.html?case=money&role=witness#pressure")
        page.get_by_role("button", name=re.compile("Закрою чат")).click()
        page.get_by_role("button", name=re.compile("Уберу телефон и пойду к выходу")).click()
        page.get_by_role("button", name=re.compile("Сброшу сообщение и пойду домой")).click()
        expect(page.locator("#outcome-title")).to_be_visible()
        outcome = page.locator("#outcome-title").inner_text()
        ending_url = page.url
        page.locator("button.inspect").click()
        page.get_by_role("button", name="Дальше", exact=True).click()
        review = page.locator(".decision-review")
        expect(review.locator(".chosen-answer")).to_contain_text("Уберу телефон и пойду к выходу")
        second_step = review.inner_text()
        self.retry("**/game/stories/money.js*")
        expect(review).to_have_text(second_step, use_inner_text=True)
        self.assertEqual(page.url, ending_url)
        page.go_back()
        expect(page.locator("#outcome-title")).to_have_text(outcome)
        page.go_forward()
        expect(review).to_have_text(second_step, use_inner_text=True)
        page.get_by_role("button", name=re.compile("другой ответ|Вернуться к выбору")).click()
        page.get_by_role("button", name=re.compile("Всё-таки отвечу")).click()
        self.assertTrue(page.url.endswith("#back-in"), page.url)

    def test_voice_requests_only_the_recording_played_and_stops_on_rewind(self):
        page = self.page
        recordings = []
        page.on("request", lambda request: recordings.append(request.url)
                if urlsplit(request.url).path.endswith(".mp3") else None)
        page.goto(self.base + "focus.html?case=voice&role=self#pressure")
        choose = page.get_by_role("button", name=re.compile("Перейду в текст"))
        expect(choose).to_be_visible()
        page.wait_for_load_state("networkidle")
        self.assertEqual(recordings, [])
        choose.click()
        page.get_by_role("button", name=re.compile("Заглушу Даню")).click()
        page.get_by_role("button", name=re.compile("Позовём Сашу")).click()
        review = page.locator("button.inspect")
        expect(review).to_be_visible()
        buttons = page.locator(".play-audio")
        self.assertGreater(buttons.count(), 1)
        play = buttons.first
        row = page.locator(".live-voice").first
        expect(row.locator(".chat-media p").first).to_be_visible()
        chosen_url = urljoin(page.url, play.get_attribute("data-src"))
        self.assertEqual(recordings, [])
        play.focus()
        page.keyboard.press("Enter")
        player = page.locator("audio").element_handle()
        page.wait_for_function("el => !el.paused && el.currentTime > 0", arg=player)
        self.assertEqual(set(recordings), {chosen_url})
        review.click()
        expect(page.locator(".decision-review")).to_be_visible()
        self.assertTrue(player.evaluate("el => el.paused && !el.ended"))
        self.assertEqual(set(recordings), {chosen_url})

    def test_editor_preview_plays_an_embedded_voice_chat_recording(self):
        def compiled(path):
            return json.loads(path.read_text(encoding="utf-8").split(" = ", 1)[1].rstrip(";\n"))

        data = compiled(DOCS / "game/stories/voice.js")
        meta = next(m for m in compiled(DOCS / "game/catalog.js") if m["id"] == "voice")
        first = data["routes"]["witness"]["scenes"]["start"]["messages"][0]
        media = data["messages"][first]["media"]
        encoded = base64.b64encode((DOCS / media["src"]).read_bytes()).decode("ascii")
        media["src"] = "./game/media/voice/test.mp3"
        draft = {"format": "stop-kadr-draft/1", "base": None, "work": {"meta": meta, "data": data},
                 "view": {"role": "witness", "step": "pressure"},
                 "files": {media["src"]: "data:audio/mpeg;base64," + encoded}}
        self.page.goto(self.base + "editor.html")
        self.page.locator("#import-file").set_input_files({
            "name": "test.stop-kadr.json", "mimeType": "application/json",
            "buffer": json.dumps(draft).encode(),
        })
        self.page.get_by_role("button", name="Проверить в игре").click()
        preview = self.page.frame_locator("#preview iframe")
        play = preview.locator(".play-audio").first
        expect(play).to_have_attribute("data-src", draft["files"][media["src"]])
        play.click()
        expect(preview.locator("audio")).to_have_js_property("paused", False)
        expect(preview.locator("audio")).not_to_have_js_property("currentTime", 0)

    def test_voice_download_can_retry(self):
        # Exercise audio download failure/retry when offline cache is not active.
        ctx = self.browser.new_context(
            reduced_motion="reduce", viewport={"width": 390, "height": 844}, service_workers="block"
        )
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        page.on("pageerror", lambda err: self.errors.append(str(err)))
        page.goto(self.base + "focus.html?case=voice&role=self#pressure")
        row = page.locator(".live-voice").first
        play = row.get_by_role("button", name=re.compile("Прослушать"))
        expect(play).to_be_visible()
        src = urljoin(page.url, play.get_attribute("data-src"))
        page.route(src, lambda route: route.abort())
        play.click()
        retry = row.get_by_role("button", name=re.compile("Повторить"))
        expect(retry).to_be_focused()
        page.unroute(src)
        retry.press("Enter")
        page.wait_for_function("() => document.querySelector('audio')?.currentTime > 0")

    def test_transcript_and_playback_from_file(self):
        page = self.page
        page.goto((DOCS / "focus.html").as_uri() + "?case=sticker&role=witness#pressure")
        row = page.locator(".voice").first
        row.locator("summary").click()
        expect(row.locator(".transcript p")).to_be_visible()
        self.assertEqual(page.locator("audio[src]").count(), 0)
        row.locator(".play-audio").click()
        page.wait_for_function("() => document.querySelector('audio')?.currentTime > 0")


    def test_large_text_reflows_at_320_pixels(self):
        page = self.page
        page.set_viewport_size({"width": 320, "height": 568})
        cdp = page.context.new_cdp_session(page)
        cdp.send("Page.setFontSizes", {"fontSizes": {"standard": 32, "fixed": 32}})
        for path, selector in [
            ("index.html", ".start-game"),
            ("index.html?view=cases", ".case-card"),
            ("cooper.html", "#black"),
            ("for-adults.html", "h1"),
            ("comic-infection.html", "h1"),
            ("focus.html?case=sticker&role=witness#pressure", ".action.coded"),
        ]:
            with self.subTest(path=path):
                page.goto(self.base + path)
                target = page.locator(selector).first
                expect(target).to_be_visible()
                self.assertGreaterEqual(page.locator("html").evaluate("e => parseFloat(getComputedStyle(e).fontSize)"), 32)
                self.assertEqual(page.locator("html").evaluate("e => e.scrollWidth"), 320)
                target.scroll_into_view_if_needed()
                rect = target.bounding_box()
                self.assertGreaterEqual(rect["x"], 0)
                self.assertLessEqual(rect["x"] + rect["width"], 320)
        self.assertEqual(page.locator(".mode-bar").evaluate("e => getComputedStyle(e).position"), "static")
        page.locator(".action.coded").first.focus()
        page.keyboard.press("Enter")
        expect(page).not_to_have_url(re.compile("#pressure$"))

    def test_player_name_contrast_in_all_five_attention_colours(self):
        page = self.page
        page.goto(self.base + "focus.html?case=money&role=witness#call")
        player = page.locator(".msg.you > strong").first
        expect(player).to_be_visible()

        def luminance(rgb):
            srgb = [int(value) / 255 for value in re.findall(r"\d+", rgb)[:3]]
            linear = [v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in srgb]
            return sum(value * weight for value, weight in zip(linear, (0.2126, 0.7152, 0.0722)))

        for colour in ["white", "yellow", "orange", "red", "black"]:
            with self.subTest(colour=colour):
                page.locator("html").evaluate("(e, colour) => e.dataset.code = colour", colour)
                rgb = player.evaluate("e => [getComputedStyle(e).color, getComputedStyle(e.parentElement).backgroundColor]")
                dark, light = sorted(map(luminance, rgb))
                self.assertGreaterEqual((light + 0.05) / (dark + 0.05), 4.5)

    def test_rehearsal_has_a_description_and_timed_music_captions(self):
        page = self.page
        for url in [self.base + "focus.html", (DOCS / "focus.html").as_uri()]:
            with self.subTest(url=url):
                page.goto(url + "?case=dubl&role=witness#calm-end")
                clip = page.locator(".chat-media figure")
                expect(clip.locator("figcaption")).to_contain_text("электрогитаре и клавишах")
                video = clip.locator("video")
                track = video.locator('track[kind="captions"][srclang="ru"]')
                self.assertEqual(track.count(), 1)
                page.wait_for_function("document.querySelector('video')?.textTracks[0]?.cues?.length > 0")
                cue = video.evaluate("v => { const c = v.textTracks[0].cues[0]; return [c.text, c.startTime, c.endTime]; }")
                self.assertIn("музыка", cue[0])
                self.assertEqual(cue[1], 0)
                self.assertAlmostEqual(cue[2], 7.28, places=2)

    def test_slide_links_preserve_authors_and_chart_values(self):
        page = self.page
        page.goto(self.base + "focus.html?case=project&role=self#calm")
        slides = page.get_by_role("link", name="Прочитать слайды текстом")
        expect(slides).to_have_count(2)
        for link, authors in zip(slides.all(), ("Миша, Аня.", "Миша, Аня, Тимур.")):
            with self.subTest(authors=authors):
                with page.expect_popup() as popup:
                    link.click()
                sheet = popup.value
                expect(sheet.get_by_role("heading", name="Наш школьный двор")).to_be_visible()
                expect(sheet.get_by_text("Авторы: " + authors, exact=True)).to_be_visible()
                for title, rows in [
                    ("Где проводят перемену", [("Во дворе", "12"), ("В коридоре", "8"), ("В классе", "4")]),
                    ("Чего во дворе не хватает", [("Скамеек", "11"), ("Навеса", "8"), ("Места для игр", "5")]),
                ]:
                    table = sheet.get_by_role("table", name=title)
                    for category, count in rows:
                        row = table.get_by_role("rowheader", name=category).locator("..")
                        expect(row.get_by_role("cell")).to_have_text(count)
                sheet.close()

    def test_homepage_teasers_adults_page_and_starter_launch(self):
        page = self.page
        page.goto(self.base + "index.html")
        expect(page.locator(".wordmark img.brand-logo")).to_be_visible()
        self.assertTrue(page.locator(".wordmark img.brand-logo").evaluate("e => e.complete && e.naturalWidth > 0"))
        expect(page.locator(".teaser-card")).to_have_count(4)
        expect(page.locator('a[href="./cooper.html"]')).to_have_count(1)
        expect(page.locator('a[href="./for-adults.html"]')).to_be_visible()
        page.locator('a[href="./for-adults.html"]').click()
        expect(page.locator("h1")).to_have_text("Родителям и учителям")
        expect(page.locator(".reading-brand img")).to_be_visible()
        page.goto(self.base + "index.html")
        page.get_by_role("button", name="Начать игру").click()
        expect(page).to_have_url(re.compile(r"focus\.html\?case=money&role=witness.*#pressure$"))
        expect(page.locator(".scene-home img.brand-logo")).to_have_count(1)
        expect(page.locator('.tour-card[data-step="2"]')).to_be_visible()

    def test_event_driven_spotlight_tour_and_done_markers(self):
        ctx = self.browser.new_context(reduced_motion="no-preference", viewport={"width": 390, "height": 844})
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        page.on("pageerror", lambda err: self.errors.append(str(err)))
        page.goto(self.base + "focus.html?case=money&role=witness#pressure")
        # Step 1 explains mood/attention bar with no skip mention, paused until tapped anywhere on the bubble.
        step1 = page.locator('.tour-card[data-step="1"]')
        expect(step1).to_be_visible()
        expect(page.locator(".tour-backdrop")).to_be_visible()
        expect(step1.locator(".tour-badge")).to_have_text("Шаг 1 из 3")
        self.assertNotRegex(step1.inner_text(), r"Пропустить|Показать сразу")
        self.assertEqual(page.locator(".mode-bar .tape-skip").count(), 0)
        expect(page.locator(".tape-skip")).to_be_hidden()
        # Tap anywhere inside Step 1 bubble (its body text) to dismiss Step 1 and start playback.
        step1.locator(".tour-text").click()
        expect(step1).to_have_count(0)
        expect(page.locator(".tour-backdrop")).to_have_count(0)
        expect(page.locator(".tape-skip")).to_have_text("Пропустить анимацию")
        page.locator(".tape-skip").click()
        # Step 2 appears at Stop-Frame and smoothly scrolls into mobile viewport along with choices.
        step2 = page.locator('.tour-card[data-step="2"]')
        expect(step2).to_be_visible()
        expect(page.locator(".tour-backdrop")).to_be_visible()
        expect(step2.locator(".tour-badge")).to_have_text("Шаг 2 из 3")
        expect(page.locator(".choices.tour-target")).to_be_visible()
        page.wait_for_function("""() => {
          const bar = document.querySelector('.mode-bar');
          const topBound = getComputedStyle(bar).position === 'sticky' ? bar.getBoundingClientRect().bottom : 0;
          const card = document.querySelector('.tour-card[data-step="2"]').getBoundingClientRect();
          const firstChoice = document.querySelector('.choices .coded').getBoundingClientRect();
          return card.top >= topBound - 2 && firstChoice.bottom <= window.innerHeight + 2;
        }""")
        # Clicking a choice completes Step 2; play all 3 decisions of the pay arc to reach an ending.
        page.get_by_role("button", name=re.compile("Предложу заплатить")).click()
        page.locator(".tape-skip").click()
        expect(page.locator(".tour-card")).to_have_count(0)
        page.get_by_role("button", name=re.compile("ничего переводить не буду")).click()
        page.locator(".tape-skip").click()
        expect(page.locator(".tour-card")).to_have_count(0)
        page.get_by_role("button", name=re.compile("Позову тренера к раздевалке")).click()
        page.locator(".tape-skip").click()
        # Step 3 appears under the review button in the ending and scrolls into mobile viewport.
        step3 = page.locator('.tour-card[data-step="3"]')
        expect(step3).to_be_visible()
        expect(page.locator(".tour-backdrop")).to_be_visible()
        expect(step3.locator(".tour-badge")).to_have_text("Шаг 3 из 3")
        page.wait_for_function("""() => {
          const card = document.querySelector('.tour-card[data-step="3"]').getBoundingClientRect();
          const btn = document.querySelector('.review-primary').getBoundingClientRect();
          return btn.top >= 0 && card.bottom <= window.innerHeight + 2;
        }""")
        expect(page.locator(".share-story")).to_be_visible()
        page.locator(".review-primary").click()
        # Clicking review finishes the tour permanently; other-role and next-story controls are available in review.
        expect(page.locator(".tour-card")).to_have_count(0)
        expect(page.locator(".tour-backdrop")).to_have_count(0)
        expect(page.get_by_role("button", name=re.compile("А как это выглядело глазами Саши"))).to_be_visible()
        expect(page.get_by_role("button", name="Следующая история")).to_be_visible()
        page.goto(self.base + "focus.html?case=money&role=witness#pressure")
        page.locator(".tape-skip").click()
        expect(page.locator(".tour-card")).to_have_count(0)
        # Catalog displays done marker for money/witness.
        page.goto(self.base + "index.html?view=cases")
        card = page.locator('.case-card[href*="case=money&role=witness"]')
        expect(card.locator(".case-done")).to_contain_text("Пройдено")

    def test_choices_arrow_stays_until_last_answer_visible_and_scrolls_smoothly(self):
        ctx = self.browser.new_context(reduced_motion="no-preference", viewport={"width": 360, "height": 580})
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        page.on("pageerror", lambda err: self.errors.append(str(err)))
        page.add_init_script('localStorage.setItem("stop-kadr.cooper.seen.v1", JSON.stringify(["tour-1","tour-2","tour-done"]));')
        page.goto(self.base + "focus.html?case=money&role=witness#pressure")
        page.locator(".tape-skip").click()
        expect(page.locator(".scene:not([aria-busy])")).to_be_visible()
        # Screen does not abruptly jump past the chat; floating arrow appears because last answer is off-screen.
        jump = page.locator(".prompt-jump")
        expect(jump).to_be_visible()
        expect(jump).to_have_text("К ответам")
        # Scroll so the first choice is visible but the last choice is still partially below viewport.
        page.evaluate("""() => {
          const last = [...document.querySelectorAll('.choices .coded')].at(-1);
          const target = window.scrollY + last.getBoundingClientRect().bottom - window.innerHeight - 35;
          window.scrollTo(0, Math.max(0, target));
        }""")
        page.wait_for_timeout(120)
        expect(jump).to_be_visible()
        # Clicking the arrow scrolls smoothly until the last choice is completely visible, then hides the arrow.
        jump.click()
        page.wait_for_function("""() => {
          const last = [...document.querySelectorAll('.choices .coded')].at(-1).getBoundingClientRect();
          const btn = document.querySelector('.prompt-jump');
          return last.bottom <= window.innerHeight && btn.hidden;
        }""")

    def test_review_spotlight_fades_on_scroll_and_fast_rewind_skips_typing(self):
        ctx = self.browser.new_context(reduced_motion="no-preference", viewport={"width": 390, "height": 660})
        self.addCleanup(ctx.close)
        page = ctx.new_page()
        page.on("pageerror", lambda err: self.errors.append(str(err)))
        page.add_init_script('localStorage.setItem("stop-kadr.cooper.seen.v1", JSON.stringify(["tour-1","tour-2","tour-done"]));')
        page.goto(self.base + "focus.html?case=money&role=witness#silence")
        expect(page.locator("button.inspect")).to_be_visible()
        # Track if any typing indicator becomes visible during rewind.
        page.evaluate("""() => {
          window.__rewindTypingSeen = false;
          new MutationObserver(() => {
            const typing = document.querySelector('.typing:not([hidden])');
            if (typing && document.querySelector('.tape-direction')?.textContent.includes('Назад')) {
              window.__rewindTypingSeen = true;
            }
          }).observe(document.querySelector('#messages'), {subtree: true, childList: true, attributes: true, attributeFilter: ['hidden']});
        }""")
        page.locator("button.inspect").click()
        # Let rewind finish naturally (must complete briskly without typing stalls).
        page.wait_for_selector(".scene:not([aria-busy])", timeout=10000)
        self.assertFalse(page.evaluate("() => window.__rewindTypingSeen"))
        # Spotlight highlights the key clue with dark backdrop and shows "К разбору" arrow without jumping down.
        backdrop = page.locator(".review-backdrop")
        expect(backdrop).to_be_visible()
        expect(page.locator(".item.noticed.review-spotlight").first).to_be_visible()
        jump = page.locator(".prompt-jump")
        expect(jump).to_be_visible()
        expect(jump).to_have_text("К разбору")
        initial_opacity = float(backdrop.evaluate("e => getComputedStyle(e).opacity"))
        self.assertGreater(initial_opacity, 0.8)
        # Scrolling halfway toward the review fades the backdrop smoothly.
        page.evaluate("""() => {
          const rev = document.querySelector('.decision-review').getBoundingClientRect();
          const dist = rev.bottom - window.innerHeight;
          window.scrollTo(0, window.scrollY + Math.max(20, dist * 0.5));
        }""")
        page.wait_for_timeout(150)
        mid_opacity = float(backdrop.evaluate("e => getComputedStyle(e).opacity"))
        self.assertLess(mid_opacity, initial_opacity)
        self.assertGreater(mid_opacity, 0.05)
        # Clicking "К разбору" smoothly reveals the review and clears both dimming and the arrow.
        jump.click()
        page.wait_for_function("""() => {
          const rev = document.querySelector('.decision-review').getBoundingClientRect();
          return rev.bottom <= window.innerHeight && !document.querySelector('.review-backdrop')
            && document.querySelector('.prompt-jump').hidden;
        }""")
        expect(page.locator(".item.review-spotlight")).to_have_count(0)
        expect(page.get_by_role("button", name=re.compile("А как это выглядело глазами Саши"))).to_be_visible()
        expect(page.get_by_role("button", name="Следующая история")).to_be_visible()

    def test_comic_infection_renders_panels_and_links_cleanly(self):
        page = self.page
        page.goto(self.base + "index.html?view=cases")
        expect(page.locator(".case-card")).to_have_count(17)
        card = page.locator('a.comic-card[href="./comic-infection.html"]')
        expect(card).to_be_visible()
        expect(card).to_contain_text("Валентины Рэ")
        card.click()
        expect(page).to_have_url(re.compile(r"comic-infection\.html$"))
        expect(page.locator("h1")).to_have_text("Не страшнее лифта")
        imgs = page.locator(".art-box img")
        expect(imgs).to_have_count(8)
        for i in range(8):
            img = imgs.nth(i)
            img.scroll_into_view_if_needed()
            expect(img).to_be_visible()
            page.wait_for_function("(idx) => { const el = document.querySelectorAll('.art-box img')[idx]; return el && el.complete && el.naturalWidth > 0; }", arg=i)
        page.goto(self.base + "abdominal-pain.html")
        expect(page.locator('a[href="./comic-infection.html"]')).to_be_visible()


if __name__ == "__main__":
    unittest.main(verbosity=2)
