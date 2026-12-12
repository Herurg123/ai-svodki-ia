#!/usr/bin/env python3
"""Replay-safe posts delivery, using the pinned upstream FTP action for leaves.

The FTP action manifest is derived from actual remote bytes, never used as
delivery evidence. Root surfaces and managed retention are ordered separately.
No API client or generation entrypoint is imported or invoked here.
"""
from __future__ import annotations

import argparse
import errno
import ftplib
import hashlib
import io
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import time
from pathlib import Path

from publication_gate import (
    SITE_URL, ROOT_FILES, RECEIPT, HTTP_TIMEOUT, LocalContractError,
    canonical_files, check_bytes, check_file, current_main, managed_day,
    print_checks, read_expected, receipt_bytes, rss_dates, sha256,
    valid_date, verify_release,
)

STATE = ".ftp-deploy-sync-leaves-v1.json"
FTP_TIMEOUT = 120
DELAYS = (180, 300)
INCOMPLETE = b'{"version":1,"status":"incomplete"}\n'
UNSUPPORTED = {"500", "501", "502", "504"}
TRANSIENT_CODES = {421, 425, 426, 434, 450, 451, 452}


class DeliveryError(RuntimeError):
    def __init__(self, reason: str, retryable: bool):
        super().__init__(reason)
        self.retryable = retryable


def classify(exc: Exception) -> DeliveryError:
    if isinstance(exc, DeliveryError):
        return exc
    if isinstance(exc, (ftplib.error_temp, ftplib.error_perm)):
        code = str(exc)[:3]
        return DeliveryError("FTP " + (code if code.isdigit() else "reply"), code.isdigit() and int(code) in TRANSIENT_CODES)
    if isinstance(exc, socket.gaierror):
        return DeliveryError("DNS", exc.errno == socket.EAI_AGAIN)
    if isinstance(exc, (TimeoutError, ConnectionError, EOFError, subprocess.TimeoutExpired)):
        return DeliveryError(type(exc).__name__, True)
    if isinstance(exc, OSError):
        return DeliveryError(type(exc).__name__, exc.errno in {
            errno.ETIMEDOUT, errno.ECONNRESET, errno.ECONNREFUSED,
            errno.ECONNABORTED, errno.EPIPE, errno.ENETUNREACH,
            errno.EHOSTUNREACH, errno.EHOSTDOWN,
        })
    # Never print raw exception text from an external FTP server/action.
    return DeliveryError(type(exc).__name__, False)


def ensure_head(repo: Path, commit: str) -> None:
    try:
        actual = current_main(repo)
    except (subprocess.SubprocessError, OSError) as exc:
        raise DeliveryError("main: не удалось подтвердить актуальный SHA", True) from exc
    if actual != commit:
        raise DeliveryError("main изменился; устаревший commit не развёртывается", False)


def ftp_connect(host, user, password, port, timeout):
    ftp = ftplib.FTP()
    try:
        ftp.connect(host, port, timeout=timeout)
        ftp.login(user, password)
        return ftp
    except Exception:
        ftp.close()
        raise


def basename(raw: str, cwd: str) -> str:
    value = raw.rstrip("/")
    prefix = cwd.rstrip("/") + "/"
    if value.startswith(prefix):
        value = value[len(prefix):]
    if "/" in value:
        raise DeliveryError("Неоднозначный FTP listing", False)
    if not value or value in {".", ".."}:
        return ""
    if any(c in value for c in ("\r", "\n", "\x00", "\\")):
        raise DeliveryError("Недопустимое имя в FTP listing", False)
    return value


def list_here(ftp) -> dict[str, str]:
    cwd = ftp.pwd()
    try:
        raw = [(name, facts.get("type", "unknown").lower()) for name, facts in ftp.mlsd()]
    except ftplib.error_perm as exc:
        if str(exc)[:3] not in UNSUPPORTED:
            raise
        try:
            raw = [(name, "unknown") for name in ftp.nlst()]
        except ftplib.error_perm as empty:
            if str(empty)[:3] != "550":
                raise
            lines = []
            ftp.retrlines("LIST", lines.append)
            if lines:
                raise
            raw = []
    result = {}
    for name, kind in raw:
        if kind in {"cdir", "pdir"}:
            continue
        name = basename(name, cwd)
        if not name:
            continue
        if name in result:
            raise DeliveryError("Дублирование FTP listing", False)
        result[name] = kind
    return result


