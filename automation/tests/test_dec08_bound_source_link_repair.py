"""Offline exact-link correction and protected public runner regression.

The synthetic transport fixture is derived from a previously published digest.
Only the manifest is rebound for the synthetic test, never in production.
The real December 8 hashes are separately checked against original ZIP evidence.
"""
from __future__ import annotations

import copy
import json
import os
import sys
import tempfile
import unittest
from contextlib import ExitStack
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "automation" / "scripts"))
import editorial_dec08_link_repair as fix
import editorial_reconciliation as reconciliation
import editorial_repair_guard as guard
import generate_digest_preview as generator
import run_digest_preview as runner
import run_editorial_repair as protected

FIXTURE = Path(__file__).with_name("fixtures") / "dec08_link_replay_synthetic.json"
MODEL = "gpt-5.6-terra"


def write(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n",
                    encoding="utf-8")


class December08SourceLinkReplayTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))
        self.research = self.fixture["research"]
        self.editorial = self.fixture["editorial"]
        self.date = self.research["publication_date"]
        self.preview = self.root / "automation/preview"
        self.artifact = self.preview / self.date
        self.state = self.preview / "production-daily"
        self.persisted = self.state / f"coverage-audit-merged-candidates-{self.date}.json"
        self.runtime_root = self.root / "automation/fixtures/research/.runtime"
        self.runtime = self.runtime_root / f".coverage-audit-{self.date}.json"
        self.archive = self.root / "automation/archive/index.json"
        self.artifact.mkdir(parents=True)
        window = self.research["search_window"]
        write(self.archive, {"items": [{
            "date": window["latest_archive_date"],
            "search_cutoff_at": window["latest_archive_at"],
            "title": "Synthetic continuity anchor",
            "source_urls": [], "stories": [],
        }]})
        write(self.persisted, self.research)
        write(self.runtime, self.research)
        write(self.artifact / "candidates.json", self.research)
        self.context = guard.prepare_required(
            publication_date=self.date, state_dir=self.state,
            persisted_research_path=self.persisted, archive_path=self.archive,
            artifact_dir=self.artifact, model=MODEL,
        )
        self.calls = []
        self.original = copy.deepcopy(self.editorial)

    def invoke_public_runner(self):
        test = self

        class Responses:
            def __init__(self, client):
                self._client = client

            def create(self, **kwargs):
                test.calls.append(kwargs)
                if len(test.calls) != 1:
                    raise AssertionError("Saved response must never call transport again")
                return SimpleNamespace(
                    id="resp-offline-dec08-regression", model=MODEL, status="completed",
                    service_tier="default", usage={}, output=[],
                    error=None, output_text=json.dumps(test.editorial, ensure_ascii=False),
                    _transport={},
                )

        class Client:
            def __init__(self, **kwargs):
                self.responses = Responses(self)

            def with_options(self, **kwargs):
                if kwargs != {"max_retries": 0}:
                    raise AssertionError("Protected transport must disable retries")
                return self

        def invoke(stage, callback, **kwargs):
            if stage != "editorial":
                raise AssertionError("Unexpected paid stage " + stage)
            request = {k: v for k, v in kwargs.items() if not k.startswith("usage_")}
            return callback(**request)

        argv = [
            "run_editorial_repair.py", "--publication-date", self.date,
            "--minimum-candidates", "7", "--maximum-candidates", "20",
            "--minimum-selected-stories", "7", "--maximum-selected-stories", "12",
            "--repair-persisted-research", str(self.persisted),
            "--repair-state-dir", str(self.state),
            "--repair-archive", str(self.archive),
            "--repair-artifact-dir", str(self.artifact),
            "--research-input", str(self.runtime),
        ]
        # This fixture is already post-Freshness. No source-page HTTP fetch
        # and no provider transport other than the single in-memory response.
        # All generator, editorial, journal and publication validation is real.
        with ExitStack() as stack:
            stack.enter_context(patch.dict(os.environ, {
                "OPENAI_API_KEY": "offline-test-key", "OPENAI_TEXT_MODEL": MODEL
            }))
            stack.enter_context(patch.object(sys, "argv", argv))
            for module, values in [
                (generator, {"REPOSITORY_ROOT": self.root, "PREVIEW_ROOT": self.preview,
                             "ARCHIVE_PATH": self.archive, "OpenAI": Client,
                             "call_with_usage": invoke}),
                (runner, {"REPOSITORY_ROOT": self.root, "PREVIEW_ROOT": self.preview,
                          "PRODUCTION_PREVIEW_ROOT": self.state,
                          "TRUSTED_RUNTIME_RESEARCH_ROOT": self.runtime_root}),
            ]:
                for key, value in values.items():
                    stack.enter_context(patch.object(module, key, value))
            stack.enter_context(patch.object(runner, "_verify_trusted_source_freshness",
                                             return_value=None))
            # The public wrapper replaces these functions in-process. Restore
            # them after each call to avoid leaking patches into other tests.
            for key in ("expected_search_window", "validate_research",
                        "validate_editorial", "normalize_article_html",
                        "validate_article_policy", "sanitize_research_candidates"):
                if hasattr(generator, key):
                    stack.enter_context(patch.object(generator, key, getattr(generator, key)))
            return protected.main()

    def manifest(self):
        raw_path = self.artifact / "editorial-output-raw.json"
        journal = json.loads(self.context.journal_path.read_text(encoding="utf-8"))
        article = self.editorial["digest"]["article_html"]
        start = article.index("<h3>")
        end = article.index("<h3>", start + 4)
        return {
            "DATE": self.date, "RAW_SHA": fix.sha(raw_path.read_bytes()),
            "RESPONSE_FILE_SHA": fix.sha(self.context.response_path.read_bytes()),
            "ARTICLE_SHA": fix.sha(article), "STORY_SHA": fix.sha(article[start:end]),
            "OUTPUT_SHA": fix.sha(article.replace(self.fixture["anchor"], self.fixture["linked"])),
            "SELECTED": self.editorial["selected_candidate_ids"],
            "EXCLUDED": self.editorial["excluded_candidate_ids"],
            "CANDIDATE_ID": self.editorial["selected_candidate_ids"][0],
            "SOURCE": self.fixture["source"], "SUPPORT": self.fixture["support"],
            "ANCHOR": self.fixture["anchor"], "LINKED": self.fixture["linked"],
            "JOURNAL_IDENTITY": {key: journal[key] for key in fix.JOURNAL_IDENTITY},
        }

    def test_public_protected_replay_fails_red_then_validates_without_second_transport(self):
        self.assertEqual(self.invoke_public_runner(), 1)
        info = json.loads((self.artifact / "run-info.json").read_text(encoding="utf-8"))
        self.assertIn("В article_html отсутствуют ссылки из sources:", info["error"])
        self.assertIn(generator.normalize_url(self.fixture["source"]), info["error"])
        self.assertEqual(guard.journal_state(self.state, self.date), "response_saved")
        raw_path = self.artifact / "editorial-output-raw.json"
        original_raw = raw_path.read_bytes()
        original_response = self.context.response_path.read_bytes()
        original_input = self.persisted.read_bytes()
        original_archive = self.archive.read_bytes()
        self.assertEqual(len(self.calls), 1)
        with patch.multiple(fix, **self.manifest()):
            self.assertEqual(self.invoke_public_runner(), 0)
        self.assertEqual(len(self.calls), 1)
        self.assertEqual(guard.journal_state(self.state, self.date), "validated")
        guard.publication_safe(self.artifact, self.state)
        self.assertEqual(raw_path.read_bytes(), original_raw)
        self.assertEqual(self.context.response_path.read_bytes(), original_response)
        self.assertEqual(self.persisted.read_bytes(), original_input)
        self.assertEqual(self.archive.read_bytes(), original_archive)
        audit = json.loads((self.artifact / "editorial-reconciliation.json").read_text())
        self.assertEqual(audit["status"], "applied")
        self.assertEqual(audit["provider_calls"], 0)
        self.assertIn('href="' + self.fixture["source"] + '"',
                      (self.artifact / "article.html").read_text())
        self.assertEqual(self.editorial, self.original)

    def test_exact_manifest_is_fail_closed_for_mutated_evidence_and_source_identity(self):
        self.assertEqual(self.invoke_public_runner(), 1)
        raw = self.artifact / "editorial-output-raw.json"
        journal = self.context.journal_path
        response = self.context.response_path
        evidence = {p: p.read_bytes() for p in (raw, journal, response)}
        candidates = json.loads((self.artifact / "candidates.json").read_text())["candidates"]
        manifest = self.manifest()

        def apply(rows, date=self.date):
            return reconciliation.reconcile_exact_approved_incident(
                self.editorial, rows, publication_date=date, raw_path=raw, journal_path=journal)

        with patch.multiple(fix, **manifest):
            result, audit = apply(candidates)
            self.assertEqual(audit["status"], "applied")
            self.assertEqual(result["digest"]["article_html"],
                             self.editorial["digest"]["article_html"].replace(
                                 self.fixture["anchor"], self.fixture["linked"]))
            unmodified, audit = apply(candidates, "2026-12-09")
            self.assertEqual(unmodified, self.original)
            self.assertEqual(audit["status"], "not_applicable")
            for target in evidence:
                with self.subTest(tampered=target.name):
                    target.write_bytes(evidence[target] + b" ")
                    # Journal seals bind canonical JSON, so whitespace-only
                    # changes are permitted there; mutate a semantic field.
                    if target == journal:
                        data = json.loads(evidence[target])
                        data["archive_sha256"] = "tampered"
                        write(target, data)
                    with self.assertRaises(ValueError):
                        apply(candidates)
                    target.write_bytes(evidence[target])
            changed = copy.deepcopy(candidates)
            owner = next(c for c in changed if c["id"] == manifest["CANDIDATE_ID"])
            owner["verification_status"] = "unconfirmed"
            with self.assertRaisesRegex(ValueError, "eligibility"):
                apply(changed)
            changed = copy.deepcopy(candidates)
            other = next(c for c in changed if c["id"] != manifest["CANDIDATE_ID"])
            other["event_origin_url"] = manifest["SOURCE"]
            with self.assertRaisesRegex(ValueError, "ownership"):
                apply(changed)
        self.assertEqual({p: p.read_bytes() for p in evidence}, evidence)
        self.assertEqual(self.editorial, self.original)


if __name__ == "__main__":
    unittest.main()
