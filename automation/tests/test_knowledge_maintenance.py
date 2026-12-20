from __future__ import annotations
import subprocess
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
