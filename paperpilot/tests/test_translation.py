from __future__ import annotations

import base64
import json
import os
import tempfile
import unittest
from pathlib import Path

from unittest.mock import patch

from app import config
from app.services import llm_gateway, translation


def _paper(text: str = "We propose a fast quantization method for LLM inference.") -> dict:
    return {
        "id": "upload-test123",
        "title": "Test Paper",
        "authors": ["A. Author"],
        "year": 2026,
        "abstract": text,
        "sections": [
            {"title": "Abstract", "page": 1, "text": text},
            {"title": "Introduction", "page": 1, "text": text + " The code is public."},
        ],
    }


class TranslationServiceTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.cache_dir = Path(self._tmp.name)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_section_catalog_uses_abstract_and_deduplicates(self) -> None:
        paper = _paper("An abstract about quantization.")
        paper["sections"] = [
            {"title": "Abstract", "page": 1, "text": "An abstract about quantization."},
            {"title": "Introduction", "page": 1, "text": "Intro text."},
        ]
        catalog = translation.section_catalog(paper)
        self.assertEqual([item["title"] for item in catalog], ["Abstract", "Introduction"])
        self.assertEqual([item["index"] for item in catalog], [0, 1])
        self.assertEqual(catalog[0]["text"], "An abstract about quantization.")

    def test_shield_and_restore_preserve_formula_url_and_citation(self) -> None:
        source = "The macro uses $V_{DD}$ at 65 nm [12]; see https://example.org/paper."
        shielded, tokens = translation.shield_text(source)
        self.assertNotIn("$V_{DD}$", shielded)
        self.assertNotIn("https://example.org/paper", shielded)
        self.assertGreaterEqual(len(tokens), 2)
        restored, missing = translation.restore_text(shielded, tokens)
        self.assertEqual(restored, source)
        self.assertEqual(missing, 0)

    def test_split_text_respects_limit_and_preserves_content(self) -> None:
        text = "Sentence one is here. Sentence two is longer. " * 8
        chunks = translation.split_text(text.strip(), 90)
        self.assertTrue(chunks)
        self.assertTrue(all(len(chunk) <= 90 for chunk in chunks))
        self.assertEqual(" ".join(chunks).split(), text.split())

    def test_public_translation_is_truncated_cached_and_source_aligned(self) -> None:
        calls: list[str] = []

        def fake_public(text: str, source_lang: str, target_lang: str) -> str:
            calls.append(text)
            return "译文：" + text

        result = translation.translate_section(
            _paper("A long abstract with enough words to require truncation. " * 8),
            0,
            provider="public",
            cache_dir=self.cache_dir,
            public_fetch=fake_public,
            public_max_chars=120,
        )
        self.assertEqual(result["provider"], "public")
        self.assertTrue(result["truncated"])
        self.assertLessEqual(result["translated_source_chars"], 120)
        self.assertTrue(result["translation"].startswith("译文："))
        self.assertTrue((self.cache_dir / "upload-test123-zh.json").exists())
        first_calls = len(calls)
        self.assertGreater(first_calls, 0)

        again = translation.translate_section(
            _paper("A long abstract with enough words to require truncation. " * 8),
            0,
            provider="public",
            cache_dir=self.cache_dir,
            public_fetch=fake_public,
            public_max_chars=120,
        )
        self.assertTrue(again["cached"])
        self.assertEqual(len(calls), first_calls)

    def test_public_quota_error_is_surfaced(self) -> None:
        def quota_error(text: str, source_lang: str, target_lang: str) -> str:
            raise translation.ProviderUnavailable("公共翻译额度已用完，请配置模型或稍后再试。")

        with self.assertRaises(translation.ProviderUnavailable) as ctx:
            translation.translate_section(
                _paper(),
                0,
                provider="public",
                cache_dir=self.cache_dir,
                public_fetch=quota_error,
            )
        self.assertIn("额度", str(ctx.exception))

    def test_public_fetch_falls_back_in_edge_google_mymemory_order(self) -> None:
        order: list[str] = []

        def down(name: str):
            def _fail(text: str, source_lang: str, target_lang: str) -> str:
                order.append(name)
                raise translation.ProviderUnavailable(f"{name} 不可用")
            return _fail

        def ok(text: str, source_lang: str, target_lang: str) -> str:
            order.append("mymemory")
            return "兜底译文"

        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("PAPERPILOT_TRANSLATE_PUBLIC_PROVIDERS", None)
            with patch.object(translation, "_edge", side_effect=down("edge")), \
                    patch.object(translation, "_google", side_effect=down("google")), \
                    patch.object(translation, "_mymemory", side_effect=ok):
                result = translation._public_fetch("Hello world.", "en", "zh-CN")
        self.assertEqual(result, "兜底译文")
        self.assertEqual(order, ["edge", "google", "mymemory"])

    def test_public_providers_env_configures_order_and_subset(self) -> None:
        with patch.dict(
            os.environ, {"PAPERPILOT_TRANSLATE_PUBLIC_PROVIDERS": "mymemory"}
        ):
            self.assertEqual(translation._public_providers(), ["mymemory"])
        with patch.dict(
            os.environ, {"PAPERPILOT_TRANSLATE_PUBLIC_PROVIDERS": "google,edge"}
        ):
            self.assertEqual(translation._public_providers(), ["google", "edge"])
        with patch.dict(
            os.environ, {"PAPERPILOT_TRANSLATE_PUBLIC_PROVIDERS": "bogus"}
        ):
            self.assertEqual(
                translation._public_providers(), ["edge", "google", "mymemory"]
            )

    def test_public_fetch_reports_all_channels_when_every_one_fails(self) -> None:
        with patch.dict(os.environ, {}, clear=False):
            os.environ.pop("PAPERPILOT_TRANSLATE_PUBLIC_PROVIDERS", None)
            with patch.object(
                translation, "_edge",
                side_effect=translation.ProviderUnavailable("Edge 挂了"),
            ), patch.object(
                translation, "_google",
                side_effect=translation.ProviderUnavailable("Google 挂了"),
            ), patch.object(
                translation, "_mymemory",
                side_effect=translation.ProviderUnavailable("MyMemory 额度用完"),
            ):
                with self.assertRaises(translation.ProviderUnavailable) as ctx:
                    translation._public_fetch("Hello world.", "en", "zh-CN")
        self.assertIn("Edge 挂了", str(ctx.exception))
        self.assertIn("Google 挂了", str(ctx.exception))
        self.assertIn("MyMemory 额度用完", str(ctx.exception))

    def test_edge_channel_parses_payload_and_escapes_plain_text(self) -> None:
        class FakeResponse:
            status_code = 200

            def json(self):
                return [
                    {"translations": [{"text": "误差 &lt; 1% [[0]] 稳定。", "to": "zh-Hans"}]}
                ]

        with patch.object(
            translation.requests, "post", return_value=FakeResponse()
        ) as post:
            result = translation._edge(
                "The error is < 1% [[0]] and stable.", "en", "zh-CN"
            )
        self.assertEqual(result, "误差 < 1% [[0]] 稳定。")
        args, kwargs = post.call_args
        self.assertEqual(args[0], translation.EDGE_TEXT_URL)
        self.assertEqual(kwargs["params"]["to"], "zh-Hans")
        self.assertEqual(
            kwargs["json"], ["The error is &lt; 1% [[0]] and stable."]
        )

    def test_edge_legacy_refreshes_token_once_on_401(self) -> None:
        def make_jwt(marker: str) -> str:
            payload = base64.urlsafe_b64encode(
                json.dumps({"exp": 9999999999, "m": marker}).encode()
            ).decode().rstrip("=")
            return f"header.{payload}.signature"

        class FakeAuth:
            status_code = 200

            def __init__(self, token: str) -> None:
                self.text = token

        class FakePost:
            def __init__(self, status_code: int) -> None:
                self.status_code = status_code

            def json(self):
                return [{"translations": [{"text": "你好世界。", "to": "zh-Hans"}]}]

        translation._reset_edge_token_cache()
        try:
            with patch.object(
                translation.requests, "get",
                side_effect=[FakeAuth(make_jwt("one")), FakeAuth(make_jwt("two"))],
            ) as get, patch.object(
                translation.requests, "post",
                side_effect=[FakePost(401), FakePost(200)],
            ) as post:
                result = translation._edge_legacy(["Hello world."], "en", "zh-CN")
                # Token is cached afterwards: no third auth fetch.
                again = translation._edge_token()
        finally:
            translation._reset_edge_token_cache()
        self.assertEqual(result, ["你好世界。"])
        self.assertEqual(get.call_count, 2)
        self.assertEqual(post.call_count, 2)
        first_auth = post.call_args_list[0].kwargs["headers"]["Authorization"]
        second_auth = post.call_args_list[1].kwargs["headers"]["Authorization"]
        self.assertNotEqual(first_auth, second_auth)
        self.assertEqual(again, make_jwt("two"))

    def test_google_channel_parses_segmented_payload(self) -> None:
        class FakeResponse:
            def raise_for_status(self) -> None:
                return None

            def json(self):
                return [[["我们提出", "We propose "], ["一种方法。", "a method."]], None, "en"]

        with patch.object(translation.requests, "get", return_value=FakeResponse()):
            result = translation._google("We propose a method.", "en", "zh-CN")
        self.assertEqual(result, "我们提出一种方法。")

    def test_llm_translation_covers_full_section_and_marks_provider(self) -> None:
        def fake_llm(system: str, user: str) -> str:
            return json.dumps(
                {"segments": [{"id": 0, "translation": "我们提出一种快速量化方法。"}]},
                ensure_ascii=False,
            )

        result = translation.translate_section(
            _paper("We propose a fast quantization method for LLM inference."),
            0,
            provider="llm",
            cache_dir=self.cache_dir,
            llm_call=fake_llm,
        )
        self.assertEqual(result["provider"], "llm")
        self.assertFalse(result["truncated"])
        self.assertIn("量化", result["translation"])
        self.assertEqual(result["segments"][0]["translation"], "我们提出一种快速量化方法。")


    @patch.object(config, "LLM_ENABLED", True)
    @patch(
        "app.llm.chat",
        return_value=json.dumps(
            {"segments": [{"id": 0, "translation": "我们提出一种快速量化方法。"}]},
            ensure_ascii=False,
        ),
    )
    def test_default_llm_translation_goes_through_the_gateway(self, chat) -> None:
        llm_gateway.reset_audit()
        llm_gateway.reset_cache()
        result = translation.translate_section(
            _paper("We propose a fast quantization method for LLM inference."),
            0,
            provider="llm",
            cache_dir=self.cache_dir,
        )
        self.assertEqual(result["provider"], "llm")
        self.assertEqual(chat.call_count, 1)
        self.assertIn("translation_full", llm_gateway.summary()["by_purpose"])

    @patch.object(config, "LLM_ENABLED", True)
    @patch("app.llm.chat", side_effect=RuntimeError("连接超时"))
    def test_default_llm_translation_failure_is_surfaced_and_audited(self, chat) -> None:
        llm_gateway.reset_audit()
        llm_gateway.reset_cache()
        with self.assertRaises(translation.TranslationError):
            translation.translate_section(
                _paper("We propose a fast quantization method for LLM inference."),
                0,
                provider="llm",
                cache_dir=self.cache_dir,
            )
        entries = llm_gateway.audit_log()
        self.assertTrue(entries and not entries[-1]["ok"])
        self.assertTrue(entries[-1]["degrade_reason"])

    def test_cache_write_failure_does_not_break_translation(self) -> None:
        def fake_public(text: str, source_lang: str, target_lang: str) -> str:
            return "译文：" + text

        blocked = self.cache_dir / "not-a-directory"
        blocked.write_text("x", encoding="utf-8")
        result = translation.translate_section(
            _paper("A short abstract."),
            0,
            provider="public",
            cache_dir=blocked,
            public_fetch=fake_public,
        )
        self.assertTrue(result["translation"].startswith("译文："))
        self.assertFalse(result["cached"])

    def test_cache_invalidates_when_source_changes(self) -> None:
        calls = {"count": 0}

        def fake_public(text: str, source_lang: str, target_lang: str) -> str:
            calls["count"] += 1
            return "译文：" + text

        translation.translate_section(
            _paper("Original abstract text."),
            0,
            provider="public",
            cache_dir=self.cache_dir,
            public_fetch=fake_public,
        )
        translation.translate_section(
            _paper("Changed abstract text."),
            0,
            provider="public",
            cache_dir=self.cache_dir,
            public_fetch=fake_public,
        )
        self.assertGreaterEqual(calls["count"], 2)

    def test_paper_payload_reports_cached_sections_and_glossary(self) -> None:
        def fake_public(text: str, source_lang: str, target_lang: str) -> str:
            return "译文：" + text

        paper = _paper("The ADC uses a SAR architecture for CIM.")
        translation.translate_section(
            paper,
            0,
            provider="public",
            cache_dir=self.cache_dir,
            public_fetch=fake_public,
        )
        payload = translation.paper_payload(
            paper,
            target="zh",
            cache_dir=self.cache_dir,
            provider="public",
        )
        self.assertEqual(payload["translated_sections"], 1)
        self.assertTrue(payload["sections"][0]["cached"])
        self.assertEqual(payload["sections"][0]["index"], 0)
        self.assertTrue(any(item["term"] == "ADC" for item in payload["glossary_hits"]))


if __name__ == "__main__":
    unittest.main()
