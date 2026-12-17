from __future__ import annotations

import copy
import json
import sys
import types
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import coverage_slot_transport as protected
import ensure_story_coverage_runtime_base as runtime
import hybrid_search_completeness_v1 as hybrid

GENERAL = "general_coverage_gaps"
HYBRID = "models_products_research"


def raw_response(direction, *, cap=8000, status="completed", reason=None, searches=1):
    output = [{"id": f"search-{i}", "type": "web_search_call", "status": "completed",
               "action": {"type": "search", "query": "controlled query", "sources": []}}
              for i in range(searches)]
    output.append({"id": "navigation", "type": "web_search_call", "status": "completed",
                   "action": {"type": "open_page", "url": "https://example.com/controlled"}})
    payload = {"status": "complete_with_gaps", "direction_id": direction,
               "error_message": None, "notes": "offline", "candidates": [], "rejections": []}
    output_text = json.dumps(payload) if status == "completed" else '{"status":'
    output.append({"id": "message", "type": "message", "status": status,
                   "content": [{"type": "output_text", "text": output_text}]})
    return {"id": "resp_offline_transport", "model": "gpt-5.6-terra",
            "status": status, "usage": {}, "max_output_tokens": cap, "output": output,
            "incomplete_details": {"reason": reason} if reason else None, "error": None}


class FakeProvider:
    def __init__(self, raw):
        self.raw = raw
        self.requests = []
        self.clients = []

    def client(self, **kwargs):
        self.clients.append(kwargs)
        return types.SimpleNamespace(responses=types.SimpleNamespace(create=self.create))

    def create(self, **kwargs):
        self.requests.append(kwargs)
        value = copy.deepcopy(self.raw)
        # Match the SDK attribute interface and round-trip raw provider evidence.
        obj = protected._plain_object(value)
        obj.output_text = protected._plain_output_text(value)
        return obj

    def patch(self):
        return mock.patch.dict(sys.modules, {"openai": types.SimpleNamespace(OpenAI=self.client)})


def direct_usage(_stage, fn, **kwargs):
    return fn(**kwargs)


class SearchOutputTransportTests(unittest.TestCase):
    def test_protected_slot_higher_cap_and_no_extra_search_or_retry(self):
        for status, reason in (("completed", None), ("incomplete", "max_output_tokens")):
            with self.subTest(status=status):
                provider = FakeProvider(raw_response(GENERAL, status=status, reason=reason))
                journal = mock.Mock()
                with provider.patch(), mock.patch.object(runtime, "call_with_usage", direct_usage), \
                        mock.patch.object(runtime, "_LAST_AUDIT_RESULTS", []), \
                        mock.patch.object(runtime, "_LAST_AUDIT_RESULT", None):
                    if status == "completed":
                        result = protected.protected_policy_audit_request(
                            runtime, journal, api_key="offline", model="gpt-5.6-terra",
                            prompt="controlled", maximum_web_search_calls=1)
                        self.assertEqual(result.metadata["web_search_calls_completed"], 1)
                        self.assertEqual(result.metadata["web_search_call_items_total"], 2)
                    else:
                        with self.assertRaises(runtime.CoverageAuditResponseError) as error:
                            protected.protected_policy_audit_request(
                                runtime, journal, api_key="offline", model="gpt-5.6-terra",
                                prompt="controlled", maximum_web_search_calls=1)
                        self.assertEqual(error.exception.metadata["incomplete_details"]["reason"], reason)
                self.assertEqual(len(provider.requests), 1)
                self.assertEqual(provider.clients[0]["max_retries"], 0)
                self.assertEqual(provider.requests[0]["max_output_tokens"], 8000)
                self.assertEqual(provider.requests[0]["max_tool_calls"], 4)
                journal.mark_request_started.assert_called_once()
                journal.save_raw_response.assert_called_once()
                journal.save_result_snapshot.assert_called_once()
                snapshot = journal.save_result_snapshot.call_args.args[0]
                self.assertEqual(snapshot["metadata"]["configured_output_token_limit"], 8000)
                self.assertEqual(snapshot["metadata"]["web_search_calls_completed"], 1)
                self.assertEqual(snapshot["metadata"]["status"], status)
                self.assertEqual(bool(snapshot["validation_error"]), status != "completed")

    def test_historical_replay_does_not_invent_new_cap(self):
        provider = FakeProvider(raw_response(GENERAL, cap=3500))
        with provider.patch(), mock.patch.object(runtime, "_LAST_AUDIT_RESULTS", []), \
                mock.patch.object(runtime, "_LAST_AUDIT_RESULT", None):
            result, snapshot = protected.parse_raw_response(runtime, provider.raw)
        self.assertEqual(provider.requests, [])
        self.assertEqual(provider.clients, [])
        self.assertEqual(snapshot["metadata"]["configured_output_token_limit"], 3500)
        self.assertEqual(result.metadata["web_search_calls_completed"], 1)

    def test_hybrid_higher_cap_keeps_single_search_and_fail_closed(self):
        for status, searches, accepted in (("completed", 1, True),
                                           ("incomplete", 1, False),
                                           ("completed", 2, False)):
            with self.subTest(status=status, searches=searches):
                provider = FakeProvider(raw_response(HYBRID, status=status, searches=searches,
                    reason="max_output_tokens" if status == "incomplete" else None))
                with provider.patch(), mock.patch.object(hybrid, "call_with_usage", direct_usage):
                    if accepted:
                        _, metadata = hybrid.run_search_request(api_key="offline", model="gpt-5.6-terra",
                            prompt="controlled", direction_id=HYBRID)
                        self.assertEqual(metadata["web_search_calls_completed"], 1)
                        self.assertEqual(metadata["configured_output_token_limit"], 8000)
                    else:
                        with self.assertRaises(hybrid.CompletenessResponseError):
                            hybrid.run_search_request(api_key="offline", model="gpt-5.6-terra",
                                prompt="controlled", direction_id=HYBRID)
                self.assertEqual(len(provider.requests), 1)
                self.assertEqual(provider.requests[0]["max_output_tokens"], 8000)
                self.assertEqual(provider.requests[0]["max_tool_calls"], 4)
                self.assertEqual(provider.clients[0]["max_retries"], 2)
