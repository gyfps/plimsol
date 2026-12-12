#!/bin/sh
# Commits the agent's state and pushes it, retrying over concurrent pushes.
[ -d data ] || exit 0
git config user.name plimsol-agent
git config user.email plimsol-agent@users.noreply.github.com
git add data
git diff --cached --quiet && exit 0
git commit -qm "agent $(date -u +%FT%H:%MZ)"
for i in 1 2 3 4; do git pull -q --rebase -X ours origin main && git push -q && exit 0; sleep 4; done
exit 1
