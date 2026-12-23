#!/bin/bash
# onto.sh <worktree> <newbranch> : move uncommitted work onto origin/main (generated files left to be rebuilt)
set -eo pipefail; W=$1; B=$2; P=/home/user/handover-wip/scripts/$(basename $W).patch
cd $W; git fetch -q origin main; T=${3:-origin/main}; git add -A
G=":(exclude)lib/canonical/cross-platform-contract.json :(exclude)lib/canonical/dist :(exclude)functions/canonical-business.js :(exclude)docs/ios-handoff/LATEST.md"
git diff --cached --binary HEAD -- . $G > $P; git diff --cached --binary HEAD > $P.full; wc -l $P
git tag -f backup/$(basename $W) >/dev/null
git reset -q --hard $T; git checkout -q -B $B; git apply --3way --index $P > $P.log 2>&1 || true; grep -v cleanly $P.log || true
grep -q '^error:' $P.log && { echo "STOP: nothing was applied (see the error above: main moved or deleted a file this batch edits). The work is safe in $P.full; port that file by hand, drop it from $P and apply again."; exit 1; }
git status --short | grep '^\(UU\|AA\|U\|.U\)' || echo no-conflicts
