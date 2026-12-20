"""Read-only engineering memory checks; never call a model or production code."""
from __future__ import annotations
import argparse
import datetime as dt
import hashlib
import json
import re
import subprocess
from collections import defaultdict
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[2]
TYPES = {"architecture", "decision", "experiment", "hypothesis", "audit", "lesson",
         "research", "agent", "workflow", "handoff", "maintenance"}
LIFECYCLE = {"proposed", "active", "superseded", "revoked", "archived"}
CONFIDENCE = {"confirmed", "hypothesis", "unverified", "refuted", "conflict"}
REQUIRED = {"id", "type", "lifecycle", "confidence", "created", "updated",
            "last_verified", "author", "scope", "summary", "sources"}
OPTIONAL = {"related", "supersedes", "evidence", "code_version", "model", "claims"}
CORE = {"AGENTS.md", "README.md", "automation/README.md", "automation/ARCHITECTURE.md",
        "automation/MAIN_PROTECTION.md", "automation/P0_EDITORIAL_REPAIR_ARCHITECTURE.md",
        "automation/P3B_V7_RECOVERY.md"}
SHA = re.compile(r"[a-f0-9]{64}\Z")
ID = re.compile(r"[a-z0-9][a-z0-9-]{2,79}\Z")
SECRET = re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|sk-[A-Za-z0-9_-]{20,}|(?i:api[_-]?key|password|access[_-]?token|cookie)\s*[:=]\s*['\x22][^'\x22\s]{12,}")
LIMIT = 1_000_000


def git(root, *args):
    return subprocess.check_output(["git", "-C", str(root), *args], stderr=subprocess.PIPE)


def paths(root):
    return {p.decode("utf-8") for p in git(root, "ls-files", "-z").split(b"\0") if p}


def catalog_path(p):
    suffix = PurePosixPath(p).suffix.lower()
    return (p in CORE or
            (p.startswith(("automation/audits/", "automation/specs/", "automation/archive/search-baselines/"))
             and suffix in {".md", ".json", ".txt", ".zip"}) or
            (p.startswith("automation/notebooklm-video/") and p.count("/") == 2
             and suffix in {".md", ".txt"}) or
            (p.startswith("knowledge/") and p != "knowledge/CATALOG.json"
             and suffix in {".md", ".json"}))


def engineering_path(p):
    return not p.startswith(("posts/", "automation/content/", "automation/preview/",
                             "automation/recovery/")) and p != "automation/archive/index.json"


def safe_file(root, p, tracked):
    if not isinstance(p, str) or p not in tracked or "\\" in p:
        raise ValueError("untracked or invalid path")
    pp = PurePosixPath(p)
    if pp.is_absolute() or ".." in pp.parts:
        raise ValueError("unsafe path")
    file = root / p
    if not file.is_file() or file.is_symlink() or file.resolve() != root.resolve() / p:
        raise ValueError("missing or unsafe file")
    return file


def read_text(file):
    if file.stat().st_size > LIMIT:
        raise ValueError("text size limit")
    return file.read_text(encoding="utf-8")


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result


def load(root, p, tracked):
    return json.loads(read_text(safe_file(root, p, tracked)), object_pairs_hook=unique_object)


def dump(value):
    return json.dumps(value, ensure_ascii=False, indent=2, allow_nan=False) + "\n"


def valid_date(value):
    return isinstance(value, str) and dt.date.fromisoformat(value).isoformat() == value


def normalized(value):
    return " ".join(value.casefold().split())


def text_field(value):
    return isinstance(value, str) and bool(value.strip())


def str_list(value):
    return isinstance(value, list) and all(text_field(v) for v in value) and len(set(value)) == len(value)


def digest(file):
    result = hashlib.sha256()
    with file.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            result.update(chunk)
    return result.hexdigest()


