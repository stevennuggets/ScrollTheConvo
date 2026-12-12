#!/usr/bin/env sh
# ScrollTheConvo installer for Linux and macOS.
#   curl -fsSL https://raw.githubusercontent.com/stevennuggets/ScrollTheConvo/main/install.sh | sh
# Options are passed to install.mjs: --dir <Vencord folder>, --yes
set -eu

for cmd in git node; do
    if ! command -v "$cmd" >/dev/null 2>&1; then
        echo "Please install $cmd first (git: https://git-scm.com, Node.js 18+: https://nodejs.org)" >&2
        exit 1
    fi
done

# Run the local copy when started from a checkout, otherwise download it
if [ -f "$0" ] && [ -f "$(dirname "$0")/install.mjs" ]; then
    script="$(dirname "$0")/install.mjs"
else
    script="$(mktemp -d)/install.mjs"
    curl -fsSL https://raw.githubusercontent.com/stevennuggets/ScrollTheConvo/main/install.mjs -o "$script"
fi

# </dev/tty: when piped from curl, stdin is the script itself, so questions must read the terminal
if (: </dev/tty) 2>/dev/null; then
    exec node "$script" "$@" </dev/tty
else
    exec node "$script" "$@"
fi
