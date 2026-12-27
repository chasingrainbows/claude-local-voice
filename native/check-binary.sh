#!/bin/bash
set -euo pipefail
bin=${1:?Pass the path to the release binary}
[[ $(lipo -archs "$bin") == arm64 ]]
codesign --verify --strict "$bin"
# The release should work without Rust, Homebrew, or a separate Metal shader file.
otool -L "$bin" | awk 'NR > 1 && $1 !~ /^\/(System\/Library|usr\/lib)\// {print "Non-system dependency:", $1; bad=1} END {exit bad}'
