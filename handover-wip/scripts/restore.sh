#!/bin/bash
# restore.sh <letter> <repo checkout>: makes /home/user/wt/<letter> holding that batch's unfinished work, unstaged, on the base it was built on
set -eo pipefail; L=$1; R=$2; D=$(cd "$(dirname "$0")/.." && pwd); B=$(grep "^$L " "$D/bases.txt" | awk '{print $2}'); [ -n "$B" ]
W=/home/user/wt/$(echo $L | tr A-Z a-z); mkdir -p /home/user/wt; git -C "$R" fetch -q origin main; git -C "$R" cat-file -e $B^{commit} || git -C "$R" fetch -q --unshallow origin
git -C "$R" worktree add -q -B wip/$L "$W" $B; git -C "$W" apply --index --binary "$D/patches/$L.patch"; git -C "$W" reset -q; git -C "$W" add -A -N .
echo "$L restored in $W: $(git -C "$W" status --short | wc -l) files. Next: npx tsx lib/canonical/crossPlatformContract.samples.ts --write"
