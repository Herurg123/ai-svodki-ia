"""Bounded Coverage admission retry: only structured, pre-response TPM 429.

The calling SDK client MUST have max_retries=0. One logical search attempt
may contain up to three HTTP sends, but all preceding sends must have received
an explicit token-rate-limit rejection with no response/output/usage evidence.
An ambiguous outcome is never resent by this helper.
"""
from __future__ import annotations

import math
import re
import time
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any, Callable

MAX_WIRE_ATTEMPTS = 3
MAX_SINGLE_WAIT_SECONDS = 65.0
MAX_TOTAL_WAIT_SECONDS = 120.0


class CoverageRateLimitDeferred(RuntimeError):
    def __init__(self, refusals: list[dict[str, Any]], reason: str) -> None:
        super().__init__("Coverage: подтверждённый отказ по TPM; повтор остановлен (" + reason + ")")
        self.refusals = list(refusals)
        self.reason = reason


class CoverageTransportUnknown(RuntimeError):
    def __init__(self, refusals: list[dict[str, Any]], error_type: str) -> None:
        super().__init__("Coverage: исход отправленного запроса неизвестен (" + error_type + ")")
        self.refusals = list(refusals)
        self.error_type = error_type


def _seconds(value: Any, *, scale: float = 1.0) -> float | None:
    try:
        seconds = float(value) * scale
    except (TypeError, ValueError, OverflowError):
        return None
    return seconds if math.isfinite(seconds) and seconds >= 0 else None


def _retry_after_seconds(value: Any) -> float | None:
    seconds = _seconds(value)
    if seconds is not None:
        return seconds
    try:
        target = parsedate_to_datetime(str(value))
        if target.tzinfo is None:
            return None
        return max(0.0, (target - datetime.now(timezone.utc)).total_seconds())
    except (TypeError, ValueError, OverflowError):
        return None


def _admission_refusal(exc: Exception) -> dict[str, Any] | None:
    """Do not classify an error by its class name or unstructured text alone."""
    import openai

    rate_limit_type = getattr(openai, "RateLimitError", None)
    if not isinstance(rate_limit_type, type) or not isinstance(exc, rate_limit_type):
        return None
    response = getattr(exc, "response", None)
    if getattr(exc, "status_code", None) != 429 or getattr(response, "status_code", None) != 429:
        return None
    body = getattr(exc, "body", None)
    if not isinstance(body, dict):
        return None
    error = body.get("error", body)
    if not isinstance(error, dict):
        return None
    if error.get("type") != "tokens" or error.get("code") != "rate_limit_exceeded":
        return None
    # Explicit response evidence (even empty output/usage) makes the result
    # ambiguous. Accept only the known error envelope and known error fields.
    if error is not body and set(body) != {"error"}:
        return None
    if set(error) - {"message", "type", "code", "param"}:
        return None
    headers = getattr(response, "headers", {}) or {}
    hints = [
        _seconds(headers.get("retry-after-ms"), scale=0.001),
        _retry_after_seconds(headers.get("retry-after")),
    ]
    match = re.search(r"Please try again in\s+(\d+(?:\.\d+)?)\s*(ms|s)\b",
                      str(error.get("message") or ""), flags=re.IGNORECASE)
    if match:
        hints.append(_seconds(match.group(1), scale=0.001 if match.group(2).lower() == "ms" else 1.0))
    valid_hints = [hint for hint in hints if hint is not None]
    request_id = headers.get("x-request-id")
    return {
        "http_status": 429,
        "error_type": "tokens",
        "error_code": "rate_limit_exceeded",
        "provider_request_id": request_id if isinstance(request_id, str) else None,
        "retry_after_seconds": max(valid_hints) if valid_hints else None,
        "provider_retry_forbidden": str(headers.get("x-should-retry", "")).lower() == "false",
    }


def call_coverage_with_rate_limit_retry(
    usage_call: Callable[..., Any], callback: Callable[..., Any], **kwargs: Any
) -> tuple[Any, list[dict[str, Any]]]:
    refusals: list[dict[str, Any]] = []
    total_wait = 0.0
    for send in range(1, MAX_WIRE_ATTEMPTS + 1):
        try:
            # One usage observation per actual SDK invocation. Do not claim
            # that HTTP refusals have zero cost; the ledger remains conservative.
            return usage_call("coverage", callback, **kwargs), refusals
        except Exception as exc:
            detail = _admission_refusal(exc)
            if detail is None:
                if refusals:
                    raise CoverageTransportUnknown(refusals, type(exc).__name__) from exc
                raise
            detail["wire_attempt"] = send
            refusals.append(detail)
            hint = detail["retry_after_seconds"]
            # Full server delay + safety margin, or conservative bounded
            # backoff when no valid delay is present. Never truncate a hint.
            delay = max(2.0, (hint + 1.0) if hint is not None else (15.0 * 2 ** (send - 1)))
            reason = None
            if detail["provider_retry_forbidden"]:
                reason = "provider_forbids_retry"
            elif send >= MAX_WIRE_ATTEMPTS:
                reason = "wire_attempt_limit"
            elif delay > MAX_SINGLE_WAIT_SECONDS or total_wait + delay > MAX_TOTAL_WAIT_SECONDS:
                reason = "wait_budget_exhausted"
            if reason:
                detail["wait_seconds"] = 0.0
                raise CoverageRateLimitDeferred(refusals, reason) from exc
            detail["wait_seconds"] = delay
            print(f"::notice title=Coverage rate limit::Подтверждённый HTTP 429 по TPM; ожидание {delay:.3f} с перед повтором ({send}/{MAX_WIRE_ATTEMPTS}).")
            time.sleep(delay)
            total_wait += delay
    raise AssertionError("unreachable Coverage retry state")
