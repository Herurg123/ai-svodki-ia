"""Real Dec14 recovery + Coverage + protected Editorial integration.

Run only in the incident validation job, on a fresh checkout with the original
Actions artifact downloaded. Synthetic HTTP metadata and a synthetic model
response exercise the unchanged validators; never use owner API credentials.
"""
from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPTS = ROOT / "automation/scripts"
sys.path.insert(0, str(SCRIPTS))
import prepare_dec14_reviewed_recovery as reviewed

DATE = reviewed.DATE
STATE = ROOT / "automation/preview/production-daily"
ARTIFACT = STATE.parent / DATE
BUNDLE = ROOT / "automation/recovery" / reviewed.RUN

SHIM = r'''
import html
import json
import os
from pathlib import Path
from types import SimpleNamespace
import openai
import source_freshness as freshness

root = Path(os.environ["DEC14_TEST_ROOT"])
manifest = json.loads((root / "automation/fixtures/dec14-reviewed-admissions.json").read_text())
axios_blocked = os.getenv("DEC14_TEST_AXIOS_BLOCKED") == "true"
expected_ids = ["cand-003"] if axios_blocked else ["cand-002", "cand-003"]
dates = {}
for row in manifest["candidates"]:
    for source in [row["primary_source"], *row["supporting_sources"]]:
        dates[source["url"]] = row["published_at"] or row["published_date"]

def fetch(url):
    if axios_blocked and url == manifest["candidates"][0]["primary_source"]["url"]:
        raise freshness.SourceFreshnessError("synthetic HTTP 403")
    if url not in dates:
        raise AssertionError("Unexpected test source HTTP request: " + url)
    return '<meta property="article:published_time" content="' + dates[url] + '">', url, 200

real_verify = freshness.verify_research_payload
def verify(research, **kwargs):
    return real_verify(research, fetcher=fetch)
freshness.verify_research_payload = verify

class Responses:
    def __init__(self, client):
        self._client = client

    def create(self, **kwargs):
        name = kwargs.get("text", {}).get("format", {}).get("name")
        log = Path(os.environ["DEC14_TEST_CALLS"])
        with log.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps({"schema": name, "max_retries": self._client.max_retries}) + "\n")
        if name != "daily_ai_editorial_digest" or self._client.max_retries != 0:
            raise AssertionError("Unexpected paid stage or retry allowance")
        if len(log.read_text().splitlines()) != 1:
            raise AssertionError("Unexpected second transport")
        research = json.loads((root / "automation/preview/2026-12-14/candidates.json").read_text())
        rows = [r for r in research["candidates"] if r["recommendation"] in {"include", "consider"}]
        assert [r["id"] for r in rows] == expected_ids, rows
        sources = [r["primary_source"] for r in rows]
        intro = ("<p>Сегодня публикуется сокращённый обзор одного подтверждённого материала. Он посвящён прозрачности использования искусственного интеллекта в издательском деле.</p>" if axios_blocked else "<p>Сегодня публикуется сокращённый обзор двух подтверждённых материалов. Они посвящены темпу развития моделей и прозрачности использования искусственного интеллекта в издательском деле.</p>")
        blocks = [intro,
                  "<h2>Мировые лидеры ИИ</h2>"]
        for row in rows:
            source = row["primary_source"]
            blocks.append("<h3>" + html.escape(row["title"]) + "</h3>")
            blocks.append("<p>" + html.escape(row["event_summary"]) + ' По данным <a href="' + html.escape(source["url"], quote=True) + '">' + html.escape(source["publisher"]) + "</a>.</p>")
            blocks.append("<p>" + html.escape(" ".join(row["verified_facts"]) + " " + row["limitations"]) + "</p>")
        policy = json.loads((root / "automation/config/editorial.json").read_text())
        conclusions = ("<h2>Что это значит</h2><ol><li>Для читателей важно явно указывать происхождение текстов.</li><li>Обращение не означает принятия новых обязательных правил издательскими площадками.</li><li>Платформы могут сообщать сведения об использовании ИИ в предлагаемом контенте.</li><li>При оценке новых правил следует отличать публичные предложения от фактически принятых обязательств.</li></ol>" if axios_blocked else "<h2>Что это значит</h2><ol><li>Сопоставление релизов требует прозрачной методики подсчёта.</li><li>Для читателей важно явно указывать происхождение текстов.</li><li>Публикация анализа не доказывает причинную связь между автоматизацией исследований и скоростью релизов.</li><li>Коллективное обращение не означает принятия новых обязательных правил издательскими площадками.</li></ol>")
        blocks.extend([conclusions, policy["dzen"]["html"]])
        title = "ИИ-Сводка на 14 декабря 2026"
        editorial = {
            "status": "ok", "error_message": None,
            "selected_candidate_ids": [r["id"] for r in rows],
            "excluded_candidate_ids": [r["id"] for r in research["candidates"] if r not in rows],
            "selection_summary": "Контрольный синтетический ответ для offline-проверки.",
            "diversity_overrides": [],
            "digest": {
                "status": "ok", "error_message": None, "date": "2026-12-14",
                "slug": "2026-12-14", "title": title,
                "description": ("Сокращённый обзор: коллектив писателей и переводчиков призвал издательские платформы явно обозначать тексты, созданные искусственным интеллектом, и отделять их от произведений, написанных людьми." if axios_blocked else "Сокращённый обзор: Axios представил анализ темпа выпуска моделей OpenAI и Anthropic, а коллектив писателей и переводчиков призвал издательские платформы обозначать тексты, созданные искусственным интеллектом."),
                "published_at": "2026-12-14T06:00:00+03:00", "author": "ИИ-Сводка",
                "cover_filename": "ai-digest-2026-12-14.jpg",
                "article_html": "".join(blocks),
                "image_prompt": "Изображение 16:9: «" + title + "».\nГлавные визуальные темы: модели ИИ, книги.\nКомпозиция: два связанных мотива.\nСтиль: редакционная технологическая иллюстрация.",
                "topics": (["генеративный ИИ", "маркировка", "литература", "издательский рынок", "авторство"] if axios_blocked else ["модели ИИ", "OpenAI", "Anthropic", "издательский рынок", "авторство"]),
                "sources": sources, "short_digest": True, "editorial_notes": [],
            },
        }
        return SimpleNamespace(id="resp-dec14-offline-only", model=kwargs["model"], status="completed", service_tier="default", usage={}, output=[], error=None, output_text=json.dumps(editorial, ensure_ascii=False), _transport={})

class Client:
    def __init__(self, **kwargs):
        self.max_retries = kwargs.get("max_retries", 2)
        self.responses = Responses(self)
    def with_options(self, *, max_retries):
        return Client(max_retries=max_retries)

openai.OpenAI = Client
'''

