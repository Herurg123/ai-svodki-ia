# P0: durable Coverage editorial-repair recovery

Status: active production contract from 2026-09-11.

This note documents the narrow P0 repair introduced after the 2026-09-11 recovery incident. It changes recovery/completion semantics only. It does not increase Primary, Agency, Hybrid or Coverage Web Search budgets, does not weaken Event/Source Freshness, and does not change editorial ranking.

## Incident and required invariant

The 2026-09-11 paid Research and first Editorial had already completed when Mandatory Coverage added a candidate and required a saved-research editorial rerun. The recovery workflow correctly reused the paid same-day artifact and skipped full Research, but the recovery path did not have the pinned OpenAI text runtime available. The required rerun failed before provider admission with `ModuleNotFoundError: No module named 'openai'`, after which the pre-repair digest could still be published.

The runtime dependency invariant additionally requires the pinned OpenAI SDK
to be installed before every non-terminal Coverage entrypoint, including a
recovered `full` artifact with `text_api_needed=false`. Completed prior
Coverage directions cannot rule out a deferred editorial-repair obligation.
This bootstrap does not authorize any provider request; durable journal states
and at-most-once admission checks remain authoritative. The 2026-11-16 run
43808498660 demonstrated the missing-SDK failure again on this recovery path.

The P0 invariant is therefore:

1. already-paid full Research is never repeated merely to repair Coverage editorial completion;
2. once Coverage creates a required editorial-repair obligation, that obligation survives process/recovery boundaries;
3. publication is fail-closed while that obligation is unresolved;
4. an ambiguous provider outcome is never automatically retried;
5. a durable provider response is replayed offline rather than sent again.

## Temporary runtime ingress (2026-11 hardening)

Fresh Coverage and P0 `_resume_pending` use one trusted handoff path:
`automation/fixtures/research/.runtime/.coverage-audit-YYYY-MM-DD.json`.
The P0 wrapper reconstructs it byte-for-byte from the durable
`automation/preview/production-daily/coverage-audit-merged-candidates-YYYY-MM-DD.json`
and removes it in `finally` even if the guarded rerun fails; the original
research, journal and saved provider response are never deleted. The old
fixture-root sibling path is not a trusted runtime override and is not
ignored by Git. Publication still rejects any unrelated tracked/untracked
changes via `validate_publish_changes.py`. This change does not admit,
retry or reorder any Editorial Repair provider request.

## Sealed research on zero-admission replay (2026-11-22)

For the 2026-12-08 source-link incident, the protected replay permits only the
exact reviewed derived HTML correction through the existing reconciliation
hook. The immutable raw JSON and sealed response file remain byte-identical;
the exact v2 journal identity, candidate/source ownership and expected output
hash are checked. The rule does not alter `mark_validated`,
`publication_safe`, request binding or any other provider state. A normal
validation failure is still non-publishable. See the canonical architecture.


When an already-complete Coverage audit is replayed over its previously
merged candidates, zero accepted candidates must not append any new
`research_notes` line. The entire research object is journal-hash-bound,
not only the candidate array. Before any persisted-input write, Coverage
checks that a same-day sealed Editorial Repair journal implies an existing,
exact-equal durable research payload. Drift fails before provider admission;
no existing persisted bytes or sealed response may be rewritten. A successful
exact match retains the original file bytes. The P0 guard separately verifies
its signed journal, archive identity, post-freshness pool and saved response.

A saved `response_saved` Editorial `status:error` with no selected stories
replays only offline and is an explicit non-publish outcome, not license for a
fresh model call. The original 2026-11-22 response is immutable; no synthetic
story or HTML normalization may turn it into a publishable release.

## Durable state and request identity

`editorial_repair_guard.py` owns a same-day journal under `automation/preview/production-daily/`. Before the protected provider boundary it binds the exact persisted Coverage research SHA-256, the post-Freshness candidate-pool identity, archive identity, prompt/schema/model request contract and release date.

The state machine is intentionally small:

- `required`: the completion obligation exists but provider admission has not started;
- `request_started`: provider admission may have happened;
- `response_saved`: the raw provider response is durably saved and can be replayed without transport;
- `validated`: the saved response passed the editorial/artifact contract and exactly matches the final raw editorial output.

A failure proven to occur before `request_started` is retryable. `request_started` without a durable response is `unknown-after-request` and is never automatically sent again. `response_saved` is always parsed/validated from the saved bytes on recovery.

Repair journal identity v2 binds the semantic archive corpus but excludes the
top-level `generated_at` field written by `bootstrap_archive.py`, because that
timestamp changes on every deterministic rebuild without changing any prior story,
source URL or dedupe evidence. The v2 editorial prompt uses the same semantic
archive context, so fresh request bytes do not drift merely because bootstrap ran
again.

For v2 journals, `select_bound_archive_for_replay` can restore the exact
historical archive context after **two verified forms** of old-content cleanup:
(1) removal of unchanged date-stamped records aged at least 32 days, or
(2) RSS-to-metadata fallback for an old retained record. In case (2), the
release is no longer in RSS, its run-info was removed, and frozen `meta.json`
and `stories.json` independently prove that only `summary` and
`search_cutoff_at` took the deterministic metadata-fallback values.
All events, full story objects, source URLs, topic/identity fields, and retained
order must remain identical. A current or recent edited article, modified
source/story, unproven metadata fallback, new entry or changed archive schema
is still forbidden. The sealed journal
`archive_sha256` must match the snapshot extracted from the frozen Editorial
prompt (or a previously signed snapshot). The same snapshot is passed to
`prepare_required`, `run_editorial_repair` and `generate_digest_preview`;
no signed journal or provider response is mutated. New repair obligations
store the snapshot in `production-daily` only when verified against their
sealed archive SHA; same-bundle recovery copies the snapshot. Invalid/missing
proofs and `unknown_after_request` remain fail-closed. This path consumes no
extra search call and does not override the exact request-hash replay guard.

