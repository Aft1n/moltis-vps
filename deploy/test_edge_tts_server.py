#!/usr/bin/env python3
"""Tests for the inline Edge TTS shim in docker-compose.yml (services.tts-edge).

The shim has one source: the heredoc inside the tts-edge command. This test extracts it,
checks it compiles, then runs it and exercises the OpenAI speech contract against the real
Microsoft Edge service (network required; the shim itself needs no key).

Run with an interpreter that has edge-tts installed, e.g.:
  python3 -m venv /tmp/ettvenv && /tmp/ettvenv/bin/pip install edge-tts
  EDGE_TTS_PYTHON=/tmp/ettvenv/bin/python python3 deploy/test_edge_tts_server.py
"""
import json
import os
import re
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COMPOSE = os.path.join(REPO, "docker-compose.yml")
SHIM_MARK = "async def synth"
ANCHOR = "edge speak voice="


def extract_shim() -> str:
    with open(COMPOSE, encoding="utf-8") as fh:
        lines = fh.read().split("\n")
    anchor = next(i for i, line in enumerate(lines) if ANCHOR in line)
    header = max(i for i in range(anchor + 1) if "cat > /tmp/edge_tts_server.py <<'PY'" in lines[i])
    indent = len(lines[header]) - len(lines[header].lstrip())
    end = next(i for i in range(header + 1, len(lines)) if lines[i].strip() == "PY")
    body = [lines[i][indent:] if lines[i].strip() else "" for i in range(header + 1, end)]
    shim = "\n".join(body) + "\n"
    assert SHIM_MARK in shim, "heredoc extraction failed"
    return shim


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_port(port: int, timeout: float = 15.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), 0.5):
                return
        except OSError:
            time.sleep(0.05)
    raise RuntimeError("shim did not listen")


def have_edge_tts(python: str) -> bool:
    return subprocess.run([python, "-c", "import edge_tts"], capture_output=True).returncode == 0


class EdgeShimTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.shim = extract_shim()
        compile(cls.shim, "shim.py", "exec")
        cls.python = os.environ.get("EDGE_TTS_PYTHON", sys.executable)
        if not have_edge_tts(cls.python):
            raise unittest.SkipTest(f"{cls.python} has no edge_tts; set EDGE_TTS_PYTHON")
        fd, cls.path = tempfile.mkstemp(suffix=".py")
        with os.fdopen(fd, "w") as fh:
            fh.write(cls.shim)
        cls.port = free_port()
        env = {**os.environ, "EDGE_TTS_VOICE": "en-US-AriaNeural", "PORT": str(cls.port)}
        cls.proc = subprocess.Popen([cls.python, cls.path], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        wait_port(cls.port)

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=10)
        os.unlink(cls.path)

    def post(self, payload: dict):
        req = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/v1/audio/speech",
            data=json.dumps(payload).encode(),
            headers={"Content-Type": "application/json", "Authorization": "Bearer not-needed"},
            method="POST",
        )
        started = time.time()
        try:
            with urllib.request.urlopen(req, timeout=60) as resp:
                return resp.status, resp.headers.get("content-type"), resp.read(), int((time.time() - started) * 1000)
        except urllib.error.HTTPError as e:
            body = e.read()
            e.close()
            return e.code, e.headers.get("content-type"), body, int((time.time() - started) * 1000)

    def test_health(self):
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/health", timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            self.assertEqual(json.loads(resp.read()), {"status": "ok"})

    def test_synthesizes_mp3_without_key(self):
        status, ctype, body, ms = self.post({"model": "tts-1", "voice": "en-US-AriaNeural", "input": "Hello from the edge voice test."})
        self.assertEqual(status, 200)
        self.assertEqual(ctype, "audio/mpeg")
        self.assertGreater(len(body), 5000, "expected real audio bytes")
        print(f"\n  edge-tts short phrase: {len(body)} bytes in {ms} ms")

    def test_openai_alias_voice_falls_back(self):
        status, _, body, _ = self.post({"voice": "alloy", "input": "Alias voices still work."})
        self.assertEqual(status, 200)
        self.assertGreater(len(body), 5000)

    def test_blank_input_rejected(self):
        status, _, body, _ = self.post({"input": "  "})
        self.assertEqual(status, 400)
        self.assertIn(b"input", body)

    def test_long_phrase_latency(self):
        text = ("Welcome to the voice check. I am reading a short passage so we can compare how quickly "
                "each speech engine delivers audio, from the moment the request is sent to the moment the "
                "audio is ready to play.")
        status, _, body, ms = self.post({"voice": "en-US-AriaNeural", "input": text})
        self.assertEqual(status, 200)
        print(f"\n  edge-tts 30-word phrase: {len(body)} bytes in {ms} ms")


if __name__ == "__main__":
    unittest.main(verbosity=2)
