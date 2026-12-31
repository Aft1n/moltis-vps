#!/usr/bin/env python3
"""Unit tests for server.py's pure logic (no libtinyasr.so, av or numpy needed).

Run with: python3 -m unittest test_server.py   (from deploy/tinyasr)
"""

import json
import unittest

import server


class PackMappingTests(unittest.TestCase):
    def test_all_38_packs_and_key_languages(self):
        self.assertEqual(len(server.PACK_LANGUAGES), 38)
        bases = {server.base_lang(c) for codes in server.PACK_LANGUAGES.values() for c in codes}
        for lang in ("en", "ru", "uk", "ar", "zh", "uz", "ku", "fr", "de", "ja", "yue"):
            self.assertIn(lang, bases)
        # English lives in four packs (guide §3.3); en-ru-uk is the default preload.
        en_packs = [p for p, codes in server.PACK_LANGUAGES.items() if "en" in codes]
        self.assertEqual(sorted(en_packs), ["en-es-it-pt", "en-fa", "en-km", "en-ru-uk"])
        self.assertEqual(server.PACK_LANGUAGES["uz"], ["uz-Latn", "uz-Latin-Russian", "uz-Cyrl"])
        self.assertEqual(server.PACK_LANGUAGES["zh"], ["zh-Hans", "zh-Hant"])
        self.assertIn("ar-EG", server.PACK_LANGUAGES["ar"])

    def test_base_lang_and_normalize(self):
        self.assertEqual(server.base_lang("uz-Cyrl"), "uz")
        self.assertEqual(server.base_lang("sr_latn"), "sr")
        self.assertEqual(server.base_lang("EN-us"), "en")
        self.assertEqual(server.normalize_language("en-US"), "en")
        self.assertEqual(server.normalize_language(" RU "), "ru")
        self.assertIsNone(server.normalize_language(""))
        self.assertIsNone(server.normalize_language(None))

    def test_default_language(self):
        self.assertEqual(server.default_language("en-ru-uk"), "en")
        self.assertEqual(server.default_language("ar,en-ru-uk"), "ar")
        self.assertEqual(server.default_language(""), "en")


class ChoosePackTests(unittest.TestCase):
    def test_prefers_loaded_over_disk_and_fresh(self):
        self.assertEqual(server.choose_pack("ar", {"ar"}, {"ar"}), "ar")
        self.assertEqual(server.choose_pack("en", {"en-ru-uk"}, set()), "en-ru-uk")
        self.assertEqual(server.choose_pack("en", set(), {"en-km"}), "en-km")

    def test_prefers_exact_name_pack_among_equals(self):
        self.assertEqual(server.choose_pack("ar", set(), set()), "ar")
        self.assertEqual(server.choose_pack("fa", set(), set()), "fa")
        self.assertEqual(server.choose_pack("zh", set(), set()), "zh")

    def test_shared_language_falls_back_to_covering_pack(self):
        self.assertEqual(server.choose_pack("ru", set(), set()), "en-ru-uk")
        self.assertEqual(server.choose_pack("en", set(), set()), "en-es-it-pt")

    def test_loaded_pack_not_covering_lang_is_ignored(self):
        self.assertEqual(server.choose_pack("ru", {"ar"}, {"ar"}), "en-ru-uk")

    def test_unknown_language_raises(self):
        with self.assertRaises(KeyError):
            server.choose_pack("xx", set(), set())


class ResolveCodeTests(unittest.TestCase):
    def test_exact_match_case_insensitive(self):
        self.assertEqual(server.resolve_code(["en", "ru", "uk"], "RU"), "ru")
        self.assertEqual(server.resolve_code(["uz-Latn", "uz-Cyrl"], "uz-cyrl"), "uz-Cyrl")

    def test_base_matches_first_variant(self):
        self.assertEqual(server.resolve_code(["uz-Latn", "uz-Latin-Russian", "uz-Cyrl"], "uz"), "uz-Latn")
        self.assertEqual(server.resolve_code(["zh-Hans", "zh-Hant"], "zh"), "zh-Hans")
        self.assertEqual(server.resolve_code(["ar", "ar-EG"], "ar"), "ar")
        self.assertEqual(server.resolve_code(["ku-Kurmanji", "ku-Sorani"], "ku"), "ku-Kurmanji")

    def test_missing_language_raises(self):
        with self.assertRaises(KeyError):
            server.resolve_code(["en", "ru"], "ar")


class LanguageChoiceTests(unittest.TestCase):
    def test_thresholds_by_duration(self):
        self.assertEqual(server.detect_threshold(0.5), 0.85)
        self.assertEqual(server.detect_threshold(1.5), 0.85)
        self.assertEqual(server.detect_threshold(3.0), 0.75)
        self.assertEqual(server.detect_threshold(7.0), 0.60)
        self.assertEqual(server.detect_threshold(10.0), 0.50)

    def test_choose_language(self):
        # No speech -> default.
        self.assertEqual(server.choose_language(None, 0.0, 5.0, "en"), "en")
        self.assertEqual(server.choose_language("", 0.9, 5.0, "en"), "en")
        # Confident at any length.
        self.assertEqual(server.choose_language("ru", 0.95, 1.5, "en"), "ru")
        self.assertEqual(server.choose_language("uk", 0.55, 12.0, "en"), "uk")
        # Below the length's bar but >= 0.5: still the best candidate.
        self.assertEqual(server.choose_language("ru", 0.7, 3.0, "en"), "ru")
        self.assertEqual(server.choose_language("ru", 0.6, 0.5, "en"), "ru")
        # Low probability: fall back to the default language.
        self.assertEqual(server.choose_language("ru", 0.4, 3.0, "en"), "en")
        self.assertEqual(server.choose_language("ar", 0.3, 12.0, "en"), "en")

    def test_choose_language_reduces_variant_code(self):
        self.assertEqual(server.choose_language("uz-Cyrl", 0.9, 5.0, "en"), "uz")


