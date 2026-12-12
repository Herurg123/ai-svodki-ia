# FTP publication and recovery contract

## Incident baseline

12 December 2026: production run [48916973914](https://github.com/Herurg123/ai-svodki-ia/actions/runs/48916973914), commit `91faff0cc718fc7ace3426fff541448642dca93a`. FTP job `150450833139` began transferring `2026-12-12/index.html` at 02:18:28.6807007 UTC, then reported `Timeout (control socket)` at 02:18:58.9159315 UTC. Backup run [48923125736](https://github.com/Herurg123/ai-svodki-ia/actions/runs/48923125736), gate job `150466932459`, recorded `действие=no-op, дата=2026-12-12, сайт=200` at 03:06:25.0746775 UTC. Production had committed the release; no paid recovery was required. The exact old inline gate is preserved in `automation/fixtures/publication/legacy_gate.py.txt` for offline regression.

Original artifact [16592322665](https://github.com/Herurg123/ai-svodki-ia/actions/runs/48916973914/artifacts/16592322665) was downloaded and independently hashed: 78,287,330 bytes, SHA-256 `ad539b3cacf0baed0bb2062ffe3bcc09ecc9bf5f36080408b4d88b81173b2c6c`, matching GitHub artifact metadata. Promotion, site-validation and sitemap validation reports are successful. All six key candidate files were checked against Git blob IDs in the exact publication commit:

| Candidate relative path | Git blob SHA-1 |
| --- | --- |
| 2026-12-12/index.html | 217d7ea1802f16917f05ed30c32010428b33e470 |
| images/ai-svodka-2026-12-12.png | 32e9dab4cfd36ade74f39abff9f739d8a54be12d |
| index.html | aa6c70781d1c231854492074529d05e82d144c43 |
| rss.xml | 3e9f3f6edf587c98e9d6ab472f6dd649ee1186e6 |
| sitemap.xml | 5a4d6ecfa0b692ff4df055a704a97a76c78f11a6 |
| _footer-scr.png | 3b8664ef794cd510f32d5cdc79a80f982c6fefd1 |

## Transport decision

Keep the real [FTP-Deploy-Action v4.4.0](https://github.com/SamKirkland/FTP-Deploy-Action/tree/v4.4.0) executable and the FTP login/root/port contract. Its [ftp-deploy v1.2.5](https://github.com/SamKirkland/ftp-deploy/tree/v1.2.5) library hashes local files, compares the server manifest rather than live bytes, writes state after transfers/deletions, treats state read errors as empty state, and may ignore deletion reply 550. Its internal 4xx retry does not reconnect on 426. Repeating the original action alone cannot repair all state drift or guarantee RSS-last ordering.

The wrapper uses the exact upstream bundle (Git blob `b6ee5717d164f6394319d78ae58be8c6e5612ee9`) to upload changed/missing leaves. A separate leaf manifest `.ftp-deploy-sync-leaves-v1.json` is synthesized from real matching remote SHA-256 values before invocation; stale/corrupt legacy manifest is never trusted or deleted. No dangerous-clean-slate, no recursive deletion. Root surfaces use the existing FTP transport with verified direct STOR, because rename-over-existing capabilities on the production server have not been independently confirmed. Sequential updates are not atomic; partial mutations are recoverable from Git.

## Proof and state machine

- Repository absence of release permits existing production/recovery logic; inconsistent RSS/local files fail closed.
- Existing release: check six HTTP resources plus deterministic receipt. Check unique cache-busting query, no-cache headers, exact origin/resource redirects only, HTTP 200, bounded body, SHA-256 and content equality. PNG bytes must match. Text line endings/BOM, gzip transfer, and insignificant XML serialization differences are accepted; arbitrary HTML rewriting is not silently accepted.
- Full site tree hash is based on canonical sorted path-to-SHA-256 mapping, not a mutable commit label. A code-only main change does not invalidate already verified identical public content.
- FTP attempt pins checkout SHA, compares it to current main before mutations and at final confirmation, inventories actual managed files, invalidates receipt before content changes, reconciles leaves, verifies article/cover/footer publicly, updates index and sitemap and finally RSS, deletes obsolete exact managed file paths, verifies remaining inventory, then verifies six public files and publishes/reads receipt.
- Older articles and covers are verified via FTP during deployment; the latest release, any explicitly requested older release and public discovery surfaces are verified via HTTP. The daily gate checks its requested release; out-of-band corruption of a different archival file after a valid receipt requires manual redeploy or next deployment.
- Receipt is an additional proof of a completed deployment, not authority to skip file checks. First migration without receipt is intentionally a redeploy.
- Temporary FTP errors retry at most three times with new connections; delays 180 and 300 seconds, FTP socket timeout 120 seconds. Unknown or permanent auth/access/config errors stop. Final unverified state fails workflow, while GitHub remains intact.
- All valid daily/cleanup callers share non-cancelling writer lock; manual deploy joins it. Reusable calls use separate FTP group to avoid self-deadlock. GitHub concurrency may replace a pending run with a newer pending run; it does not cancel the active writer. External main changes abort on next freshness check; there is no distributed transaction across arbitrary external Git/FTP writers. Historical workflow reruns do not acquire the new safety guarantees: use current `deploy-posts.yml` with `ref=main`.
- Public unmanaged files (including `video/`) are not traversed or deleted. Unknown data in old dated folders is retained. Only managed paths older than the earliest retained canonical date may be removed; unexpected files in retained or newer dates fail closed without deletion. Empty obsolete dated dirs may be removed.
- No new schedules, no generation calls. The deploy workflow gets only existing FTP credentials; it emits redacted diagnostics and per-attempt FTP/HTTP checks. Raw upstream errors are captured and classified without printing credentials.

## Offline validation

Main CI checks out the same pinned upstream executable, installs the pinned loopback FTP server fixture, and runs `test_publication_ftp_integration.py` against disposable FTP and HTTP roots and a local Git origin. The test entrypoints are the actual production scripts. Test credentials are synthetic; no production API/FTP endpoints are used. A full-payload test also publishes the actual committed posts tree and compares every delivered file byte-for-byte; the concurrent test runs the current cleanup payload and a stale writer against the same FTP server. The old gate fixture reproduces the original false no-op with a real HTTP 200 partial article. No test result should be claimed until CI on the exact candidate SHA is inspected.

## Recovery

Run **Deploy posts to rybalka.one** on main with `ref=main`. Do not re-run the original paid job. Review the attempt summary and `ftp-publication-<run_id>` artifact. If failure persists, diagnose the first redacted reason; permanent auth/access/config issues require operator correction rather than repeated paid work.
