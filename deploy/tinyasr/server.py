#!/usr/bin/env python3
"""OpenAI-compatible /v1/audio/transcriptions server backed by tinyasr (C API via ctypes).

Speech recognition is one language per call: tinylid (spoken language ID) picks the language
from the audio, then tinyasr transcribes in it. Both come from one shared library,
libtinyasr.so, built from dkaraush/tinyasr (see Dockerfile).

Audio decoding uses PyAV (bundled FFmpeg) and numpy; both are imported lazily so the pure
helpers (multipart parsing, pack selection, text assembly) can be unit-tested without them.
"""

from __future__ import annotations

import ctypes
import email
import gzip
import io
import json
import os
import re
import shutil
import sys
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

# ── Config (env) ─────────────────────────────────────────────────────────────

MODELS_DIR = os.environ.get("TINYASR_MODELS_DIR", "/models")
PRELOAD = os.environ.get("TINYASR_PRELOAD", "en-ru-uk")
MODEL_BASE_URL = os.environ.get(
    "TINYASR_MODEL_BASE_URL",
    "https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models",
).rstrip("/")
# GitHub raw mirror pinned to the same commit the library is built from.
FALLBACK_BASE_URL = os.environ.get(
    "TINYASR_MODEL_FALLBACK_URL",
    "https://raw.githubusercontent.com/dkaraush/tinyasr/"
    "c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models",
).rstrip("/")
MAX_LOADED_PACKS = max(1, int(os.environ.get("TINYASR_MAX_LOADED_PACKS", "4")))
THREADS = max(1, int(os.environ.get("TINYASR_THREADS", "2")))

SAMPLE_RATE = 16000
CHUNK_SAMPLES = SAMPLE_RATE * 5
MAX_UPLOAD_BYTES = 25 * 1024 * 1024

# Pack name -> language codes, as tinyasr's model files name them. From the upstream model
# list (web/index.html + python/tinyasr/models.json): 38 packs. English is in four packs
# (en-ru-uk, en-es-it-pt, en-fa, en-km) and the en-* names list it explicitly.
PACK_LANGUAGES = {
    "am": ["am"],
    "ar": ["ar", "ar-EG", "ar-Levantine", "ar-Gulf", "ar-IQ", "ar-MA", "ar-DZ", "ar-TN", "ar-LY", "ar-SD", "ar-YE", "ar-MR"],
    "be": ["be"],
    "bg-sr-hr-bs-sl-mk": ["bg", "sr", "sr_latn", "hr", "bs", "sl", "mk"],
    "bn": ["bn"],
    "el": ["el"],
    "en-es-it-pt": ["en", "es", "it", "pt"],
    "en-fa": ["en", "fa"],
    "en-km": ["en", "km"],
    "en-ru-uk": ["en", "ru", "uk"],
    "fa": ["fa"],
    "fr-de": ["fr", "de"],
    "gu-bn-pa-si-or-as": ["gu", "bn", "pa", "si", "or", "as"],
    "he": ["he"],
    "hi-mr-ur": ["hi", "hi-Deva", "mr", "mr-Deva", "ur"],
    "hu-fi-et": ["hu", "fi", "et"],
    "id-ms": ["id", "ms"],
    "ja": ["ja", "ja-Hira", "ja-Kana"],
    "ka-hy": ["ka", "hy"],
    "kk-ky": ["kk", "ky"],
    "ko": ["ko"],
    "ku": ["ku-Kurmanji", "ku-Sorani"],
    "lt-lv": ["lt", "lv"],
    "mn": ["mn"],
    "my": ["my"],
    "nl-sv-no-da-is-af": ["nl", "sv", "no-Bokmål", "no-Nynorsk", "da", "is", "af"],
    "pl-cs-sk": ["pl", "cs", "sk"],
    "ro-sq": ["ro", "sq"],
    "ta-te-kn-ml": ["ta", "te", "kn", "ml"],
    "tg": ["tg"],
    "th-lo": ["th", "lo"],
    "tk": ["tk"],
    "tr-az": ["tr", "az"],
    "tt-ba": ["tt", "ba"],
    "uz": ["uz-Latn", "uz-Latin-Russian", "uz-Cyrl"],
    "vi": ["vi"],
    "yue": ["yue"],
    "zh": ["zh-Hans", "zh-Hant"],
}

