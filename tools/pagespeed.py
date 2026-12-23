"""PageSpeed Insights по всем страницам из sitemap.xml, телефон и компьютер.

Запуск из корня проекта: python -X utf8 tools/pagespeed.py
Ключ API берётся из переменной окружения PAGESPEED_API_KEY.
"""
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
API = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed?"
CATEGORIES = ["performance", "accessibility", "best-practices", "seo"]
METRICS = ["first-contentful-paint", "largest-contentful-paint",
           "total-blocking-time", "cumulative-layout-shift", "total-byte-weight"]


def check(job):
    url, strategy = job
    query = urlencode({"url": url, "strategy": strategy, "locale": "ru",
                       "category": CATEGORIES}, doseq=True)
    # Ключ в заголовке, чтобы он не попадал в адреса и сообщения об ошибках.
    request = Request(API + query, headers={"X-Goog-Api-Key": os.environ["PAGESPEED_API_KEY"]})
    try:
        with urlopen(request, timeout=100) as response:
            return job, json.load(response)["lighthouseResult"], None
    except HTTPError as error:
        return job, None, f"{error.code} {error.read().decode('utf-8', 'replace')[:300]}"
    except (OSError, KeyError, ValueError) as error:
        return job, None, repr(error)


def main():
    if not os.environ.get("PAGESPEED_API_KEY"):
        sys.exit("Не задана переменная окружения PAGESPEED_API_KEY")
    urls = [loc.text.strip() for loc in ElementTree.parse(ROOT / "sitemap.xml").iterfind(".//{*}loc")]
    jobs = [(url, strategy) for strategy in ("mobile", "desktop") for url in urls]
    failed = False
    print("Скорость / доступность / рекомендации / SEO | FCP | LCP | TBT | CLS | вес")
    with ThreadPoolExecutor(8) as pool:
        for (url, strategy), result, error in pool.map(check, jobs):
            name = f"{strategy:7} {urlsplit(url).path}"
            if error:
                failed = True
                print(name, "ОШИБКА", error)
                continue
            scores = [result["categories"][c]["score"] for c in CATEGORIES]
            print(name, "/".join("?" if s is None else str(round(s * 100)) for s in scores), "|",
                  " | ".join(result["audits"][m].get("displayValue", "?") for m in METRICS))
            for category in CATEGORIES:
                for ref in result["categories"][category]["auditRefs"]:
                    audit = result["audits"][ref["id"]]
                    # Метрики уже в строке выше, здесь только проваленные проверки с весом.
                    if ref["weight"] and ref.get("group") != "metrics" and (audit["score"] or 0) < 0.9 \
                            and audit["scoreDisplayMode"] not in ("notApplicable", "manual", "informative"):
                        print("        -", audit["title"])
    sys.exit(failed)


if __name__ == "__main__":
    main()