def sub_listing(ftp, name: str) -> dict[str, str]:
    root = ftp.pwd()
    ftp.cwd(name)
    result = list_here(ftp)
    ftp.cwd(root)
    return result


def inventory(ftp) -> tuple[set[str], dict[str, dict[str, str]]]:
    """Only inspect dated folders, images, and the explicit root surfaces."""
    root = list_here(ftp)
    paths = set()
    dated = {}
    for name, kind in root.items():
        if name in (*ROOT_FILES, RECEIPT):
            if kind not in {"file", "unknown"}:
                raise DeliveryError("Некорректный тип управляемого FTP-файла", False)
            paths.add(name)
        elif name == "images" or re.fullmatch(r"\d{4}-\d{2}-\d{2}", name):
            if name != "images":
                valid_date(name)
            if kind not in {"dir", "unknown"}:
                raise DeliveryError("Некорректный тип управляемого FTP-каталога", False)
            children = sub_listing(ftp, name)
            if name != "images":
                dated[name] = children
            for child, child_kind in children.items():
                path = name + "/" + child
                if managed_day(path) is None:
                    continue
                if child_kind not in {"file", "unknown"}:
                    raise DeliveryError("Некорректный тип управляемого FTP-файла", False)
                paths.add(path)
    return paths, dated


def remote_hash(ftp, path: str) -> str:
    digest = hashlib.sha256()
    ftp.retrbinary("RETR " + path, digest.update, blocksize=65536)
    return digest.hexdigest()


def store(ftp, path: str, data: bytes) -> None:
    ftp.storbinary("STOR " + path, io.BytesIO(data), blocksize=65536)
    if remote_hash(ftp, path) != sha256(data):
        raise DeliveryError("FTP readback mismatch: " + path, True)


def action_reason(raw: str) -> DeliveryError:
    # The upstream action can include credentials in exception text. Only
    # whitelisted status codes/categories leave this subprocess boundary.
    codes = {int(x) for x in re.findall(r"(?:FTPError:\s*|code:\s*|Error:\s*)([45]\d\d)\b", raw)}
    if any(x not in TRANSIENT_CODES for x in codes):
        return DeliveryError("FTP action: permanent FTP " + ",".join(map(str, sorted(codes))), False)
    if re.search(r"\b(?:ENOTFOUND|EAI_NONAME|ERR_TLS_[A-Z_]+)\b", raw):
        return DeliveryError("FTP action: конфигурация/DNS/TLS", False)
    if codes:
        return DeliveryError("FTP action: temporary FTP " + ",".join(map(str, sorted(codes))), True)
    match = re.search(r"Timeout \((?:control|data) socket\)|\b(?:ETIMEDOUT|ECONNRESET|ECONNREFUSED|ECONNABORTED|EPIPE|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH)\b|Connection closed|Server sent FIN packet unexpectedly|Server closed connection unexpectedly|Socket closed due to transmission error", raw, re.I)
    if match:
        # The regex matches only fixed error categories, never server text.
        return DeliveryError("FTP action: " + match.group(0), True)
    return DeliveryError("FTP action: неизвестная ошибка; автоматический повтор запрещён", False)


def run_action(bundle: Path, posts: Path, leaves: dict[str, str],
               host, user, password, port, timeout) -> None:
    # The upstream executable is exactly the v4.4.0 bundle checked out by CI
    # and production. Fresh staging prevents its local generated manifest from
    # becoming an input on a second attempt.
    with tempfile.TemporaryDirectory(prefix="posts-action-") as temp:
        staging = Path(temp) / "payload"
        staging.mkdir()
        for path in leaves:
            dest = staging / path
            dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(posts / path, dest)
            if sha256(dest.read_bytes()) != leaves[path]:
                raise DeliveryError("Локальный payload изменился", False)
        inputs = {
            "server": host, "username": user, "password": password,
            "port": str(port), "protocol": "ftp", "local-dir": "./payload/",
            "server-dir": "./", "state-name": STATE,
            "timeout": str(int(timeout * 1000)), "log-level": "minimal",
            "dangerous-clean-slate": "false",
            "exclude": "**/.git*\n**/.git*/**\n**/node_modules/**",
        }
        env = {k: os.environ[k] for k in ("PATH", "HOME", "TMPDIR", "LANG", "SYSTEMROOT") if k in os.environ}
        env.update({"INPUT_" + k.upper(): v for k, v in inputs.items()})
        result = subprocess.run(
            ["node", str(bundle.resolve())], cwd=temp, env=env,
            capture_output=True, text=True, errors="replace", timeout=1200,
        )
        if result.returncode:
            raise action_reason(result.stdout + "\n" + result.stderr)


