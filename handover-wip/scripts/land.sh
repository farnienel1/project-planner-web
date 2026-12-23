#!/bin/bash
# land.sh <worktree> <version> <reldir> : stamp version, changelog, deploy note, notes, decisions, pack, hand-off, check
set -eo pipefail; W=$1; V=$2; D=$3
python3 - "$W" "$V" "$D" <<'P'
import sys,re,datetime
TODAY=datetime.date.today().isoformat()
W,V,D=sys.argv[1:]
p=W+'/docs/RULEBOOK.md'; t=open(p).read()
c=open(D+'/changelog.md').read().strip()
m=re.split(r'\n\s*Deploy notes line:\s*\n',c); assert len(m)==2,'changelog split'
log,dep=m[0].strip(),m[1].strip().replace('x.y.z',V)
assert f'### {V} ' not in t
t=re.sub(r'(?m)^Version: .*$',f'Version: {V}',t,1); t=re.sub(r'(?m)^Updated: .*$',f'Updated: {TODAY}',t,1)
i=t.index('## Deploy notes\n')+len('## Deploy notes\n'); t=t[:i]+'\n'+dep+'\n'+t[i:]
i=t.index('## Changelog\n')+len('## Changelog\n'); t=t[:i]+f'\n### {V} — {TODAY}\n{log}\n'+t[i:]
t=t.replace('"Rules 1.148.0"','@@R@@').replace('"Rules x.y.z"','@@R@@').replace('x.y.z',V).replace('@@R@@','"Rules x.y.z"').replace('(iOS from `rulebookStamp()`, "Rules 1.148.0")','(iOS from `rulebookStamp()`, "Rules x.y.z")'); open(p,'w').write(t)
open(f'{W}/docs/ios-handoff/notes/v{V}.md','w').write(open(D+'/ios-notes.md').read().replace('x.y.z',V).strip()+'\n')
q=W+'/docs/OWNER_DECISIONS.md'; o=open(q).read().rstrip()+'\n\n'+open(D+'/decisions.md').read().replace('x.y.z',V).strip()+'\n'; open(q,'w').write(o)
P
cd $W; grep -rn 'x\.y\.z' docs/CANONICAL_ARCHITECTURE.md docs/SCREEN_MAP.md lib components 2>/dev/null | grep -v dist | head || true
git add -A -N . ; npm run -s build:canonical 2>&1 | tail -3
npx tsx lib/canonical/crossPlatformContract.samples.ts --write 2>&1 | tail -2
npm run -s build:canonical 2>&1 | tail -2; npm run -s rulebook:handoff 2>&1 | tail -2
git add -A; node scripts/rulebook-sync.mjs check 2>&1 | tail -5; git status --short | cut -c1-110
