#!/bin/bash

# Visual Regression Testing Helper
#
# Usage:
#   ./scripts/visual-test.sh local              # Local, host fonts (macOS shows false diffs; use docker)
#   ./scripts/visual-test.sh production         # Test production
#   ./scripts/visual-test.sh baseline           # Create/update baselines from local (refuses on a non-Linux host; see ALLOW_NATIVE_BASELINE)
#   ./scripts/visual-test.sh docker             # Test against a container matching CI's OS/fonts
#   ./scripts/visual-test.sh docker-baseline    # Create/update baselines from that container
#
# The script forwards any arguments after the mode to Playwright, so
# `./scripts/visual-test.sh docker --grep home` filters as it would directly.
#
# Why docker/docker-baseline: macOS rasterizes the site's web font differently from
# Linux, and a glyph the web font lacks falls back to whatever fonts the machine has.
# Baselines that a bare `npm run test:visual:baseline` writes on macOS will consistently
# fail CI's pixel comparison even with no real visual change. These modes run the same
# test through the official Playwright Docker image (its tag matches the installed
# @playwright/test version). pr-visual-check.yml runs its visual step through the docker
# mode too, so CI and the baselines in the repo render in the same image.

set -e

# Every path below anchors to the repository root rather than $PWD, so the
# script behaves the same whether you run it from the repo root or elsewhere.
REPO_ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
cd "$REPO_ROOT"

# The port this run's preview binds. tests/test-utils.ts defines it (and
# documents the repo's port allocation), and this line mirrors it because a shell
# script cannot import TypeScript. Keep the two in sync.
#
# Deliberately not "${PREVIEW_PORT:-4322}". The port Playwright actually binds
# comes from the TypeScript constant, which reads no environment variable, so an
# override that only this line honoured would guard one port while the run took another --
# and a guard that reports "clear" about the wrong port is worse than no guard.
# Making this configurable means wiring both files, not just this line.
PREVIEW_PORT=4322

# Astro detaches `astro preview` into a background process when it detects an
# agent session (am-i-vibing, which checks CLAUDECODE among other variables). A detached
# server outlives the run that started it, and every later run then dies on the
# lock that the next block describes. Only an *unset* variable enables that detection -- any
# value, 0 included, turns it off -- so exporting it here keeps previews in the
# foreground, where they die with the command that started them.
export ASTRO_PREVIEW_BACKGROUND=0

# Astro records a running preview server in .astro/preview.json and refuses to
# start a second one. Two things about that refusal drive the guard below:
#
#   1. It keys on the recorded PID, not the port. A preview on *any* port
#      stops this run from starting one on $PREVIEW_PORT.
#   2. It exits 0 without binding anything, printing only "Preview server
#      already running at ...". Playwright's webServer therefore sees a command
#      that succeeded, waits out its full 180s timeout on a port nobody is
#      serving, and reports that timeout instead of the real cause.
#
# So this script must report a live preview here, by port, with the reason --
# never pass it through silently. A probe of the recorded port decides staleness:
# if nothing answers, no server exists and the record is safe to remove
# whatever port it names, and removing it is what releases the PID lock.

# Is anything listening on $1? The port arrives through the environment, and the
# script never pastes it into the program text — it comes out of a file, and file
# contents must never reach node as source code.
#
# The probe tries both loopback families because this script can't know which
# one the server uses: playwright.config.ts starts `astro preview --host localhost`, and Node
# resolves localhost with verbatim DNS ordering, which on macOS can put ::1
# first. A v4-only probe would call a live v6 server dead, delete its record,
# and hand the run the EADDRINUSE failure this guard exists to prevent. Live on
# either address means something holds the port; only when every family refuses (or an
# unsupported family errors immediately) is the record stale.
preview_port_is_live() {
  PROBE_PORT="$1" node -e "
    const net = require('net');
    const hosts = ['127.0.0.1', '::1'];
    let pending = hosts.length;
    for (const host of hosts) {
      const sock = net.connect({ host, port: Number(process.env.PROBE_PORT) });
      let settled = false;
      const giveUp = () => {
        if (settled) return;
        settled = true;
        sock.destroy();
        if (--pending === 0) process.exit(1);
      };
      sock.on('connect', () => { sock.destroy(); process.exit(0); });
      sock.on('error', giveUp);
      sock.setTimeout(1000, giveUp);
    }
  " 2>/dev/null
}