class MultipartTests(unittest.TestCase):
    def build(self, boundary=b"----testboundary", parts=(), quote=True):
        out = b""
        for headers, data in parts:
            out += b"--" + boundary + b"\r\n"
            out += headers.encode() + b"\r\n\r\n" + data + b"\r\n"
        out += b"--" + boundary + b"--\r\n"
        b = boundary.decode()
        ctype = "multipart/form-data; boundary=%s" % (f'"{b}"' if quote else b)
        return ctype, out

    def test_binary_file_and_text_fields_round_trip(self):
        payload = b"\x00\x01\r\n\r\n--not-the-boundary\r\n\xff\xfe" * 100
        ctype, body = self.build(parts=[
            ('Content-Disposition: form-data; name="file"; filename="audio.webm"\r\nContent-Type: audio/webm', payload),
            ('Content-Disposition: form-data; name="language"', b"ru-RU"),
            ('Content-Disposition: form-data; name="model"', b"tinyasr"),
        ])
        fields = server.parse_multipart(ctype, body)
        data, filename = fields["file"]
        self.assertEqual(data, payload)
        self.assertEqual(filename, "audio.webm")
        self.assertEqual(fields["language"][0], b"ru-RU")
        self.assertEqual(fields["model"][0], b"tinyasr")

    def test_unquoted_boundary_and_lf_only(self):
        body = (
            b"--abc\n"
            b'Content-Disposition: form-data; name="file"; filename="a.ogg"\n'
            b"\n"
            b"OggS-data\n"
            b"--abc--\n"
        )
        fields = server.parse_multipart("multipart/form-data; boundary=abc", body)
        self.assertEqual(fields["file"][0], b"OggS-data")
        self.assertEqual(fields["file"][1], "a.ogg")

    def test_empty_file_field_preserved(self):
        ctype, body = self.build(parts=[
            ('Content-Disposition: form-data; name="file"; filename="empty.wav"', b""),
        ])
        fields = server.parse_multipart(ctype, body)
        self.assertEqual(fields["file"], (b"", "empty.wav"))

    def test_missing_boundary_raises(self):
        with self.assertRaises(ValueError):
            server.parse_multipart("application/json", b"{}")
        with self.assertRaises(ValueError):
            server.parse_multipart("", b"")


class TranscriptTests(unittest.TestCase):
    def test_join_flag_and_spacing(self):
        pieces = [
            [{"text": "Hello,", "start": 0.5, "end": 0.9},
             {"text": "world", "start": 1.0, "end": 1.3}],
            [{"text": "你好", "start": 2.0, "end": 2.2},
             {"text": "世界", "start": 2.2, "end": 2.4, "join": True}],
        ]
        text, words = server.assemble_transcript(pieces)
        self.assertEqual(text, "Hello, world 你好世界")
        self.assertEqual(len(words), 4)
        self.assertEqual(words[0], {"word": "Hello,", "start": 0.5, "end": 0.9})
        self.assertEqual(words[3]["word"], "世界")

    def test_join_does_not_add_leading_space(self):
        text, words = server.assemble_transcript([[{"text": "a", "start": 0, "end": 1, "join": True}]])
        self.assertEqual(text, "a")

    def test_empty_transcript(self):
        text, words = server.assemble_transcript([])
        self.assertEqual(text, "")
        self.assertEqual(words, [])

    def test_response_shape_matches_moltis_verbose_json(self):
        pieces = [[{"text": "Привет", "start": 0.1, "end": 0.4},
                   {"text": "мир", "start": 0.5, "end": 0.8}]]
        resp = server.transcript_response(pieces, "ru", 1.23456)
        self.assertEqual(set(resp), {"text", "language", "duration", "words"})
        self.assertEqual(resp["text"], "Привет мир")
        self.assertEqual(resp["language"], "ru")
        self.assertEqual(resp["duration"], 1.235)
        self.assertEqual(resp["words"], [
            {"word": "Привет", "start": 0.1, "end": 0.4},
            {"word": "мир", "start": 0.5, "end": 0.8},
        ])
        # Round-trips as JSON.
        self.assertEqual(json.loads(json.dumps(resp))["words"][0]["word"], "Привет")

    def test_empty_no_speech_response(self):
        resp = server.transcript_response([], "en", 0.0)
        self.assertEqual(resp, {"text": "", "language": "en", "duration": 0.0, "words": []})


if __name__ == "__main__":
    unittest.main()
