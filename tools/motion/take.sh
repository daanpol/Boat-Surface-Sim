#!/bin/bash
# bash take.sh <name>: newest javascript_tool result of this session becomes tracks/<name>.json
R="${KEEL_CLIPS:?folder with the downloaded clips}"
f=$(ls -t "$R" | grep javascript_tool | head -1)
cd "$(dirname "$0")" && python unpack.py "$(cygpath -w "$R/$f")" "$1"