# Preconditions for a mode that starts its own preview server on $PREVIEW_PORT.
prepare_host_preview_port() {
  local record=".astro/preview.json"

  # Contention first: something already serving this port fails the run no
  # matter what any record says, and no record may exist for it at all.
  if preview_port_is_live "$PREVIEW_PORT"; then
    echo "Port $PREVIEW_PORT is already in use, and this run needs it." >&2
    echo "" >&2
    echo "See what holds it:" >&2
    echo "  lsof -nP -iTCP:$PREVIEW_PORT -sTCP:LISTEN" >&2
    echo "If it is an Astro preview, stop it with 'npx astro preview stop'." >&2
    exit 1
  fi

  [ -f "$record" ] || return 0

  local port
  port=$(PREVIEW_RECORD="$record" node -p "try{require(require('path').resolve(process.env.PREVIEW_RECORD)).port ?? ''}catch(e){''}" 2>/dev/null) || port=""

  # No usable port means there is nothing to probe, so whether a server is live
  # is unknown. Deleting the record on a guess would let the run proceed into a
  # port-already-in-use failure that is harder to read than this message, so
  # stop and let the operator decide -- the file is disposable, and git ignores it.
  if ! [[ "$port" =~ ^[0-9]+$ ]] || [ "$port" -lt 1 ] || [ "$port" -gt 65535 ]; then
    echo "Preview record $record carries no usable port, so this cannot tell whether" >&2
    echo "a preview server is still running. Inspect it, then remove it if it is stale:" >&2
    echo "  cat $record && rm $record" >&2
    exit 1
  fi

  # A live preview on any other port blocks this run just as surely as one on
  # $PREVIEW_PORT: Astro's lock is on the PID. Say so, because the failure it
  # would otherwise produce (a 180s Playwright timeout on an unserved port)
  # names neither this record nor that port.
  if preview_port_is_live "$port"; then
    echo "A preview server is live on port $port, which blocks this run." >&2
    echo "" >&2
    echo "Astro locks on the recorded process, not the port, so it refuses to start" >&2
    echo "the preview this run needs on port $PREVIEW_PORT -- and refuses by exiting 0" >&2
    echo "without binding, which Playwright can only report as a 180s timeout." >&2
    echo "" >&2
    echo "Stop it, then re-run:" >&2
    echo "  npx astro preview stop" >&2
    exit 1
  fi

  # Nothing answers on the recorded port, so the record is stale regardless of
  # which port it names -- including the container-PID records the docker modes
  # used to leave behind. Removing it is what releases Astro's PID lock.
  echo "🧹 Clearing stale preview record (port $port had no listener)"
  rm -f "$record"
}

