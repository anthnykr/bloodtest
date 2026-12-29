#!/usr/bin/env bash
# On an Apple Silicon Mac with an iPhone simulator already booted.
set -euo pipefail
cd "$(dirname "$0")/.."
temp=$(mktemp -d)
trap 'rm -rf "$temp"' EXIT
target=17.4

install_app() {
    local app=$1 bundle="$temp/$1.app"
    shift
    mkdir "$bundle"
    xcrun --sdk iphonesimulator swiftc -target arm64-apple-ios"$target"-simulator \
        -parse-as-library "$@" -o "$bundle/$app"
    cat > "$bundle/Info.plist" <<EOF
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.preview.$app</string>
<key>CFBundleName</key><string>$app</string>
<key>CFBundleExecutable</key><string>$app</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>UILaunchScreen</key><dict/>
<key>MinimumOSVersion</key><string>$target</string>
</dict></plist>
EOF
    codesign --force --sign - "$bundle"
    xcrun simctl install booted "$bundle"
}

if [[ ${1:-} == --record-glass ]]; then
    # Capture the system compositor, not drawHierarchy's offscreen approximation.
    target=26.0
    files=(tests/parity/GlassScenes.swift tests/parity/GlassCapture.swift)
    shasum -a 256 "${files[@]}" tests/parity/CropGlass.swift > "$temp/sources.sha256"
    xcrun swiftc tests/parity/CropGlass.swift -o "$temp/crop"
    install_app GlassCapture "${files[@]}"
    id=local.preview.GlassCapture
    ready="$(xcrun simctl get_app_container booted "$id" data)/Documents/ready"
    for name in Regular Clear Dark Tint Identity Merge Union Buttons; do
        rm -f "$ready"
        SIMCTL_CHILD_CAPTURE_CASE=$name xcrun simctl launch --terminate-running-process booted "$id"
        for _ in {1..100}; do [[ -f $ready ]] && break; sleep 0.1; done
        [[ $(cat "$ready") == "$name" ]]
        xcrun simctl io booted screenshot "$temp/screen.png"
        "$temp/crop" "$temp/screen.png" "$temp/Glass$name.png"
    done
    shasum -a 256 -c "$temp/sources.sha256"
    mkdir -p tests/parity/glass
    cp "$temp"/Glass*.png "$temp/sources.sha256" tests/parity/glass/
    { xcodebuild -version; xcrun simctl getenv booted SIMULATOR_RUNTIME_VERSION; } > tests/parity/glass/runtime.txt
    exit 0
fi

if [[ ${1:-} == --record-parity || ${1:-} == --record-matrix ]]; then
    if [[ $1 == --record-matrix ]]; then
        files=(tests/parity/{Scenes,ComponentScene,ScreenScene,LayoutScene,LayerScene,DrawingScene,Matrix}.swift)
        dest=tests/parity/matrix
    else
        files=(examples/Counter.swift examples/Solstice.swift tests/parity/Fixtures.swift tests/parity/Capture.swift)
        dest=tests/parity/ios
    fi
    shasum -a 256 "${files[@]}" > "$temp/sources.sha256"
    install_app BloodTestParity "${files[@]}"
    run=$(uuidgen)
    id=local.preview.BloodTestParity
    output="$(xcrun simctl get_app_container booted "$id" data)/Documents/$run"
    SIMCTL_CHILD_CAPTURE_ID=$run xcrun simctl launch --terminate-running-process booted "$id"
    for _ in {1..1800}; do
        if [[ -f "$output/runtime.txt" ]]; then
            shasum -a 256 -c "$temp/sources.sha256"
            mkdir -p "$dest"
            cp "$output"/*.png "$temp/sources.sha256" "$dest/"
            { xcodebuild -version; cat "$output/runtime.txt"; echo; } > "$dest/runtime.txt"
            exit 0
        fi
        sleep 0.25
    done
    echo 'Timed out waiting for native captures. Check the simulator crash log.' >&2
    exit 1
fi

echo 'import SwiftUI
@main struct PreviewApp: App { var body: some Scene { WindowGroup { ContentView() } } }' > "$temp/Entry.swift"
echo 'import SwiftUI
@main struct PreviewApp: App { var body: some Scene { WindowGroup { Solstice().environment(Sky(night: false)) } } }' > "$temp/SkyApp.swift"
for app in Counter Updraft Library Solstice FrostRush Prism Luma; do
    files=("examples/$app.swift")
    if [[ $app == Luma ]]; then target=26.0; fi
    if [[ $app == Counter ]]; then files+=("$temp/Entry.swift"); fi
    if [[ $app == Solstice ]]; then files+=("$temp/SkyApp.swift"); fi
    shasum -a 256 "${files[0]}"
    install_app "$app" "${files[@]}"
done
xcrun simctl launch booted local.preview.Counter
