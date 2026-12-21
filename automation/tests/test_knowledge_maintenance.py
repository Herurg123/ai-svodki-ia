from __future__ import annotations
import subprocess
import os
import json
import shutil
import textwrap
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "automation/scripts"))
import knowledge_maintenance as km


class KnowledgeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "repo"
        self.root.mkdir()
        self.out = Path(self.temp.name) / "report"
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.com")
        self.git("config", "user.name", "test")
        self.write("README.md", "# Coverage recovery\n")
        self.write("knowledge/INDEX.md", "[source](../README.md)\n")
        self.write("knowledge/evidence.json", km.dump({"version":1,"original_manifests":[],"originals":[],"external":[]}))
        self.write("knowledge/CATALOG.json", "[]\n")

    def git(self, *args):
        return subprocess.check_output(["git","-C",str(self.root),*args]).decode().strip()

    def write(self, name, text):
        p = self.root / name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_text(text, encoding="utf-8")

    def record(self, name, value=False, lifecycle="active"):
        row = dict(id=name,type="lesson",lifecycle=lifecycle,confidence="confirmed",
                   created="2026-12-20",updated="2026-12-20",last_verified="2026-12-20",
                   author="test",scope="coverage",summary="coverage recovery",sources=["README.md"],
                   claims=[dict(subject="stage",key="retry",value=value)])
        self.write("knowledge/records/"+name+".json", km.dump(row))

    def commit(self):
        self.git("add","-A")
        self.git("commit","-qm","test")
        return self.git("rev-parse","HEAD")

    def test_add_search_duplicate_conflict_archive(self):
        self.record("lesson-one")
        self.record("lesson-two", True)
        self.commit()
        report = km.check(self.root,self.out)
        self.assertEqual(report["errors"],[])
        self.assertEqual(report["record_count"],2)
        self.assertEqual(report["duplicate_candidates"],[["lesson-one","lesson-two"]])
        self.assertEqual(report["structured_conflict_candidates"],[["lesson-one","lesson-two"]])
        self.assertTrue(km.search(self.root,"coverage recovery",5))
        self.record("lesson-two",True,"archived")
        self.commit()
        report = km.check(self.root,self.out)
        self.assertFalse(report["structured_conflict_candidates"])
        self.assertFalse(report["duplicate_candidates"])

    def test_incremental_noop_repeat_and_missed(self):
        base = self.commit()
        report = km.check(self.root,self.out,base)
        self.assertEqual(report["engineering_changes"],[])
        self.assertEqual(report,km.check(self.root,self.out,base))
        self.write("automation/scripts/changed.py","pass\n")
        self.commit()
        self.record("lesson-new")
        self.commit()
        report = km.check(self.root,self.out,base)
        self.assertEqual(report["mode"],"incremental")
        self.assertIn("automation/scripts/changed.py",report["engineering_changes"])
        self.assertIn("knowledge/records/lesson-new.json",report["engineering_changes"])
        self.assertEqual(km.check(self.root,self.out,"0"*40)["mode"],"full")

    def test_evidence_and_tamper(self):
        path = "automation/audits/original.zip"
        self.write(path,"original bytes")
        sha = km.digest(self.root/path)
        self.write("knowledge/evidence.json",km.dump({"version":1,"original_manifests":[],"external":[],
            "originals":[{"path":path,"sha256":sha,"source":"README.md"}]}))
        base = self.commit()
        self.assertEqual(len(km.check(self.root,self.out)["verified_originals"]),1)
        self.write(path,"modified")
        self.commit()
        report = km.check(self.root,self.out,base)
        self.assertEqual({e["check"] for e in report["errors"]},{"sha256","immutable_original_changed"})

    def test_nonzip_evidence_cannot_be_unregistered_or_replaced(self):
        path = "knowledge/evidence/frozen.json"
        self.write(path, '{"frozen": true}')
        original = {"path":path,"sha256":km.digest(self.root/path),"source":"README.md"}
        external = {"id":"ext-1","location":"immutable-object-1","sha256":"a"*64,"availability":"permanent"}
        self.write("knowledge/evidence.json",km.dump({"version":1,"original_manifests":[],
                   "originals":[original],"external":[external]}))
        base = self.commit()
        self.assertFalse(km.check(self.root,self.out)["errors"])
        (self.root/path).unlink()
        self.write("knowledge/evidence.json",km.dump({"version":1,"original_manifests":[],
                   "originals":[],"external":[]}))
        self.commit()
        checks = {e["check"] for e in km.check(self.root,self.out,base)["errors"]}
        self.assertTrue({"immutable_registration_changed","immutable_original_changed",
                         "immutable_external_identity_changed"} <= checks)

    def test_rehash_does_not_authorize_overwrite(self):
        path = "knowledge/evidence/frozen.json"
        self.write(path, '{"frozen": true}')
        def register():
            self.write("knowledge/evidence.json",km.dump({"version":1,"original_manifests":[],
                "originals":[{"path":path,"sha256":km.digest(self.root/path),"source":"README.md"}]}))
        register()
        base = self.commit()
        self.write(path, '{"frozen": false}')
        register()
        self.commit()
        checks = {e["check"] for e in km.check(self.root,self.out,base)["errors"]}
        self.assertEqual(checks,{"immutable_registration_changed","immutable_original_changed"})

    def test_record_delete_is_not_archive(self):
        self.record("lesson-one")
        base = self.commit()
        (self.root/"knowledge/records/lesson-one.json").unlink()
        self.commit()
        self.assertIn("record_removed_instead_of_archived",
                      {e["check"] for e in km.check(self.root,self.out,base)["errors"]})

    def test_task_updates_without_git_changes_and_missed_run(self):
        self.commit()
        self.write("knowledge/CATALOG.json",(self.out/"CATALOG.json").read_text()
                   if (self.out/"CATALOG.json").exists() else
                   km.dump(sorted(p for p in km.paths(self.root) if km.catalog_path(p))))
        base = self.commit()
        tasks = self.out.parent/"tasks.json"
        tasks.write_text(km.dump([
            {"number":1,"state":"closed","kind":"issue","updated_at":"2026-12-19T10:00:00Z"},
            {"number":2,"state":"closed","kind":"pr","updated_at":"2026-12-20T10:00:00Z"},
            {"number":3,"state":"open","kind":"issue","updated_at":"2026-12-20T11:00:00Z"}]))
        report = km.check(self.root,self.out,base,tasks,"2026-12-20T10:00:00Z")
        self.assertEqual(report["engineering_changes"],[])
        self.assertEqual(report["task_scan_mode"],"incremental")
        self.assertEqual([x["number"] for x in report["updated_tasks"]],[2,3])
        self.assertTrue(report["review_required"])
        self.assertEqual(km.check(self.root,self.out,base,tasks,"2026-12-21T00:00:00Z")["updated_tasks"],[])
        full = km.check(self.root,self.out,"0"*40,tasks,"2026-12-20T10:00:00Z")
        self.assertEqual(full["task_scan_mode"],"full")
        self.assertEqual(len(full["updated_tasks"]),3)

    def test_required_base_does_not_silently_pass(self):
        self.commit()
        self.assertIn("required_base_unavailable",
            {e["check"] for e in km.check(self.root,self.out,"0"*40,require_base=True)["errors"]})

    def test_real_repository_memory_validates(self):
        # The existing Main CI is the mandatory PR gate for engineering changes.
        # A stale generated catalog is only a maintenance candidate, not an error.
        result = km.check(ROOT,self.out)
        self.assertEqual(result["errors"],[])
        self.assertGreaterEqual(len(result["verified_originals"]),11)

    def test_missing_source_and_link(self):
        self.record("lesson-one")
        self.write("knowledge/INDEX.md","[missing](missing.md)\n")
        (self.root/"README.md").unlink()
        self.commit()
        report = km.check(self.root,self.out)
        self.assertIn("record",{e["check"] for e in report["errors"]})
        self.assertIn("broken_link",{e["check"] for e in report["errors"]})

    def test_no_production_writer_or_model(self):
        workflow = (ROOT/".github/workflows/knowledge-maintenance.yml").read_text(encoding="utf-8")
        self.assertIn('cron: "13 09 * * *"',workflow)
        self.assertIn("workflow_dispatch:",workflow)
        self.assertIn("cancel-in-progress: false",workflow)
        self.assertNotIn("contents: write",workflow)
        self.assertNotIn("OPENAI_API_KEY",workflow)
        self.assertNotIn("git push",workflow)
        self.assertNotIn("MAIN_PUSH_DEPLOY_KEY",workflow)
        self.assertIn('"automation/audits/**"',workflow)
        self.assertIn("--require-base",workflow)
        self.assertIn("--tasks-since",workflow)

    def _run_context_step(self, event, full_scan, *, failed=False, bad_pages=False):
        # Execute the actual workflow shell, not a reimplementation of it.
        workflow = (ROOT/".github/workflows/knowledge-maintenance.yml").read_text()
        block = workflow.split("      - name: Checkpoint and task inventory\n",1)[1]
        shell = textwrap.dedent(block.split("        run: |\n",1)[1].split(
            "      - name: Validate memory and propose catalog\n",1)[0])
        base = self.git("rev-parse","HEAD")
        runner = self.out.parent/"runner"
        runner.mkdir(exist_ok=True)
        bin_dir = self.out.parent/"bin"
        bin_dir.mkdir(exist_ok=True)
        gh = bin_dir/"gh"
        gh.write_text("#!/usr/bin/env python3\n" + textwrap.dedent("""
            import json, os, sys
            args = sys.argv[1:]
            if "--slurp" in args and "--jq" in args:
                sys.exit("the --slurp option is not supported with --jq")
            if any("/issues?" in a for a in args):
                if os.environ["STUB_FAIL"] == "1":
                    sys.exit("simulated task API failure")
                if os.environ["STUB_BAD_PAGES"] == "1":
                    print('{"unexpected":"object"}')
                    sys.exit(0)
                assert "--paginate" in args and "--slurp" in args
                print(json.dumps([
                    [{"number":1,"state":"closed","updated_at":"2026-12-19T10:00:00Z","body":"not copied"}],
                    [{"number":2,"state":"open","updated_at":"2026-12-20T10:00:00Z","pull_request":{"url":"not copied"}}]
                ]))
            elif any("/runs?" in a for a in args):
                assert "--jq" in args
                print(json.dumps({"head_sha":os.environ["PR_BASE"],"run_started_at":"2026-12-20T09:00:00Z"}))
            else:
                sys.exit("unexpected endpoint")
            """), encoding="utf-8")
        gh.chmod(0o755)
        output = runner/"output"
        output.unlink(missing_ok=True)
        env = dict(os.environ, PATH=str(bin_dir)+os.pathsep+os.environ["PATH"],
                   EVENT=event, FULL_SCAN=full_scan, PR_BASE=base,
                   GITHUB_REPOSITORY="fixture/repo", GITHUB_REF="refs/heads/main",
                   GITHUB_OUTPUT=str(output), RUNNER_TEMP=str(runner),
                   STUB_FAIL=str(int(failed)), STUB_BAD_PAGES=str(int(bad_pages)))
        result = subprocess.run(["bash","-e","-o","pipefail","-c",shell],
                                cwd=self.root,env=env,capture_output=True,text=True)
        return result, output, runner/"knowledge-tasks.json"

    @unittest.skipUnless(shutil.which("bash") and shutil.which("jq"), "requires workflow bash/jq")
    def test_context_real_shell_full_schedule_pr_and_fail_closed(self):
        base = self.commit()
        for event, full, expected_base, expected_since in [
            ("workflow_dispatch","true","",""),
            ("schedule","false",base,"2026-12-20T09:00:00Z"),
            ("pull_request","false",base,""),
        ]:
            with self.subTest(event=event):
                result, output, tasks = self._run_context_step(event,full)
                self.assertEqual(result.returncode,0,result.stderr)
                self.assertEqual(output.read_text(),f"base={expected_base}\nsince={expected_since}\n")
                rows = json.loads(tasks.read_text())
                self.assertEqual([x["kind"] for x in rows],["issue","pr"])
                self.assertEqual([x["number"] for x in rows],[1,2])
                self.assertTrue(all(set(x)=={"number","state","updated_at","kind"} for x in rows))
                report = km.check(self.root,self.out,expected_base or None,tasks,expected_since or None)
                self.assertFalse(report["errors"])
                self.assertEqual(len(report["tasks"]),2)
        for kwargs in [{"failed":True},{"bad_pages":True}]:
            with self.subTest(kwargs=kwargs):
                result, output, _ = self._run_context_step("workflow_dispatch","true",**kwargs)
                self.assertNotEqual(result.returncode,0)
                self.assertFalse(output.exists(), "failed inventory must not advance checkpoint")

    def test_catalog_is_stable_and_excludes_daily_publication(self):
        self.write("posts/one.md", "public")
        self.write("automation/content/one.json", "{}")
        self.commit()
        first = km.check(self.root,self.out)
        candidate = (self.out/"CATALOG.json").read_text()
        self.assertNotIn("posts/one.md",candidate)
        self.assertNotIn("automation/content/one.json",candidate)
        self.write("knowledge/CATALOG.json",candidate)
        base = self.commit()
        second = km.check(self.root,self.out,base)
        self.assertFalse(second["catalog_update_needed"])
        self.assertFalse(second["review_required"])


if __name__ == "__main__":
    unittest.main()
