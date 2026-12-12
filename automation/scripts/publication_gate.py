#!/usr/bin/env python3
"""Read-only public delivery proof and the pre-paid production decision."""
from __future__ import annotations

import argparse
import gzip
import hashlib
import io
import os
import subprocess
import urllib.error
import urllib.parse
import urllib.request
import uuid
import xml.etree.ElementTree as ET
from datetime import date, datetime
from html.parser import HTMLParser
from pathlib import Path
from zoneinfo import ZoneInfo

SITE_URL = "https://rybalka.one/posts/"
ROOT_FILES = ("index.html", "sitemap.xml", "rss.xml", "_footer-scr.png")
HTTP_TIMEOUT = 30


class LocalContractError(RuntimeError):
    pass


def valid_date(value: str) -> str:
    if date.fromisoformat(value).isoformat() != value:
        raise ValueError("invalid ISO date")
    return value


def release_paths(day: str) -> tuple[str, str]:
    valid_date(day)
    return f"{day}/index.html", f"images/ai-svodka-{day}.png"


def target_paths(day: str) -> tuple[str, ...]:
    return (*release_paths(day), *ROOT_FILES)


class Links(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = set()

    def handle_starttag(self, tag, attrs):
        if tag == "a":
            href = dict(attrs).get("href")
            if href:
                self.links.add(urllib.parse.urljoin(SITE_URL, href))


def rss_dates(root: Path) -> set[str]:
    try:
        feed = ET.parse(root / "rss.xml").getroot()
        channel = feed.find("channel")
        if channel is None:
            raise ValueError("channel missing")
        days = set()
        for item in channel.findall("item"):
            link = (item.findtext("link") or "").strip()
            if not link.startswith(SITE_URL) or not link.endswith("/"):
                raise ValueError("noncanonical release URL")
            day = valid_date(link[len(SITE_URL):-1])
            if day in days:
                raise ValueError("duplicate release")
            days.add(day)
        return days
    except (OSError, ValueError, ET.ParseError) as exc:
        raise LocalContractError("Некорректный RSS репозитория") from exc


def read_expected(root: Path, path: str) -> bytes:
    try:
        local = root / path
        if local.is_symlink() or not local.is_file():
            raise ValueError("missing canonical file")
        data = local.read_bytes()
        if not data:
            raise ValueError("empty canonical file")
        if path.endswith(".png") and not data.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError("invalid PNG signature")
        return data
    except (OSError, ValueError) as exc:
        raise LocalContractError(f"Некорректный локальный файл: {path}") from exc


def validate_release(root: Path, day: str, days: set[str] | None = None) -> None:
    if day not in (rss_dates(root) if days is None else days):
        raise LocalContractError("Выпуск отсутствует в каноническом RSS")
    for path in target_paths(day):
        read_expected(root, path)
    try:
        links = Links()
        links.feed(read_expected(root, "index.html").decode("utf-8-sig"))
        url = SITE_URL + day + "/"
        sitemap = ET.fromstring(read_expected(root, "sitemap.xml"))
        ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
        locations = {(x.text or "").strip() for x in sitemap.findall(f"{ns}url/{ns}loc")}
        if url not in links.links or url not in locations:
            raise ValueError("release absent from index or sitemap")
    except (ValueError, ET.ParseError) as exc:
        raise LocalContractError("RSS, главная и sitemap репозитория не согласованы") from exc


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def text_bytes(data: bytes) -> str:
    return data.decode("utf-8-sig").replace("\r\n", "\n").replace("\r", "\n")


def xml_identity(node):
    # XML attribute ordering, namespace prefixes and indentation between
    # elements are serialization details; leaf text (including RSS HTML)
    # remains content and is never stripped.
    text = node.text or ""
    if len(node) and not text.strip():
        text = ""
    return (
        node.tag, tuple(sorted(node.attrib.items())), text,
        tuple((xml_identity(child), child.tail if (child.tail or "").strip() else "")
              for child in node),
    )


def equivalent(path: str, expected: bytes, received: bytes) -> bool:
    if not received:
        return False
    if expected == received:
        return True
    if path.endswith(".png"):
        return False
    try:
        if path.endswith(".xml"):
            return xml_identity(ET.fromstring(text_bytes(expected))) == xml_identity(
                ET.fromstring(text_bytes(received)))
        return text_bytes(expected) == text_bytes(received)
    except (ValueError, ET.ParseError):
        return False


def canonical_url(base: str, path: str) -> str:
    suffix = path[:-len("index.html")] if path.endswith("index.html") else path
    return base.rstrip("/") + "/" + suffix


def same_resource(expected: str, actual: str) -> bool:
    a, b = map(urllib.parse.urlsplit, (expected, actual))
    return (
        (a.scheme, a.netloc) == (b.scheme, b.netloc)
        and b.path in {a.path, a.path + "index.html"} if a.path.endswith("/")
        else (a.scheme, a.netloc, a.path) == (b.scheme, b.netloc, b.path)
    )


class ResourceRedirect(urllib.request.HTTPRedirectHandler):
    def __init__(self, expected: str):
        self.expected = expected

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        if not same_resource(self.expected, newurl):
            raise urllib.error.HTTPError(req.full_url, code, "unexpected redirect", headers, fp)
        return super().redirect_request(req, fp, code, msg, headers, newurl)


def check_file(root: Path, path: str, *, base_url: str = SITE_URL, timeout: float = HTTP_TIMEOUT) -> dict:
    expected = read_expected(root, path)
    url = canonical_url(base_url, path)
    request = urllib.request.Request(
        url + "?_ai_svodki_verify=" + uuid.uuid4().hex,
        headers={
            "User-Agent": "ai-svodki-publication-proof/1.0",
            "Cache-Control": "no-cache, no-store, max-age=0",
            "Pragma": "no-cache",
            "Accept-Encoding": "identity",
        },
    )
    row = {"path": path, "ok": False, "expected_sha256": sha256(expected)}
    limit = max(len(expected) * 2, len(expected) + 262144)
    try:
        opener = urllib.request.build_opener(ResourceRedirect(url))
        with opener.open(request, timeout=timeout) as response:
            row["http_status"] = response.status
            if response.status != 200 or not same_resource(url, response.geturl()):
                row["reason"] = "unexpected_status_or_redirect"
                return row
            received = response.read(limit + 1)
            if len(received) > limit:
                row["reason"] = "response_too_large"
                return row
            encoding = response.headers.get("Content-Encoding", "identity").lower().strip()
            if encoding == "gzip":
                with gzip.GzipFile(fileobj=io.BytesIO(received)) as stream:
                    received = stream.read(limit + 1)
            elif encoding not in ("", "identity"):
                row["reason"] = "unsupported_content_encoding"
                return row
            if len(received) > limit:
                row["reason"] = "response_too_large"
                return row
            row["received_sha256"] = sha256(received)
            row["ok"] = equivalent(path, expected, received)
            row["reason"] = "verified" if row["ok"] else "content_mismatch"
    except urllib.error.HTTPError as exc:
        row.update(http_status=exc.code, reason="http_error")
    except (OSError, ValueError, EOFError, urllib.error.URLError) as exc:
        row["reason"] = "unavailable:" + type(exc).__name__
    return row


def verify_release(root: Path, day: str, *, base_url: str = SITE_URL,
                   timeout: float = HTTP_TIMEOUT) -> list[dict]:
    validate_release(root, day)
    return [check_file(root, p, base_url=base_url, timeout=timeout) for p in target_paths(day)]


def print_checks(rows: list[dict]) -> None:
    for row in rows:
        status = "подтверждено" if row["ok"] else "не подтверждено"
        print(f"{row['path']}: {status}; {row['reason']}")


def decide(root: Path, day: str, *, base_url: str = SITE_URL,
           timeout: float = HTTP_TIMEOUT) -> tuple[str, list[dict]]:
    valid_date(day)
    days = rss_dates(root)
    if day not in days:
        if any((root / p).exists() for p in release_paths(day)):
            raise LocalContractError("Файлы выпуска существуют без RSS; платная генерация запрещена")
        return "produce", []
    rows = verify_release(root, day, base_url=base_url, timeout=timeout)
    return ("no-op" if all(row["ok"] for row in rows) else "redeploy"), rows


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--posts", type=Path, default=Path("posts"))
    parser.add_argument("--date", default="")
    parser.add_argument("--base-url", default=SITE_URL)
    parser.add_argument("--output", type=Path, default=os.environ.get("GITHUB_OUTPUT"))
    args = parser.parse_args()
    day = args.date.strip() or datetime.now(ZoneInfo("Europe/Moscow")).date().isoformat()
    try:
        action, rows = decide(args.posts, day, base_url=args.base_url)
        sha = subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    except (LocalContractError, ValueError, subprocess.SubprocessError) as exc:
        print(f"Предварительная проверка не пройдена: {exc}")
        return 1
    print_checks(rows)
    print(f"Production gate: действие={action}, дата={day}")
    if args.output:
        with args.output.open("a", encoding="utf-8") as stream:
            for key, value in {
                "publication_date": day,
                "target_url": SITE_URL + day + "/",
                "main_sha": sha,
                "should_run": str(action == "produce").lower(),
                "should_deploy": str(action == "redeploy").lower(),
            }.items():
                stream.write(f"{key}={value}\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