def record_check(root, tracked, errors):
    records = {}
    for path in sorted(p for p in tracked if p.startswith("knowledge/records/") and p.endswith(".json")):
        try:
            file = safe_file(root, path, tracked)
            if SECRET.search(read_text(file)):
                raise ValueError("possible secret; review privately")
            row = load(root, path, tracked)
            if not isinstance(row, dict) or not REQUIRED <= set(row) or set(row) - REQUIRED - OPTIONAL:
                raise ValueError("record fields")
            rid = row["id"]
            if not isinstance(rid, str) or not ID.fullmatch(rid) or file.stem != rid or rid in records:
                raise ValueError("invalid or duplicate ID")
            if row["type"] not in TYPES or row["lifecycle"] not in LIFECYCLE or row["confidence"] not in CONFIDENCE:
                raise ValueError("enum")
            if not all(valid_date(row[k]) for k in ("created", "updated")) or row["created"] > row["updated"]:
                raise ValueError("dates")
            verified = row["last_verified"]
            if verified is not None and (not valid_date(verified) or verified < row["created"]):
                raise ValueError("verification date")
            if row["confidence"] == "confirmed" and verified is None:
                raise ValueError("confirmed record without verification date")
            if not all(text_field(row[k]) for k in ("author", "scope", "summary")) or len(row["summary"]) > 8000:
                raise ValueError("text fields")
            for key in ("sources", "related", "supersedes", "evidence"):
                if not str_list(row.get(key, [])):
                    raise ValueError("invalid reference list")
            if not row["sources"]:
                raise ValueError("no source")
            for p in row["sources"]:
                safe_file(root, p, tracked)
            if row.get("code_version") is not None and not isinstance(row["code_version"], str):
                raise ValueError("code version")
            if row.get("model") is not None and not isinstance(row["model"], dict):
                raise ValueError("model metadata")
            claims = row.get("claims", [])
            if not isinstance(claims, list):
                raise ValueError("claims list")
            for claim in claims:
                if not isinstance(claim, dict) or set(claim) != {"subject", "key", "value"} or not all(text_field(claim[k]) for k in ("subject", "key")) or isinstance(claim["value"], (dict, list)):
                    raise ValueError("claim fields")
                json.dumps(claim["value"], allow_nan=False)
            records[rid] = row
        except (ValueError, KeyError, TypeError, OSError) as exc:
            errors.append({"check": "record", "path": path, "error_type": type(exc).__name__})
    summaries = defaultdict(list)
    claims = defaultdict(lambda: defaultdict(list))
    for rid, row in records.items():
        for key in ("related", "supersedes"):
            for ref in row.get(key, []):
                if ref == rid or ref not in records:
                    errors.append({"check": "record_relation", "id": rid})
        if row["lifecycle"] in {"active", "proposed"}:
            summaries[(row["type"], normalized(row["scope"]), normalized(row["summary"]))].append(rid)
        if row["lifecycle"] == "active" and row["confidence"] == "confirmed":
            for claim in row.get("claims", []):
                key = (normalized(row["scope"]), normalized(claim["subject"]), normalized(claim["key"]))
                claims[key][json.dumps(claim["value"], sort_keys=True, ensure_ascii=False)].append(rid)
    duplicates = [sorted(ids) for ids in summaries.values() if len(ids) > 1]
    conflicts = [sorted(set(r for ids in group.values() for r in ids))
                 for group in claims.values() if len(group) > 1]
    return records, duplicates, conflicts


def evidence_registry(read_json, source_check):
    """Read registry identity independently of file bytes (also works on a Git tree)."""
    expected = {}
    external = {}

    def register(path, sha):
        if not isinstance(sha, str) or not SHA.fullmatch(sha) or not isinstance(path, str):
            raise ValueError("invalid digest reference")
        pp = PurePosixPath(path)
        if pp.is_absolute() or ".." in pp.parts or "\\" in path or pp.as_posix() != path:
            raise ValueError("invalid evidence path")
        if not path.startswith(("automation/audits/", "knowledge/evidence/")):
            raise ValueError("evidence outside allowed storage")
        if path in expected and expected[path] != sha:
            raise ValueError("inconsistent evidence digest")
        expected[path] = sha

    index = read_json("knowledge/evidence.json")
    if (not isinstance(index, dict) or index.get("version") != 1
            or set(index) - {"version", "original_manifests", "originals", "external"}):
        raise ValueError("evidence version or fields")
    if not str_list(index["original_manifests"]):
        raise ValueError("invalid original manifest list")
    for manifest in index["original_manifests"]:
        for row in read_json(manifest)["originals"]:
            register(row["repo_path"], row["sha256"])
    if not isinstance(index["originals"], list) or not isinstance(index.get("external", []), list):
        raise ValueError("invalid evidence list")
    for row in index["originals"]:
        source_check(row["source"])
        register(row["path"], row["sha256"])
    for row in index.get("external", []):
        rid = row["id"]
        if (not text_field(rid) or rid in external or not text_field(row["location"])
                or not isinstance(row["sha256"], str) or not SHA.fullmatch(row["sha256"])
                or not text_field(row["availability"])):
            raise ValueError("external evidence metadata")
        external[rid] = row["sha256"]
    return expected, external


