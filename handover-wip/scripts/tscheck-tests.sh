#!/bin/bash
# tests/*.ts and lib tests importing something that no longer exists (tsc leaves tests out)
cd "$1"; cat > /home/user/handover-wip/scripts/tsc-tests-$$.json <<J
{"extends":"$1/tsconfig.json","compilerOptions":{"noEmit":true,"incremental":false,"allowImportingTsExtensions":true},"include":["$1/tests/**/*.ts","$1/*.d.ts"],"exclude":["$1/node_modules"]}
J
npx tsc -p /home/user/handover-wip/scripts/tsc-tests-$$.json 2>&1 | grep -E 'TS(2305|2307|2614|2724|2459|2551|2694)' | grep -v "'xlsx'"
rm -f /home/user/handover-wip/scripts/tsc-tests-$$.json
