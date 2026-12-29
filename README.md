# <img src="web/bloodtest.png" alt="" width="36" align="absmiddle"> BloodTest

**Run SwiftUI in a browser on Linux, without Xcode.** BloodTest compiles your Swift source to WebAssembly without editing it. [Blood](https://github.com/anomalyco/blood) powers the native CLI and handles layout, rendering decisions and gesture recognition in the browser. You or your coding agent can inspect a screen, tap controls and replay the interaction without installing Node.js.

[For coding agents](#for-coding-agents) · [Quick start](#quick-start) · [Install](#install-the-toolchains) · [Native comparisons](#native-comparisons) · [SwiftUI coverage](#swiftui-coverage) · [MIT license](LICENSE)

<p align="center">
  <a href="examples/Luma.swift"><img width="30%" src="docs/luma.gif" alt="Luma switches landscapes and pulls three glass lenses apart"></a>&nbsp;
  <a href="examples/FrostRush.swift"><img width="30%" src="docs/frost-rush.gif" alt="A snowboarder carves and backflips over gates in Frost Rush"></a>&nbsp;
  <a href="examples/Prism.swift"><img width="30%" src="docs/prism.gif" alt="Prism changes shape, twist and color as the controls move"></a>
</p>

Recorded in Chromium: [Luma](#try-liquid-glass-with-luma) explores Liquid Glass, [Frost Rush](#play-frost-rush) draws a 3D course with `Canvas`, and [Prism](#try-stateful-iteration-with-prism) animates a gradient poster. Select a GIF to open its Swift source.

BloodTest implements an **experimental subset of SwiftUI**. Use it to iterate on a view, then verify the app in Xcode before shipping. Browser builds need no Apple SDK, account, AI model or npm install.

## For coding agents

Open your Swift project in your agent and paste this prompt. Name a specific screen or interaction if you have one in mind.

```text
Use https://github.com/anthnykr/bloodtest to preview this app on Linux.
Read BloodTest's AGENTS.md first. Keep my project unchanged and local.
Run an existing SwiftUI preview or the app's main screen. Show me a
screenshot and verify one interaction if the screen has a control.
If BloodTest can't run it, report the blocker rather than rewriting my app.
```

The [agent guide](AGENTS.md) covers project selection, JSON responses, screenshots and recovery after a failed build. For a known working example, try Counter below.

## Quick start

With the [toolchains installed](#install-the-toolchains), start a watched preview of [Counter](examples/Counter.swift):

```sh
git clone https://github.com/anthnykr/bloodtest.git
cd bloodtest
./bloodtest run examples/Counter.swift --watch --json
```

Open the URL it prints, or drive the agent's browser from a second terminal in the same directory:

```sh
./bloodtest inspect --json
./bloodtest tap Increment --json
./bloodtest replay examples/counter.json --json
```

The tap returns `Count: 1`. [Replay](examples/counter.json) starts fresh, increments twice, turns on **Double steps** and increments again. Open the returned local link to watch it reach `Count: 4`. Keep the server running until you're done, then run `./bloodtest stop`.

## Native comparisons

The [visual regression suite](tests/parity.mjs) renders the same Swift source in the iOS 26.5 Simulator and Chromium. On the [initial commit](https://github.com/anthnykr/bloodtest/commit/f00004115f5d4f38d77ba694bd1dc7bca0e04810), **all 500 comparisons scored below 1% normalized RGB error**. The mean was 0.215% and the highest was 0.913% on Counter.

In the right column, black pixels match exactly. Brighter pixels show where the renders differ. Look at the white stripe refracted through the [clear glass](tests/parity/GlassScenes.swift) lens (0.64% error) and the text on the [boarding pass](tests/parity/ScreenScene.swift) (0.83%).

| SwiftUI · iOS | BloodTest · Web | Pixel difference |
| :---: | :---: | :---: |
| ![Native clear glass](tests/parity/glass/GlassClear.png) | ![BloodTest clear glass](docs/GlassClear.browser.png) | ![Differences along the glass edges and refracted stripe](docs/GlassClear.diff.png) |
| ![Native boarding pass](tests/parity/matrix/ScreenScene.boardingPass.phone.png) | ![BloodTest boarding pass](docs/ScreenScene.boardingPass.phone.browser.png) | ![Differences around lettering on the boarding pass](docs/ScreenScene.boardingPass.phone.diff.png) |

The score compares color totals in 4 × 4 point tiles, so it **doesn't count mismatched pixels**. These are static fixtures across multiple sizes on one simulator. They don't measure interaction, animation timing or compatibility with arbitrary apps. [Run the comparisons on Linux](#check-visual-regressions-against-apple-swiftui) using the included native captures.

## Install the toolchains

Tested on Debian 13 x86-64 with Chrome 159, Swift 6.4.4 and Blood 0.0.26. Install Clang, `wasm-ld`, `flock` and the development headers for zlib and Brotli. On Debian, the packages are `clang-19`, `lld-19`, `util-linux`, `zlib1g-dev` and `libbrotli-dev`. Add `/usr/lib/llvm-19/bin` to PATH.

1. Install [Swift 6.4.4](https://www.swift.org/install/) and put its `usr/bin` first on PATH. The matching [Swift WebAssembly SDK](https://www.swift.org/documentation/articles/wasm-getting-started.html) is required. The browser executor uses Swift's experimental scheduling API, so pin both versions.
2. Install [Blood 0.0.26](https://github.com/anomalyco/blood/releases/tag/v0.0.26). Keep the extracted release together, including its standard library store.
3. Install Chrome or Chromium. If the executable isn't on PATH, set `CHROME_PATH` to its absolute path. `check` and `export` work without Chrome.

For example, with Swift 6.4.4 already installed on Linux x86-64:

```sh
swift sdk install https://download.swift.org/swift-6.4.4-release/wasm-sdk/swift-6.4.4-RELEASE/swift-6.4.4-RELEASE_wasm.artifactbundle.tar.gz \
  --checksum 01e9c7af493f398d545050d5279901fff0fd9f3d0bd2fb345fd5ea862063a734
mkdir -p "$HOME/tools/blood-0.0.26"
curl -fL https://github.com/anomalyco/blood/releases/download/v0.0.26/blood-0.0.26-linux-x86_64.tar.gz -o blood.tar.gz
echo '48d8559540831112ae35d5699db990eec5176566eee8e3ac29505fd34e62c1e6  blood.tar.gz' | sha256sum -c - && tar xzf blood.tar.gz -C "$HOME/tools/blood-0.0.26"
export PATH="$HOME/tools/blood-0.0.26:$PATH:/usr/lib/llvm-19/bin"
swiftc --version && swift sdk list && blood --version && wasm-ld --version
```

The build looks under `~/.swiftpm/swift-sdks` for the matching release. If needed, set `SWIFT_WASM_SDK` to the directory containing `WASI.sdk` and `swift.xctoolchain`. `SWIFTC` and `BLOOD` can override the executable paths. The first build caches the compatibility module, Blood renderer and preview compiler plugin in `.build/`. The plugin uses the SwiftSyntax libraries bundled with the host Swift toolchain.

## Control a preview

With the [Counter session](#quick-start) running, switch to a landscape tablet and capture the studio:

```sh
./bloodtest device tablet --json
./bloodtest device rotate --json
./bloodtest screenshot --output preview.png --json
```

To run a second preview alongside Counter, start `./bloodtest run examples/Updraft.swift --session flight` and pass `--session flight` to each command for that game. The default session is `default`. Set `PORT` to choose a loopback port.

`run --json` prints one object per build. Wait for a record without `error` before acting. `inspect`, `tap`, `hold`, `fill`, `drag`, `scroll`, `device` and `replay` return the current `buildId`, device size in points, visible text nodes and named controls. Match by label or accessibility identifier. Generated `view-N` IDs can change between frames. Missing, disabled and ambiguous controls fail. `fill Name 'Ada'` replaces a text field. `screenshot` captures the entire studio as PNG.

### Try Liquid Glass with Luma

Run `./bloodtest run examples/Luma.swift --session luma`. Press a lens to change the landscape, switch to Clear to see the background bend, and drag Lens spacing past 32 pt to break the bridges. Unify creates a single capsule even across a wider gap. Collapse and Expand exercise matched IDs. The same file runs on iOS 26 or later.

`./bloodtest inspect --session luma --json` reports `glassBackend` for the agent's own browser: `webgl2`, `canvas2d` if any surface used the fallback, or `null` if no glass was drawn. A separate browser viewing the preview can use a different backend. The WebGL2 shader samples the existing backdrop, then computes the shape boundary, refraction, diffusion, tint and moving highlights before the labels draw. It doesn't require WebGPU or an external library. WebGL2 can run in software.

### Try stateful iteration with Prism

Run `./bloodtest run examples/Prism.swift --hot --json` and use a second terminal:

```sh
./bloodtest capabilities --json
./bloodtest freeze --json
./bloodtest tap Drift --json
./bloodtest advance 160 --json
./bloodtest screenshot --output midway.png
./bloodtest advance 1000 --json
./bloodtest tap Glacier --json
./bloodtest snapshot blue --json
./bloodtest fill Twist 135 --json
./bloodtest theme dark --json
./bloodtest type-size xLarge --json
./bloodtest restore blue --json
./bloodtest resume --json
```

`freeze` pauses animation sampling, WASI time and Swift sleep deadlines. `advance` processes due Swift jobs in order and renders at the requested offset in milliseconds. `inspect.frozenAt` is the paused monotonic time in milliseconds, or `null` when live. Sample in small steps for a simulation that depends on intermediate frames. The browser still handles real input and network events. Wall-clock starting dates, randomness, pointer timing and network responses are not reproducible. To revisit an earlier state, restore a snapshot and advance again.

`snapshot NAME` saves mounted Codable `@State` and `@StateObject`'s Codable `@Published` fields, project storage, device, orientation, appearance, text size and paused time in this browser tab. `skipped` counts unencodable state cells. `restore NAME` starts a fresh Swift heap and restores matching view paths, property names and types. It reinstates model values, not in-flight animation frames, arbitrary reference objects, tasks, closures or external side effects. A typed array navigation path can round-trip; heterogeneous `NavigationPath` cannot. Tasks and `onAppear` run again. Use test data only: secure field values are hidden from `inspect`, but snapshots and replay inputs can contain them.

`--hot` opts into the same value transfer across builds, including recovery from a compile error. Each browser retains its own state. Storage stays live. `--watch` alone starts fresh Swift state on each successful build. A view moved to another subtree may get new state. Browser storage limits apply. The CLI uses a disposable Chrome profile; its snapshots and local data disappear when the session stops.

`capabilities --json` lists declared names, symbol drawings, generated variants and agent actions. It describes a subset, not every overload. On failure `--json` preserves the original `error` and adds `diagnostics` with severity, message and available file, line and column. `unsupported` flags recognized missing Apple modules or APIs. `swift` means an unclassified compiler diagnostic, which could still be a compatibility gap. `tool` covers other failures.

### Play Frost Rush

Run `./bloodtest run examples/FrostRush.swift --session snow`. Choose **Drop in**, then tap to jump over a red beam (100 points) or swipe up to backflip (250 points). Swipe sideways to change lanes and carve through gaps (75 points). Clear all six gates to finish. **Ride again** keeps your best score until you reload.

The Swift file includes the perspective camera, articulated 3D mesh, course, collision checks and scoring. It projects the scene onto SwiftUI `Canvas` and uses the display's animation timeline while riding. The browser preview sends numeric path commands to the canvas rather than serializing each frame as SVG.

Agents can use `tap 'Drop in'`, then `tap Jump` or `drag Jump 0 -90` when `JUMP!` appears. Use `drag Jump 90 0` to move right or `drag Jump -90 0` to move left. Append `--session snow --json` to each command. `inspect` lists each control's `gestures`, including tap count, minimum drag distance or hold duration. `drag` starts at the center and sends one change and one end in points. `tap` and `hold` activate recognized gestures directly, without simulating timing or repeated clicks. Use browser pointer input to test recognition thresholds.

### Navigate the library

To try navigation, start `./bloodtest run examples/Library.swift` and run these in another terminal:

```sh
./bloodtest scroll Shelf 1000 --json
./bloodtest tap 'Paper Trails' --json
./bloodtest tap 'Increment Page 0' --json
./bloodtest tap Back --json
./bloodtest replay examples/library.json --json
```

Scroll controls expose `axis`, `offset` and `maxOffset`. Positive distances move down or right, negative distances up or left. The offset stops at either end. Offscreen buttons cannot be tapped. Reinspect after scrolling or navigating. In the browser, use the wheel, drag the content or focus the region and press arrow keys, Page Up/Down, Home or End.

## Choose a `#Preview`

```sh
./bloodtest check examples/Solstice.swift --json
./bloodtest run examples/Solstice.swift --preview 'After dark' --json
```

`check` and `inspect` list active previews with their names, files, line numbers, 1-based indices and selection. `run`, `check` and `export` accept `--preview` with an exact title or index. Use the index for unnamed or duplicate titles. The browser's footer picker reloads only that browser with fresh state. Replay links use the CLI selection.

In a second terminal, run `./bloodtest tap 'Watch sunrise' --json` and then `./bloodtest inspect --json`. The model changes immediately. While the animation runs, `animating` is true and control bounds follow the displayed frame. For a settled screenshot, wait for `animating` to become false. Set a timeout because an animation can repeat forever.

## Replay and export

Each browser has independent Swift state. **Replay** resets the agent browser, runs an array of actions on a fresh page and returns a local URL that repeats those actions for another browser. The example reaches `Count: 4` with double steps on. The link expires when another replay starts, the build changes or the server stops. Replay runs one action per frame, so clocks and random data can differ. To repeat a test after an edit, run the same JSON file again.

Each rebuild has a new build ID. Compilation errors replace the preview with diagnostics (HTTP 500); agent actions and screenshots fail until the source builds again. One-shot commands exit nonzero on failure. Both watch modes keep listening after a failure. Check the exit code and build ID before using an existing screenshot or export on disk.

```sh
./bloodtest check examples/Counter.swift --root ContentView --json
./bloodtest export examples/Updraft.swift --output updraft.html --json
```

`run` serves the studio and source first. The browser downloads the Wasm modules in parts and caches them privately by content. Frost Rush downloads about 16 MB on first load with Brotli. If a part fails or takes longer than 45 seconds, choose **Retry**. The browser can reuse completed parts.

`check` compiles and links without running the app. `export` creates a self-contained HTML file that runs offline in a modern browser. It embeds both Wasm modules **and the original source**. Expect around 28 MB for these examples, mostly Swift and Foundation. Only preview trusted code. Keep the server local: anyone with access can read source, diagnostics and, with a replay link, the replay inputs. Never put secrets in test data. The CLI controls Chrome through private pipes and a per-user Unix socket, not an HTTP action endpoint.

## Projects and browser services

`run`, `check` and `export` accept a Swift file, a source directory, a Swift package or an `.xcodeproj`. A plain source directory includes its non-hidden Swift files recursively. For projects, pass `--target NAME` when there is no unique app or executable. `check --json` lists the selected files and linked modules. Xcode discovery understands explicit build phases and synchronized folders with membership exceptions. Choose the project directly for a workspace. It does not run Xcode build phases, reproduce all build settings or link other Xcode framework targets.

SwiftPM evaluates manifests on the host. **Use only trusted projects and dependencies.** BloodTest resolves local and source-control library products with SwiftPM in a temporary consumer package, then builds compatible pure Swift modules in dependency order. Resolution can access the network. The input checkout and its lockfile are not rewritten. Plugins, binary or mixed-language dependencies, conditional dependencies, aliases and custom package build settings are outside this subset.

In files importing `SwiftUI`, `URLSession.shared.data(from:)`, `data(for:)` and `AsyncImage` use browser Fetch. HTTP status codes come back on `HTTPURLResponse`. CORS applies, browser credentials are omitted and decoded responses are capped at 32 MiB. There is no proxy. Network content still needs a connection in exported HTML.

`UserDefaults.standard` and `@AppStorage` use project-scoped browser storage. A file importing only Foundation still uses the SDK's implementation. `RecordStore<Note>("notes")` is a BloodTest-specific store for small `Codable & Identifiable` records with throwing `upsert`, `record(id:)`, `delete(id:)` and `query(where:sortedBy:limit:)`. It scans JSON tables, without transactions or SwiftData compatibility. Browser settings, origin, profile and quota determine persistence. Nothing here encrypts stored data.

## How it works

On first use, `./bloodtest` compiles the [native Blood CLI](cli/) into `.build/bloodtest`. The launcher rebuilds it when the CLI sources change. The CLI discovers targets, runs the compilers, packages the preview, serves it on loopback and drives Chrome. Commands travel over a private Unix socket. Small C bindings handle POSIX operations, Chrome's debugging pipe and compression.

`swiftc` compiles the unmodified input against our own `SwiftUI` module for `wasm32-unknown-wasip1`.

The compiler expands each `#Preview` in its original file, so it can use private types. The CLI discovers previews from the compiled Wasm exports. Without `--preview`, an `@main App` or an explicit `--root` wins, followed by the first preview in filename and source order. If none exists, the builder tries `ContentView` or the first detected view. For `--root` and the fallback, a separate temporary entry point calls an accessible zero-argument initializer. Use `--root` only with view-only sources.

For `Image("Cover")`, pass a directory containing the Swift files and `Assets.xcassets/Cover.imageset/Contents.json`. The preview embeds the highest-scale universal PNG or JPEG with no appearance override from **each** image set, even if unused. Single-file builds don't search outside the file. Image names must be unique. A question mark marks unresolved images; `inspect` reports their names in `missingAssets` and `missingSymbols`.

Swift owns the view tree, actions, state and tasks. The browser passes the tree to a second Wasm module built from [`engine/`](engine/). Blood lays out text and controls, orders layers, resolves symbols and transforms, computes gradients and glass geometry, and emits drawing commands. It also calculates hit regions, recognizes gestures and handles scroll momentum.

The JavaScript host loads both modules and connects them to browser APIs. It paints to Canvas, asks the browser to shape complex text, runs the GLSL glass shader through WebGL2 and connects accessible DOM controls, timers, storage and Fetch to Swift. Live and exported previews need JavaScript enabled in the browser. No other SwiftUI implementation or Blood UI framework is linked.

## SwiftUI coverage

| Area | Supported subset | Limits |
| --- | --- | --- |
| Structure | `App`, `WindowGroup`, custom views, `ViewBuilder`, conditionals, `ForEach`, `Group`, `AnyView` | Single scene |
| Previews | `#Preview { … }`, `#Preview("Title") { … }`, `@Previewable @State` | Literal titles only. No preview traits or device configuration macros. |
| State and time | `@State`, `@Binding`, `@Observable`, `@Bindable`, `@ObservedObject`, `@StateObject`, `@Published`, `@AppStorage`, typed environment models, color scheme, dismiss, `onAppear`, two-value `onChange(of:)`, `.task(id:)`, `Task.sleep`, `TimelineView(.animation)` | Full redraw on observed changes. Single browser thread. No Combine publisher streams. |
| Animation | `withAnimation`, `.animation(_:value:)`, linear, easing, spring, `interactiveSpring`, delay and repeats. Fixed frame dimensions, offset, position, scale, rotation, opacity, corner radius, solid colors and progress. | Approximate curves. One pending explicit animation per frame. No custom `Animatable` values. |
| Transitions | `.transition` with opacity, scale and anchor, move, slide, identity, combinations and asymmetric insertion/removal; `.id` | Use an animated state change. Removed views paint their last frame above live content without accepting input. No custom transitions. |
| Matched geometry | `@Namespace`, `.matchedGeometryEffect`, frame, size, position, anchors and `isSource: false` followers | One source per namespace and ID. Interpolates layout rectangles before ancestor transforms and scales the rendered contents. No cross-scene matching. |
| Navigation | `TabView`, `NavigationStack`, `NavigationView`, value and destination links, typed paths, `NavigationPath`, `navigationDestination`, toolbars, search bindings, animated page changes | No split view or interactive edge swipe. App code filters search results. |
| Presentations | Alerts, confirmation dialogs, menu and context menu, popovers, sheets, full-screen covers, detents and drag indicators | Centered menus and popovers. Use direct builder children for actions, tags and toolbars. |
| Collections | Single-axis inertial `ScrollView`, `List`, `Form`, `Section`, `LazyVStack`, `LazyHStack`, `Grid`, `GridRow`, `LazyVGrid`, `LazyHGrid` | Eager layout, grouped rows, no recycling or swipe actions |
| Layout | Stacks, spacers, alignment, padding, frames, `GeometryReader`, offsets, position, clipping, `Divider`, line wrapping, `lineLimit`, multiline alignment | Approximate sizing, text metrics and root safe areas. `ignoresSafeArea()` clears the root insets. |
| Input | Buttons, labels, toggles, text fields, `SecureField`, `TextEditor`, `@FocusState`, `onSubmit`, `Picker`, `Slider`, `DatePicker`, `Stepper`, determinate `ProgressView` | Rectangular hit targets. `fill` takes numeric slider values or UTC dates/times (`YYYY-MM-DD`, `HH:mm`, `YYYY-MM-DDTHH:mm`). |
| Gestures | Tap, long press, drag, simultaneous gestures, two-pointer magnification and rotation. Agent `pinch LABEL SCALE` and `rotate LABEL RADIANS`. | No priority arbitration or named coordinate spaces. |
| Graphics | `Canvas`, shapes, paths, linear/radial/angular gradients and stops, transforms, shadows, raster images, 241 original symbol names, fit/fill, overlays, clipping, masks, blur, z-order and materials | Canvas approximations. No Apple glyphs, vector catalogs, Metal, ARKit, UIKit or device services. |
| Liquid Glass | `.glassEffect` with `.regular`, `.clear`, `.identity`, tint and interaction; `.glass`, `.glass(_:)` and `.glassProminent` buttons; `GlassEffectContainer`, `glassEffectUnion`, `glassEffectID`, and `.matchedGeometry`, `.materialize` and `.identity` transitions | Original approximation of iOS 26 optics and timing. Navigation buttons, bottom toolbars and tab bars use glass. Clipped, masked or transformed children can render separately. Custom paths, missing WebGL2, groups above 32 lenses and large patches (over 4096 px per side or 8 MP) use Canvas without refraction. |
| Typography | Dynamic Type from `xSmall` through `accessibility5`, local range constraints, `@Environment(\.dynamicTypeSize)` | Approximate semantic font curves. Explicit point sizes remain fixed. |

Unimplemented Swift symbols normally fail at compile time. There is no generated replacement screen. For exact rendering and Apple framework behavior, check the original files in Xcode.

## Verify

Only the test suite requires Node.js (22 or newer, tested with 26). Run `node --test tests/*.mjs` on Linux with the toolchains above. The CLI tests exercise real builds in headless Chrome: previews, observation, animation, gestures, hit targets, navigation, scrolling, input, assets, screenshots, replay and rebuild recovery. The visual tests build their fixtures with `./bloodtest export`.

### Check visual regressions against Apple SwiftUI

`node --test tests/parity.mjs` compares 500 browser renders against Apple SwiftUI. `tests/parity/ios/` contains the original five screens: stacks, Canvas, Counter and two Solstice states.

`tests/parity/matrix/` covers 121 scenes at four sizes (390 × 844, 844 × 390, 820 × 1180 and 1180 × 820 points), plus three portrait phone screens: an activity dashboard, a music player and a boarding pass. The 484 size comparisons cover layout proposals, grids, adaptive views, compositing, transforms, controls, gradients, paths and typography. These are sized hosting views on one iOS simulator, not four device models.

`tests/parity/glass/` adds eight 320 × 240 pt crops of the iOS compositor, including the no-effect control. The glass tests explicitly enable Chromium's SwiftShader software driver for trusted fixtures and require the shader to run. Normal previews don't enable those flags. `tests/rendering.mjs` also exercises pointer feedback, merging, unions and animated layout with WebGL disabled.

Linux needs no Mac connection. The suite checks the source hashes before building and saves `<view>.browser.png` and `<view>.diff.png` under `.build/parity/`. In the full-resolution difference image, black means identical and brighter pixels mean larger color differences.

**All 500 comparisons must stay below 1% normalized RGB error.** The matrix limits `LayoutScene` and `LayerScene` to 0.60% so that wide surfaces still catch small shifts. Other matrix cases have a 0.95% limit. Individual limits for the original five screens and the glass scenes range from 0.5% to 0.95%. These static checks do not measure native interaction or animation timing.

For reproducible typography on Debian, install `fonts-freefont-ttf` before launching Chrome. BloodTest uses the Apple system font on Apple platforms. Elsewhere it approximates default printable ASCII with measured spacing at text and display sizes, original geometric letterforms and local fonts. Other scripts use the browser's text shaping. Font availability and rasterization affect scores, especially for Counter. No Apple fonts are bundled.

The score compares 4 × 4 point tiles to reduce font rasterization noise. It sums the absolute differences in each tile's red, green and blue totals and divides by the combined distance of both images from white. Shared white margins cannot hide a mismatch. A blank browser screen scores 100%. This is **not** the percentage of pixels that differ. Review the images before changing limits in `tests/parity.mjs` and lower them as fidelity improves.

### Refresh references on a Mac

On Apple Silicon with Xcode and one booted iPhone simulator, run `bash tests/simulator.sh --record-parity`. This explicitly replaces the native PNGs, source hashes and runtime metadata. The test app hosts each SwiftUI view in light mode with a fixed 390 × 844 point proposal at 2×, including 47 pt top and 34 pt bottom insets. It excludes OS chrome. Review the new captures and rerun the Linux suite before including them with a fixture change. Never refresh references from the browser or to clear a renderer regression.

Run `bash tests/simulator.sh --record-matrix` separately to capture the four-size matrix. For glass, boot an iPhone 17 Pro simulator in portrait on iOS 26.5 with default accessibility settings. Run `bash tests/simulator.sh --record-glass` and leave the simulator untouched as each scene launches. The script crops the center of each `simctl` screenshot and downsamples from 3× to 2× in sRGB. The same source-hash and review rules apply.

For the native smoke test, `bash tests/simulator.sh` compiles and installs all seven examples and opens Counter. Use an iOS 26+ SDK and simulator for Luma. Run `xcrun simctl launch booted local.preview.Luma` to open it, or replace `Luma` with `Prism`, `FrostRush`, `Solstice`, `Library` or `Updraft`.

## License

BloodTest is available under the [MIT License](LICENSE).
