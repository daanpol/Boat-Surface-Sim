#!/bin/bash
# run.sh <script.py> [args]: a script in the warpath worktree, low priority
cd "/c/Claude Scratch/BoatSim/wt/boat-warpath"; export HZ_TMP="C:/Claude Scratch/BoatSim/hz/tmp" OPENBLAS_NUM_THREADS=1
s="$1"; shift
nice -n $((10-$(nice))) node tools/blender/run.mjs "$s" -- "$@" 2>&1 | grep -v '^Blender\|^\[run'