def main() -> None:
    assert BUNDLE.is_dir(), BUNDLE
    assert not ARTIFACT.exists(), "Use a fresh checkout, never a production workspace"
    assert not (STATE / f"editorial-repair-{DATE}.json").exists()
    before = {name: hashlib.sha256((BUNDLE / name).read_bytes()).hexdigest() for name in reviewed.HASHES}
    assert before == reviewed.HASHES
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp)
        (path / "sitecustomize.py").write_text(SHIM, encoding="utf-8")
        calls = path / "calls.jsonl"
        env = dict(os.environ, OPENAI_API_KEY="offline-test-key",
                   OPENAI_TEXT_MODEL="gpt-5.6-terra",
                   DEC14_TEST_ROOT=str(ROOT), DEC14_TEST_CALLS=str(calls),
                   PYTHONPATH=os.pathsep.join([str(path), str(SCRIPTS)]),
                   PIPELINE_MODE="full",
                   AI_DIGEST_PUBLICATION_DATE=DATE,
                   AI_DIGEST_USAGE_DIR=str(STATE / "offline-test-usage"))
        env.pop("GH_TOKEN", None)
        env.pop("GITHUB_TOKEN", None)

        def run(script, *args):
            subprocess.run([sys.executable, str(SCRIPTS / script), *map(str, args)],
                           cwd=ROOT, env=env, check=True)

        run("recover_digest_artifact.py", "--recovery-root", BUNDLE,
            "--target-dir", ARTIFACT, "--publication-date", DATE,
            "--timezone", "Europe/Moscow", "--image-target-dir", STATE / "image" / DATE,
            "--report", STATE / "recovery.json")
        # Match production's config and archive steps before admission.
        site_path = ROOT / "automation/config/site.json"
        site = json.loads(site_path.read_text())
        site["publication_hour"] = 6
        reviewed.write(site_path, site)
        run("bootstrap_archive.py")
        run("validate_archive.py")
        run("prepare_dec14_reviewed_recovery.py")
        assert not calls.exists(), "Admission made an unexpected model call"
        persisted = STATE / f"coverage-audit-merged-candidates-{DATE}.json"
        frozen = persisted.read_bytes()
        run("ensure_story_coverage.py", "--artifact-dir", ARTIFACT,
            "--archive", ROOT / "automation/archive/index.json",
            "--publication-date", DATE, "--model", "gpt-5.6-terra",
            "--usual-total", "7", "--minimum-publishable", "1",
            "--maximum-audit-web-search-calls", "7", "--maximum-candidates", "20",
            "--maximum-selected-stories", "12", "--report", STATE / "coverage-audit.json")
        assert len(calls.read_text().splitlines()) == 1
        assert persisted.read_bytes() == frozen
        report = reviewed.read(STATE / "coverage-audit.json")
        assert report["status"] == "ok" and report["prior_audit_reused"] is True, report
        assert report["editorial_completion_performed"] is True
        expected = ["cand-003"] if os.getenv("DEC14_TEST_AXIOS_BLOCKED") == "true" else ["cand-002", "cand-003"]
        assert [x["candidate_id"] for x in reviewed.read(ARTIFACT / "stories.json")] == expected
        run("normalize_digest_artifact.py", "--artifact-dir", ARTIFACT, "--report", ARTIFACT / "artifact-normalization.json")
        run("validate_digest_artifact.py", "--artifact-dir", ARTIFACT, "--report", ARTIFACT / "artifact-validation.json")
        from editorial_repair_guard import journal_state, publication_safe
        assert journal_state(STATE, DATE) == "validated"
        publication_safe(ARTIFACT, STATE)
        assert before == {name: hashlib.sha256((BUNDLE / name).read_bytes()).hexdigest() for name in reviewed.HASHES}
        assert (STATE / "dec14-original-editorial-raw.json").read_bytes() == (BUNDLE / DATE / "editorial-output-raw.json").read_bytes()
        assert len(calls.read_text().splitlines()) == 1
        print("DEC14 ORIGINAL REPLAY: validated, 1 synthetic editorial transport, 0 research/search/image calls, immutable original evidence")


if __name__ == "__main__":
    main()
