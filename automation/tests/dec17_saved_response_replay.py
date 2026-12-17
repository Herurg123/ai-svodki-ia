"""Exact second recovery bundle with zero search transport, synthetic editor/HTTP."""
from __future__ import annotations
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "automation/scripts"
sys.path.insert(0, str(SCRIPTS))
import replay_dec17_saved_coverage as recovery

DATE = recovery.DATE
BUNDLE, STATE, ARTIFACT = recovery.locations(ROOT)
SHIM = r'''
import html
import json
import os
from pathlib import Path
from types import SimpleNamespace
import openai
import source_freshness as freshness

root = Path(os.environ["DEC17_TEST_ROOT"])
state = root / "automation/preview/production-daily"
artifact = state.parent / "2026-12-17"
bundle = root / "automation/recovery/49991331954"
scenario = os.environ["DEC17_TEST_SCENARIO"]
calls = Path(os.environ["DEC17_TEST_CALLS"])

# Complete candidate object recovered from the original truncated response.
# This is a controlled synthetic positive, NOT proof of live source freshness.
raw = (bundle / "production-daily/coverage-audit-passes/08-unknown-output.txt").read_text()
titanium = next(row for row in json.loads(raw)["candidates"] if row["recommendation"] == "consider")
base = json.loads((bundle / "2026-12-17/candidates.json").read_text())
dates = {}
for row in [*base["candidates"], titanium]:
    for source in [row["primary_source"], *row.get("supporting_sources", [])]:
        dates[source["url"]] = row.get("published_at") or (row["published_date"] + "T12:00:00+00:00")

def fetch(url):
    if url not in dates:
        raise AssertionError("Unexpected offline HTTP: " + url)
    return '<meta property="article:published_time" content="' + dates[url] + '">', url, 200
real_verify = freshness.verify_research_payload
def verify(research, **kwargs):
    return real_verify(research, fetcher=fetch)
freshness.verify_research_payload = verify

class Response:
    def __init__(self, identity, model, status, output, payload, reason=None):
        self.id = identity
        self.model = model
        self.status = status
        self.raw_output = output
        self.output = [SimpleNamespace(**item) for item in output]
        self.output_text = json.dumps(payload, ensure_ascii=False) if payload is not None else '{"status":"complete"'
        self.usage = {"input_tokens": 100, "output_tokens": 100, "total_tokens": 200}
        self.incomplete_details = {"reason": reason} if reason else None
        self.error = None
        self.service_tier = "default"
    def model_dump(self):
        return {"id": self.id, "model": self.model, "status": self.status,
                "output": self.raw_output, "output_text": self.output_text, "usage": self.usage,
                "incomplete_details": self.incomplete_details, "error": None}

class Responses:
    def __init__(self, client):
        self.client = client
        self._client = client
    def create(self, **kwargs):
        name = kwargs.get("text", {}).get("format", {}).get("name")
        with calls.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps({"schema": name, "max_retries": self.client.max_retries,
                "tool_cap": kwargs.get("max_tool_calls"), "output_limit": kwargs.get("max_output_tokens")}) + "\n")
        count = len(calls.read_text().splitlines())
        if name != "daily_ai_editorial_digest" or count != 1 or self.client.max_retries != 0:
            raise AssertionError("Unexpected provider transport: " + str(name))
        research = json.loads((artifact / "candidates.json").read_text())
        rows = [r for r in research["candidates"] if r.get("title") == titanium["title"] and r.get("recommendation") in {"include", "consider"}]
        assert len(rows) == 1, "new candidate failed normal admission"
        row = rows[0]
        source = row["primary_source"]
        editorial = json.loads((bundle / "2026-12-17/editorial-output-raw.json").read_text())
        selected = ["cand-008", row["id"]]
        editorial["selected_candidate_ids"] = selected
        editorial["excluded_candidate_ids"] = [r["id"] for r in research["candidates"] if r["id"] not in selected]
        editorial["selection_summary"] = "Контрольный синтетический ответ для offline-проверки."
        digest = editorial["digest"]
        block = "<h3>" + html.escape(row["title"]) + "</h3>"
        block += "<p>" + html.escape(row["event_summary"]) + ' По данным <a href="' + html.escape(source["url"], quote=True) + '">' + html.escape(source["publisher"]) + "</a>.</p>"
        block += "<p>" + html.escape(" ".join(row["verified_facts"]) + " " + row["limitations"]) + "</p>"
        assert "<h2>Что это значит</h2>" in digest["article_html"]
        digest["article_html"] = digest["article_html"].replace("<h2>Что это значит</h2>", block + "<h2>Что это значит</h2>", 1)
        digest["sources"].append(source)
        digest["description"] = "NVIDIA приостановила поставки части ИИ-ускорителей в Китай, а OpenAI предложила создать федеральное агентство по регулированию ИИ. Сокращённый обзор двух подтверждённых материалов."
        digest["image_prompt"] = "Изображение 16:9: «ИИ-Сводка на 17 декабря 2026».\nГлавные визуальные темы: поставки чипов, регулирование ИИ.\nКомпозиция: два связанных мотива, без логотипов.\nСтиль: редакционная технологическая иллюстрация."
        return Response("resp_dec17_offline_editorial", kwargs["model"], "completed", [], editorial)

class Client:
    def __init__(self, **kwargs):
        self.max_retries = kwargs.get("max_retries", 2)
        self.responses = Responses(self)
    def with_options(self, *, max_retries):
        return Client(max_retries=max_retries)

openai.OpenAI = Client
'''

