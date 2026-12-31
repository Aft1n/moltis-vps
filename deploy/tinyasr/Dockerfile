# syntax=docker/dockerfile:1

# Stage 1: build tinyasr's C API as a shared library.
# Upstream is Rust edition 2024 (no rust-version key; 1.97 is the toolchain the deploy targets),
# so pin rust:1.97-bookworm. Bookworm keeps the builder glibc (2.36) identical to the
# python:3.12-slim-bookworm runtime, so libtinyasr.so links cleanly.
FROM rust:1.97-bookworm AS builder
ARG TINYASR_COMMIT=c2e03f26442ab2e4b9e14c3919a85eede2f86d84
WORKDIR /src
RUN curl -fsSL "https://codeload.github.com/dkaraush/tinyasr/tar.gz/${TINYASR_COMMIT}" \
      | tar -xz --strip-components=1
RUN cargo rustc --release --features c-api --lib --crate-type cdylib \
 && test -s target/release/libtinyasr.so

# Stage 2: runtime. av==19.0.2 ships manylinux_2_28 wheels bundling FFmpeg (x86_64 + aarch64).
FROM python:3.12-slim-bookworm
ENV PYTHONUNBUFFERED=1 \
    TINYASR_MODELS_DIR=/models \
    TINYASR_PRELOAD=en-ru-uk \
    TINYASR_MODEL_BASE_URL=https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models \
    TINYASR_MODEL_FALLBACK_URL=https://raw.githubusercontent.com/dkaraush/tinyasr/c2e03f26442ab2e4b9e14c3919a85eede2f86d84/models \
    TINYASR_MAX_LOADED_PACKS=4 \
    TINYASR_THREADS=2
RUN pip install --no-cache-dir av==19.0.2 numpy==2.6.0
WORKDIR /app
COPY --from=builder /src/target/release/libtinyasr.so /usr/local/lib/libtinyasr.so
RUN ldconfig
COPY server.py /app/server.py
RUN mkdir -p /models
EXPOSE 8000
CMD ["python3", "/app/server.py"]
