from __future__ import annotations

import sys
import tempfile
import unittest
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "automation" / "scripts"))

from build_site import candidates_from_stories, render_index, render_rss
from editorial_policy import expected_editorial_heading, read_policy
from validate_site import local_image_from_url, relative_index_link, relative_page_from_link


class BuildSiteContractTests(unittest.TestCase):
    def config(self) -> dict:
        return {
            "page_title_prefix": "Виталий Рыбалка",
            "site_title": "ИИ-Сводки",
            "site_base_url": "https://rybalka.one/posts",
            "feed_url": "https://rybalka.one/posts/rss.xml",
            "language": "ru-RU",
            "author": "ИИ-сводки",
        }

    def canonical_item(self) -> dict:
        return {
            "title": "ИИ-Сводка на 15 июля 2026",
            "link": "https://rybalka.one/posts/2026-07-15/",
            "guid": "https://rybalka.one/posts/2026-07-15/",
            "published_datetime": datetime(2026, 7, 15, 7, tzinfo=timezone.utc),
            "author": "ИИ-сводки",
            "description_html": "<p>Описание</p>",
            "article_html": (
                '<figure><img src="https://rybalka.one/posts/images/'
                'ai-svodka-2026-07-15.png" alt="cover"><figcaption>cover</figcaption></figure>'
                "<h2>Мировые лидеры ИИ</h2>"
            ),
            "image_url": "https://rybalka.one/posts/images/ai-svodka-2026-07-15.png",
            "image_filename": "ai-svodka-2026-07-15.png",
            "categories": ["Статья", "ИИ", "Технологии", "native-yes"],
        }

    def test_site_uses_original_research_title_not_display_headline(self) -> None:
        policy = read_policy(ROOT / "automation/config/editorial.json")
        # Actual incident shape: organization starts with an untracked alias;
        # original title starts with a tracked product. Editorial may rewrite
        # its display headline, including adding an update prefix.
        candidate = {"id": "cand-009", "title": "Qwen Code 0.34.0 расширила review",
                     "organization": "QwenLM; Alibaba Cloud; Qwen Code",
                     "geography": "world", "archive_status": "none"}
        story = {"candidate_id": "cand-009", "headline": "Новая версия инструмента",
                 "organization": candidate["organization"], "geography": "world",
                 "status": "new"}
        self.assertEqual(expected_editorial_heading(
            {key: value for key, value in candidate.items() if key != "title"}, policy),
            policy["article"]["world_heading"])
        selected = candidates_from_stories(
            [story], {"candidates": [candidate]}, {"selected_candidate_ids": ["cand-009"]})
        self.assertEqual(selected, [candidate])
        self.assertEqual(expected_editorial_heading(selected[0], policy),
                         policy["article"]["china_heading"])
        # Conflicting leading actors must still use World, even if a display
        # headline only names the Chinese product.
        conflicting = {**candidate, "organization": "Google DeepMind; QwenLM"}
        conflicting_story = {**story, "organization": conflicting["organization"],
                             "headline": "Qwen Code"}
        selected = candidates_from_stories([conflicting_story],
            {"candidates": [conflicting]}, {"selected_candidate_ids": ["cand-009"]})
        self.assertEqual(expected_editorial_heading(selected[0], policy),
                         policy["article"]["world_heading"])
        russia = {**candidate, "geography": "russia"}
        selected = candidates_from_stories([{**story, "geography": "russia"}],
            {"candidates": [russia]}, {"selected_candidate_ids": ["cand-009"]})
        self.assertEqual(expected_editorial_heading(selected[0], policy),
                         policy["article"]["russian_heading"])

    def test_site_candidate_binding_fails_closed(self) -> None:
        candidate = {"id": "cand-009", "title": "Qwen Code", "organization": "QwenLM",
                     "geography": "world", "archive_status": "none"}
        story = {"candidate_id": "cand-009", "organization": "QwenLM",
                 "geography": "world", "status": "new"}
        cases = [
            ([story], [], ["cand-009"]),
            ([story], [candidate, candidate], ["cand-009"]),
            ([story], [candidate], ["cand-010"]),
            ([story, story], [candidate], ["cand-009", "cand-009"]),
            ([story], [{**candidate, "title": ""}], ["cand-009"]),
            ([{**story, "geography": "russia"}], [candidate], ["cand-009"]),
            ([{**story, "organization": "Other"}], [candidate], ["cand-009"]),
            ([{**story, "status": "update"}], [candidate], ["cand-009"]),
        ]
        for stories, rows, ids in cases:
            with self.subTest(stories=stories, rows=rows, ids=ids):
                with self.assertRaises(RuntimeError):
                    candidates_from_stories(stories, {"candidates": rows},
                                            {"selected_candidate_ids": ids})

    def test_index_uses_canonical_link(self) -> None:
        html = render_index(self.config(), [self.canonical_item()])
        self.assertIn('href="./2026-07-15/"', html)

    def test_rss_preserves_canonical_image_url_and_categories(self) -> None:
        with tempfile.TemporaryDirectory() as temp:
            output = Path(temp)
            image = output / "images" / "ai-svodka-2026-07-15.png"
            image.parent.mkdir(parents=True)
            image.write_bytes(b"png")
            rss = render_rss(
                self.config(),
                {"title": "Принятый заголовок ленты", "description": "Описание"},
                [self.canonical_item()],
                output,
            )
            self.assertIn("<title>Принятый заголовок ленты</title>", rss)
            self.assertIn(
                'enclosure url="https://rybalka.one/posts/images/ai-svodka-2026-07-15.png"',
                rss,
            )
            for category in ("Статья", "ИИ", "Технологии", "native-yes"):
                self.assertIn(f"<category>{category}</category>", rss)

    def test_site_validator_resolves_canonical_paths(self) -> None:
        base = "https://rybalka.one/posts"
        link = "https://rybalka.one/posts/2026-07-15/"
        self.assertEqual(relative_page_from_link(link, base), "2026-07-15")
        self.assertEqual(relative_index_link(link, base), "./2026-07-15/")
        root = Path("/tmp/posts")
        image = local_image_from_url(
            root,
            "https://rybalka.one/posts/images/cover.png",
            base,
        )
        self.assertEqual(image, root / "images" / "cover.png")

    def test_site_validator_rejects_noncanonical_dated_paths(self) -> None:
        base = "https://rybalka.one/posts"
        link = "https://rybalka.one/posts/legacy/2026-07-15/"
        self.assertIsNone(relative_page_from_link(link, base))
        self.assertIsNone(relative_index_link(link, base))


if __name__ == "__main__":
    unittest.main()
