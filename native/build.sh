#!/bin/sh
# Codex (OpenAI). Reproduce the checked-in renderer with stable Rust 1.90.0
# and rustup target add wasm32-unknown-unknown. No crates or build service.
set -eu
cd "$(dirname "$0")/.."
for component in arena players; do
  rustc --edition=2021 --target=wasm32-unknown-unknown --crate-type=cdylib \
  -C target-feature=+nontrapping-fptoint,+bulk-memory -C opt-level=3 -C panic=abort -C strip=symbols -C lto=fat -C codegen-units=1 \
    "native/$component.rs" -o "src/assets/astra/$component.wasm"
  chmod 644 "src/assets/astra/$component.wasm"
done
