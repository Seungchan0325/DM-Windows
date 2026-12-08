#!/bin/bash
set -euo pipefail

if [[ $# -lt 2 || $# -gt 3 ]]; then
    echo "Usage: bash scripts/embed-chromium.sh /path/to/InstagramDM.app arm64|x86_64 [path/to/downloaded-chromium.dmg]" >&2
    exit 2
fi

app=$1
arch=$2
version=157.0.8103.78-1.1
case "$arch" in
    arm64) sha=bdfe0ee51e47b7ff49c94778c6d9adb08a626dfbd6089570bbbb455410f1a41a ;;
    x86_64) sha=8a7306ac6218f8b0f3c38b570922115b9545749ae4c0b2c29bbd1ebb5c00459f ;;
    *) echo "Unsupported macOS architecture: $arch" >&2; exit 2 ;;
esac

test -d "$app/Contents/Resources"
browser="$app/Contents/Helpers/Chromium.app"
test ! -e "$browser"
scratch=$(mktemp -d "${TMPDIR:-/tmp}/instagramdm-chromium.XXXXXX")
mount="$scratch/mount"
mounted=false
cleanup() {
    if $mounted; then hdiutil detach -quiet "$mount" || return; fi
    rm -rf "$scratch"
}
trap cleanup EXIT
mkdir "$mount"

asset="ungoogled-chromium_${version}_${arch}-macos.dmg"
if [[ $# -eq 3 ]]; then
    dmg=$3
else
    dmg="$scratch/$asset"
    curl --fail --silent --show-error --location --retry 2 --output "$dmg" \
        "https://github.com/ungoogled-software/ungoogled-chromium-macos/releases/download/$version/$asset"
fi
test "$(shasum -a 256 "$dmg" | cut -d ' ' -f 1)" = "$sha"
hdiutil attach -quiet -readonly -nobrowse -mountpoint "$mount" "$dmg"
mounted=true

executable="$scratch/Chromium.app/Contents/MacOS/Chromium"
ditto --norsrc --noextattr "$mount/Chromium.app" "$scratch/Chromium.app"
test "$(lipo -archs "$executable")" = "$arch"
codesign --verify --strict --deep "$scratch/Chromium.app"
xcrun stapler validate "$scratch/Chromium.app"

mkdir -p "$app/Contents/Helpers"
ditto --norsrc --noextattr "$scratch/Chromium.app" "$browser"
cat > "$app/Contents/Resources/Chromium-Sources.txt" <<EOF
Ungoogled Chromium $version
https://github.com/ungoogled-software/ungoogled-chromium-macos/tree/$version
https://github.com/ungoogled-software/ungoogled-chromium/tree/${version%.*}
https://chromium.googlesource.com/chromium/src/+/refs/tags/${version%-*}/LICENSE
See chrome://credits in the bundled browser for component license notices.
EOF
for project in ungoogled-chromium-macos ungoogled-chromium; do
    ref=$version
    if [[ "$project" == ungoogled-chromium ]]; then ref=${version%.*}; fi
    curl --fail --silent --show-error --location --retry 2 \
        "https://raw.githubusercontent.com/ungoogled-software/$project/$ref/LICENSE" \
        -o "$app/Contents/Resources/$project-LICENSE.txt"
done
