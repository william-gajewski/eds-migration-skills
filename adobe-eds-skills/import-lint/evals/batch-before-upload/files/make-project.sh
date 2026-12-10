#!/usr/bin/env bash
# Builds the fictional project: acme-site/, a git repository whose origin/main has the hero and
# cards blocks, with legacy-redirects' config and a local folder of import HTML (import-work/) that
# holds a products batch next to the pages imported before it. Nothing here needs the network.
set -eu
root=${1:?workspace root required}
src="$(dirname "$0")/project"
mkdir -p "$root/acme-site"
cp -R "$src/." "$root/acme-site/"
cd "$root/acme-site"
git init -q
git -c user.name=Fixture -c user.email=fixture@acme.example -c commit.gpgsign=false add blocks .migration
git -c user.name=Fixture -c user.email=fixture@acme.example -c commit.gpgsign=false commit -q -m "blocks"
git update-ref refs/remotes/origin/main HEAD
