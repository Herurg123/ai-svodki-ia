#!/usr/bin/env python3
"""One-time production recovery; preserve the ordinary public Coverage CLI."""
from __future__ import annotations

import copy
import os
import sys
import zipfile
from pathlib import Path

from dec27_recovery_scope import (DATE, RUN, ARTIFACT, MODEL, MANIFEST_SHA, REPORT_SHA,
    RESERVATION, SCOPE, RecoveryScope, require, digest, read, write, verify_bundle)


def paths(root: Path) -> tuple[Path, Path, Path]:
    root = root.resolve()
    state = root / "automation/preview/production-daily"
    return root / "automation/recovery" / RUN, state, state.parent / DATE


def validate_recovery(root: Path):
    bundle, state, artifact = paths(root)
    original = verify_bundle(bundle)
    recovered = read(state / "recovery.json")
    require(recovered.get("status") == "ok" and recovered.get("publication_date") == DATE
            and recovered.get("recovery_mode") in {"research_only", "partial_editorial"}
            and (root / str(recovered.get("selected_source", ""))).resolve() == (bundle / DATE).resolve()
            and recovered.get("image_recovered") is False
            and not recovered.get("merged_coverage_research"),
            "не совпадает восстановленный источник")
    require(read(state / "coverage-audit.json") == original, "восстановленный отчёт изменён")
    for filename in ("candidates.json", "run-info.json", "editorial-output-raw.json", "research-output-raw.json"):
        require(digest(artifact / filename) == digest(bundle / DATE / filename),
                "восстановленный " + filename + " изменён")
    require(not (artifact / "stories.json").exists(), "неожиданно присутствует готовый выпуск")
    require(not list(state.glob("editorial-repair-*")) and not list(state.glob("coverage-slot-*"))
            and not list(state.glob("coverage-audit-merged-candidates-*")),
            "существует журнал другого платного продолжения")
    return bundle, state, artifact, original


def prepare(root: Path) -> None:
    bundle, state, artifact, original = validate_recovery(root)
    require(not (state / RESERVATION).exists(), "повторное резервирование")
    # Keep immutable original evidence as an inert zip, not as a second
    # coverage-audit.json that the normal recovery scanner could select.
    evidence = state / "dec27-original-evidence.zip"
    with zipfile.ZipFile(evidence, "x", compression=zipfile.ZIP_DEFLATED) as archive:
        for path in sorted(bundle.rglob("*")):
            if path.is_file():
                archive.write(path, path.relative_to(bundle).as_posix())
    (state / "dec27-original-coverage-report.json").write_bytes(
        (bundle / "production-daily/coverage-audit.json").read_bytes())
    # Restore the historical diagnostic paths that the ordinary finalizer uses.
    source = bundle / "production-daily"
    for folder in ("coverage-audit-passes", "coverage-audit-prompts", "usage-events", "editorial-attempts"):
        for path in (source / folder).rglob("*"):
            if not path.is_file():
                continue
            target = state / path.relative_to(source)
            target.parent.mkdir(parents=True, exist_ok=True)
            if target.exists():
                require(digest(target) == digest(path), "конфликт исходных доказательств: " + str(target))
            else:
                target.write_bytes(path.read_bytes())
    for name in ("primary-recall-2026-12-27.json", "primary-recall-research-2026-12-27.json",
                 "agency-discovery-rescue-2026-12-27.json",
                 "agency-discovery-rescue-transport-2026-12-27.json"):
        target = state / name
        if target.exists():
            require(digest(target) == digest(source / name), "конфликт Primary evidence")
        else:
            target.write_bytes((source / name).read_bytes())
    marker = {"date": DATE, "source_run_id": RUN, "source_artifact_id": ARTIFACT,
              "manifest_sha256": MANIFEST_SHA, "original_report_sha256": REPORT_SHA,
              "historical_confirmed_searches": 5, "historical_ambiguous_sdk_attempts": 2,
              "historical_logical_attempts": 7, "new_wire_send_limit": 2,
              "run_id": os.environ.get("GITHUB_RUN_ID"), "run_attempt": os.environ.get("GITHUB_RUN_ATTEMPT"),
              "state": "reserved"}
    write(state / RESERVATION, marker, exclusive=True)
    print("Исходные 78 файлов проверены; две новые отправки зарезервированы, старые попытки не освобождены.")


def run(root: Path) -> int:
    import ensure_story_coverage as public

    bundle, state, artifact, original = validate_recovery(root)
    marker = read(state / RESERVATION)
    require(marker.get("date") == DATE and marker.get("source_run_id") == RUN
            and marker.get("source_artifact_id") == ARTIFACT and marker.get("manifest_sha256") == MANIFEST_SHA
            and marker.get("original_report_sha256") == REPORT_SHA
            and marker.get("new_wire_send_limit") == 2 and marker.get("state") == "reserved"
            and marker.get("run_id") == os.environ.get("GITHUB_RUN_ID")
            and marker.get("run_attempt") == os.environ.get("GITHUB_RUN_ATTEMPT"),
            "неверное резервирование")
    require(os.environ.get("OPENAI_TEXT_MODEL") == MODEL, "неверная модель")
    write(state / "dec27-recovery-started.json", marker, exclusive=True)
    research = read(artifact / "candidates.json")
    scope = RecoveryScope(state, copy.deepcopy(original), research["search_window"])
    # Force exact canonical CLI arguments, not arbitrary operator overrides.
    sys.argv = ["ensure_story_coverage.py", "--artifact-dir", str(artifact),
        "--archive", str(root / "automation/archive/index.json"), "--publication-date", DATE,
        "--model", MODEL, "--usual-total", "7", "--minimum-publishable", "1",
        "--maximum-audit-web-search-calls", "7", "--maximum-candidates", "20",
        "--maximum-selected-stories", "12", "--report", str(state / "coverage-audit.json")]
    scope.reuse_completed_agency()  # prove earlier paid stage before any transport
    token = SCOPE.set(scope)
    code = 1
    try:
        code = int(public.main())
    finally:
        SCOPE.reset(token)
        report = read(state / "coverage-audit.json")
        scope.annotate(report)
        write(state / "coverage-audit.json", report)
    if code == 0:
        require(report["attempts"][:7] == original["attempts"], "исторические попытки изменены")
        require(scope.ready and 1 <= len(scope.sends) <= 2 and not scope.blocked
                and all(x.get("validated") is True for x in scope.sends), "не подтверждены новые ответы")
        budget = report["search_budget"]
        require(budget["completed_calls"] == 5 + len(scope.sends) <= 7
                and budget["response_attempts"] == len(report["attempts"]) == 7 + len(scope.sends)
                and not budget["provider_overrun"], "не совпадает итоговый бюджет")
        require(report["audit_state"] == "completed_usable"
                and report["audit_status"] in {"complete", "complete_with_gaps"}
                and set(report["checked_directions"]) == set(original["required_directions"])
                and report["retrieval_quality"]["status"] == "complete",
                "не пройдены штатные проверки Coverage")
        require(report["status"] in {"ok", "editorial_stop"}, "неожиданный итог редактора")
        require(report.get("api_attempts", [])[:5] == original["api_attempts"]
                and report.get("api_diagnostic_paths", [])[:5] == original["api_diagnostic_paths"],
                "утрачены исходные диагностические записи")
        verify_bundle(bundle)
    return code


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[2]
    require(len(sys.argv) == 2 and sys.argv[1] in {"prepare", "continue"}, "ожидается prepare или continue")
    if sys.argv[1] == "prepare":
        prepare(root)
    else:
        raise SystemExit(run(root))
