#!/usr/bin/env bash
# Builds the fictional project: acme-site/, a git repository whose origin/main has the hero and
# cards blocks, head.html and 404.html, with legacy-redirects' config and page-import's output as it
# leaves it: each page as <path>.plain.html (a products batch next to the pages imported before
# it), and the last scrape in import-work/. Nothing here needs the network.
set -eu
root=${1:?workspace root required}
src="$(dirname "$0")/project"
mkdir -p "$root/acme-site"
cp -R "$src/." "$root/acme-site/"
cd "$root/acme-site"
git init -q
git -c user.name=Fixture -c user.email=fixture@acme.example -c commit.gpgsign=false add blocks .migration head.html 404.html
git -c user.name=Fixture -c user.email=fixture@acme.example -c commit.gpgsign=false commit -q -m "blocks"
git update-ref refs/remotes/origin/main HEAD
