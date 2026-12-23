#!/bin/bash
# openpr.sh <worktree> <branch> <title> <bodyfile>
set -eo pipefail; cd /tmp; W=$1; B=$2; R=repos/farnienel1/project-planner-web; S=/home/user/handover-wip/scripts
[ -z "$(git -C $W status --porcelain --untracked-files=no)" ] || { echo DIRTY; exit 1; }
git -C $W fetch -q origin main; git -C $W merge-base --is-ancestor origin/main HEAD || { echo "NOT ON MAIN"; exit 1; }
git -C $W push -u origin HEAD:refs/heads/$B 2>&1 | tail -2
python3 - "$3" "$4" $B > $S/pr.json <<'P'
import json,sys
print(json.dumps(dict(title=sys.argv[1],body=open(sys.argv[2]).read(),head=sys.argv[3],base='main',draft=True)))
P
gh api -X POST $R/pulls --input $S/pr.json --jq '[.number,.html_url,.head.sha]|@tsv'
