from __future__ import annotations

import sys
import types
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import coverage_rate_limit as throttle


class FakeRateLimitError(Exception):
    def __init__(self, *, hint="4.074s", headers=None, error_type="tokens", code="rate_limit_exceeded",
                 extra=None):
        super().__init__("controlled HTTP 429")
        self.status_code = 429
        self.response = types.SimpleNamespace(status_code=429, headers=headers or {})
        self.body = {"message": "Please try again in " + hint, "type": error_type,
                     "code": code, "param": None, **(extra or {})}


class CoverageRateLimitTests(unittest.TestCase):
    def run_wire(self, outcomes):
        response = object()
        results = [response if x == "ok" else x for x in outcomes]
        callback = mock.Mock(side_effect=results)
        usage = mock.Mock(side_effect=lambda stage, fn, **kw: fn(**kw))
        fake = types.SimpleNamespace(RateLimitError=FakeRateLimitError)
        return response, callback, usage, mock.patch.dict(sys.modules, {"openai": fake})

    def test_two_confirmed_refusals_then_one_response(self):
        response, wire, usage, sdk = self.run_wire([
            FakeRateLimitError(hint="4.074s"),
            FakeRateLimitError(hint="399ms", headers={"retry-after-ms": "3000"}), "ok"])
        with sdk, mock.patch.object(throttle.time, "sleep") as sleep:
            got, refusals = throttle.call_coverage_with_rate_limit_retry(usage, wire, model="offline")
        self.assertIs(got, response)
        self.assertEqual(wire.call_count, 3)
        self.assertEqual(usage.call_count, 3)
        self.assertEqual(sleep.call_args_list, [mock.call(5.074), mock.call(4.0)])
        self.assertEqual([x["http_status"] for x in refusals], [429, 429])
        self.assertEqual([x["wire_attempt"] for x in refusals], [1, 2])

    def test_ambiguous_quota_and_provider_stop_never_resend(self):
        for failure, expected in [
            (TimeoutError("unknown"), TimeoutError),
            (FakeRateLimitError(error_type="insufficient_quota", code="insufficient_quota"), FakeRateLimitError),
            (FakeRateLimitError(extra={"response_id": "resp_possible"}), FakeRateLimitError),
            (FakeRateLimitError(headers={"x-should-retry": "false"}), throttle.CoverageRateLimitDeferred),
            (FakeRateLimitError(headers={"retry-after": "120"}), throttle.CoverageRateLimitDeferred),
        ]:
            with self.subTest(failure=failure):
                _, wire, usage, sdk = self.run_wire([failure, "ok"])
                with sdk, mock.patch.object(throttle.time, "sleep") as sleep:
                    with self.assertRaises(expected):
                        throttle.call_coverage_with_rate_limit_retry(usage, wire)
                wire.assert_called_once()
                sleep.assert_not_called()

    def test_unknown_after_refusal_is_not_resent(self):
        _, wire, usage, sdk = self.run_wire([FakeRateLimitError(), TimeoutError("unknown"), "ok"])
        with sdk, mock.patch.object(throttle.time, "sleep") as sleep:
            with self.assertRaises(throttle.CoverageTransportUnknown) as caught:
                throttle.call_coverage_with_rate_limit_retry(usage, wire)
        self.assertEqual(wire.call_count, 2)
        sleep.assert_called_once()
        self.assertEqual(len(caught.exception.refusals), 1)

    def test_persistent_rate_limit_is_bounded(self):
        _, wire, usage, sdk = self.run_wire([FakeRateLimitError() for _ in range(4)])
        with sdk, mock.patch.object(throttle.time, "sleep") as sleep:
            with self.assertRaises(throttle.CoverageRateLimitDeferred) as caught:
                throttle.call_coverage_with_rate_limit_retry(usage, wire)
        self.assertEqual(wire.call_count, 3)
        self.assertEqual(sleep.call_count, 2)
        self.assertEqual(caught.exception.reason, "wire_attempt_limit")
        self.assertEqual(len(caught.exception.refusals), 3)


if __name__ == "__main__":
    unittest.main()
