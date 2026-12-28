<h1 align="center"><img src=".claude-plugin/icon.png" alt="" width="42" height="42" align="absmiddle"> Local Voice for Claude Code</h1>

<p align="center">Hold <kbd>Space</kbd> to talk. Release to edit. Keep your API provider.</p>

<p align="center">
  <a href="https://github.com/chasingrainbows/claude-local-voice/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/chasingrainbows/claude-local-voice?style=flat-square&amp;color=bff779"></a>
  <a href="https://github.com/chasingrainbows/claude-local-voice/actions/workflows/release.yml"><img alt="Build status" src="https://github.com/chasingrainbows/claude-local-voice/actions/workflows/release.yml/badge.svg?branch=main"></a>
  <a href="#quick-start"><img alt="macOS 14+ on Apple Silicon" src="https://img.shields.io/badge/macOS_14%2B-Apple_Silicon-303a49?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-bff779?style=flat-square"></a>
</p>

<p align="center">
  <a href="#quick-start">Install the plugin</a> ·
  <a href="https://github.com/chasingrainbows/claude-local-voice/releases/latest/download/local-voice-aarch64-apple-darwin">Download the macOS ARM64 binary</a> ·
  <a href="https://github.com/chasingrainbows/claude-local-voice/releases/latest/download/local-voice-aarch64-apple-darwin.sha256">SHA-256</a>
</p>