# ── Pure helpers (unit-tested) ───────────────────────────────────────────────


def base_lang(code: str) -> str:
    """Base language of a tinyasr/tinylid code: 'uz-Cyrl' -> 'uz', 'sr_latn' -> 'sr'."""
    return re.split(r"[-_]", code.strip(), maxsplit=1)[0].lower()


SUPPORTED_LANGS = tuple(sorted({base_lang(c) for codes in PACK_LANGUAGES.values() for c in codes}))


def normalize_language(raw: str | None) -> str | None:
    """Reduce a requested language ('en-US', 'RU') to its base code; None if empty."""
    if not raw or not raw.strip():
        return None
    return base_lang(raw)


def default_language(preload: str = PRELOAD) -> str:
    """Main language of the first preloaded pack (or the first preloaded language code)."""
    first = next((x.strip() for x in preload.split(",") if x.strip()), "en-ru-uk")
    if first in PACK_LANGUAGES:
        return base_lang(PACK_LANGUAGES[first][0])
    return base_lang(first)


def choose_pack(lang: str, loaded, on_disk, mapping: dict | None = None) -> str:
    """Pick the pack to use for a base language.

    Prefer a pack already loaded in memory, then one already on disk, then an exact-name pack
    (e.g. 'ar' for 'ar'), else the first pack covering the language. Raises KeyError if no
    pack covers it.
    """
    mapping = PACK_LANGUAGES if mapping is None else mapping
    covering = [name for name, codes in mapping.items() if lang in {base_lang(c) for c in codes}]
    if not covering:
        raise KeyError(lang)
    for pool in (loaded, on_disk):
        hits = [n for n in covering if n in pool]
        if hits:
            hits.sort(key=lambda n: n != lang)  # stable: exact-name pack first
            return hits[0]
    return lang if lang in covering else covering[0]


def resolve_code(codes, lang: str) -> str:
    """Resolve a base language to one of the loaded model's own language codes.

    Exact match first (case-insensitive), else the first code with that base ('zh' -> 'zh-Hans',
    'uz' -> 'uz-Latn', 'ku' -> 'ku-Kurmanji'). Raises KeyError if the model lacks the language.
    """
    low = lang.strip().lower()
    for c in codes:
        if c.lower() == low:
            return c
    for c in codes:
        if base_lang(c) == low:
            return c
    raise KeyError(lang)


def detect_threshold(duration: float) -> float:
    """Confidence a detected language is 'sure' at, by speech duration (Telegram guide §6).

    The guide says '< 1 s: never'; we use the 1-2 s bar (0.85) there and rely on the 0.5
    fallback in choose_language for very short clips.
    """
    if duration < 2.0:
        return 0.85
    if duration < 5.0:
        return 0.75
    if duration < 10.0:
        return 0.60
    return 0.50


def choose_language(detected: str | None, prob: float, duration: float, default: str) -> str:
    """Pick the language to transcribe in.

    Use the detected language when its probability reaches the guide threshold for the audio
    length; below that, still use it if p >= 0.5 (best candidate is plausible); otherwise fall
    back to the default language (the preload pack's main language).
    """
    if not detected:
        return default
    detected = base_lang(detected)
    if prob >= detect_threshold(duration) or prob >= 0.5:
        return detected
    return default


def assemble_transcript(pieces):
    """Flatten tinyasr_file_next pieces into (text, words).

    A word's `join` flag means 'no space before it' (Chinese characters, Khmer syllables).
    """
    words = []
    for piece in pieces:
        for w in piece:
            words.append({
                "word": w.get("text", ""),
                "start": w.get("start", 0.0),
                "end": w.get("end", 0.0),
                "_join": bool(w.get("join")),
            })
    text = "".join(("" if i == 0 or w["_join"] else " ") + w["word"] for i, w in enumerate(words))
    for w in words:
        del w["_join"]
    return text, words


