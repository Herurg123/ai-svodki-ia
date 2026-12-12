"""Real loopback HTTP + FTP integration of the production entrypoints.

The CI run provides the exact upstream FTP action bundle and pyftpdlib.
No production host, credential, or paid API is used.
"""
from __future__ import annotations

import base64
import gzip
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import unittest
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "automation" / "scripts"
sys.path.insert(0, str(SCRIPTS))
from publication_gate import SITE_URL, RECEIPT, canonical_files, receipt_bytes
from deploy_posts import STATE

BUNDLE = os.environ.get("FTP_ACTION_BUNDLE")
DAY = "2026-12-12"
OLD = "2026-11-01"
ARTICLE = DAY + "/index.html"
COVER = "images/ai-svodka-" + DAY + ".png"
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0BsAAAAASUVORK5CYII=")
LEGACY = ROOT / "automation/fixtures/publication/legacy_gate.py.txt"


def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args], text=True, stderr=subprocess.PIPE).strip()


def put(root, path, data):
    target = root / path
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)


def fixture(root):
    put(root, ARTICLE, ('<!doctype html><html><body><h1>ИИ-Сводка 12 декабря</h1>'
                        + '<p>Production-shaped article body.</p>' * 10000
                        + '</body></html>\n').encode())
    put(root, COVER, PNG)
    put(root, "_footer-scr.png", PNG)
    put(root, "index.html", f'<!doctype html><html><body><a href="./{DAY}/">ИИ-Сводка</a></body></html>\n'.encode())
    put(root, "rss.xml", f'<?xml version="1.0"?><rss version="2.0"><channel><title>ИИ-Сводки</title><item><link>{SITE_URL}{DAY}/</link></item></channel></rss>\n'.encode())
    put(root, "sitemap.xml", f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>{SITE_URL}{DAY}/</loc></url></urlset>\n'.encode())


class PublicationFixture(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.repo = self.root / "repo"
        self.repo.mkdir()
        self.posts = self.repo / "posts"
        self.remote = self.root / "remote"
        self.remote.mkdir()
        fixture(self.posts)
        subprocess.run(["git", "init", "-b", "main", str(self.repo)], check=True, capture_output=True)
        git(self.repo, "config", "user.email", "offline@example.invalid")
        git(self.repo, "config", "user.name", "Offline FTP test")
        git(self.repo, "add", "posts")
        git(self.repo, "commit", "-m", "Validated release fixture")
        self.sha = git(self.repo, "rev-parse", "HEAD")
        self.origin = self.root / "origin.git"
        subprocess.run(["git", "init", "--bare", str(self.origin)], check=True, capture_output=True)
        git(self.repo, "remote", "add", "origin", str(self.origin))
        git(self.repo, "push", "origin", "HEAD:refs/heads/main")
        self.requests = []
        self.overrides = {}
        self.paid_requests = []
        self.http_barrier = None
        case = self

        class HTTP(BaseHTTPRequestHandler):
            def log_message(self, *_):
                pass

            def do_GET(self):
                parts = urlsplit(self.path)
                if not parts.path.startswith("/posts/"):
                    case.paid_requests.append(parts.path)
                    self.send_error(404)
                    return
                path = parts.path[len("/posts/"):]
                if not path or path.endswith("/"):
                    path += "index.html"
                case.requests.append((path, parts.query, self.headers.get("Cache-Control")))
                if case.http_barrier is not None:
                    case.http_barrier(path)
                if path in case.overrides:
                    status, payload, headers = case.overrides[path]
                elif (case.remote / path).is_file():
                    status, payload, headers = 200, (case.remote / path).read_bytes(), {}
                else:
                    status, payload, headers = 404, b"missing", {}
                self.send_response(status)
                for key, value in headers.items():
                    self.send_header(key, value)
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def do_POST(self):
                case.paid_requests.append(self.path)
                self.send_error(503)

        self.http = ThreadingHTTPServer(("127.0.0.1", 0), HTTP)
        self.thread = threading.Thread(target=self.http.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.http.server_port}/posts/"
        self.addCleanup(self.close_http)
        self.addCleanup(lambda: self.assertEqual(self.paid_requests, []))

    def close_http(self):
        self.http.shutdown()
        self.http.server_close()
        self.thread.join(3)

    def env(self):
        env = {k: os.environ[k] for k in ("PATH", "HOME", "SYSTEMROOT", "LANG") if k in os.environ}
        env.update(OPENAI_API_KEY="forbidden-offline-test", OPENAI_BASE_URL=self.base.replace("/posts/", "/v1/"))
        return env

    def gate(self, day=DAY, legacy=False, expected=0):
        output = self.root / "gate-output"
        output.unlink(missing_ok=True)
        env = self.env()
        env.update(GITHUB_OUTPUT=str(output), DATE_OVERRIDE=day, TEST_HTTP_URL=self.base + day + "/")
        if legacy:
            source = LEGACY.read_text(encoding="utf-8").replace(
                'target_url, headers={"User-Agent":',
                'os.environ["TEST_HTTP_URL"], headers={"User-Agent":',
            )
            self.assertIn('os.environ["TEST_HTTP_URL"]', source)
            command = [sys.executable, "-c", source]
        else:
            command = [sys.executable, str(SCRIPTS / "publication_gate.py"),
                       "--date", day, "--base-url", self.base]
        result = subprocess.run(command, cwd=self.repo, env=env, text=True, capture_output=True, timeout=30)
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        if expected:
            return {}
        values = dict(line.split("=", 1) for line in output.read_text().splitlines())
        self.assertEqual(values["main_sha"], self.sha)
        return values

    def populate(self, receipt=True):
        shutil.copytree(self.posts, self.remote, dirs_exist_ok=True)
        if receipt:
            put(self.remote, RECEIPT, receipt_bytes(canonical_files(self.posts)))

    def advance_main(self):
        tree = git(self.repo, "rev-parse", "HEAD^{tree}")
        advanced = git(self.repo, "commit-tree", tree, "-p", self.sha, "-m", "Concurrent main update")
        git(self.repo, "push", "origin", advanced + ":refs/heads/main")
        return advanced

    def assert_redeploy(self):
        values = self.gate()
        self.assertEqual((values["should_run"], values["should_deploy"]), ("false", "true"))

    def assert_noop(self):
        values = self.gate()
        self.assertEqual((values["should_run"], values["should_deploy"]), ("false", "false"))

class PublicationHttpTests(PublicationFixture):
    def test_exact_legacy_false_noop_on_partial_html_200(self):
        # Original gate source extracted unchanged from incident commit,
        # with only the network destination redirected to loopback.
        put(self.remote, ARTICLE, (self.posts / ARTICLE).read_bytes()[:500])
        old = self.gate(legacy=True)
        self.assertEqual((old["should_run"], old["should_deploy"]), ("false", "false"))
        self.assert_redeploy()

    def test_missing_cover_or_stale_discovery_or_footer_or_receipt(self):
        for path in (COVER, "index.html", "rss.xml", "sitemap.xml", "_footer-scr.png", RECEIPT):
            with self.subTest(path=path):
                self.populate()
                (self.remote / path).unlink()
                self.assert_redeploy()

    def test_corrupt_empty_cached_and_false_positive_http(self):
        self.populate()
        self.assert_noop()
        for path in (ARTICLE, COVER, "rss.xml"):
            for body in (b"", b"<html>not found</html>", (self.posts / path).read_bytes()[:-10]):
                with self.subTest(path=path, size=len(body)):
                    self.overrides[path] = (200, body, {})
                    self.assert_redeploy()
            self.overrides.pop(path)
        self.overrides[ARTICLE] = (302, b"", {"Location": self.base})
        self.assert_redeploy()
        self.overrides.clear()
        self.assert_noop()
        queries = [q for _, q, _ in self.requests if q]
        self.assertEqual(len(queries), len(set(queries)))
        self.assertTrue(all(cache == "no-cache, no-store, max-age=0" for _, q, cache in self.requests if q))

    def test_valid_http_transport_transformations(self):
        self.populate()
        self.overrides[ARTICLE] = (200, gzip.compress((self.posts / ARTICLE).read_bytes().replace(b"\n", b"\r\n")),
                                   {"Content-Encoding": "gzip"})
        self.overrides["rss.xml"] = (200, (self.posts / "rss.xml").read_bytes().replace(b"><", b">\n<").rstrip(b"\n"), {})
        self.assert_noop()

    def test_repository_missing_or_inconsistent_release(self):
        values = self.gate("2026-12-13")
        self.assertEqual((values["should_run"], values["should_deploy"]), ("true", "false"))
        (self.posts / COVER).unlink()
        self.gate(expected=1)

    def test_stale_checkout_gate_fails_closed(self):
        self.populate()
        self.advance_main()
        self.gate(expected=1)


@unittest.skipUnless(BUNDLE, "Real FTP integration requires FTP_ACTION_BUNDLE")
class PublicationFtpTests(PublicationFixture):
    def setUp(self):
        super().setUp()
        from pyftpdlib.authorizers import DummyAuthorizer
        from pyftpdlib.handlers import DTPHandler, FTPHandler
        from pyftpdlib.ioloop import IOLoop
        from pyftpdlib.servers import FTPServer

        case = self
        self.fail_logins = 0
        self.after_failed_login = None
        self.drop_html = 0
        self.drop_receipt_ack = 0
        self.partial_sizes = []
        self.stores = []
        self.deletes = []
        self.sessions = 0
        self.denied_delete = None

        class Data(DTPHandler):
            ac_in_buffer_size = 8192

            def handle_read(self):
                super().handle_read()
                file = self.file_obj
                if (case.drop_html and self.receive and file is not None
                        and not file.closed and file.name.endswith("/" + ARTICLE)
                        and self.tot_bytes_received > 0):
                    case.drop_html -= 1
                    file.flush()
                    case.partial_sizes.append(Path(file.name).stat().st_size)
                    self.transfer_finished = False
                    self._resp = None
                    self.close()
                    self.cmd_channel.close()

            handle_read_event = handle_read

            def handle_close(self):
                file = self.file_obj
                if (case.drop_receipt_ack and self.receive and file is not None
                        and not file.closed and file.name.endswith("/" + RECEIPT)):
                    file.flush()
                    if b'"posts_sha256"' in Path(file.name).read_bytes():
                        case.drop_receipt_ack -= 1
                        self.transfer_finished = True
                        self._resp = None
                        self.close()
                        self.cmd_channel.close()
                        return
                super().handle_close()

        class Handler(FTPHandler):
            dtp_handler = Data
            auth_failed_timeout = 0

            def on_connect(self):
                case.sessions += 1

            def ftp_USER(self, line):
                if case.fail_logins:
                    case.fail_logins -= 1
                    if case.after_failed_login:
                        case.after_failed_login()
                        case.after_failed_login = None
                    self.respond("421 Simulated transient connection failure")
                    self.close_when_done()
                    return
                return super().ftp_USER(line)

            def ftp_STOR(self, file, mode="w"):
                case.stores.append(Path(file).relative_to(case.remote).as_posix())
                return super().ftp_STOR(file, mode)

            def ftp_DELE(self, file):
                path = Path(file).relative_to(case.remote).as_posix()
                case.deletes.append(path)
                if path == case.denied_delete:
                    self.respond("550 Simulated access denied")
                    return
                return super().ftp_DELE(file)

        authorizer = DummyAuthorizer()
        authorizer.add_user("offline-user", "offline-password", str(self.remote), perm="elradfmwMT")
        Handler.authorizer = authorizer
        self.ftp = FTPServer(("127.0.0.1", 0), Handler, ioloop=IOLoop())
        self.ftp_port = self.ftp.socket.getsockname()[1]
        self.ftp_thread = threading.Thread(
            target=lambda: self.ftp.serve_forever(timeout=0.01, blocking=True, handle_exit=False),
            daemon=True,
        )
        self.ftp_thread.start()
        self.addCleanup(self.close_ftp)

    def close_ftp(self):
        self.ftp.close_all()
        self.ftp_thread.join(3)

    def deploy(self, expected=0, password="offline-password", repo=None, publication_date=""):
        repo = repo or self.repo
        report = self.root / f"deploy-report-{repo.name}.json"
        report.unlink(missing_ok=True)
        env = self.env()
        env.update(FTP_SERVER="127.0.0.1", FTP_USERNAME="offline-user", FTP_PASSWORD=password)
        result = subprocess.run(
            [sys.executable, str(SCRIPTS / "deploy_posts.py"), "--repo", str(repo),
             "--action-bundle", BUNDLE, "--port", str(self.ftp_port),
             "--base-url", self.base, "--timeout", "3", "--http-timeout", "3",
             "--retry-delays", "0", "0", "--report", str(report), "--publication-date", publication_date],
            cwd=repo, env=env, text=True, capture_output=True, timeout=80,
        )
        self.assertNotIn(password, result.stdout + result.stderr)
        self.assertEqual(result.returncode, expected, result.stdout + result.stderr)
        parsed = json.loads(report.read_text())
        self.assertEqual(parsed["commit"], git(repo, "rev-parse", "HEAD"))
        self.assertEqual(parsed["status"], "verified" if expected == 0 else "unverified")
        return parsed

    def assert_synced(self):
        for path in canonical_files(self.posts):
            self.assertEqual((self.remote / path).read_bytes(), (self.posts / path).read_bytes(), path)
        self.assertEqual((self.remote / RECEIPT).read_bytes(), receipt_bytes(canonical_files(self.posts)))
        self.assert_noop()

    def test_success_first_attempt_order_and_manual_noop(self):
        report = self.deploy()
        self.assertEqual(len(report["attempts"]), 1)
        self.assert_synced()
        for path in (ARTICLE, COVER, "_footer-scr.png"):
            self.assertLess(self.stores.index(path), self.stores.index("index.html"))
        self.assertLess(self.stores.index("index.html"), self.stores.index("sitemap.xml"))
        self.assertLess(self.stores.index("sitemap.xml"), self.stores.index("rss.xml"))
        self.assertEqual(self.stores[-1], RECEIPT)
        previous = list(self.stores)
        self.deploy()
        self.assertEqual(previous, self.stores)

    def test_second_attempt(self):
        self.fail_logins = 1
        report = self.deploy()
        self.assertEqual([x["status"] for x in report["attempts"]], ["failed", "verified"])
        self.assert_synced()

    def test_third_attempt(self):
        self.fail_logins = 2
        report = self.deploy()
        self.assertEqual([x["status"] for x in report["attempts"]], ["failed", "failed", "verified"])
        self.assert_synced()

    def test_all_attempts_exhausted(self):
        self.fail_logins = 3
        report = self.deploy(expected=1)
        self.assertEqual(len(report["attempts"]), 3)
        self.assertEqual(self.sessions, 3)
        self.assertFalse(self.stores)

    def test_authentication_permanent(self):
        report = self.deploy(expected=1, password="invalid-offline-secret")
        self.assertEqual(len(report["attempts"]), 1)
        self.assertFalse(report["attempts"][0]["retryable"])
        self.assertIn("530", report["attempts"][0]["reason"])
        self.assertFalse(self.stores)

    def test_partial_html_and_recovery(self):
        self.drop_html = 1
        report = self.deploy()
        self.assertEqual(len(report["attempts"]), 2)
        self.assertTrue(self.partial_sizes)
        self.assertGreater(self.partial_sizes[0], 0)
        self.assertLess(self.partial_sizes[0], (self.posts / ARTICLE).stat().st_size)
        self.assert_synced()

    def test_backup_redeploy_stale_discovery_and_manifest_drift(self):
        self.populate()
        (self.remote / COVER).unlink()
        put(self.remote, ARTICLE, b"")
        put(self.remote, "rss.xml", b"<rss/>")
        put(self.remote, "index.html", b"<html>stale</html>")
        put(self.remote, "_footer-scr.png", b"bad")
        forged = {"version": "1.0.0", "data": [
            {"type": "file", "name": path, "hash": digest}
            for path, digest in canonical_files(self.posts).items()]}
        put(self.remote, STATE, json.dumps(forged).encode())
        put(self.remote, ".ftp-deploy-sync-state.json", b"invalid")
        self.assert_redeploy()
        self.deploy()
        self.assert_synced()

    def test_complete_leaves_stale_home_and_rss_backup_recovery(self):
        self.populate()
        put(self.remote, "rss.xml", b"<rss/>")
        put(self.remote, "index.html", b"<html>stale</html>")
        self.assert_redeploy()
        self.deploy()
        self.assertNotIn(ARTICLE, self.stores)
        self.assertNotIn(COVER, self.stores)
        self.assert_synced()

    def test_unexpected_recent_file_is_not_deleted(self):
        self.populate()
        path = "2026-12-13/index.html"
        put(self.remote, path, b"unexpected newer content")
        self.deploy(expected=1)
        self.assertFalse(self.deletes)
        self.assertFalse(self.stores)
        self.assertTrue((self.remote / path).exists())

    def test_current_committed_site_full_payload(self):
        # Exercise the actual committed archive (not only the tiny fault fixture).
        # The newest day is derived from RSS so this stays valid after retention.
        from publication_gate import rss_dates
        shutil.rmtree(self.posts)
        shutil.copytree(ROOT / "posts", self.posts)
        git(self.repo, "add", "-A", "posts")
        git(self.repo, "commit", "-m", "Exact committed site payload")
        self.sha = git(self.repo, "rev-parse", "HEAD")
        git(self.repo, "push", "origin", "HEAD:refs/heads/main")
        day = max(rss_dates(self.posts))
        article = day + "/index.html"
        put(self.remote, article, (self.posts / article).read_bytes()[:500])
        self.assertEqual(self.gate(day)["should_deploy"], "true")
        self.deploy()
        for path in canonical_files(self.posts):
            self.assertEqual((self.remote / path).read_bytes(), (self.posts / path).read_bytes(), path)
        self.assertEqual(self.gate(day)["should_deploy"], "false")

    def test_lost_final_ack_is_reconciled_without_reuploading(self):
        self.drop_receipt_ack = 1
        report = self.deploy()
        self.assertEqual(len(report["attempts"]), 2)
        self.assertEqual(self.stores.count(ARTICLE), 1)
        self.assert_synced()

    def test_cleanup_exact_scope_and_stale_commit_guard(self):
        self.populate()
        obsolete = OLD + "/index.html"
        image = "images/ai-svodka-" + OLD + ".png"
        put(self.remote, obsolete, b"old")
        put(self.remote, image, PNG)
        put(self.remote, OLD + "/keep.txt", b"unmanaged")
        put(self.remote, "video/keep.mp4", b"unmanaged")
        self.deploy()
        self.assertEqual(set(self.deletes), {obsolete, image})
        self.assertEqual((self.remote / OLD / "keep.txt").read_bytes(), b"unmanaged")
        self.assertEqual((self.remote / "video/keep.mp4").read_bytes(), b"unmanaged")
        self.assert_synced()
        previous = list(self.stores)
        self.advance_main()
        report = self.deploy(expected=1)
        self.assertEqual(len(report["attempts"]), 1)
        self.assertEqual(self.stores, previous)

    def test_concurrent_cleanup_and_old_deploy_cannot_resurrect(self):
        old_article = OLD + "/index.html"
        old_cover = "images/ai-svodka-" + OLD + ".png"
        put(self.posts, old_article, b"<html>old article</html>")
        put(self.posts, old_cover, PNG)
        for path, end, extra in (
            ("index.html", b"</body>", f'<a href="./{OLD}/">Old</a>'.encode()),
            ("rss.xml", b"</channel>", f'<item><link>{SITE_URL}{OLD}/</link></item>'.encode()),
            ("sitemap.xml", b"</urlset>", f'<url><loc>{SITE_URL}{OLD}/</loc></url>'.encode()),
        ):
            put(self.posts, path, (self.posts / path).read_bytes().replace(end, extra + end))
        git(self.repo, "add", "posts")
        git(self.repo, "commit", "-m", "Old retained release")
        git(self.repo, "push", "origin", "HEAD:refs/heads/main")
        self.populate()
        stale = self.root / "stale"
        git(self.repo, "clone", "--branch", "main", str(self.origin), str(stale))
        git(self.repo, "revert", "--no-edit", "HEAD")
        git(self.repo, "push", "origin", "HEAD:refs/heads/main")
        self.sha = git(self.repo, "rev-parse", "HEAD")
        entered, release = threading.Event(), threading.Event()

        def barrier(path):
            if path == ARTICLE and not entered.is_set():
                entered.set()
                if not release.wait(15):
                    raise RuntimeError("offline concurrency barrier timed out")

        self.http_barrier = barrier
        with ThreadPoolExecutor(max_workers=1) as pool:
            current = pool.submit(self.deploy)
            try:
                self.assertTrue(entered.wait(15), "cleanup deploy did not reach HTTP check")
                before = (self.sessions, list(self.stores), list(self.deletes))
                report = self.deploy(expected=1, repo=stale)
                self.assertFalse(report["attempts"][0]["retryable"])
                self.assertEqual((self.sessions, self.stores, self.deletes), before)
            finally:
                release.set()
            current.result(timeout=60)
        self.http_barrier = None
        self.assertFalse((self.remote / old_article).exists())
        self.assertFalse((self.remote / old_cover).exists())
        before = (self.sessions, list(self.stores), list(self.deletes))
        self.deploy(expected=1, repo=stale)
        self.assertEqual((self.sessions, self.stores, self.deletes), before)
        self.assert_synced()

    def test_cleanup_access_denied_leaves_unconfirmed_receipt(self):
        self.populate()
        obsolete = OLD + "/index.html"
        put(self.remote, obsolete, b"old")
        self.denied_delete = obsolete
        report = self.deploy(expected=1)
        self.assertEqual(len(report["attempts"]), 1)
        self.assert_redeploy()
        self.denied_delete = None
        self.deploy()
        self.assert_synced()

    def test_main_change_between_attempts_aborts_before_mutation(self):
        self.fail_logins = 1
        self.after_failed_login = self.advance_main
        report = self.deploy(expected=1)
        self.assertEqual(len(report["attempts"]), 2)
        self.assertFalse(report["attempts"][-1]["retryable"])
        self.assertFalse(self.stores)

    def test_http_cache_prevents_discovery_publication_until_verified(self):
        self.overrides[ARTICLE] = (200, b"<html>cached error</html>", {})
        report = self.deploy(expected=1)
        self.assertEqual(len(report["attempts"]), 3)
        self.assertNotIn("rss.xml", self.stores)
        self.assertNotIn("index.html", self.stores)
        self.overrides.clear()
        self.deploy()
        self.assert_synced()


class WorkflowPublicationContractTests(unittest.TestCase):
    def test_serialization_and_paid_boundary(self):
        daily = (ROOT / ".github/workflows/daily-production.yml").read_text()
        cleanup = (ROOT / ".github/workflows/repository-cleanup.yml").read_text()
        deploy = (ROOT / ".github/workflows/deploy-posts.yml").read_text()
        self.assertIn("group: daily-production-main", daily)
        self.assertIn("group: daily-production-main", cleanup)
        self.assertIn("github.workflow == 'Deploy posts to rybalka.one' && 'daily-production-main' || 'deploy-posts-production'", deploy)
        self.assertIn("cancel-in-progress: false", deploy)
        self.assertIn("needs.gate.outputs.should_deploy == 'true'", daily)
        self.assertIn("needs.gate.outputs.should_run == 'true'", daily)
        self.assertNotIn("OPENAI_API_KEY", deploy)
        self.assertNotIn("continue-on-error", deploy)
        self.assertIn("python automation/scripts/deploy_posts.py", deploy)
        self.assertEqual(daily.count('- cron: "17 23 * * *"'), 1)
        self.assertIn("needs.deploy.result == 'success' || needs.deploy.result == 'skipped'", cleanup)


if __name__ == "__main__":
    unittest.main()
