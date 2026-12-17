#!/usr/bin/env python3
"""Exact saved eighth Coverage response replay; no provider transport."""
from __future__ import annotations

import copy
from pathlib import Path
from typing import Any
from unittest.mock import patch

import prepare_dec17_coverage_recovery as original

DATE = original.DATE
RUN = "49991331954"
ARTIFACT_ID = 17086188557
SEARCH_RESERVATION_ID = 17086288272
RESPONSE_ID = "resp_0826489253da58bd016b237fb30d0c87d1ae386441bff02dce"
STATE = "production-daily/"
RAW = STATE + "coverage-audit-passes/08-unknown-response.json"
OUTPUT = STATE + "coverage-audit-passes/08-unknown-output.txt"
PROMPT = STATE + "coverage-audit-prompts/08-general_coverage_gaps-attempt-3.txt"
FAILED = STATE + "coverage-audit.json"
ORIGINAL = STATE + "dec17-original-coverage-audit.json"
MARKER = "dec17-coverage-replay-reservation.json"
HASHES = {
    **{(ORIGINAL if k == FAILED else k): v for k, v in original.HASHES.items()},
    FAILED: "d93ee2cf0619575a5c75a461c202d296ad752ffcbe7bf61fa053ea51f2f87c6d",
    RAW: "5fec517649be1c94d44901794668df5d5665648bb208d288e67908ce102423e7",
    OUTPUT: "7a349d43fd12b7004073ce88c4252e3c7bde9d57fe7fd8e11de6b097ca51d92d",
    PROMPT: "c618d9c49321f7a11030084fab4e1b09da16da6cbb1309b9719a1b1f02268b8e",
    STATE + original.RESERVATION: "a96827ebacb719f9dddccfaae6b604295a143a771a434a82b8366cabdb503b86",
    STATE + original.STARTED: "c3676a05485c9302e87e1328945518be1c277bfd65b4416e09a7dd923af45207",
    STATE + "usage-ledger.json": "3f877424474010f3491d3a803fb6e77af5566f681f32b2a02d1ecc3a666e6e87",
}
require, read, write, digest = original.require, original.read, original.write, original.digest


def locations(root: Path) -> tuple[Path, Path, Path]:
    root = root.resolve()
    state = root / "automation/preview/production-daily"
    return root / "automation/recovery" / RUN, state, state.parent / DATE


def validate_trajectory(raw: dict[str, Any]) -> None:
    require(raw.get("status") == "completed" and raw.get("incomplete_details") is None
            and raw.get("error") is None, "ответ не завершён")
    tools = [item for item in raw.get("output", []) if item.get("type") == "web_search_call"]
    require(all((item.get("action") or {}).get("type") in {"search", "open_page", "find_in_page"}
                for item in tools), "неизвестная поисковая операция")
    searches = [item for item in tools if item["action"]["type"] == "search"]
    require(len(searches) == 1 and searches[0].get("status") == "completed",
            "должен быть один завершённый search")
    meter = ((raw.get("tool_usage") or {}).get("web_search") or {}).get("num_requests")
    require(type(meter) is int and meter == 1, "счётчик провайдера не совпадает")


