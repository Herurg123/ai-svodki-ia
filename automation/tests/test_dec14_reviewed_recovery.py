from __future__ import annotations

import hashlib
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
import prepare_dec14_reviewed_recovery as reviewed
import editorial_repair_guard as guard
import source_freshness

DATE = reviewed.DATE
MODEL = "gpt-5.6-terra"
DIRECTIONS = ["security_world", "security_russia", "security_asia",
              "legal_copyright_scraping", "curiosity", "general_coverage_gaps"]


class Dec14ReviewedRecoveryTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.bundle = self.root / "automation/recovery" / reviewed.RUN
        self.state = self.root / "automation/preview/production-daily"
        self.artifact = self.state.parent / DATE
        self.archive = self.root / "automation/archive/index.json"
        manifest_path = self.root / "automation/fixtures/dec14-reviewed-admissions.json"
        manifest_path.parent.mkdir(parents=True)
        shutil.copyfile(SCRIPTS.parent / "fixtures/dec14-reviewed-admissions.json", manifest_path)
        self.manifest = reviewed.read(manifest_path)
        self.base = {
            "publication_date": DATE, "status": "ok",
            "search_window": {"start_at": "2026-12-12T05:06:36+03:00",
                              "end_at": "2026-12-14T05:06:27+03:00",
                              "start_date": "2026-12-12", "end_date": DATE},
            "candidates": [{"id": "cand-001", "title": "Original stale event",
                            "primary_source": {"url": "https://example.test/old"},
                            "recommendation": "exclude"}],
            "research_notes": "Original notes.",
        }
        self.prior = {
            "publication_date": DATE, "status": "error",
            "editorial_stop": True, "candidate_pool_after": {"total": 0},
            "audit_state": "completed_usable", "audit_status": "complete_with_gaps",
            "api": {"status": "completed"}, "web_search_performed": True,
            "checked_directions": DIRECTIONS, "required_directions": DIRECTIONS,
            "directions": [{"direction_id": d, "candidates": []} for d in DIRECTIONS],
            "search_budget": {"completed_calls": 7},
            "recall_sentinel": {"status": "complete_with_gaps", "version": 8},
            "source_health_contract_version": 8,
            "editorial_completion_required": True, "editorial_completion_performed": False,
        }
        self.raw = {"status": "error", "selected_candidate_ids": []}
        data = {
            f"{DATE}/candidates.json": self.base,
            f"{DATE}/editorial-output-raw.json": self.raw,
            f"{DATE}/agency-discovery-rescue.json": {"state": "completed_no_addition"},
            "production-daily/coverage-audit.json": self.prior,
            "production-daily/usage-ledger.json": {"unique_calls": 26},
        }
        for candidate, path in zip(self.manifest["candidates"], reviewed.TRACE_PATHS):
            data[path] = {"url": candidate["primary_source"]["url"]}
        self.hashes = {}
        for path, payload in data.items():
            dest = self.bundle / path
            reviewed.write(dest, payload)
            self.hashes[path] = hashlib.sha256(dest.read_bytes()).hexdigest()
        reviewed.write(self.artifact / "candidates.json", self.base)
        reviewed.write(self.artifact / "editorial-output-raw.json", self.raw)
        reviewed.write(self.state / "coverage-audit.json", self.prior)
        reviewed.write(self.state / "recovery.json", {
            "status": "ok", "publication_date": DATE,
            "selected_source": str(self.bundle / DATE),
        })
        reviewed.write(self.archive, {"items": []})

    def test_review_creates_new_sealed_intent_with_no_change_to_original(self):
        with patch.object(reviewed, "HASHES", self.hashes), patch.object(
            source_freshness, "verify_research_payload",
            side_effect=lambda research: (research, {"eligible_after": 2})
        ):
            result = reviewed.prepare(self.root, model=MODEL)
        self.assertEqual(result["new_web_search_calls"], 0)
        self.assertEqual(result["eligible_ids"], ["cand-002", "cand-003"])
        persisted = self.state / f"coverage-audit-merged-candidates-{DATE}.json"
        merged = reviewed.read(persisted)
        self.assertEqual(merged["search_window"], self.base["search_window"])
        self.assertEqual(merged["candidates"][0], self.base["candidates"][0])
        context = guard.load_required(publication_date=DATE, state_dir=self.state,
                                      persisted_research_path=persisted, archive_path=self.archive,
                                      artifact_dir=self.artifact, model=MODEL)
        self.assertTrue(context.intent_sha256)
        self.assertEqual(reviewed.read(self.artifact / "editorial-output-raw.json"), self.raw)
        for name, digest in self.hashes.items():
            self.assertEqual(hashlib.sha256((self.bundle / name).read_bytes()).hexdigest(), digest)
        with patch.object(reviewed, "HASHES", self.hashes), self.assertRaisesRegex(RuntimeError, "already exists"):
            reviewed.prepare(self.root, model=MODEL)

    def test_zero_freshness_does_not_authorize_editorial(self):
        with patch.object(reviewed, "HASHES", self.hashes), patch.object(
            source_freshness, "verify_research_payload",
            side_effect=lambda research: (research, {"eligible_after": 0})
        ), self.assertRaisesRegex(RuntimeError, "no candidate passed"):
            reviewed.prepare(self.root, model=MODEL)
        self.assertFalse((self.state / f"editorial-repair-{DATE}.json").exists())

    def test_changed_evidence_refuses_before_source_verification(self):
        reviewed.write(self.bundle / DATE / "editorial-output-raw.json", {"status": "ok"})
        with patch.object(reviewed, "HASHES", self.hashes), patch.object(
            source_freshness, "verify_research_payload"
        ) as verify, self.assertRaisesRegex(RuntimeError, "hash mismatch"):
            reviewed.prepare(self.root, model=MODEL)
        verify.assert_not_called()


if __name__ == "__main__":
    unittest.main()
