# Using BloodTest from a coding agent

## Preview an existing app

- Keep BloodTest in a separate checkout outside the app. Run commands from the BloodTest root with an absolute path to the app. Don’t edit the app, inject an entry point or replace an unsupported API just to make a preview work.
- Only build trusted inputs. SwiftPM evaluates manifests on the host and can download dependencies. The app can make network requests. Use test data and avoid controls that could change real accounts or data.
- Follow [Linux setup](README.md#install-the-toolchains) for Swift, the matching Wasm SDK, Blood and native build dependencies. `./bloodtest` builds the CLI on first use. Only the repository tests need Node.js. `check` compiles without Chrome. `run` also needs Chrome or Chromium (`CHROME_PATH` if not on PATH).
- Use `./bloodtest --help` for syntax and `./bloodtest capabilities --json` for the API inventory. A listed name doesn’t guarantee support for every overload.

## Select the input

- Set `INPUT` to the absolute path of a standalone `.swift` file, a source directory for sibling types and assets, or a `Package.swift` or `.xcodeproj` for project membership. Choose the project inside a workspace. Xcode project discovery needs `plutil` on PATH.
- Run `./bloodtest check "$INPUT" --json` before starting a browser. A successful check only proves the input compiled and linked.
- Check `files`, `modules` and `previews`. If targets are ambiguous, pass `--target NAME` to both `check` and `run`. To open a specific `#Preview`, pass `--preview` with its exact name or 1-based index. For a view-only input without a preview, `--root` takes an accessible type with a zero-argument initializer.

## Run and verify

- `run` stays alive. Start it in a separate process and read the JSON lines without waiting for the process to exit. Use a unique `--session` name for each task and repeat it on every session command. Sessions are shared across checkouts for the same OS user.
- This example uses a bundled view. For the user’s app, substitute the checked input and selection flags, then choose a control from `inspect`.

```sh
./bloodtest check examples/Solstice.swift --json
./bloodtest run examples/Solstice.swift --preview 'After dark' --session sky --watch --json
```

- Wait for a build record with `buildId` and no `error`. In another shell, inspect `texts`, `controls`, `missingAssets` and `missingSymbols`. Prefer a unique label or accessibility identifier over a generated `view-N` ID.

```sh
./bloodtest inspect --session sky --json
./bloodtest tap 'Watch sunrise' --session sky --json
./bloodtest inspect --session sky --json
```

- Verify an observable change. Here `After dark` becomes `Golden hour` and the button becomes `Watch sunset`. For a settled screenshot, poll `inspect` until `animating` is false, with a timeout for repeating animations.

```sh
./bloodtest screenshot --session sky --output .build/sky.png --json
```

- Check the screenshot command succeeded and its `buildId` matches the inspected state. Open the PNG and crop out private source or data before sharing it. Report the interaction and any missing assets or unsupported features. Browser results don’t verify native iOS behavior.
- Stop your session with `./bloodtest stop --session sky --json` unless the user requested a live preview. Each browser has independent state. Use [replay](README.md#replay-and-export) to reproduce actions. The URL is local to the running host and expires on rebuild, another replay or shutdown. Don’t publish the server or exported HTML without permission; both expose source.

## Recover from failures

- Check exit status and `error` on one-shot commands. Read `diagnostics` for the file, line and message. `unsupported` identifies a known compatibility gap. `swift` can also mean a missing overload. For `tool`, check the message for missing tools, input selection or session errors. If necessary, isolate setup problems with `./bloodtest check examples/Counter.swift --json`.
- A watched build can fail while the server keeps running. Discard stale results and wait for a new successful `buildId` after a source change. Reinspect before acting. If the requested screen can’t run, report the blocker rather than presenting a bundled example as the user’s app.

## Changing BloodTest itself

- Run `node --test tests/*.mjs` for runtime changes. For rendering changes, inspect the browser and diff PNGs under `.build/parity/` against `tests/parity/`. Follow the [native capture procedure](README.md#refresh-references-on-a-mac) for changed fixtures. Never replace native references with browser output or raise limits to hide a regression.