ENVIRONMENT=${1:-local}
# The script forwards everything after the mode verbatim to Playwright, preserving
# the `npm run test:visual:baseline -- --grep foo` interface these scripts had before
# this wrapper took them over.
shift $(( $# > 0 ? 1 : 0 ))
PLAYWRIGHT_ARGS=("$@")

# Ubuntu codename of the Playwright image. pr-visual-check.yml runs its visual step
# through the docker mode, so CI renders in this image too.
DOCKER_UBUNTU_CODENAME="noble"

run_in_docker() {
  local update_flag="$1"

  # %q-quote each forwarded argument so it survives the container's `bash -c` string.
  local inner_args="$update_flag"
  if [ ${#PLAYWRIGHT_ARGS[@]} -gt 0 ]; then
    inner_args="$inner_args$(printf ' %q' "${PLAYWRIGHT_ARGS[@]}")"
  fi
  local test_command="npm run test:visual"
  if [ -n "$inner_args" ]; then
    test_command="$test_command --$inner_args"
  fi

  if ! command -v docker >/dev/null 2>&1; then
    echo "This machine has no docker command. Install Docker Desktop and retry." >&2
    exit 1
  fi
  if ! docker info >/dev/null 2>&1; then
    echo "Docker is not running. Start Docker and retry." >&2
    exit 1
  fi

  local playwright_version
  playwright_version=$(node -p "require('./node_modules/@playwright/test/package.json').version" 2>/dev/null) || {
    echo "Could not read @playwright/test version from node_modules. Run 'npm ci --ignore-scripts' first." >&2
    exit 1
  }

  local image="mcr.microsoft.com/playwright:v${playwright_version}-${DOCKER_UBUNTU_CODENAME}"
  echo "🐳 Running visual tests in Docker (${image}) — the same image CI runs"

  # -v /app/node_modules shadows the bind-mounted host node_modules with a container-only
  # volume, so `npm ci --ignore-scripts` installs Linux-native binaries (e.g. sharp) without
  # touching the host's macOS node_modules. CI=true mirrors playwright.config.ts's CI branch
  # (workers=1, retries=2, and the list reporter) for output parity with the actual gate.
  #
  # -v /app/.astro shadows the state directory the same way, and is why these modes need
  # no preview-record guard at all. A PID means nothing across the namespace boundary in
  # either direction: without this, a containerised astro writes a container PID into the
  # host's record, and judges a live *host* server's record stale and unlinks it through
  # the bind mount. The volume starts empty, and nothing seeds it, so the container does a
  # cold content-layer build -- which is exactly CI's state from a fresh checkout, making
  # these runs more faithful to the gate, not less.
  docker run --rm \
    -v "$REPO_ROOT":/app \
    -v /app/node_modules \
    -v /app/.astro \
    -w /app \
    -e CI=true \
    "$image" \
    bash -c "npm ci --ignore-scripts && $test_command"

  remove_old_playwright_images "$image"
}

# Each @playwright/test bump pulls a new image of about 3.6 GB, and Docker keeps the old
# one. `set -e` skips this after a failed test run. A failed removal prints Docker's error
# and leaves the test result alone.
remove_old_playwright_images() {
  local current="$1" old
  docker image ls --format '{{.Repository}}:{{.Tag}}' mcr.microsoft.com/playwright |
    while IFS= read -r old; do
      [ "$old" = "$current" ] || docker rmi "$old" || true
    done
}

# Only the modes that start their own preview server on this host call
# prepare_host_preview_port, and each calls it *after* its own preconditions: a
# Darwin `baseline` run must report the refusal to write baselines, not a
# preview-server message. The docker modes do not call it -- their container has
# its own .astro (see run_in_docker) and its own network namespace, so neither
# the host's record nor the host's ports have any bearing on them.
# The production mode sets PLAYWRIGHT_TEST_BASE_URL, which makes
# playwright.config.ts skip webServer entirely (see its webServer branch), and
# `compare` starts no server at all.
case $ENVIRONMENT in
  local)
    prepare_host_preview_port
    echo "🧪 Running visual tests against LOCAL (http://localhost:$PREVIEW_PORT)"
    npm run test:visual -- "${PLAYWRIGHT_ARGS[@]}"
    ;;

  production)
    echo "🧪 Running visual tests against PRODUCTION (kyle.skrinak.com)"
    PLAYWRIGHT_TEST_BASE_URL="https://kyle.skrinak.com" npm run test:visual -- "${PLAYWRIGHT_ARGS[@]}"
    ;;

  baseline)
    # CI compares each snapshot with its Ubuntu rendering, so snapshots that a bare run
    # renders on the host are correct only on a Linux host that matches CI. On
    # any other host they overwrite the repo's files with pixels that CI will reject.
    # Refuse by default; ALLOW_NATIVE_BASELINE=1 is the deliberate escape hatch.
    # A Linux host already matches CI's rendering, so it needs no override -- the same
    # exception guardActive() makes in tests/snapshot-guard.ts. Refuse only elsewhere.
    if [ "$(uname -s)" != "Linux" ]; then
      if [ "${ALLOW_NATIVE_BASELINE:-}" != "1" ]; then
        echo "Refusing to write baselines from a $(uname -s) host." >&2
        echo "" >&2
        echo "Baselines in the repo must match CI's Ubuntu rendering. Use:" >&2
        echo "  ./scripts/visual-test.sh docker-baseline" >&2
        echo "" >&2
        echo "To override anyway (only correct on a Linux host matching CI):" >&2
        echo "  ALLOW_NATIVE_BASELINE=1 ./scripts/visual-test.sh baseline" >&2
        exit 1
      fi
      echo "⚠️  ALLOW_NATIVE_BASELINE=1 — writing baselines from this host's rendering"
    fi
    prepare_host_preview_port
    echo "📸 Creating/updating baselines from LOCAL dev"
    # The command spells out =changed because --update-snapshots takes an *optional* mode: a
    # bare flag would swallow a following positional filter as its mode, so
    # `... baseline tests/visual/foo.spec.ts` would exit on an invalid mode instead of
    # updating that one test. 'changed' is Playwright's own preset for the bare flag.
    npm run test:visual -- --update-snapshots=changed "${PLAYWRIGHT_ARGS[@]}"
    echo "✓ Updated the baselines in tests/visual/visual-regression.spec.ts-snapshots/"
    ;;

  docker)
    run_in_docker ""
    ;;

  docker-baseline)
    echo "📸 Creating/updating baselines via Docker (Ubuntu, matches CI)"
    # Explicit mode for the same reason as the native baseline path above.
    run_in_docker " --update-snapshots=changed"
    echo "✓ Updated the baselines in tests/visual/visual-regression.spec.ts-snapshots/ (Ubuntu rendering)"
    ;;

  compare)
    echo "📊 Opening HTML report of last test run"
    npx playwright show-report "${PLAYWRIGHT_ARGS[@]}"
    ;;

  *)
    echo "Unknown environment: $ENVIRONMENT"
    echo ""
    echo "Usage:"
    echo "  ./scripts/visual-test.sh local              # Local, host fonts (macOS shows false diffs; use docker)"
    echo "  ./scripts/visual-test.sh production         # Test production (kyle.skrinak.com)"
    echo "  ./scripts/visual-test.sh baseline           # Create/update baselines (refuses on a non-Linux host; see ALLOW_NATIVE_BASELINE)"
    echo "  ./scripts/visual-test.sh docker             # Test in a container matching CI's OS/fonts"
    echo "  ./scripts/visual-test.sh docker-baseline    # Create/update baselines from that container"
    echo "  ./scripts/visual-test.sh compare            # View HTML report"
    echo ""
    echo "The script forwards arguments after the mode to Playwright (e.g. --grep home)."
    exit 1
    ;;
esac
