#!/usr/bin/env python3
"""One-shot reviewed admission for the completed Dec 14 zero-pool incident.

Only the original, hash-pinned bundle is accepted. The owner-triggered workflow
reserves this incident before invocation. This is a new editorial intent for a
changed, independently reviewed pool, not retrying the original error response.
All ordinary freshness, coverage, editorial, and publication gates still run.
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path
from typing import Any

DATE = "2026-12-14"
RUN = "49195996754"
HASHES = {
    "2026-12-14/candidates.json": "94069c68e479ba6a7be656afe8651b1dc779c2dfbe774c8a0e23a9b73b5b74bd",
    "2026-12-14/editorial-output-raw.json": "3966cdfb888a35ddb3f9bbea46653770a160e30c1f75dec3fc3e2a00f0b97e09",
    "2026-12-14/agency-discovery-rescue.json": "25a8f119cc93519b1e868d701bb523c4a6ce7f2d2ba6924995d39e3429b1c216",
    "production-daily/coverage-audit.json": "23f7af28b5f6eadb7fb6c9255190d8f3bb7084ef40602ca79337568eaccd5fc3",
    "production-daily/usage-ledger.json": "8150f960c23458dd14842ffeb174bea4bd1b2db8689fa030471909be886fabfa",
    "production-daily/hybrid-completeness-2026-12-14.json": "3e2dc89d22b278ec7c0e54d54e118013f674188c260f7fced26f078711f04b2c",
    "production-daily/coverage-audit-passes/05-curiosity-response.json": "b47e4c2dfcdd7401758df0788dedb06d48fa59952f4515f7b0d9948ac3808cdd",
}
TRACE_PATHS = (
    "production-daily/hybrid-completeness-2026-12-14.json",
    "production-daily/coverage-audit-passes/05-curiosity-response.json",
)


def read(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def write(path: Path, payload: Any) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def require(ok: bool, why: str) -> None:
    if not ok:
        raise RuntimeError("Dec14 reviewed recovery refused: " + why)


def prepare(root: Path, *, model: str) -> dict[str, Any]:
    from story_coverage import merge_candidates
    from ensure_story_coverage_v8 import completed_prior_audit
    from editorial_repair_guard import prepare_required
    from source_freshness import verify_research_payload

    root = root.resolve()
    bundle = root / "automation" / "recovery" / RUN
    state = root / "automation" / "preview" / "production-daily"
    artifact = state.parent / DATE
    archive = root / "automation" / "archive" / "index.json"
    manifest = read(root / "automation" / "fixtures" / "dec14-reviewed-admissions.json")
    require(manifest.get("publication_date") == DATE and manifest.get("original_run_id") == int(RUN)
            and manifest.get("original_artifact_id") == 16710269579, "review manifest identity")
    for relative, expected in HASHES.items():
        path = bundle / relative
        require(path.is_file() and hashlib.sha256(path.read_bytes()).hexdigest() == expected,
                "original evidence hash mismatch: " + relative)

    # A previous repair of this incident would make the old zero-pool artifact
    # unsafe to reuse. The workflow also has a durable one-shot reservation.
    for directory in (bundle, state):
        require(not list(directory.rglob(f"editorial-repair-{DATE}*")),
                "repair journal or response already exists")
        require(not list(directory.rglob(f"coverage-audit-merged-candidates-{DATE}.json")),
                "persisted merged research already exists")
    recovery = read(state / "recovery.json")
    require(recovery.get("status") == "ok" and recovery.get("publication_date") == DATE
            and (root / str(recovery.get("selected_source", ""))).resolve() == (bundle / DATE).resolve(),
            "selected recovery source is not the exact original run")
    base = read(bundle / DATE / "candidates.json")
    raw = read(bundle / DATE / "editorial-output-raw.json")
    prior = read(bundle / "production-daily" / "coverage-audit.json")
    require(read(artifact / "candidates.json") == base, "restored research changed")
    require(read(artifact / "editorial-output-raw.json") == raw, "restored editorial changed")
    require(read(state / "coverage-audit.json") == prior, "restored Coverage changed")
    require(raw.get("status") == "error" and raw.get("selected_candidate_ids") == [],
            "original editorial was not a zero-selection response")
    require(prior.get("editorial_stop") is True
            and prior.get("candidate_pool_after", {}).get("total") == 0
            and prior.get("search_budget", {}).get("completed_calls") == 7
            and prior.get("source_health_contract_version") == 8
            and completed_prior_audit(prior), "completed zero-pool audit not proved")
    require(all(not row.get("candidates") for row in prior["directions"]),
            "unexpected candidate additions in prior Coverage")
    require(not (artifact / "stories.json").exists(), "unexpected completed stories")

    additions = manifest["candidates"]
    require(len(additions) == len(TRACE_PATHS), "review manifest count")
    for candidate, trace in zip(additions, TRACE_PATHS):
        require(candidate["primary_source"]["url"].encode("utf-8") in (bundle / trace).read_bytes(),
                "reviewed primary URL absent from saved search")
    archived = read(archive)
    archive_urls = {str(url).rstrip("/") for item in archived["items"] for url in item.get("source_urls", [])}
    require(all(source["url"].rstrip("/") not in archive_urls
                for candidate in additions for source in [candidate["primary_source"], *candidate["supporting_sources"]]),
            "reviewed source already present in archive")
    merged, accepted, rejected = merge_candidates(base, additions, maximum_candidates=20)
    require(len(accepted) == 2 and not rejected, "ordinary candidate admission failed")
    require(merged["candidates"][0] == base["candidates"][0], "original exclusion changed")
    merged["research_notes"] = (
        str(base.get("research_notes", "")).rstrip() +
        "\nРучной редакционный пересмотр выпуска 14 декабря: два материала из сохранённой выдачи. "
        "Независимая проверка публикаций; не результат нового вызова Terra. "
        "Исходное временное окно и исключения сохранены."
    ).strip()
    require(merged["search_window"] == base["search_window"], "search window changed")

    # Read-only dry admission through the existing public proof, before any
    # paid editorial intent. The actual protected runner repeats this proof.
    verified, freshness = verify_research_payload(merged)
    require(freshness.get("eligible_after", 0) >= 1, "no candidate passed live Source Freshness")
    report = {
        "publication_date": DATE,
        "original_run_id": int(RUN),
        "original_artifact_id": 16710269579,
        "original_evidence_sha256": HASHES,
        "operator_review": manifest,
        "source_freshness_preflight": freshness,
        "eligible_ids": [c["id"] for c in verified["candidates"] if c.get("recommendation") in {"include", "consider"}],
        "new_web_search_calls": 0,
        "new_paid_editorial_intents": 1,
    }
    write(state / "dec14-reviewed-admission.json", report)
    # Preserve the old response separately: the ordinary generator will
    # produce a genuinely new raw response in the derived artifact directory.
    (state / "dec14-original-editorial-raw.json").write_bytes((bundle / DATE / "editorial-output-raw.json").read_bytes())
    (state / "dec14-original-coverage-audit.json").write_bytes((bundle / "production-daily" / "coverage-audit.json").read_bytes())
    write(artifact / "candidates.json", merged)
    persisted = state / f"coverage-audit-merged-candidates-{DATE}.json"
    write(persisted, merged)
    # Intentionally new intent, not an ambiguous legacy retry. The exact
    # historical error, absence of any repair, and zero paid repair usage are
    # pinned above. Existing prepare_required / load_required remain unchanged.
    prepare_required(publication_date=DATE, state_dir=state,
                     persisted_research_path=persisted, archive_path=archive,
                     artifact_dir=artifact, model=model)
    return report


if __name__ == "__main__":
    import os
    result = prepare(Path(__file__).resolve().parents[2], model=os.environ["OPENAI_TEXT_MODEL"])
    print("Dec14 reviewed admission prepared; eligible:", result["eligible_ids"])
