#!/usr/bin/env python3
"""One-shot recovery of the hash-pinned Dec17 truncated Coverage incident.

The normal workflow retains its seven-search cap. This explicit operator
recovery spends at most one new search, with a durable reservation beforehand.
Original candidates, editor output, and all seven Coverage responses stay intact.
No partial provider output is admitted as a candidate or marked complete.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
from typing import Any

DATE = "2026-12-17"
RUN = "49956226974"
ARTIFACT_ID = 17073026568
MODEL = "gpt-5.6-terra"
RESERVATION = "dec17-coverage-recovery-reservation.json"
STARTED = "dec17-coverage-recovery-started.json"
REPORT = "coverage-audit.json"
HASHES = {
    "production-daily/coverage-audit.json": "ce37fb5fce4c328359530f776a9d06d48e4ed67774fac5a77f9d6e6503ac002d",
    "2026-12-17/candidates.json": "b48c2d311696d9f76dea0f9d95d8b8361bbf885ca87e4556c12be3e771d4e5e0",
    "2026-12-17/editorial-output-raw.json": "f13af36cb3fa3d8875cd1e027cccea5bc269e4d0070c9c4709d8a6d0fd8fb824",
    "2026-12-17/stories.json": "cfedce779367169e75bb4de2768571e0737330c9801dbd06d979a1ac22c81206",
    "production-daily/coverage-audit-passes/01-security_world-response.json": "e0d8226b9e58417177329851ef06c1455a3510b09e1dcffd6e9b96bf82ecfff3",
    "production-daily/coverage-audit-passes/02-security_russia-response.json": "0ceda9335a780a7b7596dfe90715aa1871b9a0bb7adc4fccbcff5978ef41901c",
    "production-daily/coverage-audit-passes/03-security_asia-response.json": "34330b88770bab8910f56c8eb12e9faba282ee749f8eb7a22f18c351689783dc",
    "production-daily/coverage-audit-passes/04-legal_copyright_scraping-response.json": "2e5bd2c4335bf4020c57118a481345176a30628f9d592b984b5e24489b469426",
    "production-daily/coverage-audit-passes/05-curiosity-response.json": "683871fb55355553fe484fce7205967381bf763e295f9a26a13c1e4c2bd27741",
    "production-daily/coverage-audit-passes/06-unknown-response.json": "2b4af85427b96d29f9eb256e1ea6f094ccf96c2a490ceceab463a0dc5b139a01",
    "production-daily/coverage-audit-passes/07-unknown-response.json": "aa0fef6691259e26207a25aac946ecc930197de999141ba6ca640f872405dc74",
    "production-daily/coverage-audit-passes/01-security_world-output.txt": "61401a9b78fcf28069690b3093d902a6afe7f29804a2c1de1ad4028f08256406",
    "production-daily/coverage-audit-passes/02-security_russia-output.txt": "05ef516a0ff3e45c7390b4928c3b75e5258525574f2e86a5461afc7f9464780d",
    "production-daily/coverage-audit-passes/03-security_asia-output.txt": "6ee3c64fb4e241c3e00883fae56030327ba195801cfa63358060565ad749099a",
    "production-daily/coverage-audit-passes/04-legal_copyright_scraping-output.txt": "fb85f354d6b0b5e92adeb16af8554374b1d5a9acc9761f673c4764a861e915f7",
    "production-daily/coverage-audit-passes/05-curiosity-output.txt": "1ebdbd0b7da7fb6d303d1869eec38a96ecee50f800b18d34480ae53365f97b36",
    "production-daily/coverage-audit-passes/06-unknown-output.txt": "54b7444e01486f499585db8f0ecb5da6a8c9345f9621d1e69e1219dbdc7869d8",
    "production-daily/coverage-audit-passes/07-unknown-output.txt": "aa43244981664173b3ce45b89b7761286bf0661f244d7b8c996f19e278b890eb",
    "production-daily/coverage-audit-prompts/01-security_world-attempt-1.txt": "acae59d6f754d8abd62bcdc2726a5108c044d0a7288aba89d836d8ec3baa2ef5",
    "production-daily/coverage-audit-prompts/02-security_russia-attempt-1.txt": "94be8e7ff36a67b3449919378abd19be058e21a2efc414ec6404621665ac85fc",
    "production-daily/coverage-audit-prompts/03-security_asia-attempt-1.txt": "d5d1476f8025a6161a78b108067a318a4c4c2510bf416f66c9bc621acbef1612",
    "production-daily/coverage-audit-prompts/04-legal_copyright_scraping-attempt-1.txt": "9171ff94a6ec0c8e02f1955674b35c3b1516f6d071ffcc384e2248e414130553",
    "production-daily/coverage-audit-prompts/05-curiosity-attempt-1.txt": "84dde173f7dd3f988574f4abb881ae154d4d7cdcb373e2eadf93b83bfdaf3e2f",
    "production-daily/coverage-audit-prompts/06-general_coverage_gaps-attempt-1.txt": "f70f515a1165d79845223af9b8c60ce3b589ca87b205716635f5f3d68fa1dfe8",
    "production-daily/coverage-audit-prompts/07-general_coverage_gaps-attempt-2.txt": "d08687d8cd451e15b2850d3285c92e02c20757f49bb52110e0fe26bca018cee5",
}


def require(ok: bool, message: str) -> None:
    if not ok:
        raise RuntimeError("Восстановление 17 декабря заблокировано: " + message)


def read(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def write(path: Path, payload: Any, *, exclusive: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x" if exclusive else "w", encoding="utf-8") as stream:
        json.dump(payload, stream, ensure_ascii=False, indent=2)
        stream.write("\n")


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def locations(root: Path) -> tuple[Path, Path, Path]:
    root = root.resolve()
    state = root / "automation/preview/production-daily"
    return root / "automation/recovery" / RUN, state, state.parent / DATE


def verify_original(root: Path) -> dict[str, Any]:
    bundle, state, artifact = locations(root)
    for name, expected in HASHES.items():
        path = bundle / name
        require(path.is_file() and digest(path) == expected, "хеш исходного файла: " + name)
    prior = read(bundle / "production-daily" / REPORT)
    recovery = read(state / "recovery.json")
    require(recovery.get("status") == "ok" and recovery.get("publication_date") == DATE
            and recovery.get("recovery_mode") == "full"
            and (root / str(recovery.get("selected_source", ""))).resolve() == (bundle / DATE).resolve(),
            "выбран не первоначальный полный артефакт")
    for name in ("candidates.json", "editorial-output-raw.json", "stories.json"):
        require(digest(artifact / name) == HASHES[DATE + "/" + name], "изменился восстановленный " + name)
    recovered = read(state / REPORT)
    for key in ("attempts", "directions", "search_budget", "checked_directions",
                "partial_directions", "unchecked_directions", "api", "temporal_anchor_version"):
        require(recovered.get(key) == prior.get(key), "изменился восстановленный Coverage: " + key)
    quality = prior.get("retrieval_quality") or {}
    require(prior.get("audit_state") == "completed_unusable"
            and prior.get("audit_status") == "budget_exhausted"
            and len(prior.get("checked_directions") or []) == 5
            and prior.get("partial_directions") == ["general_coverage_gaps"]
            and prior.get("search_budget", {}).get("completed_calls") == 7
            and prior.get("source_health_contract_required") is False
            and quality.get("status") == "complete" and quality.get("required_signal_count") == 0,
            "не совпадает характер инцидента")
    for directory in (bundle, state):
        for pattern in ("editorial-repair-*", "coverage-slot-*", "coverage-audit-merged-candidates-*"):
            require(not list(directory.rglob(pattern)), "найден существующий платный journal: " + pattern)
    return prior


def prepare(root: Path) -> dict[str, Any]:
    root = root.resolve()
    bundle, state, _ = locations(root)
    prior = verify_original(root)
    require(not (state / STARTED).exists() and not (state / RESERVATION).exists(),
            "попытка уже зарезервирована")
    # Standard partial recovery did not copy raw diagnostic files. Preserve the
    # exact bytes and restore their paths before appending the eighth response.
    for name, expected in HASHES.items():
        if "/coverage-audit-passes/" not in name and "/coverage-audit-prompts/" not in name:
            continue
        target = state / Path(name).relative_to("production-daily")
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            require(digest(target) == expected, "конфликт исходной диагностики")
        else:
            target.write_bytes((bundle / name).read_bytes())
    original = state / "dec17-original-coverage-audit.json"
    require(not original.exists(), "исходный Coverage уже сохранён")
    original.write_bytes((bundle / "production-daily" / REPORT).read_bytes())
    marker = {"date": DATE, "run_id": RUN, "artifact_id": ARTIFACT_ID,
              "hashes": HASHES, "model": MODEL, "additional_search_limit": 1,
              "state": "reserved", "prior_completed_searches": 7,
              "checked_directions": prior["checked_directions"]}
    write(state / RESERVATION, marker, exclusive=True)
    return marker


def untrusted_leads(bundle: Path) -> list[dict[str, str]]:
    """Extract only complete JSON objects, for hints; never repair or admit them."""
    result: list[dict[str, str]] = []
    decoder = json.JSONDecoder()
    for index in ("06", "07"):
        raw = (bundle / "production-daily/coverage-audit-passes" / f"{index}-unknown-output.txt").read_text(encoding="utf-8")
        pos = raw.index("[", raw.index('"candidates"')) + 1
        while pos < len(raw):
            while pos < len(raw) and (raw[pos].isspace() or raw[pos] == ","):
                pos += 1
            if pos == len(raw) or raw[pos] == "]":
                break
            try:
                row, pos = decoder.raw_decode(raw, pos)
            except json.JSONDecodeError:
                break
            if isinstance(row, dict):
                source = row.get("primary_source") or {}
                if row.get("title") and source.get("url"):
                    result.append({"title": str(row["title"]), "url": str(source["url"])})
    return result


def complete(root: Path, *, api_key: str, model: str) -> dict[str, Any]:
    import ensure_story_coverage_runtime_base as runtime

    root = root.resolve()
    bundle, state, artifact = locations(root)
    prior = verify_original(root)
    marker = read(state / RESERVATION)
    require(marker.get("state") == "reserved" and marker.get("hashes") == HASHES
            and marker.get("run_id") == RUN and marker.get("date") == DATE
            and marker.get("artifact_id") == ARTIFACT_ID and marker.get("additional_search_limit") == 1
            and marker.get("model") == model == MODEL and bool(api_key), "резервирование или модель")
    require(digest(state / "dec17-original-coverage-audit.json") == HASHES["production-daily/coverage-audit.json"],
            "утрачена исходная диагностика")
    # Local at-most-once in addition to the remote reservation artifact. An
    # uncertain call is operator-owned; never delete this marker and retry.
    write(state / STARTED, {**marker, "state": "started"}, exclusive=True)
    research = read(artifact / "candidates.json")
    archive = read(root / "automation/archive/index.json")
    runtime._LAST_AUDIT_RESULTS.clear()
    runtime._policy.run_audit_request = runtime._policy_audit_request
    plan = runtime._BASE_EXECUTE_AUDIT_PLAN(
        api_key=api_key, model=model,
        template=(root / "automation/prompts/coverage_audit.md").read_text(encoding="utf-8"),
        publication_date=DATE, search_window=research["search_window"], missing_total=max(0, 7 - int(prior["candidate_pool_before"]["total"])),
        maximum_web_search_calls=8, existing_candidates=research["candidates"],
        archive=archive, prior_plan=prior, incident_extra_retry=True,
        incident_leads=untrusted_leads(bundle),
    )
    require(plan["attempts"][:7] == prior["attempts"], "переписана история семи вызовов")
    require(len(plan["attempts"]) == 8 and len(runtime._LAST_AUDIT_RESULTS) == 1,
            "не соблюдена граница одного нового вызова")
    last = plan["attempts"][-1]
    prompt = last.pop("prompt", None)
    if prompt is not None:
        path = state / "coverage-audit-prompts/08-general_coverage_gaps-attempt-3.txt"
        path.write_text(prompt.rstrip() + "\n", encoding="utf-8")
        last["prompt_path"] = str(path)
    budget = plan["search_budget"]
    success = bool(plan["audit_status"] in {"complete", "complete_with_gaps"}
                   and set(plan["checked_directions"]) == set(prior["required_directions"])
                   and budget["completed_calls"] == budget["response_attempts"] == 8
                   and not budget["provider_overrun"] and budget["remaining_calls"] == 0
                   and plan["api"]["status"] == "completed"
                   and last["direction_id"] == "general_coverage_gaps" and last["attempt"] == 3
                   and last["api"]["web_search_calls_completed"] == 1
                   and last["api"]["web_search_call_items_total"] == 1
                   and last["api"]["configured_output_token_limit"] == runtime.COVERAGE_RETRY_OUTPUT_TOKENS)
    report = copy.deepcopy(prior)
    for key in ("audit_status", "required_directions", "checked_directions", "partial_directions",
                "unchecked_directions", "directions", "attempts", "search_budget", "api",
                "time_precision_warnings"):
        report[key] = plan[key]
    report.update(status="ok" if success else "error", audit_state="completed_usable" if success else "completed_unusable",
                  audit_error=None if success else "Аварийный Coverage не завершён",
                  error=None if success else "Аварийный Coverage не завершён",
                  validation_error=None, error_stage=None, maximum_audit_web_search_calls=8,
                  prior_audit_resumed=True, mode="dec17_completed_search_pending_editorial" if success else "dec17_recovery_failed",
                  dec17_recovery={"run_id": RUN, "artifact_id": ARTIFACT_ID, "additional_search_limit": 1,
                                  "additional_completed_searches": budget["completed_calls"] - 7,
                                  "original_hashes": HASHES, "new_response_id": (last.get("api") or {}).get("response_id")})
    report["queries_used"] = [
        {"area": item["direction_id"], "query": query, "purpose": item["label"]}
        for item in report["attempts"] for query in item.get("actual_queries", [])
    ]
    report["warnings"] = [] if success else ["Публикация заблокирована: аварийный Coverage не завершён."]
    write(state / REPORT, report)
    runtime._finalize_report(state / REPORT, prior)
    final = read(state / REPORT)
    require(success and final.get("audit_state") == "completed_usable",
            "единственный разрешённый дополнительный проход не завершился")
    require(runtime.completed_prior_audit(final), "обычный механизм не признаёт аудит полным")
    return final


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("phase", choices=("prepare", "complete"))
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[2]
    if args.phase == "prepare":
        prepare(root)
        print("Исходные файлы проверены; резервирование готово к загрузке.")
    else:
        complete(root, api_key=os.getenv("OPENAI_API_KEY", ""), model=os.getenv("OPENAI_TEXT_MODEL", ""))
        print("Аварийный Coverage завершён: один новый поиск; далее штатная редакционная проверка.")


if __name__ == "__main__":
    main()
