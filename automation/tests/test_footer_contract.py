from __future__ import annotations

import hashlib
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "automation" / "scripts"))

from build_site import render_article_page, render_footer_banner
from cleanup_public_posts import DATE_NAME, IMAGE_NAME


class FooterContractTests(unittest.TestCase):
    def config(self) -> dict:
        return {"site_base_url": "https://rybalka.one/posts"}

    def test_footer_markup_contract(self) -> None:
        footer = render_footer_banner(self.config())
        self.assertIn('href="https://dzen.ru/rybv"', footer)
        self.assertIn('src="https://rybalka.one/posts/_footer-scr.png"', footer)
        self.assertIn('max-width:50%', footer)

    def test_footer_navigation_is_plain_html_with_docx_links(self) -> None:
        footer = render_footer_banner(self.config())
        navigation, banner = footer.split('<p class="digest-footer"', 1)
        self.assertTrue(navigation.startswith("<h2>ИИ-Поиск по статьям</h2>"))
        self.assertEqual(navigation.count("<h2>"), 1)
        self.assertEqual(navigation.count("<p>"), 2)
        self.assertIn("🔍", navigation)
        self.assertIn("📲", navigation)
        self.assertNotIn("style=", navigation)
        expected_links = (
            ('Сайт', 'https://rybalka.one/#faq'),
            ('Telegram', 'https://t.me/rybv_bot'),
            ('MAX', 'https://max.ru/u/f9LHodD0cOLtzz--9JGi-9evrUHNQ6AT56LTxxCUsOMgAB0FzqKaItzrhqg'),
            ('tg', 'https://t.me/rybvvv'),
            ('max', 'https://max.ru/channel_rybv'),
            ('vk', 'https://vk.ru/rybvv'),
        )
        for label, url in expected_links:
            self.assertIn(f'<a href="{url}">{label}</a>', navigation)
        self.assertIn('src="https://rybalka.one/posts/_footer-scr.png"', banner)

    def test_footer_is_last_content_on_article_page(self) -> None:
        page = render_article_page(
            self.config(),
            {
                "title": "Test digest",
                "description": "Description",
                "cover_filename": "cover.png",
                "article_html": "<p id=\"article-end\">END</p>",
            },
        )
        footer_at = page.index('class="digest-footer"')
        self.assertGreater(footer_at, page.index('id="article-end"'))
        self.assertLess(footer_at, page.index("</body>"))
        self.assertEqual(page.count('_footer-scr.png'), 1)

    def test_footer_asset_is_exact_uploaded_git_blob(self) -> None:
        asset = ROOT / "posts" / "_footer-scr.png"
        self.assertTrue(asset.is_file())
        data = asset.read_bytes()
        self.assertEqual(data[:8], b"\x89PNG\r\n\x1a\n")
        git_blob_sha = hashlib.sha1(
            f"blob {len(data)}\0".encode("ascii") + data
        ).hexdigest()
        self.assertEqual(git_blob_sha, "3b8664ef794cd510f32d5cdc79a80f982c6fefd1")

    def test_cleanup_date_classifiers_cannot_select_footer(self) -> None:
        self.assertIsNone(DATE_NAME.fullmatch("_footer-scr.png"))
        self.assertIsNone(IMAGE_NAME.fullmatch("_footer-scr.png"))

    def test_deploy_has_remote_self_heal_contract(self) -> None:
        workflow = (ROOT / ".github" / "workflows" / "deploy-posts.yml").read_text(encoding="utf-8")
        self.assertIn('posts/_footer-scr.png', workflow)
        self.assertIn("python automation/scripts/deploy_posts.py", workflow)
        source = (ROOT / "automation" / "scripts" / "deploy_posts.py").read_text(encoding="utf-8")
        self.assertIn('"_footer-scr.png"', source)
        self.assertIn("ftp_verify", source)

    def test_new_rss_item_carries_footer_markup(self) -> None:
        source = (ROOT / "automation" / "scripts" / "build_site.py").read_text(encoding="utf-8")
        self.assertIn('"article_html": f"{source[\'article_html\']}\\n{render_footer_banner(config)}"', source)


if __name__ == "__main__":
    unittest.main()
