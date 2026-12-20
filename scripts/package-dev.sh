#!/bin/bash
# Build only from committed plugin files. Does not install, reload or contact a host.
set -euo pipefail
export TZ=UTC
umask 077
cd "$(dirname "$0")/.."
files=(client shared server assets index.client.tsx index.server.ts package.json package-lock.json
       paseo-plugin.json tsconfig.json LICENSE 'OVERVIEW*.md')
baseline=2bf0ba4a31e29f2e6ed163685e5c6a3e3c4a4daf
revision=$(git rev-parse --verify "${1:-$(git log -1 --format=%H -- "${files[@]}")}^{commit}")
git merge-base --is-ancestor "$baseline" "$revision"
git diff --exit-code "$revision" -- "${files[@]}"
git diff --check "$baseline" "$revision" -- "${files[@]}"
name="sidebar-plus-dev-multihost-${revision:0:7}"
out="$PWD/dist/${revision:0:7}"
tmp=$(mktemp -d /tmp/sidebar-plus-package.XXXXXXXX)
trap 'rm -rf -- "$tmp"' EXIT
mkdir "$tmp/base" "$tmp/expected" "$tmp/unpacked"

git archive --format=zip --prefix=sidebar-plus-dev/ --output="$tmp/$name.zip" "$revision" -- "${files[@]}"
git diff --binary --no-ext-diff --no-textconv "$baseline" "$revision" -- "${files[@]}" > "$tmp/$name.patch"
test -s "$tmp/$name.patch"

# Verify the archive separately and apply the delta only to a disposable extraction.
git archive "$revision" -- "${files[@]}" | tar xf - -C "$tmp/expected"
git archive "$baseline" -- "${files[@]}" | tar xf - -C "$tmp/base"
unzip -q "$tmp/$name.zip" -d "$tmp/unpacked"
diff -qr "$tmp/expected" "$tmp/unpacked/sidebar-plus-dev"
git -C "$tmp/base" apply --check "$tmp/$name.patch"
git -C "$tmp/base" apply "$tmp/$name.patch"
diff -qr "$tmp/expected" "$tmp/base"
(
  cd "$tmp"
  sha256sum "$name.zip" "$name.patch" > SHA256SUMS
)
mkdir -p "$out"
for file in "$name.zip" "$name.patch" SHA256SUMS; do
  if [[ -e "$out/$file" ]]; then
    cmp "$out/$file" "$tmp/$file"
  else
    cp "$tmp/$file" "$out/$file"
  fi
done
echo "Verified plugin archive and Dev-only patch for $revision in $out"
(cd "$out" && sha256sum --check SHA256SUMS)
