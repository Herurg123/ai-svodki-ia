"""Single incident authorization: link existing attribution in the Dec 08 response.

Never alter raw evidence or authorize transport. Other dates and responses are
not repaired by this rule. The protected runner and normal validators remain
authoritative before and after this presentation-only correction.
"""
from __future__ import annotations

import copy
import hashlib
import json
from pathlib import Path
from typing import Any

DATE = "2026-12-08"
RULE = "dec08-cognition-exact-source-link-v1"
RAW_SHA = "aad71c048c8055511bea37dd12fe1a3eaa3de35623dd24fdd8d0e041c961351a"
RESPONSE_FILE_SHA = "98d59b686f0d651e3dae30db36c4b5d8792f0f3e50afab613e051c868b335bfc"
ARTICLE_SHA = "f0cb66c0f3c7216e363b3b0784ed95616609231234382195c5063cdea1f93cbf"
STORY_SHA = "0a3f1813dec87cca40fa7e0e801217a583aa4de78d53323db3dac3731aa377e4"
OUTPUT_SHA = "c8166db29a91416ed05b4970985a52c5c25ad51a190ba014af54038723bcc645"
JOURNAL_IDENTITY = {
    "version": 2,
    "publication_date": DATE,
    "model": "gpt-5.6-terra",
    "response_file": f"editorial-repair-{DATE}.response.json",
    "response_sha256": "3c9adf3a4316eadd77d350de0e37cb5f375597258c2e5cda5da6cac714a60144",
    "request_sha256": "be193c220f680abf5a2b5d9d06949f9a52ce53e130e1b46a9485d94c61ddc735",
    "intent_sha256": "f08d374ca5b4414b4d02e6409e5ef0a211ed6475ef880c915f6a02725923daa3",
    "research_sha256": "a0c356bf5a0d408ca1cef0df83ef800fc9b4a687e62c1f4418bd4efef9c700a1",
    "candidate_pool_sha256": "1f58304d7c5b928c608b9f41385412dfe72b15f7114cce531b454cae30227032",
    "post_freshness_candidate_pool_sha256": "54c513ae46ec196d003a92889346002151210021e3853c0b1261146fb177325b",
    "post_freshness_research_sha256": "3b4ac3fe34f24d19c3da67f788fe28bfb7344ad83d90ba0adca617d40ec26ae8",
    "archive_sha256": "2193e766744cc1fdf68bf428100cada3e1ce117a12ec6ecbe5efb938a919e97e",
    "search_window_sha256": "30f1cfa32c470a6ff457ce75861b3ed3547cebece9586f8fc31958b5333f93a3",
}
SELECTED = ["cand-001", "cand-003", "cand-004"]
EXCLUDED = ["cand-002", "cand-005", "cand-006", "cand-007", "cand-008"]
CANDIDATE_ID = "cand-001"
SOURCE = "https://devin.ai/blog/red-teaming"
SUPPORT = "https://www.axios.com/2026/12/07/cognition-ai-hacking-business"
ANCHOR = "По заявлению компании,"
LINKED = 'По заявлению <a href="' + SOURCE + '">компании</a>,'


def sha(value: str | bytes) -> str:
    return hashlib.sha256(value.encode("utf-8") if isinstance(value, str) else value).hexdigest()


