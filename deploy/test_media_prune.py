#!/usr/bin/env python3
"""Tests for the inline media-prune script in docker-compose.yml.

The script has exactly one source: the command block of services.media-prune. This test
extracts it (applying compose's `$$` -> `$` escaping), runs one pass over a fixture tree,
and asserts the safety rules:

  * every audio file (`mp3|mp4|m4a|wav|ogg|webm|opus|aac|flac`) older than the window is deleted
  * fresh audio, near-boundary audio and non-audio files are kept
  * a symlink named like audio is not followed and its target survives
  * the run logs the removed count and freed bytes

Run: python3 deploy/test_media_prune.py
"""
import os
import re
import subprocess
import sys
import tempfile
import time
import unittest

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COMPOSE = os.path.join(REPO, "docker-compose.yml")
ANCHOR = "media-prune: removed"


def extract_script() -> str:
    """Return the rendered `sh -c` payload of services.media-prune."""
    with open(COMPOSE, encoding="utf-8") as fh:
        lines = fh.read().split("\n")
    anchor = next(i for i, line in enumerate(lines) if ANCHOR in line)
    header = max(i for i in range(anchor + 1) if re.match(r"^\s+- \|\s*$", lines[i]))
    header_indent = len(lines[header]) - len(lines[header].lstrip())
    body_indent = header_indent + 2
    body = []
    for line in lines[header + 1:]:
        if line.strip() and (len(line) - len(line.lstrip())) < body_indent:
            break
        body.append(line[body_indent:] if len(line) >= body_indent else line.strip())
    script = "\n".join(body).rstrip() + "\n"
    assert "while IFS= read -r f" in script, "extraction failed"
    # docker compose collapses $$ to $ before the shell sees it.
    return script.replace("$$", "$")


class MediaPruneTest(unittest.TestCase):
    def setUp(self):
        self.script = extract_script()
        self.root = tempfile.mkdtemp(prefix="prune-")
        self.files = os.path.join(self.root, "media", "v1", "k6d61696e", "files")
        os.makedirs(self.files)
        self.old_seconds = 48 * 3600
        self.near_seconds = 23 * 3600

    def put(self, name: str, size: int, age_seconds: int) -> str:
        path = os.path.join(self.files, name)
        with open(path, "wb") as fh:
            fh.write(b"x" * size)
        stamp = time.time() - age_seconds
        os.utime(path, (stamp, stamp))
        return path

    def run_prune(self) -> str:
        env = {
            **os.environ,
            "MEDIA_PRUNE_ROOT": self.root,
            "MEDIA_RETENTION_HOURS": "24",
            "MEDIA_PRUNE_ONCE": "1",
        }
        proc = subprocess.run(["sh", "-c", self.script], env=env, capture_output=True, text=True, timeout=30)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        return proc.stdout.strip()

    def test_deletes_only_old_audio(self):
        old = self.put("voice-msg-1.mp3", 4000, self.old_seconds)
        near = self.put("voice-msg-2.mp3", 3000, self.near_seconds)
        fresh = self.put("voice-msg-3.ogg", 2000, 60)
        # Same directory, any audio older than the window goes too.
        memo = self.put("voice-1796902426.webm", 5000, self.old_seconds)
        upload = self.put("d9f06ef5-0df1-4ced-abb4-e8b4fac498cb.ogg", 6000, self.old_seconds)
        run_audio = self.put("run-abc.ogg", 2500, self.old_seconds)
        shot = self.put("call-map.png", 7000, self.old_seconds)
        doc = self.put("notes.txt", 1000, self.old_seconds)

        outside = tempfile.NamedTemporaryFile(delete=False)
        outside.write(b"z" * 9000)
        outside.close()
        link = os.path.join(self.files, "voice-msg-9.mp3")
        os.symlink(outside.name, link)

        log = self.run_prune()

        for gone in (old, memo, upload, run_audio):
            self.assertFalse(os.path.exists(gone), "old audio should be deleted")
        for kept in (near, fresh, shot, doc, link, outside.name):
            self.assertTrue(os.path.exists(kept), f"should be kept: {kept}")
        self.assertIn("removed 4 audio file(s)", log)
        self.assertIn("freed 17500 bytes", log)
        self.assertIn("retention 24h", log)
        os.unlink(outside.name)

    def test_second_run_is_a_no_op(self):
        self.put("voice-msg-1.mp3", 4000, self.old_seconds)
        self.run_prune()
        log = self.run_prune()
        self.assertIn("removed 0 audio file(s), freed 0 bytes", log)

    def test_retention_hours_is_tunable(self):
        path = self.put("voice-msg-1.mp3", 4000, 2 * 3600)
        env = {
            **os.environ,
            "MEDIA_PRUNE_ROOT": self.root,
            "MEDIA_RETENTION_HOURS": "1",
            "MEDIA_PRUNE_ONCE": "1",
        }
        subprocess.run(["sh", "-c", self.script], env=env, capture_output=True, text=True, timeout=30)
        self.assertFalse(os.path.exists(path), "2h-old file should die under a 1h window")

    def test_missing_root_is_not_fatal(self):
        env = {**os.environ, "MEDIA_PRUNE_ROOT": "/nonexistent", "MEDIA_PRUNE_ONCE": "1"}
        proc = subprocess.run(["sh", "-c", self.script], env=env, capture_output=True, text=True, timeout=30)
        self.assertEqual(proc.returncode, 0, proc.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
