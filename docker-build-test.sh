#!/bin/bash

# Docker build test script for astro-blog
# Builds the project in a Docker container matching GitHub Actions environment
# Run this before pushing to verify the build works in CI

set -eo pipefail

IMAGE_NAME="astro-blog:test"
CACHE_FILE=".docker-cache"
# Grace period (in days) to trust the last green build when the local image
# has been GC'd but build inputs are unchanged. Override with DOCKER_CACHE_TTL_DAYS.
GRACE_DAYS="${DOCKER_CACHE_TTL_DAYS:-7}"

# Hash build inputs: only include files that can affect the build environment
# (components, config, dependencies, Dockerfile). Blog post Markdown/MDX files
# under src/content/posts/ are excluded so that adding a new post doesn't trigger
# an unnecessary Docker rebuild. Trade-off: a content-only build failure
# (e.g., bad MDX syntax, schema validation error) won't be caught here —
# run `npm run build` to validate content changes before pushing.
# The exclusion is scoped to src/content/posts/ .md/.mdx only; page content
# under src/content/pages/ still invalidates the cache.
# Outside git, fall back to manifests (e.g., fresh tarball extract).
compute_input_hash() {
    if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
        sha256sum Dockerfile package.json package-lock.json | sha256sum | awk '{print $1}'
        return
    fi
    {
        git ls-files -z
        git ls-files -z --others --exclude-standard
    } | grep -zEv '^src/content/posts/.+\.(md|mdx)$' \
      | xargs -0 sha256sum -- \
      | sha256sum | awk '{print $1}'
}
if ! INPUT_HASH=$(compute_input_hash) || [ -z "$INPUT_HASH" ]; then
    echo "❌ Failed to compute input hash" >&2
    exit 1
fi

echo "🐳 Docker build test"
echo "===================="

# Check if we need to rebuild
if [ -f "$CACHE_FILE" ]; then
    # Tolerate empty or truncated cache files: read returns non-zero on EOF
    # without a newline, which would abort under `set -e`. Default to empty
    # so the hash comparison below falls through to a rebuild.
    LAST_HASH=""
    LAST_TS=""
    IFS=: read -r LAST_HASH LAST_TS < "$CACHE_FILE" || :
    if [ -n "$LAST_HASH" ] && [ "$INPUT_HASH" = "$LAST_HASH" ]; then
        if docker image inspect "$IMAGE_NAME" &>/dev/null; then
            echo "✅ Build already cached (use 'make clean' to rebuild)"
            exit 0
        fi
        # Image is gone but inputs unchanged — honor grace period.
        case "$LAST_TS" in
            (*[!0-9]*|'') LAST_TS="" ;;
        esac
        NOW=$(date +%s)
        if [ -n "$LAST_TS" ] && [ "$LAST_TS" -le "$NOW" ]; then
            AGE_DAYS=$(( (NOW - LAST_TS) / 86400 ))
            if [ "$AGE_DAYS" -lt "$GRACE_DAYS" ]; then
                echo "✅ Inputs unchanged; last green build was ${AGE_DAYS}d ago (grace period: ${GRACE_DAYS}d). Skipping rebuild."
                exit 0
            fi
        fi
    fi
fi

echo "📦 Building Docker image..."
echo ""

if docker build -t "$IMAGE_NAME" .; then
    echo "${INPUT_HASH}:$(date +%s)" > "$CACHE_FILE"
    echo ""
    echo "✅ Docker build successful!"
    echo ""
    echo "Next steps:"
    echo "  - Push:  git push -u origin HEAD (a feature branch), then open a PR to develop"
    echo "  - Clean: docker rmi $IMAGE_NAME"
else
    echo ""
    echo "❌ Docker build failed!"
    exit 1
fi