def canonical_sha(value: Any) -> str:
    return sha(json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")))


def _urls(candidate: dict) -> set[str]:
    values = {candidate.get(k) for k in ("event_origin_url", "source_publication_url")
              if isinstance(candidate.get(k), str)}
    for source in [candidate.get("primary_source"), *(candidate.get("supporting_sources") or [])]:
        if isinstance(source, dict) and isinstance(source.get("url"), str):
            values.add(source["url"])
    return values


def repair_dec08_link(
    editorial: dict[str, Any], candidates: list[dict[str, Any]], *,
    publication_date: str, raw_path: Path, journal_path: Path | None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    audit = {"status": "not_applicable", "rule": RULE}
    article = editorial.get("digest", {}).get("article_html")
    if publication_date != DATE or not isinstance(article, str) or sha(article) != ARTICLE_SHA:
        return editorial, audit
    if not raw_path.is_file() or sha(raw_path.read_bytes()) != RAW_SHA:
        raise ValueError("Dec08 incident raw hash mismatch")
    if journal_path is None or not journal_path.is_file():
        raise ValueError("Dec08 incident protected journal missing")
    journal = json.loads(journal_path.read_text(encoding="utf-8"))
    if journal.get("state") not in {"response_saved", "validated"}:
        raise ValueError("Dec08 incident journal has unsafe state")
    for key, value in JOURNAL_IDENTITY.items():
        if journal.get(key) != value:
            raise ValueError("Dec08 incident journal identity drift: " + key)
    if journal.get("journal_sha256") != canonical_sha(
        {k: v for k, v in journal.items() if k != "journal_sha256"}
    ):
        raise ValueError("Dec08 incident journal seal mismatch")
    response_path = journal_path.parent / JOURNAL_IDENTITY["response_file"]
    if not response_path.is_file() or sha(response_path.read_bytes()) != RESPONSE_FILE_SHA:
        raise ValueError("Dec08 incident saved response hash mismatch")
    response = json.loads(response_path.read_text(encoding="utf-8"))
    if response.get("response_sha256") != journal["response_sha256"] or (
        response.get("response_sha256") != canonical_sha(
            {k: v for k, v in response.items() if k != "response_sha256"}
        )
    ):
        raise ValueError("Dec08 incident response seal mismatch")
    raw = json.loads(raw_path.read_text(encoding="utf-8"))
    if json.loads(response["response"]["output_text"]) != raw:
        raise ValueError("Dec08 incident raw and sealed response differ")
    if (editorial.get("status") != "ok"
            or editorial["digest"].get("status") != "ok"
            or editorial.get("selected_candidate_ids") != SELECTED
            or editorial.get("excluded_candidate_ids") != EXCLUDED
            or raw.get("selected_candidate_ids") != SELECTED
            or raw.get("excluded_candidate_ids") != EXCLUDED
            or raw["digest"]["article_html"] != article
            or editorial["digest"].get("sources") != raw["digest"].get("sources")):
        raise ValueError("Dec08 incident editorial identity drift")
    owners = [c for c in candidates if SOURCE in _urls(c)]
    if len(owners) != 1 or owners[0].get("id") != CANDIDATE_ID:
        raise ValueError("Dec08 incident source ownership is ambiguous")
    candidate = owners[0]
    if (candidate.get("recommendation") not in {"include", "consider"}
            or candidate.get("verification_status") != "verified"
            or candidate.get("source_freshness_status") != "fresh"
            or candidate.get("primary_source", {}).get("url") != SOURCE
            or SUPPORT not in _urls(candidate)
            or [c.get("id") for c in candidates if SUPPORT in _urls(c)] != [CANDIDATE_ID]):
        raise ValueError("Dec08 incident candidate/source eligibility drift")
    sources = [s for s in editorial["digest"]["sources"] if s.get("url") == SOURCE]
    if sources != [candidate["primary_source"]]:
        raise ValueError("Dec08 incident source metadata drift")
    start = article.index("<h3>")
    end = article.index("<h3>", start + 4)
    story = article[start:end]
    if (sha(story) != STORY_SHA or story.count(ANCHOR) != 1
            or article.count(ANCHOR) != 1 or SOURCE in article
            or ('href="' + SUPPORT + '"') not in story):
        raise ValueError("Dec08 incident approved story/anchor mismatch")
    fixed = article[:start] + story.replace(ANCHOR, LINKED, 1) + article[end:]
    if sha(fixed) != OUTPUT_SHA:
        raise ValueError("Dec08 incident approved output fingerprint mismatch")
    repaired = copy.deepcopy(editorial)
    repaired["digest"]["article_html"] = fixed
    audit.update({
        "status": "applied", "candidate_id": CANDIDATE_ID,
        "input_html_sha256": ARTICLE_SHA, "raw_file_sha256": RAW_SHA,
        "output_html_sha256": OUTPUT_SHA, "response_sha256": journal["response_sha256"],
        "operations": [{"type": "link_existing_attribution", "url": SOURCE,
                        "text": "компании"}],
        "unchanged_provider_raw": True, "provider_calls": 0,
    })
    return repaired, audit