def transcript_response(pieces, language: str, duration: float) -> dict:
    """OpenAI verbose_json response shape Moltis' whisper-local provider parses."""
    text, words = assemble_transcript(pieces)
    return {"text": text, "language": language, "duration": round(float(duration), 3), "words": words}


def parse_multipart(content_type: str, body: bytes) -> dict:
    """Parse a multipart/form-data body into {field: (bytes, filename_or_None)}.

    Boundary splitting keeps binary payloads byte-exact (the stdlib `email` parser is only used
    for the small part headers).
    """
    ctype = content_type or ""
    m = re.search(r'boundary=(?:"([^"]+)"|([^;\s]+))', ctype, re.IGNORECASE)
    if "multipart/form-data" not in ctype.lower() or not m:
        raise ValueError("expected multipart/form-data with a boundary")
    boundary = (m.group(1) or m.group(2)).encode("latin-1")
    fields = {}
    for part in body.split(b"--" + boundary)[1:]:
        if part.startswith(b"--"):
            break
        if part.startswith(b"\r\n"):
            part = part[2:]
        elif part.startswith(b"\n"):
            part = part[1:]
        head, sep, data = part.partition(b"\r\n\r\n")
        if not sep:
            head, sep, data = part.partition(b"\n\n")
            if not sep:
                continue
        if data.endswith(b"\r\n"):
            data = data[:-2]
        elif data.endswith(b"\n"):
            data = data[:-1]
        headers = email.message_from_bytes(head)
        name = headers.get_param("name", header="content-disposition")
        if not name:
            continue
        fields[name] = (data, headers.get_filename())
    return fields


# ── Audio decoding ───────────────────────────────────────────────────────────


def _decode_raw_pcm(data: bytes):
    """16 kHz mono signed 16-bit little-endian PCM -> float32 in [-1, 1]."""
    import numpy as np

    n = len(data) // 2
    if n == 0:
        return np.zeros(0, dtype=np.float32)
    return np.frombuffer(data[: n * 2], dtype="<i2").astype(np.float32) / 32768.0


def decode_to_pcm(file_bytes: bytes, filename: str = ""):
    """Decode any audio PyAV/FFmpeg reads (or raw .pcm) to 16 kHz mono float32."""
    if not file_bytes:
        raise ValueError("empty audio file")
    if filename.lower().endswith(".pcm"):
        return _decode_raw_pcm(file_bytes)
    import av
    import numpy as np

    try:
        container = av.open(io.BytesIO(file_bytes))
    except Exception as e:
        raise ValueError(f"could not open audio: {e}") from e
    chunks = []
    try:
        resampler = av.AudioResampler(format="flt", layout="mono", rate=SAMPLE_RATE)
        for frame in container.decode(audio=0):
            for out in resampler.resample(frame):
                chunks.append(out.to_ndarray().reshape(-1))
        for out in resampler.resample(None):
            chunks.append(out.to_ndarray().reshape(-1))
    except Exception as e:
        raise ValueError(f"could not decode audio: {e}") from e
    finally:
        container.close()
    if not chunks:
        return np.zeros(0, dtype=np.float32)
    return np.concatenate(chunks).astype(np.float32, copy=False)


# ── Model download / loading (ctypes) ────────────────────────────────────────


def _find_library() -> str:
    env = os.environ.get("TINYASR_LIB")
    here = os.path.dirname(os.path.abspath(__file__))
    candidates = [env] if env else []
    candidates += [
        "/usr/local/lib/libtinyasr.so",
        "/app/libtinyasr.so",
        os.path.join(here, "libtinyasr.so"),
        os.path.join(here, "libtinyasr.dylib"),
    ]
    for path in candidates:
        if path and os.path.exists(path):
            return path
    raise RuntimeError("libtinyasr.so not found (set TINYASR_LIB)")


