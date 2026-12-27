#!/bin/bash
# deploy-vn-squad.sh — thin wrapper; real logic lives in claude-vnsq/scripts/
#
# Usage:
#   bash scripts/deploy-vn-squad.sh              # global install to ~/.claude/
#   bash scripts/deploy-vn-squad.sh <project>    # also deploy to <project>
set -e
REPO="$(git -C "$(dirname "$0")/.." rev-parse --show-toplevel)"
exec bash "$REPO/claude-vnsq/scripts/deploy-vn-squad.sh" "$@"