def ftp_verify(ftp, path, expected, checks):
    actual = remote_hash(ftp, path)
    checks.append({"path": path, "expected_sha256": expected,
                   "received_sha256": actual, "ok": actual == expected})
    if actual != expected:
        raise DeliveryError("FTP readback mismatch: " + path, True)


def http_require(rows, report):
    report["http_checks"].extend(rows)
    print_checks(rows)
    if not all(row["ok"] for row in rows):
        raise DeliveryError("Публичная целостность не подтверждена", True)


def obsolete_paths(existing, files, days):
    result = sorted(p for p in existing - set(files) if managed_day(p) is not None)
    if any(managed_day(p) >= min(days) for p in result):
        raise DeliveryError("Неожиданные файлы непросроченных дат; удаление запрещено", False)
    return result


def attempt(args, commit, files, report, host, user, password):
    leaves = {p: h for p, h in files.items() if p not in {"index.html", "sitemap.xml", "rss.xml"}}
    days = rss_dates(args.posts)
    if not days:
        raise DeliveryError("Нет готового выпуска для публикации", False)
    latest = max(days)
    requested = valid_date(args.publication_date) if args.publication_date else latest
    if requested not in days:
        raise DeliveryError("Запрошенный выпуск отсутствует в GitHub", False)
    verified_days = sorted({latest, requested})
    receipt = receipt_bytes(files)
    ensure_head(args.repo, commit)
    ftp = ftp_connect(host, user, password, args.port, args.timeout)
    try:
        existing, dated = inventory(ftp)
        actual = {}
        for path in sorted(set(files) & existing):
            actual[path] = remote_hash(ftp, path)
        obsolete = obsolete_paths(existing, files, days)
        leaf_drift = [p for p, h in leaves.items() if actual.get(p) != h]
        root_drift = [p for p in ("index.html", "sitemap.xml", "rss.xml") if actual.get(p) != files[p]]
        if leaf_drift or root_drift or obsolete or any(not children and day < min(days) for day, children in dated.items()):
            ensure_head(args.repo, commit)
            store(ftp, RECEIPT, INCOMPLETE)
        if leaf_drift:
            # Write a clean manifest derived from live remote bytes, containing
            # only current leaf paths. The old manifest is not trusted and
            # the upstream action has no obsolete paths to delete.
            records = [
                {"type": "file", "name": p, "size": (args.posts / p).stat().st_size, "hash": h}
                for p, h in actual.items() if p in leaves and h == leaves[p]
            ]
            state = json.dumps({"description": "Reconciled leaf state; not a delivery receipt",
                                "version": "1.0.0", "generatedTime": int(time.time() * 1000),
                                "data": records}, sort_keys=True).encode()
            ensure_head(args.repo, commit)
            store(ftp, STATE, state)
            ftp.close()
            ensure_head(args.repo, commit)
            run_action(args.action_bundle, args.posts, leaves, host, user, password, args.port, args.timeout)
            ftp = ftp_connect(host, user, password, args.port, args.timeout)
        ensure_head(args.repo, commit)
        # Re-read leaves that the action could have changed; the other leaves
        # were read and hash-verified on the same serialized attempt.
        for p, h in leaves.items():
            if p in leaf_drift:
                ftp_verify(ftp, p, h, report["ftp_checks"])
            else:
                report["ftp_checks"].append({"path": p, "expected_sha256": h,
                    "received_sha256": actual[p], "ok": True})
        # The new article, cover and permanent asset must be publicly readable
        # before updating any discovery surface.
        leaf_paths = ["_footer-scr.png"]
        for day in verified_days:
            leaf_paths.extend((f"{day}/index.html", f"images/ai-svodka-{day}.png"))
        http_require([check_file(args.posts, p, base_url=args.base_url, timeout=args.http_timeout)
                      for p in leaf_paths], report)
        for path in ("index.html", "sitemap.xml", "rss.xml"):
            ensure_head(args.repo, commit)
            if path in root_drift:
                store(ftp, path, read_expected(args.posts, path))
            ftp_verify(ftp, path, files[path], report["ftp_checks"])
        # Remove only canonical dated article/cover files absent from this
        # exact Git tree. No recursive deletion, and no video traversal.
        ensure_head(args.repo, commit)
        existing, dated = inventory(ftp)
        obsolete = obsolete_paths(existing, files, days)
        for path in obsolete:
            ensure_head(args.repo, commit)
            ftp.delete(path)
            report["deleted"].append(path)
        existing, dated = inventory(ftp)
        if any(managed_day(p) is not None for p in existing - set(files)):
            raise DeliveryError("Устаревшие управляемые файлы остались на FTP", True)
        for day, children in dated.items():
            if not children and day < min(days):
                ensure_head(args.repo, commit)
                ftp.rmd(day)
        # Validate all six public surfaces from the immutable Git payload
        # before writing the last, deterministic delivery receipt.
        ensure_head(args.repo, commit)
        for day in verified_days:
            http_require(verify_release(args.posts, day, base_url=args.base_url, timeout=args.http_timeout), report)
        ensure_head(args.repo, commit)
        if RECEIPT not in existing or remote_hash(ftp, RECEIPT) != sha256(receipt):
            store(ftp, RECEIPT, receipt)
        http_require([check_bytes(RECEIPT, receipt, base_url=args.base_url, timeout=args.http_timeout)], report)
        ensure_head(args.repo, commit)
    finally:
        ftp.close()