class Native:
    """ctypes bindings for the tinyasr + tinylid C API (signatures from include/*.h)."""

    def __init__(self, path: str | None = None):
        lib = ctypes.CDLL(path or _find_library())
        self._cdll = lib
        f32p = ctypes.POINTER(ctypes.c_float)
        lib.tinyasr_version.restype = ctypes.c_uint32
        lib.tinyasr_load_file.restype = ctypes.c_void_p
        lib.tinyasr_load_file.argtypes = [ctypes.c_char_p, ctypes.c_char_p, ctypes.c_char_p, ctypes.c_size_t]
        lib.tinyasr_free.argtypes = [ctypes.c_void_p]
        lib.tinyasr_set_threads.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        lib.tinyasr_lang_count.restype = ctypes.c_uint32
        lib.tinyasr_lang_count.argtypes = [ctypes.c_void_p]
        lib.tinyasr_lang.restype = ctypes.c_char_p
        lib.tinyasr_lang.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        lib.tinyasr_file_new.restype = ctypes.c_void_p
        lib.tinyasr_file_new.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_uint32, ctypes.c_char_p, ctypes.c_size_t]
        lib.tinyasr_file_push.argtypes = [ctypes.c_void_p, f32p, ctypes.c_size_t]
        lib.tinyasr_file_finish.argtypes = [ctypes.c_void_p]
        lib.tinyasr_file_next.restype = ctypes.c_char_p
        lib.tinyasr_file_next.argtypes = [ctypes.c_void_p]
        lib.tinyasr_file_free.argtypes = [ctypes.c_void_p]
        lib.tinylid_load.restype = ctypes.c_void_p
        lib.tinylid_load.argtypes = [ctypes.c_char_p, ctypes.c_size_t]
        lib.tinylid_free.argtypes = [ctypes.c_void_p]
        lib.tinylid_num_languages.restype = ctypes.c_uint32
        lib.tinylid_num_languages.argtypes = [ctypes.c_void_p]
        lib.tinylid_language.restype = ctypes.c_char_p
        lib.tinylid_language.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        lib.tinylid_set_vad.restype = ctypes.c_int32
        lib.tinylid_set_vad.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_size_t]
        lib.tinylid_set_threads.argtypes = [ctypes.c_void_p, ctypes.c_uint32]
        lib.tinylid_detect.restype = ctypes.c_int32
        lib.tinylid_detect.argtypes = [ctypes.c_void_p, f32p, ctypes.c_size_t, ctypes.c_char_p, ctypes.c_char_p, ctypes.c_size_t, f32p]

    def __getattr__(self, name):
        return getattr(self._cdll, name)


def _download(urls, dest_path: str) -> None:
    last = None
    for url in urls:
        try:
            with urllib.request.urlopen(url, timeout=180) as r, open(dest_path, "wb") as f:
                shutil.copyfileobj(r, f, 1 << 20)
            if os.path.getsize(dest_path) > 0:
                return
            last = RuntimeError(f"empty response from {url}")
        except Exception as e:  # try the mirror
            last = e
    raise RuntimeError(f"download failed for {dest_path}: {last}")


def ensure_model_file(gz_name: str, out_name: str, models_dir: str = MODELS_DIR) -> str:
    """Download and gunzip a model file into models_dir unless it is already there."""
    out = os.path.join(models_dir, out_name)
    if os.path.exists(out) and os.path.getsize(out) > 0:
        return out
    os.makedirs(models_dir, exist_ok=True)
    gz_tmp = out + ".gz.tmp"
    tmp = out + ".tmp"
    try:
        _download([f"{MODEL_BASE_URL}/{gz_name}", f"{FALLBACK_BASE_URL}/{gz_name}"], gz_tmp)
        # Reading to EOF verifies the gzip CRC, so a truncated download never becomes a model.
        with gzip.open(gz_tmp, "rb") as src, open(tmp, "wb") as dst:
            shutil.copyfileobj(src, dst, 1 << 20)
        if os.path.getsize(tmp) == 0:
            raise RuntimeError(f"empty file after gunzip: {gz_name}")
        os.replace(tmp, out)
    finally:
        for p in (gz_tmp, tmp):
            try:
                os.remove(p)
            except OSError:
                pass
    return out


class Pack:
    __slots__ = ("name", "model", "codes", "in_use", "last_used")

    def __init__(self, name: str, model: int, codes: list[str]):
        self.name = name
        self.model = model
        self.codes = codes
        self.in_use = 0
        self.last_used = time.monotonic()


