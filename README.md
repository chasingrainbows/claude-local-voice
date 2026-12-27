# Local Voice for Claude Code

Hold <kbd>Space</kbd> to dictate in Claude Code, even when you use a different model through [CC Switch](https://github.com/farion1231/cc-switch). Your Mac handles speech. Your API provider handles the prompt.

[Quick start](#quick-start) · [Build from source](#build-from-source) · [Commands](#commands) · [Privacy](#privacy)

## Why I built this

I use Claude Code as my terminal interface and CC Switch to choose which model answers my requests. Sometimes that model isn't Claude. I wanted to keep one feature I missed with my API setup: holding Space to talk through a problem instead of typing it all out.

Claude Code's [built-in `/voice`](https://code.claude.com/docs/en/voice-dictation) requires an active Claude.ai sign-in. It isn't available with a direct API key. Local Voice brings the same hold-to-talk gesture to the prompt without changing your provider, API key, or model. You don't need CC Switch to use it.

## Type the exact parts. Say the rest.

Say you're reviewing a pull request. Type the function name, hold <kbd>Space</kbd>, and explain what you want to check:

```text
You type     ❯ Review refreshSession().
You say        Check what happens when two requests try to refresh the same token.
               Write a failing test before changing the implementation.
```

Release <kbd>Space</kbd>. The words land at your cursor, ready to edit:

```text
❯ Review refreshSession(). Check what happens when two requests try to refresh
  the same token. Write a failing test before changing the implementation.
```

Hold Space again to add a thought. Press <kbd>Esc</kbd> to cancel a recording. Only <kbd>Enter</kbd> sends the prompt.

- No separate speech API, subscription, or per-minute charge. Your normal model usage still applies.
- No clipboard, global keyboard shortcuts, or simulated keystrokes. The plugin writes directly to the Claude Code draft.
- No audio files or separate dictation history. Whisper runs on your Mac with Metal acceleration.
- One multilingual model. Set your main language and give Whisper a list of technical terms to help it spell them.

## Quick start

You need an Apple Silicon Mac, macOS 14 or later, and Claude Code CLI 2.1.354 or later. Leave built-in voice dictation off. The plugin is experimental and runs only in the interactive terminal.

These steps use the [published release](https://github.com/chasingrainbows/claude-local-voice/releases). If the matching release isn't available yet, [build from source](#build-from-source).

### 1. Install the plugin

In Claude Code:

```text
/plugin install local-voice --marketplace chasingrainbows/claude-local-voice
```

Confirm the marketplace, then choose user scope to use Local Voice across projects. Restart the CLI if the command doesn't appear.

<details>
<summary>Install from a shell instead</summary>

```sh
claude plugin install local-voice --marketplace chasingrainbows/claude-local-voice
```

</details>

### 2. Download the helper and model

```text
/local-voice setup
```

Run this once after installing or updating. Setup downloads the macOS arm64 helper from GitHub Releases and [Whisper large-v3-turbo](https://huggingface.co/ggerganov/whisper.cpp) from Hugging Face (1.62 GB). It reuses an existing model if its checksum matches. You don't need Rust, Python, or Homebrew for a published release.

### 3. Start talking

```text
/local-voice on
```

Hold <kbd>Space</kbd> in the prompt. When you see `Listening`, speak. Allow microphone access if macOS asks, then try another hold. A preview appears above the prompt. Release to insert the final text. A quick tap still types a space.

Want to check your keyboard first? Run `/local-voice demo`. Holding Space inserts `Local voice test.` without opening the microphone. Clear the test text and run `/local-voice on` to start real dictation.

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
