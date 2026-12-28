"""Temporary, owner-approved continuation of the exact 27 Dec paid bundle.

No refund of the two ambiguous historical SDK attempts. Two NEW wire sends
maximum, one search tool call configured per send, no SDK/429 resend.
Delete this module and its narrow call sites after incident closure.
"""
from __future__ import annotations

import hashlib
import json
from contextvars import ContextVar
from pathlib import Path
from typing import Any, Callable

DATE = "2026-12-27"
RUN = "52041968923"
ARTIFACT = 17949152638
MODEL = "gpt-5.6-terra"
GENERAL = "general_coverage_gaps"
MANIFEST_SHA = "43911cdc8af5f2c0cfeb8617fce7b9ecfff002e2233f31c93b899336d871397e"
REPORT_SHA = "14364561d912ce0b5400fa14728454de7b41e453790f97bf392fd5f99b483890"
RESERVATION = "dec27-recovery-reservation.json"
SCOPE: ContextVar[RecoveryScope | None] = ContextVar("dec27_recovery_scope", default=None)


def require(condition: Any, reason: str) -> None:
    if not condition:
        raise RuntimeError("Восстановление 27 декабря заблокировано: " + reason)


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def read(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def write(path: Path, payload: Any, *, exclusive: bool = False) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x" if exclusive else "w", encoding="utf-8") as stream:
        json.dump(payload, stream, ensure_ascii=False, indent=2)
        stream.write("\n")
        stream.flush()
        import os
        os.fsync(stream.fileno())


def verify_bundle(bundle: Path) -> dict[str, Any]:
    files = sorted(p.relative_to(bundle).as_posix() for p in bundle.rglob("*") if p.is_file())
    manifest = "".join(f"{digest(bundle / p)}  {p}\n" for p in files)
    require(len(files) == 78 and hashlib.sha256(manifest.encode()).hexdigest() == MANIFEST_SHA,
            "исходный набор из 78 файлов не совпадает с утверждённым SHA-256")
    report_path = bundle / "production-daily/coverage-audit.json"
    require(digest(report_path) == REPORT_SHA, "исходный отчёт изменён")
    report = read(report_path)
    budget = report["search_budget"]
    attempts = report["attempts"]
    unknown = [x for x in attempts if x["outcome"] == "transport_error"]
    require(report["publication_date"] == DATE and report["audit_state"] == "completed_unusable"
            and report["audit_status"] == "budget_exhausted"
            and report["partial_directions"] == [GENERAL]
            and report["unchecked_directions"] == []
            and budget["completed_calls"] == 5 and budget["response_attempts"] == len(attempts) == 7
            and budget["maximum_calls"] == 7 and budget["remaining_calls"] == 2
            and budget["response_attempt_limit_exhausted"] and not budget["provider_overrun"]
            and [x["direction_id"] for x in unknown] == ["curiosity", GENERAL]
            and all(x["api"] is None and "RateLimitError" in x["error"] for x in unknown)
            and report["temporal_anchor_version"] == 1
            and report["retrieval_quality"]["required_signal_count"] == 0
            and report["source_health_contract_required"] is False
            and report["source_health_rescue_needed"] is False,
            "характер старого отказа не совпадает")
    events = [read(p) for p in (bundle / "production-daily/usage-events").glob("*.json")]
    ambiguous = [x for x in events if x.get("state") == "outcome_unknown"]
    require(len(ambiguous) == 2 and all(x.get("stage") == "coverage" and
            x.get("error_type") == "RateLimitError" for x in ambiguous),
            "не совпадает учёт двух неизвестных SDK-исходов")
    return report


class RecoveryScope:
    def __init__(self, state: Path, report: dict[str, Any], search_window: dict[str, Any]) -> None:
        self.state = state
        self.original = report
        self.search_window = search_window
        self.sends: list[dict[str, Any]] = []
        self.ready = False
        self.blocked = False

    def authorize_plan(self, *, publication_date: str, model: str, search_window: dict[str, Any],
                       maximum_calls: int, prior: dict[str, Any]) -> None:
        require(not self.ready and not self.sends and not self.blocked,
                "повторное выполнение плана")
        require(publication_date == DATE and model == MODEL and maximum_calls == 7
                and search_window == self.search_window, "не совпадают дата, модель или окно")
        for key in ("attempts", "directions", "checked_directions", "partial_directions",
                    "unchecked_directions", "search_budget", "api", "temporal_anchor_version"):
            require(prior.get(key) == self.original.get(key), "исходный план изменён: " + key)
        self.ready = True

    def reuse_completed_agency(self) -> dict[str, Any]:
        # The exact original bundle proves the pre-Hybrid Reuters search ran
        # and admitted nothing. The generic recovery bridge did not restore
        # this journal when the artifact was classified research_only.
        report_path = self.state / f"agency-discovery-rescue-{DATE}.json"
        transport_path = self.state / f"agency-discovery-rescue-transport-{DATE}.json"
        require(digest(report_path) == "72bb3765bb179ddf8daaf47d0a53d933a1d06b34a6d686a38394d0bcad3a37d9"
                and digest(transport_path) == "1a04bf325b502fc5c6d2fb5ba9f70c95e711d47041557188618ebc9f7ec90437",
                "не сохранён точный исходный Agency Rescue")
        report = read(report_path)
        transport = read(transport_path)
        api = report["api"]
        raw = transport["response"]["raw"]
        require(report["state"] == "completed_no_addition" and report["status"] == "complete"
                and report["executed"] is True and report["added_count"] == 0
                and report["accepted_candidates"] == [] and report["raw_candidates"] == []
                and api["web_search_calls_completed"] == 1 and not api["budget_overrun"]
                and transport["transport_state"] == "response_saved"
                and transport["response_parse_status"] == "parsed_valid"
                and raw["id"] == api["response_id"] and raw["status"] == "completed",
                "Agency Rescue не подтверждён как завершённый без добавлений")
        return {**report, "coverage_recovery_entry": True, "recovered_from_artifact": True,
                "resumed": True, "coverage_recovery_editorial_rerun": "not_needed",
                "search_performed": False, "dec27_exact_saved_agency_reused": True}

    def send(self, usage_call: Callable[..., Any], callback: Callable[..., Any],
             **kwargs: Any) -> tuple[Any, list[dict[str, Any]]]:
        # A second wire send is possible only for the ordinary zero-pool
        # sentinel after the first validated mandatory general response.
        require(self.ready and not self.blocked and len(self.sends) < 2,
                "дополнительные поисковые отправки запрещены")
        prompt = kwargs.get("input")
        require(isinstance(prompt, str) and f"Идентификатор направления: {GENERAL}" in prompt,
                "разрешено только оставшееся направление general_coverage_gaps")
        index = len(self.sends) + 1
        sentinel = "Версия sentinel:" in prompt
        require(sentinel == (index == 2), "неожиданная последовательность обязательного и контрольного поиска")
        if sentinel:
            require(self.sends[0].get("validated") is True
                    and "latest major artificial intelligence news" in prompt,
                    "первый поиск не подтверждён или изменился sentinel")
        require(kwargs.get("model") == MODEL and kwargs.get("max_tool_calls") == 1
                and kwargs.get("store") is False
                and kwargs.get("tool_choice") == "required"
                and kwargs.get("max_output_tokens") in {8000, 12000},
                "нарушена конфигурация одной отправки")
        from usage_observer import plain
        record = {"wire_send": index, "direction_id": GENERAL, "sentinel": sentinel,
                  "prompt_sha256": hashlib.sha256(prompt.encode()).hexdigest(),
                  "max_tool_calls": 1, "sdk_retries": 0, "validated": False}
        write(self.state / f"dec27-send-{index}-started.json", record, exclusive=True)
        self.sends.append(record)
        self.blocked = True  # unknown outcome never unlocks the next send
        response = usage_call("coverage", callback, **kwargs)
        raw = plain(response)
        write(self.state / f"dec27-send-{index}-raw.json", raw, exclusive=True)
        require(isinstance(raw, dict) and raw.get("status") == "completed"
                and raw.get("error") is None and raw.get("incomplete_details") is None,
                "провайдер не вернул завершённый ответ")
        require(raw.get("model") == MODEL and isinstance(raw.get("id"), str),
                "нет идентификации ответа")
        tools = [x for x in raw.get("output", []) if x.get("type") == "web_search_call"]
        actions = [(x.get("action") or {}).get("type") for x in tools]
        searches = [x for x in tools if (x.get("action") or {}).get("type") == "search"]
        meter = ((raw.get("tool_usage") or {}).get("web_search") or {}).get("num_requests")
        record.update(observed_completed_searches=sum(x.get("status") == "completed" for x in searches),
                      observed_search_actions=len(searches), provider_search_count=meter,
                      raw_sha256=digest(self.state / f"dec27-send-{index}-raw.json"))
        write(self.state / f"dec27-send-{index}-observed.json", record, exclusive=True)
        require(len(searches) == 1 and searches[0].get("status") == "completed"
                and all(a in {"search", "open_page", "find_in_page"} for a in actions)
                and type(meter) is int and meter == 1,
                "ровно один завершённый search и счётчик провайдера=1 не подтверждены")
        payload = json.loads(str(getattr(response, "output_text", "") or ""))
        require(isinstance(payload, dict) and payload.get("direction_id") == GENERAL
                and payload.get("status") in {"complete", "complete_with_gaps"}
                and isinstance(payload.get("candidates"), list)
                and isinstance(payload.get("rejections"), list),
                "недопустимый ответ направления")
        record.update(validated=True, response_id=raw["id"], provider_search_count=meter,
                      raw_sha256=digest(self.state / f"dec27-send-{index}-raw.json"))
        write(self.state / f"dec27-send-{index}-validated.json", record, exclusive=True)
        self.blocked = False
        return response, []

    def annotate(self, report: dict[str, Any]) -> None:
        report["dec27_recovery"] = {
            "source_run_id": RUN, "source_artifact_id": ARTIFACT, "original_report_sha256": REPORT_SHA,
            "original_manifest_sha256": MANIFEST_SHA, "historical_logical_attempts": 7,
            "historical_confirmed_searches": 5, "historical_ambiguous_sdk_attempts": 2,
            "historical_attempts_refunded": 0, "new_wire_send_limit": 2,
            "new_wire_sends": len(self.sends), "new_confirmed_searches": sum(
                int(x.get("observed_completed_searches", 0)) for x in self.sends),
            "new_validated_responses": sum(x.get("validated") is True for x in self.sends),
            "wire_attempts": self.sends, "sdk_retries": 0,
            "owner_authorized_uncertain_legacy_continuation": True,
        }
