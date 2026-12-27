"""Independent offline comparison on the exact Dec27 saved production artifact.

The legacy report is never rewritten or reclassified. For the controlled
counterfactual, resume a copy at the first four successful mandatory passes.
Inject the two observed TPM refusal shapes at the SDK boundary, followed by
the saved successful curiosity response and a synthetic general response.
No claim of live source freshness or provider billing is made.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import os
import socket
import sys
import tempfile
import zipfile
from pathlib import Path
from unittest import mock

REPORT = "production-daily/coverage-audit.json"
REPORT_SHA = "14364561d912ce0b5400fa14728454de7b41e453790f97bf392fd5f99b483890"
DATE = "2026-12-27"
GENERAL = "general_coverage_gaps"
CURIOSITY = "curiosity"


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--repository", required=True, type=Path)
    parser.add_argument("--artifact", required=True, type=Path)
    parser.add_argument("--mode", required=True, choices=["baseline", "treatment"])
    args = parser.parse_args()
    root = args.repository.resolve()
    sys.path.insert(0, str(root / "automation/scripts"))
    import openai
    import httpx
    import ensure_story_coverage as coverage
    import coverage_slot_transport as slot_transport

    with zipfile.ZipFile(args.artifact) as bundle:
        raw_report = bundle.read(REPORT)
        assert hashlib.sha256(raw_report).hexdigest() == REPORT_SHA
        original = json.loads(raw_report)
        research = json.loads(bundle.read(DATE + "/candidates.json"))
        raw_curiosity = json.loads(bundle.read("production-daily/coverage-audit-passes/05-curiosity-response.json"))
        curiosity_output = bundle.read("production-daily/coverage-audit-passes/05-curiosity-output.txt").decode().strip()
        prompt = bundle.read("production-daily/coverage-audit-prompts/05-curiosity-attempt-1.txt").decode()
        archive = {"items": json.loads(prompt.split("=== ARCHIVE_INDEX_BEGIN ===", 1)[1]
                                                .split("=== ARCHIVE_INDEX_END ===", 1)[0])}
    assert original["search_budget"]["response_attempts"] == 7
    assert original["search_budget"]["completed_calls"] == 5
    assert original["partial_directions"] == [GENERAL]
    old = original["attempts"]
    assert len(old) == 7
    assert [(r["direction_id"], r["outcome"]) for r in old if r["outcome"] == "transport_error"] == [
        (CURIOSITY, "transport_error"), (GENERAL, "transport_error")]
    assert all(r["api"] is None for r in old if r["outcome"] == "transport_error")

    def forbidden(*_args, **_kwargs):
        raise AssertionError("Unexpected network or model transport")

    def execute(previous):
        return coverage.execute_audit_plan(
            api_key="offline-test-key", model="gpt-5.6-terra",
            template=(root / "automation/prompts/coverage_audit.md").read_text(),
            publication_date=DATE, search_window=research["search_window"], missing_total=7,
            maximum_web_search_calls=7, existing_candidates=research["candidates"],
            archive=archive, prior_plan=previous, source_health_rescue_needed=False,
        )

    def refusal(direction):
        old_error = next(r["error"] for r in old if r["direction_id"] == direction and r["outcome"] == "transport_error")
        hint = "4.074s" if direction == CURIOSITY else "399ms"
        assert hint in old_error
        body = {"message": "Controlled replay of saved TPM refusal. Please try again in " + hint,
                "type": "tokens", "param": None, "code": "rate_limit_exceeded"}
        response = httpx.Response(429, request=httpx.Request("POST", "https://offline.invalid/v1/responses"),
                                  json={"error": body})
        return openai.RateLimitError("Controlled HTTP 429", response=response, body=body)

    def completed(direction, serial):
        if direction == CURIOSITY:
            raw = copy.deepcopy(raw_curiosity)
            output_text = curiosity_output
        else:
            output_text = json.dumps({"status": "complete_with_gaps", "direction_id": GENERAL,
                                      "error_message": None, "candidates": [], "rejections": [],
                                      "notes": "Synthetic empty last-mile control, not a real search."})
            raw = {"id": "resp_offline_general_" + str(serial), "model": "gpt-5.6-terra",
                   "status": "completed", "error": None, "incomplete_details": None, "usage": {},
                   "max_output_tokens": 8000, "output": [
                       {"id": "ws_offline", "type": "web_search_call", "status": "completed",
                        "action": {"type": "search", "query": "synthetic last-mile control",
                                   "sources": []}},
                       {"id": "msg_offline", "type": "message", "status": "completed",
                        "content": [{"type": "output_text", "text": output_text}]},
                   ]}
        obj = slot_transport._plain_object(raw)
        obj.output_text = output_text
        return obj

    def before_refusals():
        prior = copy.deepcopy(original)
        records = copy.deepcopy(old[:4])
        prior.update(attempts=records, directions=copy.deepcopy(records),
                     checked_directions=[x["direction_id"] for x in records],
                     partial_directions=[], unchecked_directions=[CURIOSITY, GENERAL],
                     audit_status="partial", audit_state="completed_unusable")
        prior["search_budget"].update(response_attempts=4, completed_calls=4,
            observed_call_items=sum(x["api"]["web_search_call_items_total"] for x in records),
            remaining_calls=3, exhausted=False, search_budget_exhausted=False,
            response_attempt_limit_exhausted=False, provider_overrun=False,
            stop_reason="controlled_before_refusals")
        return prior

    def compare(*, unknown=False):
        sends = []
        counts = {}
        waits = []

        class FakeResponses:
            def create(self, **kwargs):
                prompt_text = kwargs["input"]
                direction = next((d for d in coverage.AUDIT_DIRECTION_IDS
                                  if f"Идентификатор направления: {d}" in prompt_text), GENERAL)
                assert direction in {CURIOSITY, GENERAL}, "already-paid mandatory direction repeated"
                counts[direction] = counts.get(direction, 0) + 1
                sends.append(direction)
                if counts[direction] == 1:
                    raise refusal(direction)
                if unknown and direction == CURIOSITY:
                    raise TimeoutError("controlled unknown after confirmed refusal")
                return completed(direction, len(sends))

        class FakeClient:
            def __init__(self, **kwargs):
                expected = 2 if args.mode == "baseline" else 0
                assert kwargs["max_retries"] in {expected, 0}
                self.responses = FakeResponses()

        prior = before_refusals()
        preserved = copy.deepcopy(prior["attempts"])
        with mock.patch.object(openai, "OpenAI", FakeClient), \
                mock.patch("time.sleep", side_effect=lambda delay: waits.append(delay)):
            plan = execute(prior)
        assert prior["attempts"] == preserved
        assert plan["attempts"][:4] == preserved
        budget = plan["search_budget"]
        assert budget["maximum_calls"] == 7
        assert budget["completed_calls"] <= 7
        assert budget["response_attempts"] <= 7
        assert not budget["provider_overrun"]
        if args.mode == "baseline":
            assert budget["completed_calls"] == 5 and budget["response_attempts"] == 7, budget
            assert plan["audit_status"] == "budget_exhausted", plan["audit_status"]
            assert plan["partial_directions"] == [GENERAL]
            assert sends == [CURIOSITY, GENERAL, CURIOSITY], sends
            assert waits == []
        elif unknown:
            assert CURIOSITY in plan["partial_directions"]
            assert counts[CURIOSITY] == 2, counts
            assert plan["audit_status"] not in {"complete", "complete_with_gaps"}
            assert any(r.get("outcome") == "transport_error" and r["direction_id"] == CURIOSITY
                       for r in plan["attempts"])
        else:
            assert set(plan["checked_directions"]) == set(coverage.AUDIT_DIRECTION_IDS)
            assert plan["audit_status"] in {"complete", "complete_with_gaps"}, plan["audit_status"]
            assert sends[:4] == [CURIOSITY, CURIOSITY, GENERAL, GENERAL], sends
            assert waits[:2] == [5.074, 2.0], waits
            for record in plan["attempts"][4:6]:
                assert record["api"]["wire_attempts"] == 2
                assert len(record["api"]["rate_limit_refusals"]) == 1
        print("DEC27", args.mode, "unknown" if unknown else "controlled",
              "status", plan["audit_status"], "logical", budget["response_attempts"],
              "completed", budget["completed_calls"], "synthetic HTTP sends", sends, "waits", waits)

    old_snapshot = copy.deepcopy(original)
    with tempfile.TemporaryDirectory() as temp, \
            mock.patch.dict(os.environ, {"AI_DIGEST_USAGE_DIR": temp}), \
            mock.patch.object(socket.socket, "connect", forbidden), \
            mock.patch.object(socket, "create_connection", forbidden):
        with mock.patch.object(openai, "OpenAI", side_effect=AssertionError("legacy recovery must not call API")) as transport:
            legacy = execute(original)
            transport.assert_not_called()
        assert legacy["search_budget"]["completed_calls"] == 5
        assert legacy["search_budget"]["response_attempts"] == 7
        assert legacy["audit_status"] not in {"complete", "complete_with_gaps"}
        assert original == old_snapshot
        print("DEC27", args.mode, "legacy: blocked; zero model calls; original history unchanged")
        compare()
        if args.mode == "treatment":
            compare(unknown=True)
    with zipfile.ZipFile(args.artifact) as bundle:
        assert bundle.read(REPORT) == raw_report
    print("DEC27 OFFLINE REPLAY PASSED: no real model requests")


if __name__ == "__main__":
    main()