class ModelStore:
    def __init__(self):
        self.lib = Native()
        self.lock = threading.Lock()
        self.packs: dict[str, Pack] = {}
        self.vad_path = ""
        self.lid = None
        self.candidates = ",".join(SUPPORTED_LANGS).encode()

    def start(self):
        lid_path = ensure_model_file("tinylid.bin.gz", "tinylid.bin")
        self.vad_path = ensure_model_file("silero_vad.onnx.gz", "silero_vad.onnx")
        with open(lid_path, "rb") as f:
            lid_bytes = f.read()
        with open(self.vad_path, "rb") as f:
            vad_bytes = f.read()
        lid = self.lib.tinylid_load(lid_bytes, len(lid_bytes))
        if not lid:
            raise RuntimeError("tinylid_load failed")
        if self.lib.tinylid_set_vad(lid, vad_bytes, len(vad_bytes)) != 0:
            raise RuntimeError("tinylid_set_vad failed")
        self.lib.tinylid_set_threads(lid, THREADS)
        self.lid = lid
        with self.lock:
            for item in (x.strip() for x in PRELOAD.split(",")):
                if not item:
                    continue
                if item in PACK_LANGUAGES:
                    self._ensure_pack(item)
                else:
                    lang = base_lang(item)
                    self._ensure_pack(choose_pack(lang, set(self.packs), self._on_disk()))
        print(f"tinyasr ready: loaded packs {sorted(self.packs)}", flush=True)

    def _on_disk(self) -> set[str]:
        out = set()
        for name in PACK_LANGUAGES:
            p = os.path.join(MODELS_DIR, f"{name}.tzf")
            if os.path.exists(p) and os.path.getsize(p) > 0:
                out.add(name)
        return out

    def _ensure_pack(self, name: str) -> Pack:
        """Load (and download if needed) a pack. Caller holds self.lock."""
        pack = self.packs.get(name)
        if pack is not None:
            pack.last_used = time.monotonic()
            return pack
        # Evict least-recently-used idle packs to bound RAM; packs in use are never freed.
        while len(self.packs) >= MAX_LOADED_PACKS:
            idle = [p for p in self.packs.values() if p.in_use == 0]
            if not idle:
                break
            victim = min(idle, key=lambda p: p.last_used)
            self.lib.tinyasr_free(victim.model)
            del self.packs[victim.name]
        tzf = ensure_model_file(f"{name}.tzf.gz", f"{name}.tzf")
        err = ctypes.create_string_buffer(512)
        model = self.lib.tinyasr_load_file(tzf.encode(), self.vad_path.encode(), err, len(err))
        if not model:
            raise RuntimeError(f"tinyasr_load_file({name}) failed: {err.value.decode()}")
        self.lib.tinyasr_set_threads(model, THREADS)
        n = self.lib.tinyasr_lang_count(model)
        codes = [self.lib.tinyasr_lang(model, i).decode() for i in range(n)]
        pack = Pack(name, model, codes)
        self.packs[name] = pack
        return pack

    def acquire(self, lang: str):
        """Return (pack, language_code) with pack pinned in memory; caller must release()."""
        with self.lock:
            name = choose_pack(lang, set(self.packs), self._on_disk())
            pack = self._ensure_pack(name)
            code = resolve_code(pack.codes, lang)
            pack.in_use += 1
            pack.last_used = time.monotonic()
            return pack, code

    def release(self, pack: Pack):
        with self.lock:
            pack.in_use -= 1

    def detect(self, pcm, fallback: str) -> tuple[str, float]:
        import numpy as np

        arr = np.ascontiguousarray(pcm, dtype=np.float32)
        if arr.size == 0:
            return fallback, 0.0
        out = ctypes.create_string_buffer(32)
        prob = ctypes.c_float(0.0)
        r = self.lib.tinylid_detect(
            self.lid,
            arr.ctypes.data_as(ctypes.POINTER(ctypes.c_float)),
            arr.size,
            self.candidates,
            out,
            len(out),
            ctypes.byref(prob),
        )
        if r != 1:
            return fallback, 0.0
        detected = out.value.decode().strip().lower() or None
        # Speech length is approximated with the audio length; VAD strips pauses inside tinylid.
        return choose_language(detected, float(prob.value), arr.size / SAMPLE_RATE, fallback), float(prob.value)