def evidence_check(root, tracked, errors):
    expected, external = {}, {}
    verified = []
    try:
        index_file = safe_file(root, "knowledge/evidence.json", tracked)
        if SECRET.search(read_text(index_file)):
            raise ValueError("possible secret; review privately")
        expected, external = evidence_registry(lambda p: load(root, p, tracked),
                                               lambda p: safe_file(root, p, tracked))
    except (ValueError, KeyError, TypeError, OSError) as exc:
        errors.append({"check": "evidence_manifest", "error_type": type(exc).__name__})
    for path, sha in sorted(expected.items()):
        try:
            actual = digest(safe_file(root, path, tracked))
            if actual != sha:
                errors.append({"check": "sha256", "path": path})
            else:
                verified.append({"path": path, "sha256": actual})
        except (ValueError, OSError):
            errors.append({"check": "missing_evidence", "path": path})
    for path in sorted(p for p in tracked if
                       (p.startswith("knowledge/evidence/") or
                        (p.startswith("automation/audits/") and p.lower().endswith(".zip")))
                       and p not in expected):
        errors.append({"check": "unregistered_evidence", "path": path})
    return verified, expected, external


def prior_registry(root, base, old_files):
    if "knowledge/evidence.json" not in old_files:
        return {}, {}

    def source_check(path):
        if not isinstance(path, str) or path not in old_files:
            raise ValueError("invalid prior source")

    def read_json(path):
        source_check(path)
        data = git(root, "show", base + ":" + path)
        if len(data) > LIMIT:
            raise ValueError("prior manifest size limit")
        return json.loads(data, object_pairs_hook=unique_object)

    return evidence_registry(read_json, source_check)


def task_timestamp(value):
    if not isinstance(value, str):
        raise ValueError("task timestamp")
    parsed = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        raise ValueError("task timestamp without timezone")
    return parsed.astimezone(dt.timezone.utc)


def task_inventory(tasks_file, since):
    if tasks_file is None:
        return None, None, "not_available"
    tasks = json.loads(tasks_file.read_text(encoding="utf-8"), object_pairs_hook=unique_object)
    if not isinstance(tasks, list):
        raise ValueError("task metadata shape")
    seen = set()
    for task in tasks:
        if (not isinstance(task, dict) or set(task) != {"number", "state", "updated_at", "kind"}
                or type(task["number"]) is not int or task["number"] <= 0
                or task["number"] in seen or task["state"] not in {"open", "closed"}
                or task["kind"] not in {"issue", "pr"}):
            raise ValueError("task metadata shape")
        task_timestamp(task["updated_at"])
        seen.add(task["number"])
    tasks.sort(key=lambda t: t["number"])
    if since is None:
        return tasks, tasks, "full"
    boundary = task_timestamp(since)
    return tasks, [t for t in tasks if task_timestamp(t["updated_at"]) >= boundary], "incremental"


def markdown_links(root, tracked, errors):
    for path in sorted(p for p in tracked if p.startswith("knowledge/") and p.endswith(".md")):
        try:
            text = read_text(safe_file(root, path, tracked))
            if SECRET.search(text):
                errors.append({"check": "possible_secret", "path": path})
            for target in re.findall(r"\]\(([^)\s]+)\)", text):
                target = target.split("#", 1)[0]
                if not target or "://" in target or target.startswith("mailto:"):
                    continue
                dest = (root / path).parent / target
                try:
                    rel = dest.resolve().relative_to(root.resolve()).as_posix()
                except ValueError:
                    errors.append({"check": "unsafe_link", "path": path})
                    continue
                if rel not in tracked and not any(p.startswith(rel.rstrip("/") + "/") for p in tracked):
                    errors.append({"check": "broken_link", "path": path})
        except (ValueError, OSError):
            errors.append({"check": "markdown", "path": path})


def changes(root, base, head, tracked):
    if base and re.fullmatch(r"[a-f0-9]{40,64}", base):
        try:
            raw = git(root, "diff", "--no-renames", "--name-only", "-z", base, head, "--")
            return "incremental", sorted(p.decode("utf-8") for p in raw.split(b"\0") if p)
        except subprocess.CalledProcessError:
            pass
    return "full", sorted(tracked)


