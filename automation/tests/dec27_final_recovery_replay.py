"""Public production entrypoints on the exact failed final Dec27 bundle.

All new responses and source HTTP metadata are synthetic, no paid requests.
Each matrix job has a fresh copy; no dispatch or publication from this test.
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
import recover_dec27_coverage as recovery
import recover_dec27_final as final

BUNDLE, STATE, ARTIFACT = recovery.paths(ROOT)
DATE = recovery.DATE
SHIM = r'''
import copy
import html
import json
import os
import socket
from pathlib import Path
from types import SimpleNamespace
import openai
import source_freshness as freshness

root = Path(os.environ["DEC27_TEST_ROOT"])
state = root / "automation/preview/production-daily"
artifact = state.parent / "2026-12-27"
bundle = root / "automation/recovery/52041968923"
scenario = os.environ["DEC27_TEST_SCENARIO"]
latest = root / "automation/recovery/52078421131"
calls = Path(os.environ["DEC27_TEST_CALLS"])

# Synthetic positive control, based on the saved candidate's schema only.
# It is not a real news item or live freshness proof.
original = json.loads((bundle / "production-daily/coverage-audit.json").read_text())
candidate = copy.deepcopy(original["attempts"][1]["candidates"][0])
candidate.pop("audit_direction", None)
source = {"title":"Контрольный выпуск модели для офлайн-теста",
          "publisher":"Контрольная лаборатория",
          "url":"https://example.com/dec27-offline-control/model-release"}
candidate.update(
    title="Контрольная лаборатория выпустила тестовую модель ИИ",
    organization="Контрольная лаборатория", published_date="2026-12-26",
    published_at="2026-12-26T12:00:00+03:00", time_precision="datetime",
    topic="Контрольный выпуск модели ИИ", event_type="product_launch",
    keywords=["ИИ","модели","тестирование","инференс","оценка качества"],
    geography="world", category="technology", source_type="official",
    primary_source=source, supporting_sources=[],
    event_summary="Синтетическое событие: лаборатория представила контрольную модель и опубликовала описание её тестирования.",
    verified_facts=["Контрольный материал датирован 26 декабря.", "Контрольная модель сопровождается описанием методики оценки."],
    significance="Контрольный положительный пример проверяет обработку новой модели в редакционном окне.",
    significance_score=4, limitations="Это синтетический сценарий, не реальная публикация.",
    archive_status="none", archive_reason="Уникальная контрольная запись.",
    verification_notes="Синтетический контроль источника и даты.",
    freshness_reason="Контрольное событие внутри редакционного окна.",
    event_date="2026-12-26", event_at="2026-12-26T12:00:00+03:00",
    event_time_precision="datetime", event_origin_url=source["url"],
    event_evidence_kind="official_research",
    event_date_evidence="Синтетическая публикация 26 декабря 2026 года."
)
base = json.loads((bundle / "2026-12-27/candidates.json").read_text())
dates = {}
for row in [*base["candidates"], candidate, *original["attempts"][1]["candidates"]]:
    for src in [row["primary_source"], *row.get("supporting_sources", [])]:
        dates[src["url"]] = row.get("published_at") or (row["published_date"] + "T12:00:00+03:00")
def fetch(url):
    if url == 'https://apnews.com/article/3d10f19c663c16ac63dac554bcf4830f' or (scenario == 'blocked' and url == source['url']):
        from urllib.error import HTTPError
        raise HTTPError(url, 403, 'Forbidden', {}, None)
    if url not in dates:
        raise AssertionError("Unexpected offline HTTP: " + url)
    return '<meta property="article:published_time" content="' + dates[url] + '">', url, 200
real_verify = freshness.verify_research_payload
def verify(research, **kwargs):
    return real_verify(research, fetcher=fetch)
freshness.verify_research_payload = verify
def forbidden(*args, **kwargs):
    raise AssertionError("Unexpected network transport")
socket.socket.connect = forbidden
socket.create_connection = forbidden

class Response:
    def __init__(self, identity, model, output, payload, meter=0, cap=8000):
        self.id = identity
        self.model = model
        self.status = "completed"
        self.raw_output = output
        self.output = [SimpleNamespace(**item) for item in output]
        self.output_text = json.dumps(payload, ensure_ascii=False)
        self.usage = {"input_tokens":100, "output_tokens":100, "total_tokens":200}
        self.incomplete_details = None
        self.error = None
        self.service_tier = "default"
        self.meter = meter
        self.cap = cap
    def model_dump(self, **kwargs):
        return {"id":self.id,"model":self.model,"status":self.status,
                "output":self.raw_output,"output_text":self.output_text,"usage":self.usage,
                "incomplete_details":None,"error":None,"max_output_tokens":self.cap,
                "tool_usage":{"web_search":{"num_requests":self.meter}}}

class Responses:
    def __init__(self, client):
        self.client = client
        self._client = client
    def create(self, **kwargs):
        name = kwargs.get("text", {}).get("format", {}).get("name")
        prompt = kwargs.get("input", "")
        with calls.open("a", encoding="utf-8") as stream:
            stream.write(json.dumps({"schema":name,"max_retries":self.client.max_retries,
                "tool_cap":kwargs.get("max_tool_calls"),"sentinel":"Версия sentinel:" in str(prompt)}) + "\n")
        count = len(calls.read_text().splitlines())
        assert self.client.max_retries == 0
        if name == "daily_ai_targeted_coverage_audit":
            assert kwargs["max_tool_calls"] == 1
            assert "Идентификатор направления: general_coverage_gaps" in prompt
            assert count == 1
            if scenario == "unknown":
                assert count == 1
                raise TimeoutError("synthetic unknown outcome")
            assert ("Версия sentinel:" in prompt) == (scenario != "baseline")
            query = "controlled general AI news" if scenario == "baseline" else "latest major artificial intelligence news"
            output = [{"id":"ws_offline_1","type":"web_search_call","status":"completed",
                        "action":{"type":"search","query":query,"sources":[]}},
                      {"id":"nav_offline_1","type":"web_search_call","status":"completed",
                        "action":{"type":"open_page","url":source["url"]}}]
            meter = 1
            if scenario == "overrun":
                output.append({"id":"ws_offline_2","type":"web_search_call","status":"completed",
                               "action":{"type":"search","query":"forbidden second search","sources":[]}})
                meter = 2
            rows = [candidate] if scenario in {"positive", "blocked"} else []
            if scenario == "baseline":
                raw = json.loads((latest / "production-daily/dec27-send-1-raw.json").read_text())
                output_text = next(c["text"] for item in raw["output"] if item["type"] == "message" for c in item["content"] if c["type"] == "output_text")
                response = Response(raw["id"], raw["model"], raw["output"], json.loads(output_text), 1)
                response.model_dump = lambda **kwargs: raw
                return response
            payload = {"status":"complete_with_gaps","direction_id":"general_coverage_gaps",
                       "error_message":None,"candidates":rows,"rejections":[],"notes":"Synthetic offline control."}
            output.append({"id":"message","type":"message","status":"completed",
                           "content":[{"type":"output_text","text":json.dumps(payload,ensure_ascii=False)}]})
            return Response("resp_dec27_offline_coverage_"+str(count),kwargs["model"],output,payload,meter)
        assert scenario in {"positive","baseline"} and name == "daily_ai_editorial_digest" and count == 2, name
        if scenario == "baseline":
            raw = json.loads((latest / "production-daily/editorial-repair-2026-12-27.response.json").read_text())["response"]
            return Response(raw["id"], raw["model"], [], json.loads(raw["output_text"]))
        research = json.loads((artifact / "candidates.json").read_text())
        rows = [r for r in research["candidates"] if r.get("title") == candidate["title"]
                and r.get("recommendation") in {"include","consider"}]
        assert len(rows) == 1, "synthetic positive failed normal admission"
        row = rows[0]
        selected = [row["id"]]
        editorial = json.loads((bundle / "2026-12-27/editorial-output-raw.json").read_text())
        editorial.update(status="ok", error_message=None, selected_candidate_ids=selected,
            excluded_candidate_ids=[r["id"] for r in research["candidates"] if r["id"] not in selected],
            selection_summary="Контрольный синтетический ответ.", diversity_overrides=[])
        digest = editorial["digest"]
        block = "<p>Контрольный выпуск модели позволяет проверить штатный путь формирования короткой сводки. Этот пример проверяет сохранение источника при редакционной обработке.</p>"
        block += "<h2>Мировые лидеры ИИ</h2><h3>" + html.escape(row["title"]) + "</h3>"
        block += '<p>По данным <a href="' + html.escape(source["url"],quote=True) + '">' + html.escape(source["publisher"]) + "</a>, контрольная модель сопровождается описанием методики тестирования.</p>"
        block += "<p>" + html.escape(row["event_summary"] + " " + row["significance"]) + "</p>"
        block += "<h2>Что это значит</h2><ol><li>Проверяется полнота штатной редакционной цепочки.</li><li>Проверяется связь выбранного кандидата с его источником.</li><li>Проверяется допуск только подтверждённых кандидатов.</li><li>Проверяется отсутствие лишнего платного запроса.</li></ol>"
        block += '<h2>Все ИИ-Сводки</h2><p><a href="https://dzen.ru/suite/7971db4c-2a4e-449f-b8bf-c3907486d6f1">Архив ИИ-Сводок</a></p>'
        digest.update(status="ok",error_message=None,cover_filename="ai-digest-2026-12-27.png",
            description="Контрольная лаборатория представила синтетическую модель искусственного интеллекта для проверки полного редакционного конвейера. Пример проверяет отбор новости и связь с источником.",
            article_html=block,topics=["ИИ","Модели","Тестирование","Инференс","Оценка качества"],sources=[source],
            short_digest=True,editorial_notes=[{"type":"low_news_volume","area":"candidate_selection","message":"Контрольный короткий выпуск."}],
            image_prompt="Изображение 16:9: «ИИ-Сводка на 27 декабря 2026».\nГлавные визуальные темы: тестирование модели.\nКомпозиция: один вычислительный модуль.\nСтиль: редакционная технологическая иллюстрация.")
        return Response("resp_dec27_offline_editorial",kwargs["model"],[],editorial)

class Client:
    def __init__(self, **kwargs):
        self.max_retries = kwargs.get("max_retries",2)
        self.responses = Responses(self)
    def with_options(self, *, max_retries):
        return Client(max_retries=max_retries)

openai.OpenAI = Client
'''


def require_detached_worktree() -> None:
    # This historical replay intentionally writes local working inputs. Never
    # run it against the operator's ordinary checkout or a branch checkout.
    top = subprocess.check_output(["git", "rev-parse", "--show-toplevel"],
                                  cwd=ROOT, text=True).strip()
    detached = subprocess.run(["git", "symbolic-ref", "-q", "HEAD"],
                              cwd=ROOT, capture_output=True).returncode
    assert Path(top).resolve() == ROOT.resolve()
    assert (ROOT / ".git").is_file() and detached == 1, (
        "Dec27 replay requires a disposable detached linked git worktree")


def install_frozen_archive() -> Path:
    # Only the test worktree receives this immutable input. The original
    # artifact's 94-file manifest has already been checked by verify_latest.
    # Do not regenerate the historical archive from today's RSS/content.
    from editorial_repair_guard import canonical_sha256

    source = final.latest(ROOT) / "production-daily"
    snapshot = source / f"editorial-repair-{DATE}.archive.json"
    journal = recovery.read(source / f"editorial-repair-{DATE}.json")
    assert canonical_sha256(recovery.read(snapshot)) == journal["archive_sha256"]
    target = ROOT / "automation/archive/index.json"
    assert not target.is_symlink() and target.resolve() == target
    target.write_bytes(snapshot.read_bytes())
    # Exercise the unchanged production seal check against the restored input.
    final.verify_archive(ROOT)
    return target


def main():
    require_detached_worktree()
    scenario = sys.argv[1]
    assert scenario in {"baseline", "positive", "zero", "blocked", "unknown", "overrun"}
    final.unpack(ROOT)
    report_before, _, _ = final.verify_latest(ROOT)
    original = recovery.verify_bundle(BUNDLE)
    assert not ARTIFACT.exists()
    with tempfile.TemporaryDirectory() as temp:
        path = Path(temp)
        (path / "sitecustomize.py").write_text(SHIM, encoding="utf-8")
        calls = path / "calls.jsonl"
        env = dict(os.environ, OPENAI_API_KEY="offline-test-key", OPENAI_TEXT_MODEL=recovery.MODEL,
                   DEC27_TEST_ROOT=str(ROOT), DEC27_TEST_CALLS=str(calls), DEC27_TEST_SCENARIO=scenario,
                   PYTHONPATH=os.pathsep.join([str(path),str(SCRIPTS)]),PIPELINE_MODE="full",
                   AI_DIGEST_PUBLICATION_DATE=DATE,AI_DIGEST_USAGE_DIR=str(STATE / "usage-events"))
        env.pop("GH_TOKEN",None)
        env.pop("GITHUB_TOKEN",None)
        def run(script,*args,check=True,**kwargs):
            return subprocess.run([sys.executable,str(SCRIPTS / script),*map(str,args)],
                                  cwd=ROOT,env=env,check=check,**kwargs)
        run("recover_digest_artifact.py","--recovery-root",BUNDLE,"--target-dir",ARTIFACT,
            "--publication-date",DATE,"--timezone","Europe/Moscow",
            "--image-target-dir",STATE / "image" / DATE,"--report",STATE / "recovery.json")
        site_path=ROOT / "automation/config/site.json"
        site=recovery.read(site_path)
        site["publication_hour"]=6
        recovery.write(site_path,site)
        archive_path = install_frozen_archive()
        run("validate_archive.py")
        script = "recover_dec27_coverage.py" if scenario == "baseline" else "recover_dec27_final.py"
        if scenario != "baseline":
            # Independent negative control: a valid-shaped but changed archive
            # must still be rejected by the real production prepare entrypoint.
            # Restore exact original bytes afterwards, never weaken the guard.
            frozen_bytes = archive_path.read_bytes()
            drifted = recovery.read(archive_path)
            drifted["items"][0]["summary"] += " [offline archive drift]"
            try:
                recovery.write(archive_path, drifted)
                rejected = run(script,"prepare",check=False,capture_output=True,text=True)
                assert rejected.returncode != 0, rejected.stdout
                assert "содержимое архива изменилось после предыдущей редакторской попытки" in rejected.stderr, rejected.stderr
                assert not (STATE / final.RESERVATION).exists()
                assert not (STATE / "dec27-final-previous-evidence.zip").exists()
                assert not calls.exists()
                print("DEC27 ARCHIVE DRIFT BLOCKED before reservation; real API calls=0")
            finally:
                archive_path.write_bytes(frozen_bytes)
            final.verify_archive(ROOT)
            # Tampering with the prior paid response must block before reservation.
            proof = final.latest(ROOT) / "production-daily/dec27-send-1-raw.json"
            content = proof.read_bytes()
            try:
                proof.write_bytes(content+b" ")
                assert run(script,"prepare",check=False).returncode != 0
                assert not (STATE / final.RESERVATION).exists()
            finally:
                proof.write_bytes(content)
        run(script,"prepare")
        assert run(script,"prepare",check=False).returncode != 0
        assert not calls.exists()
        code=run(script,"continue",check=False).returncode
        report=recovery.read(STATE / "coverage-audit.json")
        records=[json.loads(line) for line in calls.read_text().splitlines()] if calls.exists() else []
        search=[r for r in records if r["schema"]=="daily_ai_targeted_coverage_audit"]
        editor=[r for r in records if r["schema"]=="daily_ai_editorial_digest"]
        assert len(records)==len(search)+len(editor), records
        assert len(search)==1 and all(r["max_retries"]==0 and r["tool_cap"]==1 for r in search), records
        print("REPLAY_RESULT", json.dumps({"scenario":scenario,"exit":code,
            "status":report.get("status"),"error":report.get("error"),
            "audit_error":report.get("audit_error"),"guard":report.get("editorial_repair_guard"),
            "pool":report.get("candidate_pool_after"),"transports":records}, ensure_ascii=False))
        assert len(editor)==(1 if scenario in {"positive","baseline"} else 0), records
        assert report["attempts"][:7]==original["attempts"]
        if scenario == "baseline":
            assert code!=0 and report["status"]=="error" and report["search_budget"]["completed_calls"]==6
            assert report["candidate_pool_after"]["total"]==1
            assert not search[0]["sentinel"]
            assert not (ARTIFACT / "stories.json").exists()
        else:
            assert search[0]["sentinel"]
            assert report["attempts"][:8]==report_before["attempts"]
            assert report["dec27_final_recovery"]["new_wire_sends"]==1
            assert report["dec27_recovery"]["historical_attempts_refunded"]==0
            assert report["dec27_recovery"]["new_wire_sends"]==2
            assert (STATE / "dec27-final-previous-evidence.zip").is_file()
            import zipfile
            with zipfile.ZipFile(STATE / "dec27-final-previous-evidence.zip") as evidence:
                source=final.latest(ROOT)
                assert set(evidence.namelist()) == {p.relative_to(source).as_posix() for p in source.rglob("*") if p.is_file()}
                assert all(evidence.read(name)==(source/name).read_bytes() for name in evidence.namelist())
            if scenario=="positive":
                assert code==0 and report["status"]=="ok", report.get("error")
                assert len(recovery.read(ARTIFACT / "stories.json"))==1
                run("normalize_digest_artifact.py","--artifact-dir",ARTIFACT,"--report",ARTIFACT / "artifact-normalization.json")
                run("validate_digest_artifact.py","--artifact-dir",ARTIFACT,"--report",ARTIFACT / "artifact-validation.json")
                from editorial_repair_guard import publication_safe
                publication_safe(ARTIFACT,STATE)
            elif scenario in {"zero","blocked"}:
                assert code==0 and report["status"]=="editorial_stop", report.get("error")
                assert report["search_budget"]["completed_calls"]==7
                assert report["search_budget"]["response_attempts"]==9
                assert not (ARTIFACT / "stories.json").exists()
                assert not (STATE / f"editorial-repair-{DATE}.json").exists()
                from editorial_repair_guard import publication_safe, EditorialRepairError
                try:
                    publication_safe(ARTIFACT,STATE)
                except EditorialRepairError:
                    pass
                else:
                    raise AssertionError("zero pool must never admit publication")
            else:
                assert code!=0 and report["audit_status"] not in {"complete","complete_with_gaps"}
                assert not (ARTIFACT / "stories.json").exists()
            assert run(script,"continue",check=False).returncode != 0
            assert len(calls.read_text().splitlines())==len(records)
        assert recovery.verify_bundle(BUNDLE)==original
        assert final.verify_latest(ROOT)[0]==report_before
        assert archive_path.read_bytes() == (
            final.latest(ROOT) / "production-daily" / f"editorial-repair-{DATE}.archive.json").read_bytes()
        print("DEC27 FINAL RECOVERY VERIFIED",scenario,"search sends",len(search),"editor",len(editor),
              "status",report["status"],"original preserved; real API calls=0")

if __name__=="__main__":
    main()
