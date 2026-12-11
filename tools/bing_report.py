"""Проверка дат обхода Bing. Прямая отправка доступна только по запросу."""
import datetime
import http.client
import json
import os
from pathlib import Path
import re
import sys
import time
import urllib.parse

from indexnow import MAP, SITE, filename, pages, published


class BingError(Exception):
    pass


def api(method, **params):
    key = os.environ.get("BING_WEBMASTER_API_KEY", "").strip()
    if not key:
        raise BingError("Отсутствует секрет BING_WEBMASTER_API_KEY")
    post = method == "SubmitUrlBatch"
    data = dict(siteUrl=SITE, **params)
    query = urllib.parse.urlencode(dict(apikey=key) if post else dict(data, apikey=key))
    for delay in (0, 15, 45):
        time.sleep(delay)
        conn = http.client.HTTPSConnection("ssl.bing.com", timeout=20)
        try:
            conn.request("POST" if post else "GET",
                         "/webmaster/api.svc/json/" + method + "?" + query,
                         json.dumps(data) if post else None,
                         {"Content-Type": "application/json"})
            response = conn.getresponse()
            obj = json.loads(response.read())
        except (OSError, http.client.HTTPException, ValueError):
            raise BingError(f"{method}: нет корректного ответа Bing") from None
        finally:
            conn.close()
        if response.status == 200 and "d" in obj:
            return obj["d"]
        code = obj.get("ErrorCode")
        if post or (code != 5 and response.status != 429):
            raise BingError(f"{method}: HTTP {response.status}, код {code}")
    raise BingError("Bing временно ограничил частоту запросов")


def date(raw):
    match = re.match(r"/Date\((\d+)", raw or "")
    if match and int(match[1]):
        return datetime.datetime.fromtimestamp(int(match[1]) / 1000, datetime.timezone.utc).date()
    return None


def report():
    urls = pages(Path(MAP).read_bytes())
    feed = next((f for f in api("GetFeeds") if f["Url"] == SITE + MAP), None)
    if not feed:
        raise BingError("Карта сайта отсутствует в Bing")
    print(f"Карта сайта — {feed['Status']}, URL в Bing — {feed['UrlCount']}, на сайте — {len(urls)}.")
    if os.getenv("GITHUB_STEP_SUMMARY"):
        print(f"В карте сайта Bing {feed['UrlCount']} URL.", file=sys.stderr)
    print("\n| Страница | Изменение | Обход Bing (UTC) | Сравнение дат |")
    print("|---|---|---|---|")
    stale = []
    errors = []
    for url, modified in urls.items():
        time.sleep(2)
        try:
            info = api("GetUrlInfo", url=url)
            crawled = date((info or {}).get("LastCrawledDate"))
        except BingError as exc:
            errors.append(f"{url} — {exc}")
            crawled = None
        if not crawled:
            status = "Нет данных"
        elif crawled < modified:
            stale.append(url)
            status = "Обход раньше изменения"
        else:
            status = "Та же дата или позже"
        print(f"| [{filename(url)}]({url}) | {modified} | {crawled or '—'} | {status} |")
    print(f"\nОбход раньше изменения у {len(stale)} из {len(urls)} страниц.")
    if os.getenv("GITHUB_STEP_SUMMARY"):
        print(f"Обход раньше изменения у {len(stale)} из {len(urls)} страниц.", file=sys.stderr)
    print("Дата обхода не подтверждает включение в индекс.")
    if errors:
        raise BingError("\n".join(errors))
    if os.getenv("SUBMIT_STALE") == "true" and stale:
        quota = api("GetUrlSubmissionQuota")
        if min(quota["DailyQuota"], quota["MonthlyQuota"]) < len(stale):
            raise BingError("Недостаточно квоты Bing")
        if not all(published(url, Path(filename(url))) for url in stale):
            raise BingError("Опубликованные страницы отличаются от проверяемой версии")
        api("SubmitUrlBatch", urlList=stale)
        print(f"\nBing принял адресов на переобход — {len(stale)}.")
    if feed["Status"] != "Success" or feed["UrlCount"] != len(urls):
        raise BingError("Проверьте обработку sitemap.xml в Bing")


if __name__ == "__main__":
    if os.getenv("GITHUB_STEP_SUMMARY"):
        sys.stdout = open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8", newline="\n")
    try:
        report()
    except BingError as error:
        print(f"\nОшибка — {error}")
        sys.exit(str(error))
