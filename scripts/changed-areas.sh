#!/usr/bin/env bash
# Tells a pull request which checks its files need. HEAD must be the pull request merge commit.
set -euo pipefail

native=false
browser=false
bundle=false
# Assign first: a failed diff must fail this job, which makes every check run. --no-renames lists both paths of a move.
files=$(git diff --name-only --no-renames HEAD^1 HEAD)
while IFS= read -r file; do
  case "$file" in
    # Crate READMEs are part of the published package, so they are not just documentation.
    src-tauri/*|packages/*) native=true; browser=true ;;
    docs/*|*.md|mkdocs.yml|requirements-docs.txt) ;;
    src/*|tests/*|public/*|index.html) browser=true ;;
    # Anything not known to be safe runs every check.
    *) native=true; browser=true ;;
  esac
  case "$file" in
    # What decides whether the macOS app can be packaged. Every release changes the version files.
    src-tauri/Cargo.*|src-tauri/tauri*.json|src-tauri/build.rs|src-tauri/icons/*|packages/rust/Cargo.*) bundle=true ;;
    package.json|bun.lock|.bun-version|rust-toolchain.toml|scripts/prepare-macos-universal-cli.ts|scripts/rust-cache.mjs) bundle=true ;;
    .github/workflows/macos.yml|.github/workflows/release.yml|.github/actions/*) bundle=true ;;
  esac
done <<< "$files"
{
  echo "native=$native"
  echo "browser=$browser"
  echo "bundle=$bundle"
} | tee -a "$GITHUB_OUTPUT"
