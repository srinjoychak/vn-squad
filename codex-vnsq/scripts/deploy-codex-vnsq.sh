#!/bin/bash
# deploy-codex-vnsq.sh — Install Codex-VN-Squad skills globally or into a target project
#
# Usage:
#   bash codex-vnsq/scripts/deploy-codex-vnsq.sh              # global install to ~/.codex/
#   bash codex-vnsq/scripts/deploy-codex-vnsq.sh <project>    # also deploy to <project>

set -e

REPO="$(git -C "$(dirname "$0")" rev-parse --show-toplevel)"
GLOBAL_DIR="${CODEX_HOME:-$HOME/.codex}"
SOURCE_DIR="$REPO/codex-vnsq"

echo "Codex-VN-Squad — Deploy"
echo "Source: $SOURCE_DIR"
echo ""

for _f in "$REPO/codex-vnsq/scripts/"*-ask.js \
           "$REPO/codex-vnsq/scripts/vn-dispatch.js" \
           "$REPO/codex-vnsq/scripts/deploy-codex-vnsq.sh" \
           "$REPO/codex-vnsq/scripts/uninstall-codex-vnsq.sh"; do
  [ -f "$_f" ] && chmod +x "$_f"
done

SCOPE="global"
if [ -n "$1" ]; then
    TARGET_DIR="$1"
    if [ ! -d "$TARGET_DIR" ]; then
        echo "ERROR: directory not found: $TARGET_DIR"
        exit 1
    fi
    SCOPE="workspace"
    INSTALL_DIR="$TARGET_DIR/.codex"
    echo "Installing to workspace: $TARGET_DIR"
else
    INSTALL_DIR="$GLOBAL_DIR"
    echo "Installing globally to $INSTALL_DIR"
fi

mkdir -p "$INSTALL_DIR/scripts"
mkdir -p "$INSTALL_DIR/skills"
mkdir -p "$INSTALL_DIR/codex-vnsq/scripts"
mkdir -p "$INSTALL_DIR/codex-vnsq/skills"

# These names may hold the user's own files: back up anything that differs.
for doc in AGENTS.md README.md TEST-PLAN.md; do
  if [ -f "$INSTALL_DIR/$doc" ] && ! cmp -s "$SOURCE_DIR/$doc" "$INSTALL_DIR/$doc"; then
    cp "$INSTALL_DIR/$doc" "$INSTALL_DIR/$doc.bak-$(date +%Y%m%d%H%M%S)"
    echo "Backed up existing $doc"
  fi
  cp "$SOURCE_DIR/$doc" "$INSTALL_DIR/$doc"
done

for script_name in codex-ask claude-ask agy-ask vn-dispatch; do
  src="$SOURCE_DIR/scripts/$script_name.js"
  [ -f "$src" ] || continue
  cp "$src" "$INSTALL_DIR/scripts/$script_name.js"
  cp "$src" "$INSTALL_DIR/codex-vnsq/scripts/$script_name.js"
done

for script_name in deploy-codex-vnsq uninstall-codex-vnsq; do
  src="$SOURCE_DIR/scripts/$script_name.sh"
  [ -f "$src" ] || continue
  cp "$src" "$INSTALL_DIR/scripts/$script_name.sh"
  cp "$src" "$INSTALL_DIR/codex-vnsq/scripts/$script_name.sh"
done

# Replace only our own skills; the folder also holds the user's.
for skill_path in "$SOURCE_DIR/skills/"*/; do
  rm -rf "${INSTALL_DIR:?}/skills/$(basename "$skill_path")"
  cp -R "${skill_path%/}" "$INSTALL_DIR/skills/"
done
# legacy-gemini: drop what older installs of this package left behind
if grep -qs 'gemini-ask' "$INSTALL_DIR/skills/vn-gemini/SKILL.md"; then rm -rf "$INSTALL_DIR/skills/vn-gemini"; fi # legacy-gemini
for old in scripts/gemini-ask.js codex-vnsq/scripts/gemini-ask.js; do # legacy-gemini
  if grep -qs 'VN-Squad' "$INSTALL_DIR/$old"; then rm -f "$INSTALL_DIR/$old"; fi
done
rm -rf "$INSTALL_DIR/codex-vnsq/skills"
cp -R "$SOURCE_DIR/skills" "$INSTALL_DIR/codex-vnsq/"

for doc in AGENTS.md README.md TEST-PLAN.md; do cp "$SOURCE_DIR/$doc" "$INSTALL_DIR/codex-vnsq/$doc"; done

echo ""
echo "Codex-VN-Squad deploy complete."
echo "Installed into: $INSTALL_DIR"