def replay(root: Path) -> dict[str, Any]:
    import ensure_story_coverage_runtime_base as runtime
    from coverage_slot_transport import parse_raw_response

    root = root.resolve()
    bundle, state, artifact = locations(root)
    require(not (state / MARKER).exists(), "повторное резервирование редакторской стадии")
    for name, expected in HASHES.items():
        path = bundle / name
        require(path.is_file() and digest(path) == expected, "хеш исходного файла: " + name)
    recovery = read(state / "recovery.json")
    require(recovery.get("status") == "ok" and recovery.get("publication_date") == DATE
            and recovery.get("recovery_mode") == "full"
            and (root / str(recovery.get("selected_source", ""))).resolve() == (bundle / DATE).resolve(),
            "выбран другой артефакт")
    for name in ("candidates.json", "editorial-output-raw.json", "stories.json"):
        require(digest(artifact / name) == HASHES[DATE + "/" + name], "изменился восстановленный " + name)
    for directory in (bundle, state):
        for pattern in ("editorial-repair-*", "coverage-slot-*", "coverage-audit-merged-candidates-*"):
            require(not list(directory.rglob(pattern)), "найден существующий платный journal: " + pattern)
    prior = read(bundle / ORIGINAL)
    failed = read(bundle / FAILED)
    restored = read(state / original.REPORT)
    for key in ("attempts", "directions", "search_budget", "checked_directions", "partial_directions", "api"):
        require(restored.get(key) == failed.get(key), "восстановленный отчёт изменён: " + key)
    require(failed["attempts"][:7] == prior["attempts"] and len(failed["attempts"]) == 8
            and failed["audit_state"] == "completed_unusable"
            and failed["search_budget"]["completed_calls"] == failed["search_budget"]["response_attempts"] == 8
            and not failed["search_budget"]["provider_overrun"]
            and failed["partial_directions"] == ["general_coverage_gaps"]
            and failed["retrieval_quality"]["required_signal_count"] == 0
            and failed["source_health_contract_required"] is False,
            "не совпадает характер инцидента")
    old = failed["attempts"][-1]
    require(old["direction_id"] == "general_coverage_gaps" and old["attempt"] == 3
            and old["status"] == "error" and old["api"]["response_id"] == RESPONSE_ID
            and old["api"]["status"] == "completed"
            and old["error"] == "CoverageAuditResponseError: Аварийный проход Coverage должен завершить ровно одну поисковую операцию без иных tool calls",
            "не тот локальный отказ")
    require(failed["dec17_recovery"]["new_response_id"] == RESPONSE_ID
            and failed["dec17_recovery"]["additional_completed_searches"] == 1
            and len(failed["api_attempts"]) == len(failed["api_diagnostic_paths"]) == 8,
            "неполная доказательная база")
    raw = read(bundle / RAW)
    require(raw.get("id") == RESPONSE_ID and raw.get("model") == original.MODEL
            and raw.get("max_output_tokens") == 12000 and raw.get("max_tool_calls") == 1
            and raw.get("store") is False, "не тот ответ или настройки")
    validate_trajectory(raw)
    result, _ = parse_raw_response(runtime, raw, maximum_web_search_calls=1)
    require(result.validation_error is None and isinstance(result.payload, dict)
            and result.payload.get("direction_id") == "general_coverage_gaps"
            and result.payload.get("status") in {"complete", "complete_with_gaps"}
            and result.output_text == (bundle / OUTPUT).read_text(encoding="utf-8").strip(),
            "обычный парсер не подтвердил полный ответ")
    for key in ("response_id", "status", "model", "usage", "actual_queries", "consulted_sources",
                "web_search_call_items", "web_search_calls_completed", "web_search_action_type_counts"):
        require(result.metadata.get(key) == old["api"].get(key), "расхождение сырого ответа: " + key)
    calls = 0

    def saved_response(**kwargs):
        nonlocal calls
        calls += 1
        require(calls == 1 and kwargs.get("maximum_web_search_calls") == 1
                and kwargs.get("strict_single_search") is True
                and kwargs.get("output_token_limit") == 12000
                and kwargs.get("model") == original.MODEL, "попытка другого вызова")
        require(str(kwargs["prompt"]).rstrip() == (bundle / PROMPT).read_text(encoding="utf-8").rstrip(),
                "исходный промпт не совпадает")
        return copy.deepcopy(result.payload), copy.deepcopy(old["api"])

    research = read(artifact / "candidates.json")
    archive = read(root / "automation/archive/index.json")
    # Call the real reducer with an in-memory replay, never with an SDK client.
    with patch.object(runtime._policy, "run_audit_request", side_effect=saved_response):
        plan = runtime._BASE_EXECUTE_AUDIT_PLAN(
            api_key="offline-replay-no-key", model=original.MODEL,
            template=(root / "automation/prompts/coverage_audit.md").read_text(encoding="utf-8"),
            publication_date=DATE, search_window=research["search_window"],
            missing_total=max(0, 7 - int(prior["candidate_pool_before"]["total"])),
            maximum_web_search_calls=8, existing_candidates=research["candidates"],
            archive=archive, prior_plan=prior, incident_extra_retry=True,
            incident_leads=original.untrusted_leads(bundle),
        )
    require(calls == 1 and plan["attempts"][:7] == prior["attempts"]
            and len(plan["attempts"]) == 8 and plan["attempts"][-1]["api"] == old["api"]
            and set(plan["checked_directions"]) == set(prior["required_directions"])
            and plan["audit_status"] in {"complete", "complete_with_gaps"}
            and plan["api"]["status"] == "completed"
            and plan["search_budget"]["completed_calls"] == plan["search_budget"]["response_attempts"] == 8
            and plan["search_budget"]["remaining_calls"] == 0
            and not plan["search_budget"]["provider_overrun"], "штатный reducer не подтвердил Coverage")
    last = plan["attempts"][-1]
    last.pop("prompt", None)
    last["prompt_path"] = old["prompt_path"]
    report = copy.deepcopy(failed)
    for key in ("audit_status", "required_directions", "checked_directions", "partial_directions",
                "unchecked_directions", "directions", "attempts", "search_budget", "api",
                "time_precision_warnings"):
        report[key] = plan[key]
    report.update(status="ok", audit_state="completed_usable", error=None,
                  audit_error=None, validation_error=None, error_stage=None,
                  mode="dec17_saved_response_replayed", warnings=[])
    report["dec17_recovery"].update(replay_run_id=RUN, replay_artifact_id=ARTIFACT_ID,
                                    replay_new_searches=0, original_failed_report_sha256=HASHES[FAILED],
                                    replayed_response_sha256=HASHES[RAW])
    require(runtime.completed_prior_audit(report), "штатный Coverage не признаёт аудит полным")
    import ensure_story_coverage as public
    require(public.completed_prior_audit(report), "публичный Coverage не признаёт аудит полным")
    for name in HASHES:
        if not name.startswith(STATE):
            continue
        rel = Path(name).relative_to(STATE)
        if name == FAILED:
            rel = Path("dec17-rejected-eighth-coverage-audit.json")
        elif name == STATE + "usage-ledger.json":
            rel = Path("dec17-rejected-eighth-usage-ledger.json")
        target = state / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        if target.exists():
            require(digest(target) == HASHES[name], "конфликт исходной диагностики: " + str(rel))
        else:
            target.write_bytes((bundle / name).read_bytes())
    marker = {"date": DATE, "run_id": RUN, "artifact_id": ARTIFACT_ID,
              "prior_search_reservation_id": SEARCH_RESERVATION_ID,
              "response_id": RESPONSE_ID, "response_sha256": HASHES[RAW],
              "searches_already_spent": 8, "additional_search_limit": 0,
              "state": "editorial_reserved"}
    write(state / MARKER, marker, exclusive=True)
    write(state / original.REPORT, report)
    return report


if __name__ == "__main__":
    replay(Path(__file__).resolve().parents[2])
    print("Сохранённый восьмой ответ проверен; новых поисков нет. Редакторская попытка зарезервирована.")
