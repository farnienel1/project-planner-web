#!/bin/bash
# waitci.sh <sha>: exit when all checks done
cd /tmp; R=repos/farnienel1/project-planner-web
for i in $(seq 1 100); do sleep 30
o=$(gh api "$R/commits/$1/check-runs?per_page=100" --jq '.check_runs[]|[.name,.status,.conclusion]|@tsv' 2>/dev/null)
n=$(echo "$o"|grep -c .); p=$(echo "$o"|grep -cv completed)
[ $n -ge 11 ] && [ $p -eq 0 ] && break; echo "$o"|grep -q failure && break; done
echo "$o"