Legacy v1 journals remain fail-closed except for a cryptographically proven
timestamp-only replay. Recovery copies the exact pre-existing editorial prompt
from the selected bundle into durable `production-daily` state before the mutable
dated artifact can be rewritten. The saved archive context must have a full
canonical hash equal to the v1 journal `archive_sha256`; its semantic archive
must equal the current archive after removing only top-level `generated_at`.
When the current request hash differs, the guard reconstructs the old request by
substituting only that durable saved prompt into the current request structure.
Replay is allowed only if the reconstructed whole request, including model,
schema, reasoning/limits and Terra cache structure, hashes exactly to the saved
v1 `request_sha256`. Any item/source/story drift, prompt text drift outside the
archive context, schema/model change or missing proof still blocks replay.

The only legacy admission exception is the proven 2026-09-11 missing-SDK failure, because that failure occurred before provider construction/admission. The exception is deliberately narrow and does not generalize arbitrary historical errors into safe retries.

## Protected editorial-only transport

`run_editorial_repair.py` executes only the saved-research editorial completion path. The protected SDK callback has retries disabled (`max_retries=0`) so the durable journal, not an SDK retry loop, owns at-most-once semantics. The repair does not authorize Web Search and does not repeat Primary/Agency/Hybrid/Coverage retrieval.

The raw response is written and fsynced before parse/validation and before the journal can advance to `response_saved`. If validation later fails, the same response is replayed offline. A second provider request is not used as a repair mechanism.

## Recovery and same-bundle evidence

`recover_digest_artifact.py` may restore repair journal/response/merged Coverage research only from the exact extracted artifact bundle that supplied the selected dated recovery source. A same-date sibling artifact is not interchangeable evidence.

A recovered `full` artifact is downgraded to `partial_editorial` only when there is positive same-day evidence that Coverage can still require text completion, or an unresolved P0 repair journal exists. Missing optional diagnostics alone do not downgrade an otherwise current full artifact. The downgrade makes the pinned text runtime available while preserving the no-repeat full-Research contract.

The exact selected bundle identity is normally recorded by the P0 `choose_source` hook. Because the active public recovery entrypoint is layered through compatibility wrappers, a wrapper may transiently replace that hook and fail to propagate the in-memory marker back to P0 even though the lower recovery engine has already selected and validated a concrete source. In that narrow case P0 may reconstruct the evidence root only from the lower recovery report's exact `selected_source`, after verifying that source still exists inside the requested recovery root. It must not search sibling bundles, guess by date, or mix state from another run.

Historical artifacts without a P0 journal remain recoverable. If P0 state is present, its source identity and integrity are mandatory and recovery fails closed on ambiguity.

Workflow-level same-run checkpoint fallback does not weaken this exact-bundle rule.
When a later final snapshot is rejected, the workflow may discard that extracted
bundle and download one earlier checkpoint from the same run and the same proven
paid-stage rank, only if job-step evidence proves that the next paid provider
stage never started. The checkpoint is then treated as a new exact selected
bundle and passes the public recovery entrypoint from scratch; files from the
rejected final snapshot are never mixed into it.

A saved validator failure remains fail-closed unless current deterministic code
can repair and revalidate that exact class offline. The Sep-30
`meta_star_service_field` class is such a bounded exception: current
normalization removes only the exact public `Meta*` display marker from service
JSON fields while preserving public HTML/image-prompt fields, after which the
ordinary artifact validator runs again.

## Publication guard

`validate_digest_artifact.py` and the Coverage entrypoint consult the same durable repair state. Any unresolved repair obligation blocks publication even if an older digest is otherwise structurally valid. A seven-story pre-repair digest therefore cannot silently erase a later Coverage completion obligation.

Only `validated` clears the P0 publication block. The final raw editorial must exactly correspond to the validated saved response.

## Compatibility seam and removal condition

The active public consumers remain:

- `scripts/ensure_story_coverage.py` for Mandatory Coverage and editorial completion;
- `scripts/recover_digest_artifact.py` for same-day paid-stage recovery;
- `scripts/validate_digest_artifact.py` for publication safety;
- `tests/test_sep11_editorial_repair_recovery.py` plus the existing offline suite.

The temporary `ensure_story_coverage_pre_p0.py`, `recover_digest_artifact_pre_p0.py` and `validate_digest_artifact_pre_p0.py` files preserve the historical import/monkeypatch surfaces while the P0 state machine is introduced. They are not independent production policies.

Removal target: no earlier than 2026-10-03, and only after a consolidated implementation passes the same-bundle recovery matrix, public/private hook compatibility tests, the interruption matrix, the full offline suite and Required PR Gate without changing paid/search ceilings.

## Acceptance matrix

The offline acceptance matrix covers at least:

- no added Coverage candidate / no repair obligation;
- one added candidate requiring editorial completion;
- pre-request failure and safe retry;
- `request_started` without response and no retry;
- response persisted before journal transition and offline replay;
- response-saved validation failure and offline replay;
- post-Freshness candidate-pool mutation rejection;
- request-contract mutation rejection;
- legacy 2026-09-11 missing-SDK admission;
- old pre-repair digest with pending repair blocked from publication;
- same-bundle recovery only;
- no second full paid Research stage.

All acceptance work for this P0 change is offline/fixture based. A production API call or paid Web Search is not part of validation.