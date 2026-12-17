from __future__ import annotations

import copy
import json
import sys
import types
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "automation/scripts"))
import ensure_story_coverage_runtime_base as runtime

policy = runtime._policy
DIRECTIONS = list(policy.AUDIT_DIRECTION_IDS)
GENERAL = "general_coverage_gaps"


def api(identity, *, status="completed", reason=None, searches=1):
    return {"response_id": identity, "status": status, "web_search_calls": searches,
            "web_search_calls_completed": searches, "web_search_call_items_total": searches,
            "actual_queries": ["controlled query"], "consulted_sources": [],
            "budget_overrun": searches > 1, "incomplete_details": {"reason": reason} if reason else None}


def record(direction, number, *, reason=None):
    return {"direction_id": direction, "attempt": number, "status": "error" if reason else "checked",
            "actual_queries": ["controlled query"], "candidates": [], "label": direction,
            "api": api(f"resp_{direction}_{number}", status="incomplete" if reason else "completed", reason=reason)}


def prior(failures=1, reason="max_output_tokens"):
    records = [record(d, 1) for d in DIRECTIONS if d != GENERAL]
    records.extend(record(GENERAL, n, reason=reason) for n in range(1, failures + 1))
    return {"publication_date": "2026-12-17", "attempts": records, "directions": records,
            "checked_directions": [d for d in DIRECTIONS if d != GENERAL],
            "partial_directions": [GENERAL], "unchecked_directions": [],
            "audit_status": "budget_exhausted" if failures == 2 else "partial",
            "search_budget": {"completed_calls": len(records), "response_attempts": len(records),
                              "observed_call_items": len(records), "provider_overrun": False}}


def execute(previous, *, maximum=7, incident=False):
    return policy.execute_audit_plan(api_key="offline", model="gpt-5.6-terra",
        template="{{DIRECTION_ID}} attempt {{DIRECTION_ATTEMPT}}",
        publication_date="2026-12-17", search_window={"start_at": "2026-12-16T06:00:00+03:00",
                                                    "end_at": "2026-12-17T06:00:00+03:00"},
        missing_total=6, maximum_web_search_calls=maximum, existing_candidates=[],
        archive={}, prior_plan=previous, incident_extra_retry=incident)


class CoverageOutputRecoveryTests(unittest.TestCase):
    def test_normal_output_limit_and_strict_incident_transport(self):
        for strict, limit, retries, tools in ((False, 8000, 2, 4), (True, 12000, 0, 1)):
            with self.subTest(strict=strict):
                captured = {}
                class Item:
                    type = "web_search_call"
                    status = "completed"
                    action = {"type": "search", "query": "controlled query", "sources": []}
                class Response:
                    id = "resp_offline_transport"
                    status = "completed"
                    model = "gpt-5.6-terra"
                    usage = {}
                    output = [Item()]
                    output_text = json.dumps({"status": "complete_with_gaps", "direction_id": GENERAL,
                        "candidates": [], "rejections": [], "notes": "offline", "error_message": None})
                    def model_dump(self):
                        return {"id": self.id, "status": self.status}
                class Responses:
                    def create(self, **kwargs):
                        captured.update(kwargs)
                        return Response()
                class Client:
                    def __init__(self, **kwargs):
                        captured["retries"] = kwargs["max_retries"]
                        self.responses = Responses()
                fake = types.ModuleType("openai")
                fake.OpenAI = Client
                kwargs = {"output_token_limit": limit, "strict_single_search": True} if strict else {}
                with mock.patch.dict(sys.modules, {"openai": fake}):
                    result = runtime.run_audit_request(api_key="offline", model="gpt-5.6-terra",
                        prompt=GENERAL, maximum_web_search_calls=1, **kwargs)
                self.assertIsNone(result.validation_error)
                self.assertEqual(captured["max_output_tokens"], limit)
                self.assertEqual(captured["max_tool_calls"], tools)
                self.assertEqual(captured["retries"], retries)
                self.assertEqual(result.metadata["configured_output_token_limit"], limit)

    def test_adaptive_retry_keeps_history_and_seven_search_cap(self):
        original = prior()
        before = copy.deepcopy(original)
        with mock.patch.object(policy, "run_audit_request",
                return_value=({"direction_id": GENERAL, "status": "complete_with_gaps", "candidates": []},
                              api("resp_retry"))) as transport:
            result = execute(original)
        transport.assert_called_once()
        self.assertEqual(transport.call_args.kwargs["output_token_limit"], 12000)
        self.assertNotIn("strict_single_search", transport.call_args.kwargs)
        self.assertEqual(original, before)
        self.assertEqual(result["search_budget"]["completed_calls"], 7)
        self.assertEqual(result["audit_status"], "complete_with_gaps")
        self.assertEqual(result["api"]["status"], "completed")
        self.assertEqual(result["api"]["historical_response_status"], "partial")
        self.assertEqual(result["api"]["response_statuses"][-2:], ["incomplete", "completed"])
        self.assertEqual(result["api"]["superseded_output_limit_response_ids"], [f"resp_{GENERAL}_1"])

    def test_exhausted_normal_path_cannot_spend(self):
        with mock.patch.object(policy, "run_audit_request", side_effect=AssertionError("paid call")) as transport:
            result = execute(prior(failures=2))
        transport.assert_not_called()
        self.assertEqual(result["audit_status"], "budget_exhausted")
        self.assertEqual(result["api"]["status"], "partial")

    def test_foreign_direction_and_overrun_cannot_supersede(self):
        for direction, searches in ((DIRECTIONS[0], 1), (GENERAL, 2)):
            with self.subTest(direction=direction, searches=searches):
                with mock.patch.object(policy, "run_audit_request",
                        return_value=({"direction_id": direction, "status": "complete", "candidates": []},
                                      api("resp_wrong", searches=searches))):
                    result = execute(prior())
                self.assertEqual(result["api"]["status"], "partial")
                self.assertFalse(result["api"].get("superseded_output_limit_response_ids"))

    def test_other_incomplete_reason_does_not_get_token_override(self):
        with mock.patch.object(policy, "run_audit_request",
                return_value=({"direction_id": GENERAL, "status": "complete", "candidates": []},
                              api("resp_retry"))) as transport:
            result = execute(prior(reason="content_filter"))
        self.assertNotIn("output_token_limit", transport.call_args.kwargs)
        self.assertEqual(result["api"]["status"], "partial")

    def test_incident_is_exactly_one_third_attempt_and_no_normal_extension(self):
        original = prior(failures=2)
        with mock.patch.object(policy, "run_audit_request",
                return_value=({"direction_id": GENERAL, "status": "complete", "candidates": []},
                              api("resp_third"))) as transport:
            result = execute(original, maximum=8, incident=True)
        transport.assert_called_once()
        self.assertEqual(transport.call_args.kwargs["output_token_limit"], 12000)
        self.assertIs(transport.call_args.kwargs["strict_single_search"], True)
        self.assertEqual(result["attempts"][:7], original["attempts"])
        self.assertEqual(result["attempts"][-1]["attempt"], 3)
        self.assertEqual(result["search_budget"]["completed_calls"], 8)
        self.assertEqual(result["search_budget"]["remaining_calls"], 0)
        self.assertEqual(len(result["api"]["superseded_output_limit_response_ids"]), 2)
        wrong = copy.deepcopy(original)
        wrong["publication_date"] = "2026-12-16"
        with mock.patch.object(policy, "run_audit_request") as transport:
            with self.assertRaises(RuntimeError):
                execute(wrong, maximum=8, incident=True)
        transport.assert_not_called()


if __name__ == "__main__":
    unittest.main()