STORE: ModelStore | None = None


def _drain(lib, f) -> list:
    pieces = []
    while True:
        s = lib.tinyasr_file_next(f)
        if not s:
            break
        pieces.append(json.loads(s.decode()))
    return pieces


def transcribe_pcm(store: ModelStore, pcm, language: str | None = None) -> dict:
    import numpy as np

    arr = np.ascontiguousarray(pcm, dtype=np.float32)
    default = default_language()
    lang = normalize_language(language)
    if lang not in SUPPORTED_LANGS:
        lang, prob = store.detect(arr, default)
        print(f"detected language {lang} (p={prob:.2f}, {arr.size / SAMPLE_RATE:.2f}s)", flush=True)
    pack, code = store.acquire(lang)
    try:
        lib = store.lib
        err = ctypes.create_string_buffer(512)
        f = lib.tinyasr_file_new(pack.model, code.encode(), 0, err, len(err))
        if not f:
            raise RuntimeError(f"tinyasr_file_new({code}) failed: {err.value.decode()}")
        pieces = []
        try:
            for i in range(0, arr.size, CHUNK_SAMPLES):
                chunk = arr[i : i + CHUNK_SAMPLES]
                lib.tinyasr_file_push(
                    f, chunk.ctypes.data_as(ctypes.POINTER(ctypes.c_float)), chunk.size
                )
                pieces.extend(_drain(lib, f))
            lib.tinyasr_file_finish(f)
            pieces.extend(_drain(lib, f))
        finally:
            lib.tinyasr_file_free(f)
    finally:
        store.release(pack)
    return transcript_response(pieces, lang, arr.size / SAMPLE_RATE)


# ── HTTP server ──────────────────────────────────────────────────────────────


class Handler(BaseHTTPRequestHandler):
    server_version = "tinyasr"
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

    def _json(self, status: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _error(self, status: int, message: str):
        self._json(
            status,
            {"error": {"message": message, "type": "invalid_request_error" if status < 500 else "server_error"}},
        )

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/health":
            self._json(200, {"status": "ok"})
        elif path == "/v1/models":
            self._json(200, {"object": "list", "data": [{"id": "tinyasr", "object": "model", "owned_by": "local"}]})
        else:
            self._error(404, "not found")

    def do_POST(self):
        path = urlparse(self.path).path
        if path != "/v1/audio/transcriptions":
            return self._error(404, "not found")
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.close_connection = True
            return self._error(400, "invalid Content-Length")
        if length > MAX_UPLOAD_BYTES:
            self.close_connection = True
            return self._error(413, "audio file too large (max 25 MB)")
        body = self.rfile.read(length) if length > 0 else b""
        try:
            fields = parse_multipart(self.headers.get("Content-Type", ""), body)
        except ValueError as e:
            return self._error(400, str(e))
        file_field = fields.get("file")
        if not file_field or not file_field[0]:
            return self._error(400, "missing multipart field 'file'")
        data, filename = file_field
        language = fields.get("language", (b"", None))[0].decode("utf-8", "replace")
        try:
            pcm = decode_to_pcm(data, filename or "")
        except Exception as e:
            return self._error(400, f"audio decode failed: {e}")
        try:
            result = transcribe_pcm(STORE, pcm, language)
        except Exception as e:
            sys.stderr.write(f"transcription failed: {e}\n")
            return self._error(500, f"transcription failed: {e}")
        self._json(200, result)


def main():
    global STORE
    STORE = ModelStore()
    STORE.start()
    host = os.environ.get("TINYASR_HOST", "0.0.0.0")
    port = int(os.environ.get("TINYASR_PORT", "8000"))
    httpd = ThreadingHTTPServer((host, port), Handler)
    httpd.daemon_threads = True
    print(f"tinyasr server listening on {host}:{port}", flush=True)
    httpd.serve_forever()


if __name__ == "__main__":
    main()
