#!/bin/sh
# Rebuilds src/audio/engine.wasm. Needed only if you change tapdrums.c; requires zig (or set CC to a clang with wasm-ld).
cd "$(dirname "$0")" || exit 1
${CC:-zig cc} --target=wasm32-freestanding -O3 -ffast-math -msimd128 -mbulk-memory -nostdlib \
  -Wall -Wextra -Wl,--no-entry -Wl,--strip-all -Wl,--initial-memory=33554432 -o ../src/audio/engine.wasm tapdrums.c
ls -l ../src/audio/engine.wasm
