#!/bin/bash
# Install only on explicit request. No package manager, login item or global hotkey.
set -euo pipefail
umask 077
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
if [[ $(uname -s) != Darwin || $(uname -m) != arm64 ]]; then
  echo 'Local Voice requires native arm64 macOS.' >&2
  exit 1
fi
version=0.1.1
asset=local-voice-aarch64-apple-darwin
release="https://github.com/chasingrainbows/claude-local-voice/releases/download/v$version"
base="$HOME/Library/Application Support/claude-local-voice"
model=ggml-large-v3-turbo.bin
model_sha=1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69
mkdir -p "$base"
tmp=$(mktemp -d "$base/.setup.XXXXXXXX")
trap 'rm -f "$tmp/checksum" "$tmp/helper" "$tmp/model"; rmdir "$tmp"' EXIT
fetch() { curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --connect-timeout 15 --retry 2 -o "$2" "$1"; }
check() { [[ $(shasum -a 256 "$1" | cut -d ' ' -f1) == "$2" ]]; }
case "${1:-}" in
  --local)
    [[ $# == 2 && -x "$2" ]] || { echo 'Pass a built helper after --local.' >&2; exit 1; }
    cp "$2" "$tmp/helper" ;;
  '')
    fetch "$release/$asset.sha256" "$tmp/checksum"
    expected=$(awk 'NR==1 {print $1}' "$tmp/checksum")
    [[ $expected =~ ^[0-9a-f]{64}$ ]] || { echo 'Malformed release checksum.' >&2; exit 1; }
    fetch "$release/$asset" "$tmp/helper"
    check "$tmp/helper" "$expected" || { echo 'Helper checksum failed.' >&2; exit 1; } ;;
  *) echo 'Unknown setup option.' >&2; exit 1 ;;
esac
codesign --verify --strict "$tmp/helper"
if [[ ! -f "$base/$model" ]] || ! check "$base/$model" "$model_sha"; then
  fetch "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/$model" "$tmp/model"
  check "$tmp/model" "$model_sha" || { echo 'Model checksum failed.' >&2; exit 1; }
  mv -f "$tmp/model" "$base/$model"
fi
chmod 700 "$tmp/helper"
mv -f "$tmp/helper" "$base/local-voice-$version"
echo 'Local Voice is ready. Run /local-voice on in a terminal session.'
