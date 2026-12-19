#!/bin/bash
#
# Build ZIP packages for Chrome, Opera and Firefox
# Usage:
#   ./build.sh chrome    - Chrome ZIP
#   ./build.sh firefox   - Firefox ZIP
#   ./build.sh opera     - Opera ZIP (same Chromium manifest)
#   ./build.sh all       - All browser ZIPs
#

set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR"

FIREFOX_VERSION=$(python3 -c "import json; print(json.load(open('manifest_firefox.json'))['version'])")
VERSION=$(python3 -c "import json; print(json.load(open('manifest.json'))['version'])")

# Files/dirs to exclude from ZIP
EXCLUDE=(
    "manifest_firefox.json"
    "manifest_chrome.json"
    # Safari wird im Apple-Repo (aionda-mail-apple) gebaut, nicht hier.
    "manifest_safari.json"
    "ts"
    "tests"
    "tsconfig.json"
    "tools"
    "package.json"
    "package-lock.json"
    ".gitignore"
    "node_modules"
    "build.sh"
    "BUILD_README.md"
    "SOURCE_README.md"
    "README.md"
    "LICENSE"
    "update_suffixes.py"
    "store-assets"
    ".git"
    ".DS_Store"
)

# Build the -x exclude arguments as a real array. The patterns MUST stay
# quoted when passed to zip: an unquoted ./.git/* gets glob-expanded by the
# shell (non-recursively) before zip ever sees it, which is why .git used to
# leak into the package. As array elements they reach zip verbatim and zip
# does the (recursive) matching itself.
EXCLUDE_ARGS=()
for item in "${EXCLUDE[@]}"; do
    # Exclude the entry itself AND, for directories, its whole contents.
    EXCLUDE_ARGS+=( -x "./$item" -x "./$item/*" )
done

build_chromium() {
    local outfile="aionda-mail-$1-${VERSION}.zip"
    echo "Building Chromium ZIP: $outfile"

    # Current manifest.json is Chrome (service_worker)
    # Backup and ensure Chrome manifest is active
    if grep -q '"service_worker"' manifest.json; then
        echo "  manifest.json is already Chrome format"
    elif [ -f manifest_chrome.json ]; then
        echo "  Switching to Chrome manifest"
        /bin/cp -f manifest.json manifest_firefox.json
        /bin/cp -f manifest_chrome.json manifest.json
    else
        echo "ERROR: Cannot determine Chrome manifest"
        exit 1
    fi

    rm -f "$outfile"
    cd "$SCRIPT_DIR"
    zip -r "$outfile" . "${EXCLUDE_ARGS[@]}" -x "./trashmail-*.zip" -x "./aionda-mail-*.zip"
    echo "  Created: $SCRIPT_DIR/$outfile"
}

build_firefox() {
    local outfile="aionda-mail-firefox-${FIREFOX_VERSION}.zip"
    echo "Building Firefox ZIP: $outfile"

    # Save current manifest
    /bin/cp -f manifest.json manifest.json.bak

    # Switch to Firefox manifest
    if [ -f manifest_firefox.json ]; then
        echo "  Switching to Firefox manifest"
        /bin/cp -f manifest_firefox.json manifest.json
    elif grep -q '"scripts"' manifest.json && grep -q '"gecko"' manifest.json; then
        echo "  manifest.json is already Firefox format"
    else
        echo "ERROR: manifest_firefox.json not found"
        /bin/mv -f manifest.json.bak manifest.json
        exit 1
    fi

    rm -f "$outfile"
    cd "$SCRIPT_DIR"
    zip -r "$outfile" . "${EXCLUDE_ARGS[@]}" -x "./trashmail-*.zip" -x "./aionda-mail-*.zip" -x "./manifest.json.bak" -x "./manifest_chrome.json"
    echo "  Created: $SCRIPT_DIR/$outfile"

    # Restore original manifest
    /bin/mv -f manifest.json.bak manifest.json
    echo "  Restored original manifest.json"
}

build_source() {
    local outfile="aionda-mail-source-${FIREFOX_VERSION}.zip"
    echo "Building Source ZIP: $outfile (for AMO review)"

    rm -f "$outfile"
    cd "$SCRIPT_DIR"
    zip -r "$outfile" . -x "./.git/*" -x "./node_modules/*" -x "./.DS_Store" -x "./trashmail-*.zip" -x "./aionda-mail-*.zip" -x "./manifest.json.bak" -x "./store-assets" -x "./store-assets/*"
    echo "  Created: $SCRIPT_DIR/$outfile"
}

case "${1:-all}" in
    chrome|opera)
        build_chromium "$1"
        ;;
    firefox)
        build_firefox
        ;;
    source)
        build_source
        ;;
    all)
        build_chromium chrome
        /bin/cp -f "aionda-mail-chrome-${VERSION}.zip" "aionda-mail-opera-${VERSION}.zip"
        build_firefox
        echo ""
        echo "Done! Upload:"
        echo "  Chrome:  $SCRIPT_DIR/aionda-mail-chrome-${VERSION}.zip  → Chrome Web Store"
        echo "  Opera:   $SCRIPT_DIR/aionda-mail-opera-${VERSION}.zip → addons.opera.com"
        echo "  Firefox: $SCRIPT_DIR/aionda-mail-firefox-${FIREFOX_VERSION}.zip → addons.mozilla.org"
        ;;
    *)
        echo "Usage: $0 {chrome|opera|firefox|source|all}"
        exit 1
        ;;
esac
