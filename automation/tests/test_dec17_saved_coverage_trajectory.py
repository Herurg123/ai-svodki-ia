from __future__ import annotations

import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
from replay_dec17_saved_coverage import validate_trajectory


class Dec17SavedTrajectoryTests(unittest.TestCase):
    def setUp(self):
        self.raw = {"status": "completed", "incomplete_details": None, "error": None,
                    "tool_usage": {"web_search": {"num_requests": 1}},
                    "output": [{"type": "web_search_call", "status": "completed", "action": {"type": "search"}},
                               {"type": "web_search_call", "status": "searching", "action": {"type": "open_page"}}]}

    def test_navigation_is_not_a_second_search(self):
        validate_trajectory(self.raw)

    def test_two_searches_rejected(self):
        self.raw["output"].append(copy.deepcopy(self.raw["output"][0]))
        with self.assertRaises(RuntimeError):
            validate_trajectory(self.raw)

    def test_unknown_action_rejected(self):
        self.raw["output"][1]["action"]["type"] = "unknown"
        with self.assertRaises(RuntimeError):
            validate_trajectory(self.raw)

    def test_incomplete_rejected(self):
        self.raw["status"] = "incomplete"
        with self.assertRaises(RuntimeError):
            validate_trajectory(self.raw)

    def test_meter_mismatch_rejected(self):
        self.raw["tool_usage"]["web_search"]["num_requests"] = 2
        with self.assertRaises(RuntimeError):
            validate_trajectory(self.raw)

    def test_missing_meter_rejected(self):
        self.raw.pop("tool_usage")
        with self.assertRaises(RuntimeError):
            validate_trajectory(self.raw)