def main():
    before = {name: recovery.digest(BUNDLE / name) for name in recovery.HASHES}
    assert before == recovery.HASHES
    assert not ARTIFACT.exists()
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp)
        (path / "sitecustomize.py").write_text(SHIM, encoding="utf-8")
        calls = path / "calls.jsonl"
        env = dict(os.environ, OPENAI_API_KEY="offline-test-key", OPENAI_TEXT_MODEL=recovery.original.MODEL,
                   DEC17_TEST_ROOT=str(ROOT), DEC17_TEST_CALLS=str(calls), DEC17_TEST_SCENARIO="new_candidate",
                   PYTHONPATH=os.pathsep.join([str(path), str(SCRIPTS)]), PIPELINE_MODE="full",
                   AI_DIGEST_PUBLICATION_DATE=DATE, AI_DIGEST_USAGE_DIR=str(STATE / "offline-test-usage"),
                   AI_DIGEST_DEC17_REUSE_ONLY="true")
        env.pop("GH_TOKEN", None)
        env.pop("GITHUB_TOKEN", None)
        def run(script, *args, check=True):
            return subprocess.run([sys.executable, str(SCRIPTS / script), *map(str, args)],
                                  cwd=ROOT, env=env, check=check)
        run("recover_digest_artifact.py", "--recovery-root", BUNDLE, "--target-dir", ARTIFACT,
            "--publication-date", DATE, "--timezone", "Europe/Moscow",
            "--image-target-dir", STATE / "image" / DATE, "--report", STATE / "recovery.json")
        site_path = ROOT / "automation/config/site.json"
        site = recovery.read(site_path)
        site["publication_hour"] = 6
        recovery.write(site_path, site)
        run("bootstrap_archive.py")
        run("validate_archive.py")
        run("replay_dec17_saved_coverage.py")
        assert not calls.exists(), "replay contacted provider"
        assert run("replay_dec17_saved_coverage.py", check=False).returncode != 0
        assert not calls.exists()
        report = recovery.read(STATE / "coverage-audit.json")
        assert report["audit_state"] == "completed_usable"
        assert report["search_budget"]["completed_calls"] == 8
        assert report["dec17_recovery"]["replay_new_searches"] == 0
        assert len(report["attempts"]) == 8 and len(report["api_attempts"]) == 8
        assert report["attempts"][:7] == recovery.read(BUNDLE / recovery.ORIGINAL)["attempts"]
        assert recovery.digest(STATE / "dec17-rejected-eighth-coverage-audit.json") == before[recovery.FAILED]
        run("ensure_story_coverage.py", "--artifact-dir", ARTIFACT, "--archive", ROOT / "automation/archive/index.json",
            "--publication-date", DATE, "--model", recovery.original.MODEL, "--usual-total", "7", "--minimum-publishable", "1",
            "--maximum-audit-web-search-calls", "7", "--maximum-candidates", "20",
            "--maximum-selected-stories", "12", "--report", STATE / "coverage-audit.json")
        final = recovery.read(STATE / "coverage-audit.json")
        assert final["status"] == "ok" and final["prior_audit_reused"] is True, final
        assert final["search_budget"]["completed_calls"] == 8 and final["dec17_recovery"]["replay_new_searches"] == 0
        assert len(final["api_diagnostic_paths"]) == 8
        assert len(recovery.read(ARTIFACT / "stories.json")) == 2
        assert len(calls.read_text().splitlines()) == 1
        run("normalize_digest_artifact.py", "--artifact-dir", ARTIFACT, "--report", ARTIFACT / "artifact-normalization.json")
        run("validate_digest_artifact.py", "--artifact-dir", ARTIFACT, "--report", ARTIFACT / "artifact-validation.json")
        from editorial_repair_guard import publication_safe
        publication_safe(ARTIFACT, STATE)
        assert all(recovery.digest(BUNDLE / name) == expected for name, expected in before.items())
        print("DEC17 SAVED RESPONSE REPLAY: exact original validated, zero search transports, one synthetic editor, original hashes unchanged")


if __name__ == "__main__":
    main()
