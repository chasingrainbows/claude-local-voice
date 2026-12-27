#!/bin/sh
set -eu
base="$HOME/Library/Application Support/claude-local-voice"
helper="$base/local-voice-0.1.1"
model="$base/ggml-large-v3-turbo.bin"
if [ ! -x "$helper" ] || [ ! -f "$model" ]; then
  printf '%s\n' '{"type":"error","text":"Run /local-voice setup first."}'
  exit 1
fi
exec "$helper" "$model" "$@"
