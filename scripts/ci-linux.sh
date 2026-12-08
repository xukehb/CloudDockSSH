#!/usr/bin/env bash
set -euo pipefail
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/tmp/clouddock-runtime-$UID}"
mkdir -p "$XDG_RUNTIME_DIR"
chmod 700 "$XDG_RUNTIME_DIR"
export XDG_CURRENT_DESKTOP=GNOME
# This process runs inside a private dbus-run-session and Xvfb display.
eval "$(printf 'fixture-keyring-password' | gnome-keyring-daemon --unlock --components=secrets)"
export CLOUDDOCK_STORAGE_TEST_DIR="$(mktemp -d)"
trap 'rm -rf "$CLOUDDOCK_STORAGE_TEST_DIR"' EXIT
CLOUDDOCK_STORAGE_TEST_MODE=write ./node_modules/.bin/electron --password-store=gnome-libsecret scripts/native-storage-smoke.cjs
CLOUDDOCK_STORAGE_TEST_MODE=read ./node_modules/.bin/electron --password-store=gnome-libsecret scripts/native-storage-smoke.cjs
CLOUDDOCK_EXPECT_STORAGE_BLOCKED=1 ./node_modules/.bin/electron --password-store=basic scripts/native-storage-smoke.cjs
npm run test:desktop
