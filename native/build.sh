#!/bin/sh
# Codex (OpenAI). Reproduce the checked-in renderer with stable Rust 1.90.0
# and rustup target add wasm32-unknown-unknown. No crates or build service.
set -eu
cd "$(dirname "$0")/.."
rustc --edition=2021 --target=wasm32-unknown-unknown --crate-type=cdylib \
  -C target-feature=+nontrapping-fptoint,+bulk-memory -C opt-level=3 -C panic=abort -C strip=symbols -C lto=fat -C codegen-units=1 \
  native/arena.rs -o src/assets/astra/arena.wasm
chmod 644 src/assets/astra/arena.wasm