def check(root, out, base=None, tasks_file=None, tasks_since=None, require_base=False):
    root, out = root.resolve(), out.resolve()
    if out == root or (root in out.parents and out != root / "automation/preview/knowledge"):
        raise ValueError("report output must be outside repo or dedicated preview directory")
    tracked = paths(root)
    head = git(root, "rev-parse", "HEAD").decode().strip()
    mode, changed = changes(root, base, head, tracked)
    relevant = [p for p in changed if engineering_path(p)]
    errors = []
    if require_base and mode != "incremental":
        errors.append({"check": "required_base_unavailable"})
    records, duplicates, conflicts = record_check(root, tracked, errors)
    verified, evidence_paths, external_ids = evidence_check(root, tracked, errors)
    markdown_links(root, tracked, errors)
    for rid, row in records.items():
        for p in row.get("evidence", []):
            if p not in evidence_paths and (not p.startswith("external:") or p[9:] not in external_ids):
                errors.append({"check": "unregistered_evidence_reference", "id": rid})
    if mode == "incremental":
        old_files = {p.decode() for p in git(root, "ls-tree", "-r", "--name-only", "-z", base).split(b"\0") if p}
        prior, prior_external = {}, {}
        try:
            prior, prior_external = prior_registry(root, base, old_files)
        except (ValueError, KeyError, TypeError, OSError, subprocess.CalledProcessError) as exc:
            errors.append({"check": "prior_evidence_manifest", "error_type": type(exc).__name__})
        for path, sha in sorted(prior.items()):
            if evidence_paths.get(path) != sha:
                errors.append({"check": "immutable_registration_changed", "path": path})
        for rid, sha in sorted(prior_external.items()):
            if external_ids.get(rid) != sha:
                errors.append({"check": "immutable_external_identity_changed", "id": rid})
        for path in relevant:
            if path in old_files and (path in evidence_paths or path in prior or
                (path.startswith(("automation/audits/", "knowledge/evidence/")) and path.lower().endswith(".zip"))):
                errors.append({"check": "immutable_original_changed", "path": path})
        for path in sorted(old_files - tracked):
            if path.startswith("knowledge/records/") and path.endswith(".json"):
                errors.append({"check": "record_removed_instead_of_archived", "path": path})
    generated = sorted(p for p in tracked if catalog_path(p))
    try:
        previous = load(root, "knowledge/CATALOG.json", tracked)
    except (ValueError, OSError):
        previous = None
    tasks, updated_tasks, task_mode = task_inventory(tasks_file, tasks_since if mode == "incremental" else None)
    report = {"head": head, "base": base if mode == "incremental" else None,
              "requested_base": base, "mode": mode, "tracked_count": len(tracked),
              "changed_count": len(changed), "engineering_changes": relevant,
              "record_count": len(records), "catalog_count": len(generated),
              "catalog_update_needed": previous != generated, "errors": errors,
              "duplicate_candidates": duplicates, "structured_conflict_candidates": conflicts,
              "verified_originals": verified, "external_evidence_metadata_only": sorted(external_ids),
              "tasks": tasks, "updated_tasks": updated_tasks, "task_scan_mode": task_mode,
              "tasks_since": tasks_since if task_mode == "incremental" else None,
              "semantic_review": "not_performed",
              "review_required": bool(errors or relevant or previous != generated or duplicates or conflicts or updated_tasks)}
    out.mkdir(parents=True, exist_ok=True)
    (out / "CATALOG.json").write_text(dump(generated), encoding="utf-8")
    (out / "report.json").write_text(dump(report), encoding="utf-8")
    return report


def search(root, query, limit):
    terms = set(re.findall(r"\w+", query.casefold()))
    if not terms:
        return []
    tracked = paths(root)
    results = []
    for path in sorted(p for p in tracked if catalog_path(p)):
        path_terms = set(re.findall(r"[\w]+", path.casefold().replace("_", " ")))
        score = 5 * len(terms & path_terms)
        if PurePosixPath(path).suffix.lower() in {".md", ".json", ".txt"}:
            try:
                content = read_text(safe_file(root, path, tracked)).casefold()
                score += sum(1 for term in terms if term in content)
            except (OSError, ValueError):
                pass
        if score:
            results.append((score, path))
    return [{"path": p, "score": s} for s, p in sorted(results, key=lambda x: (-x[0], x[1]))[:limit]]


def main():
    parser = argparse.ArgumentParser(description="Формальная проверка инженерной памяти")
    parser.add_argument("--root", type=Path, default=ROOT)
    sub = parser.add_subparsers(dest="command", required=True)
    scan = sub.add_parser("check")
    scan.add_argument("--out", type=Path, required=True)
    scan.add_argument("--base")
    scan.add_argument("--tasks-file", type=Path)
    scan.add_argument("--tasks-since")
    scan.add_argument("--require-base", action="store_true")
    find = sub.add_parser("search")
    find.add_argument("query")
    find.add_argument("--limit", type=int, default=15)
    args = parser.parse_args()
    if args.command == "search":
        print(dump(search(args.root, args.query, max(1, min(args.limit, 50)))))
        return 0
    report = check(args.root, args.out, args.base, args.tasks_file, args.tasks_since, args.require_base)
    print("Проверка памяти: записей=%d, оригиналов=%d, ошибок=%d, режим=%s" %
          (report["record_count"], len(report["verified_originals"]), len(report["errors"]), report["mode"]))
    return int(bool(report["errors"]))


if __name__ == "__main__":
    raise SystemExit(main())
