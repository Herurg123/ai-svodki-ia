"""Offline replay of original Dec17 evidence using actual public entrypoints.

Run only on a fresh checkout with artifact 17073026568 downloaded. Fake
provider/HTTP transport is explicit; never use production API credentials.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "automation/scripts"
sys.path.insert(0, str(SCRIPTS))
import prepare_dec17_coverage_recovery as recovery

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
bundle = root / "automation/recovery/49956226974"
scenario = os.environ["DEC17_TEST_SCENARIO"]
calls = Path(os.environ["DEC17_TEST_CALLS"])

# Complete candidate object recovered from the original truncated response.
# This is a controlled synthetic positive, NOT proof of live source freshness.
raw = (bundle / "production-daily/coverage-audit-passes/07-unknown-output.txt").read_text()
pos = raw.index("[", raw.index('"candidates"')) + 1
titanium, _ = json.JSONDecoder().raw_decode(raw, pos)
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
        if name == "daily_ai_targeted_coverage_audit":
            assert count == 1 and self.client.max_retries == 0, "unexpected retry"
            assert kwargs["max_tool_calls"] == 1 and kwargs["max_output_tokens"] == 12000
            assert titanium["title"] in kwargs["input"], "original lead missing"
            output = [{"type": "web_search_call", "status": "completed", "id": "ws_offline_dec17",
                       "action": {"type": "search", "query": "controlled last-mile query",
                                  "sources": [{"type": "url", "url": titanium["primary_source"]["url"]}]}}]
            if scenario == "truncated":
                return Response("resp_dec17_offline_truncated", kwargs["model"], "incomplete", output, None, "max_output_tokens")
            payload = {"status": "complete_with_gaps", "error_message": None,
                       "direction_id": "general_coverage_gaps",
                       "candidates": [titanium] if scenario == "new_candidate" else [],
                       "rejections": [], "notes": "Синтетическое завершение для offline-проверки"}
            return Response("resp_dec17_offline_coverage", kwargs["model"], "completed", output, payload)
        if name != "daily_ai_editorial_digest" or scenario != "new_candidate" or count != 2 or self.client.max_retries != 0:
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
        digest["description"] = "NVIDIA приостановила поставки части ИИ-ускорителей в Китай, а Google представила Gemini Titanium для киберзащиты. Сокращённый обзор двух подтверждённых материалов."
        digest["image_prompt"] = "Изображение 16:9: «ИИ-Сводка на 17 декабря 2026».\nГлавные визуальные темы: поставки чипов, киберзащита.\nКомпозиция: два связанных мотива, без логотипов.\nСтиль: редакционная технологическая иллюстрация."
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
    assert not ARTIFACT.exists(), "Use a fresh checkout"
    scenario = os.environ.get("DEC17_TEST_SCENARIO", "no_candidates")
    assert scenario in {"no_candidates", "new_candidate", "truncated"}
    before = {name: recovery.digest(BUNDLE / name) for name in recovery.HASHES}
    assert before == recovery.HASHES
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp)
        (path / "sitecustomize.py").write_text(SHIM, encoding="utf-8")
        calls = path / "calls.jsonl"
        env = dict(os.environ, OPENAI_API_KEY="offline-test-key", OPENAI_TEXT_MODEL=recovery.MODEL,
                   DEC17_TEST_ROOT=str(ROOT), DEC17_TEST_CALLS=str(calls), DEC17_TEST_SCENARIO=scenario,
                   PYTHONPATH=os.pathsep.join([str(path), str(SCRIPTS)]), PIPELINE_MODE="full",
                   AI_DIGEST_PUBLICATION_DATE=DATE, AI_DIGEST_USAGE_DIR=str(STATE / "offline-test-usage"))
        env.pop("GH_TOKEN", None)
        env.pop("GITHUB_TOKEN", None)

        def run(script, *args, check=True, extra_env=None):
            return subprocess.run([sys.executable, str(SCRIPTS / script), *map(str, args)],
                                  cwd=ROOT, env={**env, **(extra_env or {})}, check=check)

        run("recover_digest_artifact.py", "--recovery-root", BUNDLE, "--target-dir", ARTIFACT,
            "--publication-date", DATE, "--timezone", "Europe/Moscow",
            "--image-target-dir", STATE / "image" / DATE, "--report", STATE / "recovery.json")
        site_path = ROOT / "automation/config/site.json"
        site = recovery.read(site_path)
        site["publication_hour"] = 6
        recovery.write(site_path, site)
        run("bootstrap_archive.py")
        run("validate_archive.py")
        run("prepare_dec17_coverage_recovery.py", "prepare")
        assert not calls.exists(), "Preparation made an unexpected model call"
        # Baseline (unmodified seven-slot contract) must still reject exhausted audit.
        duplicate = run("prepare_dec17_coverage_recovery.py", "prepare", check=False)
        assert duplicate.returncode != 0
        assert not calls.exists(), "Duplicate reservation made a provider call"
        completed = run("prepare_dec17_coverage_recovery.py", "complete", check=False)
        assert len(calls.read_text().splitlines()) == 1
        repeated = run("prepare_dec17_coverage_recovery.py", "complete", check=False)
        assert repeated.returncode != 0 and len(calls.read_text().splitlines()) == 1
        report = recovery.read(STATE / "coverage-audit.json")
        assert len(report["attempts"]) == 8
        assert report["attempts"][:7] == recovery.read(BUNDLE / "production-daily/coverage-audit.json")["attempts"]
        assert report["search_budget"]["completed_calls"] == 8
        assert all(recovery.digest(BUNDLE / name) == expected for name, expected in before.items())
        if scenario == "truncated":
            assert completed.returncode != 0 and report["audit_state"] == "completed_unusable"
            print("DEC17 TRUNCATED CONTROL: blocked, one synthetic search, no editor")
            return
        assert completed.returncode == 0 and report["audit_state"] == "completed_usable"
        assert report["api"]["historical_response_status"] == "partial"
        assert report["api"]["response_statuses"][-3:] == ["incomplete", "incomplete", "completed"]
        run("ensure_story_coverage.py", "--artifact-dir", ARTIFACT, "--archive", ROOT / "automation/archive/index.json",
            "--publication-date", DATE, "--model", recovery.MODEL, "--usual-total", "7", "--minimum-publishable", "1",
            "--maximum-audit-web-search-calls", "7", "--maximum-candidates", "20",
            "--maximum-selected-stories", "12", "--report", STATE / "coverage-audit.json",
            extra_env={"AI_DIGEST_DEC17_REUSE_ONLY": "true"})
        final = recovery.read(STATE / "coverage-audit.json")
        assert final["status"] == "ok" and final["prior_audit_reused"] is True, final
        assert final["search_budget"]["completed_calls"] == 8 and final["dec17_recovery"]["additional_completed_searches"] == 1
        assert len(final["api_diagnostic_paths"]) == 8
        stories = recovery.read(ARTIFACT / "stories.json")
        if scenario == "new_candidate":
            assert len(stories) == 2, stories
            assert len(calls.read_text().splitlines()) == 2
        else:
            assert len(stories) == 1 and len(calls.read_text().splitlines()) == 1
            assert recovery.digest(ARTIFACT / "editorial-output-raw.json") == before[DATE + "/editorial-output-raw.json"]
        run("normalize_digest_artifact.py", "--artifact-dir", ARTIFACT, "--report", ARTIFACT / "artifact-normalization.json")
        run("validate_digest_artifact.py", "--artifact-dir", ARTIFACT, "--report", ARTIFACT / "artifact-validation.json")
        from editorial_repair_guard import publication_safe
        publication_safe(ARTIFACT, STATE)
        assert all(recovery.digest(BUNDLE / name) == expected for name, expected in before.items())
        print("DEC17 ORIGINAL REPLAY:", scenario, "validated; one synthetic search; no paid API or image calls")


if __name__ == "__main__":
    main()
