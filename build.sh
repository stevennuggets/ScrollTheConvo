#!/usr/bin/env sh
# Builds dist/: the plugin and the native library it loads. Needs Rust and Node.js, on x86-64 Linux.
set -eu
cd "$(dirname "$0")"

cargo build --release --locked --manifest-path native/Cargo.toml
mkdir -p dist
cp native/target/release/libscrolltheconvo.so dist/libscrolltheconvo-linux-x86_64.so
sha256=$(sha256sum dist/libscrolltheconvo-linux-x86_64.so | cut -d' ' -f1)

npx -y esbuild@0.28.2 src/index.ts --bundle --format=iife --target=es2023 --charset=utf8 \
    --define:LIBRARY_URL='"https://raw.githubusercontent.com/stevennuggets/ScrollTheConvo/sunbird/dist/libscrolltheconvo-linux-x86_64.so"' \
    --define:LIBRARY_SHA256="\"$sha256\"" \
    --banner:js="// @description Saves a range of messages as a PNG, JPG or HTML file
// @version 0.1.3
// @author steven
// @platform linux-x86_64
// @permissions discord-read gateway native" \
    --outfile=dist/scroll-the-convo.js
