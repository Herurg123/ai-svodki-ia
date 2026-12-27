"""One final, hash-bound Dec27 continuation. No replay of either paid search or
the previous empty-pool editorial intent. Old evidence remains immutable.
"""
from __future__ import annotations

import copy
import hashlib
import os
import shutil
import sys
import zipfile
from pathlib import Path

import recover_dec27_coverage as first
from dec27_recovery_scope import DATE, RUN, ARTIFACT, MODEL, SCOPE, RecoveryScope, require, digest, read, write, verify_bundle

LAST_RUN = "52078421131"
LAST_ARTIFACT = 17963112457
LAST_MANIFEST = "1b6459290fe195a208562dacf5ec1c0c92468ea71c410677a32f7dd20d9040f0"
LAST_REPORT = "72feaa61e1147cc6a455d70948d21e836eb6fdba50ed0410bd99308752d4e961"
RESERVATION = "dec27-final-recovery-reservation.json"


def latest(root: Path) -> Path:
    return root / "automation/recovery" / LAST_RUN


def manifest(path: Path) -> tuple[int, str]:
    files = sorted(p.relative_to(path).as_posix() for p in path.rglob("*") if p.is_file())
    return len(files), hashlib.sha256("".join(f"{digest(path / p)}  {p}\n" for p in files).encode()).hexdigest()


def verify_latest(root: Path) -> tuple[dict, dict, dict]:
    source = latest(root)
    require(manifest(source) == (94, LAST_MANIFEST), "не совпадает точный набор из 94 файлов последнего запуска")
    state = source / "production-daily"
    report_path = state / "coverage-audit.json"
    require(digest(report_path) == LAST_REPORT, "изменён последний отчёт Coverage")
    report = read(report_path)
    budget = report["search_budget"]
    proof = report["dec27_recovery"]
    send = read(state / "dec27-send-1-validated.json")
    require(report["status"] == "error" and report["audit_state"] == "completed_usable"
            and report["audit_status"] == "complete_with_gaps"
            and set(report["checked_directions"]) == set(report["required_directions"])
            and len(report["attempts"]) == budget["response_attempts"] == 8
            and budget["completed_calls"] == 6 and budget["remaining_calls"] == 1
            and budget["maximum_calls"] == 7 and not budget["provider_overrun"]
            and proof["new_wire_sends"] == proof["new_confirmed_searches"] == proof["new_validated_responses"] == 1
            and proof["historical_attempts_refunded"] == 0
            and proof["wire_attempts"] == [send]
            and send["wire_send"] == 1 and not send["sentinel"] and send["validated"]
            and send["provider_search_count"] == send["observed_completed_searches"] == 1
            and digest(state / "dec27-send-1-raw.json") == send["raw_sha256"],
            "не доказан ровно один завершённый дополнительный поиск")
    original, _, _ = first.paths(root)
    old = verify_bundle(original)
    require(report["attempts"][:7] == old["attempts"], "изменились семь исторических попыток")
    journal = read(state / f"editorial-repair-{DATE}.json")
    response = read(state / f"editorial-repair-{DATE}.response.json")
    output = read(source / DATE / "editorial-output-raw.json")
    freshness = read(state / f"source-freshness-{DATE}.json")
    merged = read(state / f"coverage-audit-merged-candidates-{DATE}.json")
    final = read(source / DATE / "candidates.json")
    run = freshness["runs"][-1]
    require(journal["state"] == "response_saved" and journal["response_sha256"] == response["response_sha256"]
            and journal["intent_sha256"] == response["intent_sha256"]
            and response["response"]["status"] == "completed"
            and not response["response"]["error"]
            and __import__("json").loads(response["response"]["output_text"]) == output
            and output["status"] == "error" and output["selected_candidate_ids"] == []
            and output["digest"]["article_html"] == ""
            and journal["validated_editorial_sha256"] is None
            and run["eligible_before"] == 1 and run["eligible_after"] == 0
            and run["paid_api_calls"] == run["web_search_operations"] == 0
            and merged["search_window"] == final["search_window"] == run["search_window"]
            and not any(x["recommendation"] in {"include", "consider"} for x in final["candidates"]),
            "предыдущий редакторский ответ не доказан как завершённая остановка пустого пула")
    rows = [x for x in merged["candidates"] if x["recommendation"] in {"include", "consider"}]
    require(len(rows) == 1, "не совпадает прежний пул")
    row = rows[0]
    rejected = [x for x in final["candidates"] if x["id"] == row["id"]]
    records = [x for x in run["candidates"] if x.get("candidate_id") == row["id"]]
    require(len(rejected) == len(records) == 1 and rejected[0]["recommendation"] == "exclude"
            and records[0]["status"] == "excluded_unverified_freshness"
            and len(records[0]["sources"]) == 1
            and records[0]["sources"][0]["url"] == row["primary_source"]["url"]
            and "HTTP Error 403" in records[0]["sources"][0]["error"],
            "не совпадает отказ проверки свежести")
    return report, row, rejected[0]


