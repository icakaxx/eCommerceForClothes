#!/usr/bin/env bash
# Keep only the 3 newest recorded LIVE broadcasts (.mp4); delete the oldest when a 4th is saved.
set -euo pipefail

RECORDINGS_DIR="${1:-/opt/modabox-stream/recordings}"
KEEP_COUNT="${2:-3}"

if [ ! -d "$RECORDINGS_DIR" ]; then
  exit 0
fi

# Sort all recorded .mp4 files newest-first by mtime and delete everything after KEEP_COUNT
find "$RECORDINGS_DIR" -type f -name "*.mp4" -printf '%T@ %p\n' \
  | sort -rn \
  | tail -n +"$((KEEP_COUNT + 1))" \
  | cut -d' ' -f2- \
  | xargs -r rm -f
