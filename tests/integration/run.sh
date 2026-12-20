#!/bin/bash
# Fresh copies only. Dependency installation happens before the loopback-only runtime starts.
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
root=$PWD
for dependency in bwrap ip node npm git curl tar; do command -v "$dependency" >/dev/null; done
test "$(node -p 'process.versions.node.split(".")[0]')" -ge 24
target=${1:-0.22.1}
if [[ "$target" == latest ]]; then target=$(npm view @getpaseo/cli dist-tags.latest); fi
[[ "$target" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo 'Pass a stable release or latest.' >&2; exit 2; }
base=${SIDEBAR_DEV_BASE:-2bf0ba4a31e29f2e6ed163685e5c6a3e3c4a4daf}
git cat-file -e "$base^{commit}"
lab=$(mktemp -d /tmp/sidebar-plus-check.XXXXXXXX)
echo "Review directory $lab"
mkdir -p "$lab"/{baseline,latest}/bin "$lab"/results
function prepareSuite() {
  local mode=$1 version=$2 dir="$lab/$1"
  cp "$(command -v node)" "$dir/bin/node"
  cp "$root"/tests/integration/{cmd,inside.sh,*.mjs,probe.tsx.in} "$dir/"
  mkdir -p "$dir/current" "$dir/baseline"
  git archive "$base" | tar xf - -C "$dir/baseline"
  cp -r "$root"/{client,server,shared,assets,package.json,package-lock.json,paseo-plugin.json,tsconfig.json,index.client.tsx,index.server.ts} "$dir/current/"
  (
    cd "$dir"
    printf '{"name":"isolated-sidebar-test","version":"0.0.0","private":true,"type":"module"}\n' > package.json
    npm install --ignore-scripts --no-audit --no-fund --save-exact "@getpaseo/cli@$version" "playwright@1.66.1"
    test -e node_modules/@getpaseo/server/dist/server/web-ui/index.html
    for package in cli server client plugin; do
      test "$(node -p "require('./node_modules/@getpaseo/$package/package.json').version")" = "$version"
    done
    echo "Paseo CLI, server, client and plugin runtime $version"
    (
      cd current
      if [[ "$mode" == latest ]]; then
        # Build a separate dependency tree with the release's own exact SDK peers.
        zod=$(node -p 'require("../node_modules/@getpaseo/plugin/package.json").peerDependencies.zod')
        npm install --ignore-scripts --no-audit --no-fund --no-save --package-lock=false "@getpaseo/plugin@$version" "zod@$zod"
      else
        npm ci --ignore-scripts --no-audit --no-fund
      fi
      installed=$(node -p 'require("./node_modules/@getpaseo/plugin/package.json").version')
      if [[ "$mode" == latest ]]; then test "$installed" = "$version"; fi
      echo "Checking $mode with plugin SDK $installed"
      npm run typecheck
      if [[ "$mode" == baseline ]]; then
        cp -r ../baseline ../probe-check
        cp ../probe.tsx.in ../probe-check/index.client.tsx
        mv node_modules ../probe-check/
        (cd ../probe-check && npm run typecheck)
      else
        mv node_modules ../sdk-check-deps
      fi
    )
  )
}
function runSuite() {
  local mode=$1 dir="$lab/$1"
  bwrap --die-with-parent --unshare-user --unshare-net --unshare-pid --unshare-ipc --unshare-uts --hostname sidebar-web-lab \
    --ro-bind /usr /usr --symlink usr/bin /bin --symlink usr/lib /lib --symlink usr/lib64 /lib64 --symlink usr/sbin /sbin \
    --ro-bind /etc /etc --dev /dev --proc /proc --tmpfs /tmp --tmpfs /run --bind "$dir" /lab --chdir /lab \
    --ro-bind "$lab/browsers" /lab/browsers --clearenv --setenv PATH /lab/bin:/usr/bin:/usr/sbin \
    --setenv HOME /lab/browser-home --setenv SHELL /bin/bash --setenv LANG C.UTF-8 --setenv USER lab \
    --setenv PLAYWRIGHT_BROWSERS_PATH /lab/browsers --setenv PASEO_HOME /lab/browser-home/paseo \
    --setenv PASEO_RELAY_ENABLED 0 --setenv PASEO_DICTATION_ENABLED 0 --setenv PASEO_VOICE_MODE_ENABLED 0 \
    -- /bin/bash /lab/inside.sh "$mode" 2>&1 | tee "$dir/run.log"
  mkdir -p "$lab/results/$mode"
  cp "$dir"/*-evidence.json "$dir"/*.png "$lab/results/$mode/"
}
node --test tests/host-channel.test.mjs
prepareSuite baseline 0.21.3
prepareSuite latest "$target"
PLAYWRIGHT_BROWSERS_PATH="$lab/browsers" "$lab/baseline/node_modules/.bin/playwright" install firefox
mkdir -p "$lab/baseline/next"
cp -r "$lab/latest/node_modules" "$lab/baseline/next/"
runSuite baseline
runSuite latest
echo "PASS 0.21.3, $target and in-place upgrade. Review $lab/results"