def unpack(root: Path) -> None:
    source = latest(root)
    require(manifest(source) == (94, LAST_MANIFEST), "последний артефакт изменён")
    original, _, _ = first.paths(root)
    require(not original.exists(), "исходный каталог уже существует")
    original.mkdir(parents=True)
    with zipfile.ZipFile(source / "production-daily/dec27-original-evidence.zip") as archive:
        require(len(archive.namelist()) == 78 and len(set(archive.namelist())) == 78, "неверный вложенный ZIP")
        for info in archive.infolist():
            name = Path(info.filename)
            require(not name.is_absolute() and ".." not in name.parts and not info.is_dir(), "недопустимый путь ZIP")
            target = original / name
            target.parent.mkdir(parents=True, exist_ok=True)
            with target.open("xb") as stream:
                stream.write(archive.read(info))
    verify_latest(root)


def verify_archive(root: Path) -> None:
    # The canonical Editorial Repair seal deliberately ignores the top-level
    # generated_at timestamp, which bootstrap_archive regenerates on every run.
    # All other metadata and all ordered archive rows must match exactly.
    from editorial_repair_guard import _archive_semantic_value, canonical_sha256
    current = read(root / "automation/archive/index.json")
    saved = read(latest(root) / f"production-daily/editorial-repair-{DATE}.archive.json")
    journal = read(latest(root) / f"production-daily/editorial-repair-{DATE}.json")
    require(canonical_sha256(saved) == journal["archive_sha256"]
            and _archive_semantic_value(current) == saved,
            "содержимое архива изменилось после предыдущей редакторской попытки")


def prior_plan(report: dict) -> dict:
    # Derived working plan, NOT a change to the original report. The previously
    # logged count of one was before the authoritative Source Freshness gate.
    prior = copy.deepcopy(report)
    prior["candidate_pool_after"] = {"total": 0, "world": 0, "russia": 0}
    # This is a new working Coverage plan, not an edited historical report.
    # verify_latest proves the old journal is response_saved, the provider
    # completed its empty-pool response, and there is no publication. The
    # original report and pending flags are retained byte-for-byte in the
    # evidence archive. Do not present them as a legacy ambiguous admission
    # for the NEW nonempty research input; no old intent is retried.
    prior["dec27_previous_editorial"] = {
        "source_run_id": LAST_RUN,
        "source_report_sha256": LAST_REPORT,
        "state": "response_saved_empty_pool",
        "original_flags": {k: v for k, v in report.items() if k.startswith("editorial_")},
    }
    for key in ("editorial_rerun_required", "editorial_rerun_performed",
                "editorial_completion_required", "editorial_completion_performed"):
        prior.pop(key, None)
    return prior


