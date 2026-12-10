#!/usr/bin/env python3
"""Tests for the inline tts-deepgram adapter in docker-compose.yml.

The adapter has exactly one source: the heredoc inside services.tts-deepgram.command.
This test extracts that script, runs it against a fake Deepgram endpoint, and asserts the
OpenAI-speech -> Deepgram /v1/speak translation (mapping, auth, content-type, errors,
character cap, missing key). No Deepgram account or network needed.

Run: python3 deploy/test_tts_deepgram_proxy.py
"""
import json
import os
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

REPO = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
COMPOSE = os.path.join(REPO, "docker-compose.yml")
MARKER = "<<'PY'"


def extract_adapter() -> str:
    """Pull the python heredoc out of the compose command, exactly as YAML renders it."""
    with open(COMPOSE, encoding="utf-8") as fh:
        lines = fh.read().split("\n")
    start = next(i for i, line in enumerate(lines) if MARKER in line) + 1
    end = next(i for i in range(start, len(lines)) if lines[i].strip() == "PY")
    indent = len(lines[end]) - len(lines[end].lstrip())
    body = [lines[i][indent:] if lines[i].strip() else "" for i in range(start, end)]
    script = "\n".join(body) + "\n"
    assert "class Handler" in script, "heredoc extraction failed"
    return script


def free_port() -> int:
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_port(port: int, timeout: float = 10.0) -> None:
    deadline = time.time() + timeout
    while time.time() < deadline:
        try:
            with socket.create_connection(("127.0.0.1", port), 0.5):
                return
        except OSError:
            time.sleep(0.05)
    raise RuntimeError(f"proxy did not listen on {port}")


class FakeDeepgram:
    """Stand-in for https://api.deepgram.com: records the request, replays a canned reply."""

    def __init__(self):
        self.requests = []
        self.status = 200
        self.body = b"AUDIO"
        self.content_type = "audio/mpeg"
        fake = self

        class Handler(BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def do_POST(self):
                length = int(self.headers.get("content-length") or 0)
                fake.requests.append(
                    {
                        "path": self.path,
                        "authorization": self.headers.get("authorization"),
                        "content_type": self.headers.get("content-type"),
                        "body": self.rfile.read(length),
                    }
                )
                self.send_response(fake.status)
                self.send_header("content-type", fake.content_type)
                self.send_header("content-length", str(len(fake.body)))
                self.end_headers()
                self.wfile.write(fake.body)

            def log_message(self, *a):
                pass

        self.port = free_port()
        self.server = ThreadingHTTPServer(("127.0.0.1", self.port), Handler)
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def url(self) -> str:
        return f"http://127.0.0.1:{self.port}"

    def last(self) -> dict:
        return self.requests[-1]


def start_proxy(script_path: str, base_url: str, key: str, max_chars: int = 2000) -> tuple:
    port = free_port()
    env = {
        **os.environ,
        "DEEPGRAM_API_KEY": key,
        "DEEPGRAM_BASE_URL": base_url,
        "DEEPGRAM_TTS_MODEL": "aura-asteria-en",
        "MAX_CHARS": str(max_chars),
        "PORT": str(port),
    }
    proc = subprocess.Popen([sys.executable, script_path], env=env,
                            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    wait_port(port)
    return proc, port


def post(port: int, payload: dict) -> tuple:
    req = urllib.request.Request(
        f"http://127.0.0.1:{port}/v1/audio/speech",
        data=json.dumps(payload).encode(),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            return resp.status, resp.headers.get("content-type"), resp.read()
    except urllib.error.HTTPError as e:
        body = e.read()
        e.close()
        return e.code, e.headers.get("content-type"), body


class AdapterTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.script = extract_adapter()
        fd, cls.script_path = tempfile.mkstemp(suffix=".py")
        with os.fdopen(fd, "w") as fh:
            fh.write(cls.script)
        cls.fake = FakeDeepgram()
        cls.proc, cls.port = start_proxy(cls.script_path, cls.fake.url(), "test-key")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=10)
        cls.fake.server.shutdown()
        os.unlink(cls.script_path)

    def setUp(self):
        self.fake.requests.clear()
        self.fake.status, self.fake.body, self.fake.content_type = 200, b"AUDIO", "audio/mpeg"

    def test_health_with_key(self):
        with urllib.request.urlopen(f"http://127.0.0.1:{self.port}/health", timeout=5) as resp:
            self.assertEqual(resp.status, 200)
            self.assertEqual(json.loads(resp.read()), {"status": "ok"})

    def test_maps_openai_request_to_deepgram_speak(self):
        status, ctype, body = post(self.port, {"input": "Hello there", "model": "aura-2-thalia-en"})
        self.assertEqual(status, 200)
        self.assertEqual(ctype, "audio/mpeg")
        self.assertEqual(body, b"AUDIO")
        sent = self.fake.last()
        self.assertEqual(sent["path"], "/v1/speak?model=aura-2-thalia-en&encoding=mp3")
        self.assertEqual(sent["authorization"], "Token test-key")
        self.assertEqual(sent["content_type"], "application/json")
        self.assertEqual(json.loads(sent["body"]), {"text": "Hello there"})

    def test_voice_field_supplies_model_when_model_is_not_aura(self):
        status, _, _ = post(self.port, {"input": "Hi", "voice": "aura-2-asteria-en", "model": "kokoro"})
        self.assertEqual(status, 200)
        self.assertIn("model=aura-2-asteria-en", self.fake.last()["path"])

    def test_default_model_when_nothing_matches(self):
        post(self.port, {"input": "Hi", "voice": "af_heart"})
        self.assertIn("model=aura-asteria-en", self.fake.last()["path"])

    def test_wav_response_format_maps_to_linear16(self):
        status, ctype, _ = post(self.port, {"input": "Hi", "response_format": "wav"})
        self.assertEqual(status, 200)
        self.assertEqual(ctype, "audio/wav")
        self.assertIn("encoding=linear16", self.fake.last()["path"])

    def test_upstream_error_is_passed_through(self):
        self.fake.status, self.fake.body, self.fake.content_type = 401, b'{"err_code":"BAD_KEY"}', "application/json"
        status, _, body = post(self.port, {"input": "Hi"})
        self.assertEqual(status, 401)
        self.assertEqual(body, b'{"err_code":"BAD_KEY"}')

    def test_character_cap_rejects_before_upstream(self):
        status, _, body = post(self.port, {"input": "x" * 2001})
        self.assertEqual(status, 400)
        self.assertIn(b"2000", body)
        self.assertEqual(len(self.fake.requests), 0)

    def test_blank_input_rejected(self):
        self.assertEqual(post(self.port, {"input": "   "})[0], 400)
        self.assertEqual(len(self.fake.requests), 0)

    def test_missing_key_returns_503_not_a_crash(self):
        proc, port = start_proxy(self.script_path, self.fake.url(), "")
        try:
            status, _, body = post(port, {"input": "Hi"})
            self.assertEqual(status, 503)
            self.assertIn(b"DEEPGRAM_API_KEY", body)
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=5)
            self.assertEqual(ctx.exception.code, 503)
            body = ctx.exception.read()
            ctx.exception.close()
            self.assertEqual(json.loads(body), {"status": "no_key"})
        finally:
            proc.terminate()
            proc.wait(timeout=10)


if __name__ == "__main__":
    unittest.main(verbosity=2)
