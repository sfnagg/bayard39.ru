"""Проверка локальной мобильной версии с Playwright и Edge.

Запуск из корня проекта: python -X utf8 tools/check_mobile.py
"""
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]


def check_menu(page):
    # На страницах с письмами обработчик раньше открывал не то окно.
    letters = page.locator(".letters a")
    if letters.count():
        letters.first.tap()
        expect(page.locator("dialog.letter-lightbox")).to_be_visible()
        page.locator(".letter-lightbox-close").tap()
        expect(page.locator("dialog.letter-lightbox")).to_be_hidden()

    button = page.locator(".cd-bouncy-nav-trigger")
    menu = page.locator(".cd-bouncy-nav-modal")
    button.tap()
    expect(menu).to_be_visible()
    expect(menu.locator("a").first).to_be_focused()
    page.keyboard.press("Shift+Tab")
    expect(menu.locator(".cd-close")).to_be_focused()
    page.keyboard.press("Tab")
    expect(menu.locator("a").first).to_be_focused()
    page.keyboard.press("Escape")
    expect(menu).to_be_hidden()
    expect(button).to_be_focused()
    if letters.count():
        button.tap()
        menu.locator('a[href$="price.html"]').tap()
        page.wait_for_url("**/price.html")


def check_layout(page):
    for width, height in [(320, 568), (844, 390), (390, 844)]:
        page.set_viewport_size({"width": width, "height": height})
        page.evaluate("document.fonts.ready")
        assert page.evaluate("""() => {
            const box = s => document.querySelector(s).getBoundingClientRect();
            const header = box('.site-header');
            const title = box('h1');
            return document.documentElement.scrollWidth <= innerWidth
                && title.top >= header.bottom && title.bottom <= innerHeight
                && box('.site-brand').right < box('.tg-btn').left
                && box('.wa-btn').bottom <= header.bottom
                && [...document.querySelectorAll('summary, .activities-grid')]
                    .every(e => e.scrollWidth <= e.clientWidth + 1);
        }"""), (page.url, width, height)

    if page.locator(".sh").count():
        expect(page.locator(".sh-dots")).to_be_hidden()
        expect(page.locator(".sh-cap + .sh-cap a")).to_have_count(5)
        for link in page.locator(".sh-cap + .sh-cap a").all():
            link.tap(trial=True)

    if "/ohrana-" in page.url:
        page.locator('.service-actions [href="#cost"]').tap()
        expect(page.locator("#cost")).to_be_in_viewport()
        expect(page.locator("#cost")).to_be_focused()


def check_map(page):
    if not page.url.endswith("/contacts.html"):
        return
    expect(page.locator(".map-frame iframe")).to_have_count(0)
    height = page.locator(".map-frame").bounding_box()["height"]
    page.get_by_role("link", name="Показать карту").tap()
    frame = page.locator(".map-frame iframe")
    expect(frame).to_have_attribute("src", "https://yandex.ru/map-widget/v1/?ll=20.501492%2C54.728600&z=17&pt=20.501492,54.728600,pm2rdm")
    assert abs(page.locator(".map-frame").bounding_box()["height"] - height) < 1


def main():
    with sync_playwright() as pw:
        browser = pw.chromium.launch(channel="msedge")
        page = browser.new_page(has_touch=True)
        page.set_default_timeout(10000)
        # Только локальные файлы. Не отправляем события и не загружаем карту.
        page.route("https://**/*", lambda route: route.abort())
        for loc in ElementTree.parse(ROOT / "sitemap.xml").iterfind(".//{*}loc"):
            path = urlsplit(loc.text).path.lstrip("/") or "index.html"
            page.goto((ROOT / path).as_uri(), wait_until="domcontentloaded")
            page.evaluate('document.fonts.ready')
            check_layout(page)
            check_menu(page)
            check_map(page)
            print("OK", path)
        browser.close()


if __name__ == "__main__":
    main()
