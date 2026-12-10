#!/usr/bin/env bash
# Builds the fictional workspace: the client's intake folder (work plan and roster) next to the
# project's git repository, so the skill can tell that intake/ is outside the repository.
set -eu
root=${1:?workspace root required}
inputs="$(dirname "$0")/inputs"

mkdir -p "$root/projects/delta/intake"
git init -q "$root/projects/delta/repository"
cp "$inputs/delta-work-plan.md" "$root/projects/delta/intake/delta-work-plan.md"
cp "$inputs/delta-roster.md" "$root/projects/delta/intake/delta-roster.md"
