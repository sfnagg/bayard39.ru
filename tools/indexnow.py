"""Отправка опубликованных изменений из карты сайта в IndexNow."""
import datetime
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET

SITE = "https://www.bayard39.ru/"
MAP = "sitemap.xml"
KEY_FILE = Path("870ee6811a8452f6d9c9a0607f1c08f8.txt")


def pages(data):
    result = {}
    for item in ET.fromstring(data).findall("{*}url"):
        url = item.findtext("{*}loc", "")
        path = url.removeprefix(SITE)
        if not url.startswith(SITE) or not re.fullmatch(r"(?:[\w/-]+\.html)?", path):
            raise ValueError("Неожиданный адрес в карте сайта")
        if url in result:
            raise ValueError("Повтор адреса в карте сайта")
        result[url] = datetime.date.fromisoformat(item.findtext("{*}lastmod", ""))
    if SITE not in result:
        raise ValueError("В карте сайта отсутствует главная")
    return result


def filename(url):
    return url.removeprefix(SITE) or "index.html"


def changes(base):
    def git(*args):
        return subprocess.check_output(["git", *args])

    before = pages(git("show", base + ":" + MAP))
    after = pages(Path(MAP).read_bytes())
    if any(not Path(filename(url)).is_file() for url in after):
        sys.exit("В карте сайта есть адрес без HTML-файла")
    changed = set(git("diff", "--name-only", "--no-renames", base, "HEAD").decode().splitlines())
    return sorted(url for url in before.keys() | after.keys()
                  if url not in before or filename(url) in changed)


def published(url, path):
    try:
        with urllib.request.urlopen(url, timeout=10) as response:
            return (response.url == url and path.is_file() and
                    response.read().replace(b"\r\n", b"\n") ==
                    path.read_bytes().replace(b"\r\n", b"\n"))
    except urllib.error.HTTPError as error:
        return error.code in (404, 410) and not path.exists()
    except OSError:
        return False


def submit(urls):
    if not urls:
        print("Изменений страниц нет.")
        return
    if KEY_FILE.read_text(encoding="utf-8").strip() != KEY_FILE.stem:
        sys.exit("Проверьте файл ключа IndexNow")
    targets = {url: Path(filename(url)) for url in urls}
    targets[SITE + MAP] = Path(MAP)
    targets[SITE + KEY_FILE.name] = KEY_FILE
    deadline = time.monotonic() + 480
    while True:
        pending = [url for url, path in targets.items() if not published(url, path)]
        if not pending:
            break
        if time.monotonic() >= deadline:
            sys.exit("Ожидание публикации истекло: " + ", ".join(pending))
        time.sleep(20)
    payload = dict(host="www.bayard39.ru", key=KEY_FILE.stem,
                   keyLocation=SITE + KEY_FILE.name, urlList=urls)
    req = urllib.request.Request("https://api.indexnow.org/indexnow",
                                 data=json.dumps(payload).encode(),
                                 headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as response:
        if response.status not in (200, 202):
            sys.exit(f"IndexNow вернул HTTP {response.status}")
        report = f"IndexNow принял {len(urls)} URL (HTTP {response.status})\n\n"
    report += "\n".join("- " + url for url in urls)
    print(report)
    if os.getenv("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a", encoding="utf-8", newline="\n") as out:
            print(report, file=out)


if __name__ == "__main__":
    submit(changes(sys.argv[1]))
