#!/bin/bash
# merge.sh <pr> <sha> <title>
set -eo pipefail; cd /tmp; R=repos/farnienel1/project-planner-web
c=$(gh api "$R/commits/$2/check-runs?per_page=100" --jq '.check_runs[]|[.name,.status,.conclusion]|@tsv')
bad=$(echo "$c"|awk -F'\t' '$2!="completed"||($3!="success"&&$3!="skipped"&&$3!="neutral")'); [ -z "$bad" ] || { echo "NOT GREEN"; echo "$bad"; exit 1; }
echo "$c"|wc -l
gh api $R/pulls/$1 --jq '[.head.sha,.mergeable_state]|@tsv'
gh api -X POST $R/pulls/$1/ccr/ready_for_review >/dev/null; sleep 4
gh api -X PUT $R/pulls/$1/merge -f merge_method=squash -f sha=$2 -f commit_title="$3 (#$1)" -f commit_message="Co-Authored-By: Claude <noreply@anthropic.com>
Claude-Session: REPLACE_WITH_THIS_CHATS_SESSION_URL"