def prepare(root: Path) -> None:
    report, _, _ = verify_latest(root)
    _, state, artifact, _ = first.validate_recovery(root)
    source = latest(root)
    require(not (state / RESERVATION).exists(), "повторное резервирование последнего поиска")
    verify_archive(root)
    # Keep the whole prior run, including its response_saved journal, inert.
    # A new active journal may ONLY be created for a newly verified nonempty pool.
    with zipfile.ZipFile(state / "dec27-final-previous-evidence.zip", "x", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(source.rglob("*")):
            if path.is_file():
                archive.write(path, path.relative_to(source).as_posix())
    paid = source / "production-daily"
    folders = ("coverage-audit-passes", "coverage-audit-prompts", "usage-events", "editorial-attempts")
    names = ("dec27-original-evidence.zip", "dec27-original-coverage-report.json",
             "dec27-recovery-reservation.json", "dec27-recovery-started.json",
             f"primary-recall-{DATE}.json", f"primary-recall-research-{DATE}.json",
             f"agency-discovery-rescue-{DATE}.json", f"agency-discovery-rescue-transport-{DATE}.json",
             f"source-freshness-{DATE}.json")
    paths = [p for folder in folders for p in (paid / folder).rglob("*") if p.is_file()]
    paths += [paid / name for name in names]
    paths += list(paid.glob("dec27-send-1-*.json"))
    for path in paths:
        target = state / path.relative_to(paid)
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            require(digest(target) == digest(path), "конфликт сохранённого доказательства: " + target.name)
        else:
            shutil.copyfile(path, target)
    require(not list(state.glob("editorial-repair-*")) and not list(state.glob("coverage-audit-merged-candidates-*")),
            "не допускается переиспользование старого редакторского intent для нового пула")
    write(state / "coverage-audit.json", prior_plan(report))
    marker = {"date": DATE, "source_run_id": LAST_RUN, "source_artifact_id": LAST_ARTIFACT,
              "manifest_sha256": LAST_MANIFEST, "prior_report_sha256": LAST_REPORT,
              "historical_confirmed_searches": 6, "historical_logical_attempts": 8,
              "remaining_new_wire_sends": 1, "run_id": os.environ.get("GITHUB_RUN_ID"),
              "run_attempt": os.environ.get("GITHUB_RUN_ATTEMPT"), "state": "reserved"}
    write(state / RESERVATION, marker, exclusive=True)
    print("Проверены 94 файла последнего запуска и 78 исходных файлов. Зарезервирован один последний поиск.")


class FinalScope(RecoveryScope):
    def __init__(self, state: Path, report: dict, search_window: dict, row: dict, rejected: dict) -> None:
        super().__init__(state, prior_plan(report), search_window)
        self.sends = copy.deepcopy(report["dec27_recovery"]["wire_attempts"])
        self.row = row
        self.rejected = rejected
        self.preflight_proven = False

    def authorize_plan(self, *, publication_date, model, search_window, maximum_calls, prior):
        require(not self.ready and len(self.sends) == 1 and not self.blocked
                and publication_date == DATE and model == MODEL and search_window == self.search_window
                and maximum_calls == 7 and prior == self.original, "не совпадает последний сохранённый план")
        self.ready = True

    def _same_row(self, row):
        return {k:v for k,v in row.items() if k != "id"} == {k:v for k,v in self.row.items() if k != "id"}

    def preflight_pool(self, eligible):
        require(self.ready and len(self.sends) == 1 and len(eligible) == 1 and self._same_row(eligible[0]),
                "предварительный пул не соответствует точному ранее исключённому кандидату")
        self.preflight_proven = True
        return []

    def send(self, usage_call, callback, **kwargs):
        require(self.preflight_proven, "нулевой пул не подтверждён до последнего поиска")
        return super().send(usage_call, callback, **kwargs)

    def final_pool(self, merged):
        require(self.preflight_proven and len(self.sends) == 2 and self.sends[-1].get("validated") is True
                and not self.blocked and merged["search_window"] == self.search_window,
                "нет подтверждённого последнего контрольного поиска")
        from source_freshness import verify_research_payload
        work = copy.deepcopy(merged)
        for index, row in enumerate(work["candidates"]):
            if self._same_row(row):
                work["candidates"][index] = {**copy.deepcopy(self.rejected), "id": row["id"]}
        verified, proof = verify_research_payload(work)
        write(self.state / "dec27-final-pre-editorial-freshness.json", proof, exclusive=True)
        return verified


def run(root: Path) -> int:
    import ensure_story_coverage as public

    report, row, rejected = verify_latest(root)
    _, state, artifact = first.paths(root)
    marker = read(state / RESERVATION)
    require(marker == {"date": DATE, "source_run_id": LAST_RUN, "source_artifact_id": LAST_ARTIFACT,
              "manifest_sha256": LAST_MANIFEST, "prior_report_sha256": LAST_REPORT,
              "historical_confirmed_searches": 6, "historical_logical_attempts": 8,
              "remaining_new_wire_sends": 1, "run_id": os.environ.get("GITHUB_RUN_ID"),
              "run_attempt": os.environ.get("GITHUB_RUN_ATTEMPT"), "state": "reserved"},
            "не совпадает последнее резервирование")
    require(os.environ.get("OPENAI_TEXT_MODEL") == MODEL and read(state / "coverage-audit.json") == prior_plan(report),
            "изменена модель или рабочий план")
    require(not list(state.glob("editorial-repair-*")) and not (artifact / "stories.json").exists(),
            "неожиданное состояние редактора")
    original, _, _ = first.paths(root)
    for filename in ("candidates.json", "run-info.json", "editorial-output-raw.json", "research-output-raw.json"):
        require(digest(artifact / filename) == digest(original / DATE / filename),
                "восстановленный исходный файл изменён перед отправкой: " + filename)
    # Verify the archive of the previous paid journal remains byte-exact,
    # including the previous editorial response and coverage send.
    source = latest(root)
    with zipfile.ZipFile(state / "dec27-final-previous-evidence.zip") as evidence:
        names = sorted(p.relative_to(source).as_posix() for p in source.rglob("*") if p.is_file())
        require(sorted(evidence.namelist()) == names and all(evidence.read(name) == (source / name).read_bytes() for name in names),
                "архив доказательств предыдущей попытки изменён")
    verify_archive(root)
    write(state / "dec27-final-recovery-started.json", marker, exclusive=True)
    research = read(artifact / "candidates.json")
    scope = FinalScope(state, report, research["search_window"], row, rejected)
    sys.argv = ["ensure_story_coverage.py", "--artifact-dir", str(artifact),
        "--archive", str(root / "automation/archive/index.json"), "--publication-date", DATE,
        "--model", MODEL, "--usual-total", "7", "--minimum-publishable", "1",
        "--maximum-audit-web-search-calls", "7", "--maximum-candidates", "20",
        "--maximum-selected-stories", "12", "--report", str(state / "coverage-audit.json")]
    scope.reuse_completed_agency()
    token = SCOPE.set(scope)
    code = 1
    try:
        code = int(public.main())
    finally:
        SCOPE.reset(token)
        result = read(state / "coverage-audit.json")
        scope.annotate(result)
        result["dec27_final_recovery"] = {"source_run_id": LAST_RUN, "source_artifact_id": LAST_ARTIFACT,
            "source_manifest_sha256": LAST_MANIFEST, "prior_editorial_evidence_preserved": True,
            "new_wire_sends": len(scope.sends) - 1, "new_wire_send_limit": 1}
        write(state / "coverage-audit.json", result)
    if code == 0:
        require(result["attempts"][:8] == report["attempts"] and len(result["attempts"]) == 9
                and len(scope.sends) == 2 and scope.sends[-1]["validated"] and not scope.blocked
                and result["search_budget"]["completed_calls"] == 7
                and result["search_budget"]["response_attempts"] == 9
                and not result["search_budget"]["provider_overrun"]
                and result["audit_state"] == "completed_usable"
                and result["audit_status"] in {"complete", "complete_with_gaps"}
                and result["retrieval_quality"]["status"] == "complete"
                and set(result["checked_directions"]) == set(report["required_directions"])
                and result["status"] in {"ok", "editorial_stop"}
                and result.get("api_attempts", [])[:6] == report["api_attempts"]
                and result.get("api_diagnostic_paths", [])[:6] == report["api_diagnostic_paths"],
                "не пройдены итоговые проверки последнего восстановления")
        verify_latest(root)
    return code


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[2]
    require(len(sys.argv) == 2 and sys.argv[1] in {"unpack", "prepare", "continue"}, "неизвестный этап")
    if sys.argv[1] == "unpack":
        unpack(root)
    elif sys.argv[1] == "prepare":
        prepare(root)
    else:
        raise SystemExit(run(root))