Using Claude Code with an API key or [CC Switch](https://github.com/farion1231/cc-switch) and missing `/voice`? Local Voice runs Whisper on your Mac and puts your words directly into the prompt. No speech API, clipboard, or audio files. You decide when to send.

### Example: type the function name, say the rest

1. Type `Review retryPayment().` in the prompt.
2. Hold <kbd>Space</kbd> and say, “Could two retries charge the same card twice?”
3. Release <kbd>Space</kbd> and review the text at your cursor. Edit it or hold Space again to add more.

Press <kbd>Esc</kbd> during recording to cancel. Press <kbd>Enter</kbd> when you're ready to send.

## Quick start

Apple Silicon · macOS 14 or later · Claude Code CLI 2.1.354 or later. This experimental plugin runs in the interactive terminal. Leave built-in voice dictation off.

### 1. Install in Claude Code

```text
/plugin install local-voice --marketplace chasingrainbows/claude-local-voice
```

Confirm the marketplace. Choose user scope for all projects. Restart the CLI if `/local-voice` doesn't appear.

<details>
<summary>Install from a shell instead</summary>

```sh
claude plugin install local-voice --marketplace chasingrainbows/claude-local-voice
```

</details>

### 2. Download the speech engine

```text
/local-voice setup
```

Setup downloads the matching macOS binary (about 3.3 MB) and [Whisper large-v3-turbo](https://huggingface.co/ggerganov/whisper.cpp) (1.62 GB). Run it once after installing or updating. It reuses a verified model. No manual download, Rust, Python, or Homebrew required.

<details>
<summary>Already downloaded the binary? Verify it or install it from a checkout</summary>

The binary is the speech engine, not a standalone dictation app. You still need the plugin and model. The links at the top point to the latest release. For an older plugin, choose the [matching release](https://github.com/chasingrainbows/claude-local-voice/releases) instead.

Save the binary and its `.sha256` file in the same folder. From that folder, verify the download:

```sh
shasum -a 256 -c local-voice-aarch64-apple-darwin.sha256
```

If the check reports `OK`, you can use the downloaded binary instead of running `/local-voice setup`. From a checkout of the same release, assuming the files are in your Downloads folder:

```sh
binary="$HOME/Downloads/local-voice-aarch64-apple-darwin"
chmod u+x "$binary"
bash native/setup.sh --local "$binary"
```

The script installs the helper and checks or downloads the model. For a local build, see [Build from source](#build-from-source).

</details>

### 3. Hold Space and speak

```text
/local-voice on
```

Wait for `Listening`, then speak. If macOS asks for microphone access, allow it and try another hold. A preview appears above the prompt. Release to insert the final text at your cursor. A quick tap still types a space.

To test the gesture without a microphone, run `/local-voice demo`. Hold Space to insert `Local voice test.` Clear the text, then run `/local-voice on` to return to dictation.

## Why I built this

I use Claude Code as my terminal interface and CC Switch to choose which model answers my requests. Sometimes that model isn't Claude. I missed being able to hold Space and talk through a problem without changing my API setup.

Claude Code's [built-in `/voice`](https://code.claude.com/docs/en/voice-dictation) requires an active Claude.ai sign-in. It isn't available with a direct API key. Local Voice handles dictation before you submit the prompt, so it works independently of your model choice. CC Switch is optional.

| | Built-in `/voice` | Local Voice |
| --- | --- | --- |
| Hold Space to dictate into the draft | Yes | Yes |
| Works with direct API key authentication | No | Yes |
| Speech recognition | Hosted service | On your Mac, using Metal |
| Platforms | macOS, Linux, Windows | macOS on Apple Silicon |

Local Voice has no per-minute charge. Your usual model usage still applies when you send a prompt. See [Privacy](#privacy) for what stays on your Mac.

## Languages and technical terms

If you usually speak Russian but use English library names, try these two commands:

```text
/local-voice language ru
/local-voice vocabulary TypeScript, PostgreSQL, useEffect, GraphQL
```

Choosing a language skips automatic detection and can help with short prompts. Vocabulary is a hint, not a replacement rule. For exact paths and identifiers, type them first and dictate around them. Use `/local-voice language auto` to switch back. Auto detects the main language of each recording, not each word.

## Commands

| Command | What it does |
| --- | --- |
| `/local-voice setup` | Install or update the helper and check the model. |
| `/local-voice on` | Enable hold-to-talk. New sessions remember your choice. |
| `/local-voice off` | Disable dictation and unload the idle helper. |
| `/local-voice demo` | Test the gesture without a microphone. Exit with `on` or `off`. |
| `/local-voice language en` | Set the language. Replace `en` with `ru`, `uk`, `de`, `ja`, `auto`, or another supported code. |
| `/local-voice languages` | List supported codes. |
| `/local-voice vocabulary <words>` | Replace the vocabulary hint, up to 512 characters. Use `clear` to remove it. |
| `/local-voice settings` | Show the mode, language, and vocabulary. |
| `/local-voice status` | Show the last outcome in this session without displaying the transcript. |

## Privacy

The Rust helper opens the default microphone for each hold. When you release Space, the stream closes. The plugin keeps the model in memory for 45 seconds so the next recording can start faster. It does not keep the microphone open between recordings.

Audio stays in memory on your Mac. Local Voice does not upload it, write recordings to disk, or keep a transcript database. Dictation works offline after setup. Sending a prompt to a remote model still requires a connection.

The preview and draft are text inside Claude Code. Other installed hooks, terminal scrollback, and host logging may see that text. Once you press Enter, your usual Claude Code history and provider settings apply. The plugin saves your preferences, including vocabulary. Don't put secrets in your vocabulary.

Setup checks the helper against the SHA-256 file from the same GitHub release and the model against a fixed SHA-256. A release checksum detects corruption, not a compromised publisher. The helper is ad-hoc signed, not notarized.

## Troubleshooting

| Symptom | What to try |
| --- | --- |
| Holding Space just types spaces | Enable key repeat in macOS Keyboard settings and try `/local-voice demo`. Some terminals combine key events. |
| The microphone stays silent | Check System Settings > Privacy & Security > Microphone for your terminal. Check the default input and its volume. Local Voice doesn't need Accessibility or Input Monitoring access. |
| The preview appears but the draft stays empty | Run `/local-voice status`. Avoid typing or moving the cursor while the final text is being processed. A real edit cancels the pending result. |
| Recognition is slow or picks the wrong language | Set your main language instead of `auto`. The first recording after an idle period also loads the model. |

The terminal reports key repeats rather than key release. Local Voice looks for four consecutive Space edits with rapid repeats, then treats a 180 ms pause as release. Very fast manual taps can look like a hold. One recording runs at a time. Previews show recent speech only. At 60 seconds the helper stops and discards the recording, so split longer prompts into several holds.

## Build from source

Use Xcode Command Line Tools, CMake, and a current stable Rust toolchain. In the repository root:

```sh
export MACOSX_DEPLOYMENT_TARGET=14.0 GGML_NATIVE=OFF
cargo build --release --locked
bash native/check-binary.sh target/release/local-voice
bash native/setup.sh --local target/release/local-voice
claude --plugin-dir "$PWD"
```

Local setup uses your binary instead of GitHub Releases. It checks or downloads the model. Start with `/local-voice demo`, then `/local-voice on`. Skip `/local-voice setup` if you want to keep your local build.

### Check a change

```sh
cargo fmt --check
cargo test --release --locked
cargo clippy --locked --release --all-targets -- -D warnings
claude plugin validate .
claude plugin test .
```

After an interactive plugin load generates the local types, run `tsc -p .`. Test a normal tap, a hold in the middle of a draft, Escape during a hold, and a real utterance on the target terminal. Automated tests do not check macOS microphone permission or physical key repeat.

### Releases

GitHub Actions checks the Rust build on macOS and publishes the arm64 binary and its checksum for a matching version tag such as `v0.1.0`. Keep the version in the plugin manifest, Cargo package, lockfile, setup script, and launcher in sync. The binary includes whisper.cpp with Metal support. Model weights are downloaded separately.

## Uninstall

Run `/local-voice off`, uninstall the plugin in `/plugin`, and close other sessions using it. Move `$HOME/Library/Application Support/claude-local-voice` to the Trash to remove the model and installed helper versions.

[MIT license](LICENSE). Local Voice is an independent project, not an official Anthropic or CC Switch plugin.
