# Local Voice - development handoff

Last checked: 2026-12-28. This is a snapshot, not a live release status. Read `README.md` for user instructions. Keep the code, UI, tests, and docs in English. Update this note when a release ships or a design decision changes. Never include API keys, personal paths, recordings, or real dictation text.

## Start here

1. Check `git status --short --branch`, `gh run list --limit 5`, and `gh release list`. A tag alone does not mean the binary is available.
2. The [first main build](https://github.com/chasingrainbows/claude-local-voice/actions/runs/52186874298) failed on Rust 1.100.1 with `clippy::chunks_exact_to_as_chunks`. The patch for `0.1.1` uses `as_chunks::<2>()` in `pcm_test` and rejects incomplete frames. Local formatting, strict Clippy, tests, and release builds passed on Rust 1.93.1 and 1.100.1.
3. The [original tag build](https://github.com/chasingrainbows/claude-local-voice/actions/runs/52186918513) uses the old commit `22b1aee`. Keep `v0.1.0` unchanged. Check the new main build before publishing `v0.1.1`. The maintainer handles commits, tags, and pushes. Keep versions in `Cargo.toml`, `Cargo.lock`, `.claude-plugin/plugin.json`, `native/setup.sh`, and `native/run.sh` in sync.
4. After publication, test the matching marketplace build in a clean profile. Verify the download, checksum, signature, and transcription using synthetic speech. A local helper already on the machine can hide a broken release.

## What the product must preserve

Local Voice brings hold-to-talk to the Claude Code terminal with an API provider, including a different model selected in CC Switch. No Claude.ai sign-in is required for speech. The target is Apple Silicon, macOS 14+, Claude Code 2.1.354+. The repository is `chasingrainbows/claude-local-voice`; the plugin and command use `local-voice` because `claude-` is a reserved plugin prefix.

- A tap types a space. Hold Space to record, release to insert at the caret, Escape to cancel. Never submit automatically. Preserve text on both sides of the caret. Never replace a real user edit with a late result.
- No global keyboard hooks, simulated keystrokes, clipboard, speech service, saved audio, or separate transcript history. Only preferences persist in the mod store. Text in the editor and sent prompts are subject to host and provider settings.
- Use one pinned level meter below the draft. Above it, show the live preview, not a second meter. Virtual markers work only in a nonempty prompt. For an empty prompt, use the preview row, not the cached `Placeholder`. Keep the indicator visible during model output.
- Language defaults to `auto`. For short Russian prompts, `language ru` worked better in manual testing. A vocabulary hint can help with English identifiers. Do not force a language for every user.

## Where changes belong

- `hooks/register.tsx`: terminal events, `/local-voice`, status, preview, and draft I/O. `hooks/controller.ts`: capture lifecycle, timers, cancellation, insertion, and `/local-voice status`. `hooks/voice.ts`: hold detection, draft comparison, language codes, and JSON frame parsing.
- `src/main.rs`: JSON lines over stdin/stdout, hold watchdog, and worker lifecycle. `src/audio.rs`: CPAL input and mono resampling to 16 kHz. `src/transcription.rs`: whisper-rs, Metal, and quiet speech handling. The microphone closes before final decoding. Only the model stays warm for 45 seconds. Never renew the microphone lease without fresh key repeats.
- `native/`: launcher, setup, macOS usage description, and binary checks. `.github/workflows/release.yml`: build on macOS, publish the arm64 binary and SHA-256 on version tags. The plugin and the Rust binary are separate installations.

## Regression checks

The last local run passed 21 plugin tests, 3 Rust tests, type checking, and plugin validation. The GitHub marketplace install passed in a separate profile. These checks do not prove microphone access, physical key repeat, or release installation.

Run the checks in `README.md` from this repository. For a local Rust change, rebuild and run `bash native/setup.sh --local target/release/local-voice` before testing. For a mod change, test the working tree with `claude --plugin-dir "$PWD"` in an isolated profile. Do not edit the marketplace cache or load two copies of the plugin. A normal user-scope install does not follow edits to this checkout.

Manual checks: try `/local-voice demo` first. Then test a real hold, a second hold within 45 seconds, Escape, a middle-of-draft insertion, and dictation during a running turn. Test both a blank draft and a draft with text. Check `/local-voice status` after a failure, without asking for the recording.

Keep coverage for batched Space repeats, cursor drift, terminal redraws, and late results. Retry only an explicit `no_composer` refusal. An `unanswered` fill may have succeeded. Do not retry it or type through a dialog.
