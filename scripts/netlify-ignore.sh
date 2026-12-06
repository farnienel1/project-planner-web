#!/bin/sh
# Netlify "ignore" command (netlify.toml [build] ignore): exit 0 skips the build, exit 1 builds.
# Owner decision 6 Dec: save build credits. Production (main) always builds. Deploy Previews are skipped
# for Dependabot pull requests and for pull requests that change only docs/, .github/ or *.md files
# (docs/RULEBOOK.md excepted: the build reads it).
# Anything unexpected (no git history, unknown context) builds, so a real change is never skipped.

if [ "$CONTEXT" = "production" ]; then exit 1; fi

case "$HEAD" in
  dependabot/*) echo "netlify-ignore: skipped (Dependabot pull request)"; exit 0 ;;
esac

if [ "$CONTEXT" != "deploy-preview" ]; then exit 1; fi

git fetch --quiet origin main 2>/dev/null || exit 1
base=$(git merge-base FETCH_HEAD HEAD 2>/dev/null) || exit 1
# --no-renames: a file moved into docs/ also lists the path it left, so the move builds (review of #497).
changed=$(git diff --no-renames --name-only "$base" HEAD 2>/dev/null) || exit 1
if [ -z "$changed" ]; then exit 1; fi

# docs/RULEBOOK.md is read by the build (next.config.js: NEXT_PUBLIC_RULEBOOK_VERSION), so a change to it builds.
if printf '%s\n' "$changed" | grep -qx 'docs/RULEBOOK.md'; then exit 1; fi

if printf '%s\n' "$changed" | grep -v -E '^(docs/|\.github/)|\.md$' | grep -q .; then exit 1; fi

echo "netlify-ignore: skipped (only docs/, .github/ or .md files changed)"
exit 0