def write_report(path, data):
    if path:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def summary(report):
    lines = ["# FTP-синхронизация posts", "", "Commit: " + report["commit"], ""]
    for row in report["attempts"]:
        lines.append(f"- Попытка {row['number']}: {row['status']}; {row.get('reason', 'OK')}")
        for check in row["http_checks"]:
            lines.append(f"  - {check['path']}: {check['reason']}")
        lines.append(f"  - FTP проверок содержимого: {len(row['ftp_checks'])}; удалено файлов: {len(row['deleted'])}")
    if report["status"] == "verified":
        lines.append("\n✅ GitHub и публичная доставка согласованы.")
    else:
        lines.append("\n❌ Контент в GitHub; публичная доставка не подтверждена. Запустите Deploy posts to rybalka.one с ref=main. Research/Editorial/Coverage/Image повторять не нужно.")
    lines.append("\nПлатные API-вызовы этого контура: 0.")
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--repo", type=Path, default=Path("."))
    parser.add_argument("--action-bundle", type=Path, required=True)
    parser.add_argument("--report", type=Path)
    parser.add_argument("--publication-date", default="")
    parser.add_argument("--port", type=int, default=21)
    parser.add_argument("--timeout", type=float, default=FTP_TIMEOUT)
    parser.add_argument("--http-timeout", type=float, default=HTTP_TIMEOUT)
    parser.add_argument("--base-url", default=SITE_URL)
    parser.add_argument("--retry-delays", type=float, nargs=2, default=DELAYS)
    args = parser.parse_args()
    args.repo = args.repo.resolve()
    args.posts = args.repo / "posts"
    args.action_bundle = args.action_bundle.resolve()
    report = {"commit": "unknown", "status": "unverified", "attempts": []}
    try:
        commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=args.repo, text=True).strip()
        if not re.fullmatch(r"[0-9a-f]{40}", commit):
            raise DeliveryError("Некорректный checkout SHA", False)
        report["commit"] = commit
        files = canonical_files(args.posts)
        host, user, password = (os.environ.get(k, "") for k in ("FTP_SERVER", "FTP_USERNAME", "FTP_PASSWORD"))
        if not all((host, user, password)) or not args.action_bundle.is_file():
            raise DeliveryError("Не заданы FTP credentials или отсутствует FTP action bundle", False)
        for number in range(1, 4):
            row = {"number": number, "status": "unverified", "http_checks": [], "ftp_checks": [], "deleted": []}
            report["attempts"].append(row)
            print(f"Commit {commit}; попытка {number}/3", flush=True)
            try:
                attempt(args, commit, files, row, host, user, password)
                row["status"] = "verified"
                report["status"] = "verified"
                break
            except Exception as exc:
                failure = classify(exc)
                row.update(status="failed", reason=str(failure), retryable=failure.retryable)
                print(f"Попытка {number}: {failure}", flush=True)
                write_report(args.report, report)
                if number == 3 or not failure.retryable:
                    break
                time.sleep(args.retry_delays[number - 1])
    except Exception as exc:
        failure = classify(exc)
        report["error"] = str(failure)
        print(f"Публикация не подтверждена: {failure}")
    finally:
        write_report(args.report, report)
        output = os.environ.get("GITHUB_STEP_SUMMARY")
        if output:
            with Path(output).open("a", encoding="utf-8") as stream:
                stream.write(summary(report))
    return 0 if report["status"] == "verified" else 1


if __name__ == "__main__":
    raise SystemExit(main())
