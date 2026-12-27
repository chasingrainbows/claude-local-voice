//! Only the model stays warm between holds. Audio never leaves this process.
mod audio;
mod transcription;

use anyhow::{Context, Result, bail, ensure};
use audio::{MAX_SECONDS, Microphone, RATE};
use std::io::{self, BufRead, Read, Write};
use std::path::PathBuf;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
use std::thread;
use std::time::{Duration, Instant};
use transcription::{Decoder, Options};

fn emit(kind: &str, text: &str) -> Result<()> {
    let mut pipe = io::stdout().lock();
    let event = serde_json::json!({"type":kind,"text":text});
    writeln!(pipe, "{event}")?;
    pipe.flush()?;
    Ok(())
}

enum Control {
    Hold,
    Stop,
}

fn controls() -> Receiver<Control> {
    let (sender, receiver) = mpsc::sync_channel(8);
    thread::spawn(move || {
        for line in io::stdin().lock().lines() {
            match line.as_deref() {
                Ok("hold") => {
                    if sender.send(Control::Hold).is_err() {
                        break;
                    }
                }
                Ok("stop") => {
                    let _ = sender.send(Control::Stop);
                    break;
                }
                _ => break,
            }
        }
    });
    receiver
}

// Release the device immediately on stop, even during slow model loading or decoding.
fn dictate(path: PathBuf, opts: Options, cached: Option<Decoder>) -> Result<(Decoder, String)> {
    let input = controls();
    let mic = Microphone::open()
        .context("Check microphone access for your terminal in System Settings.")?;
    let rate = mic.rate;
    let (work, requests) = mpsc::sync_channel::<(bool, Vec<f32>)>(0);
    let worker = thread::spawn(move || -> Result<(Decoder, String)> {
        let decoder = match cached {
            Some(decoder) => decoder,
            None => {
                Decoder::load(&path).context("Cannot load the model. Run /local-voice setup.")?
            }
        };
        for (final_pass, samples) in requests {
            let text = decoder
                .decode(&samples, rate, &opts)
                .context("Speech recognition failed.")?;
            if final_pass {
                return Ok((decoder, text));
            }
            emit("partial", &text)?;
        }
        bail!("Recording cancelled.")
    });
    emit("recording", "")?;
    let start = Instant::now();
    let mut last_hold = start;
    let mut preview = start;
    let mut level = start;
    let mut samples = Vec::new();
    let mut peak = 0.0_f32;
    loop {
        let control = input.recv_timeout(Duration::from_millis(40));
        match control {
            Ok(Control::Hold) => last_hold = Instant::now(),
            Err(RecvTimeoutError::Disconnected) => bail!("Recording cancelled."),
            Err(RecvTimeoutError::Timeout) | Ok(Control::Stop) => (),
        }
        ensure!(
            start.elapsed().as_secs() < MAX_SECONDS as u64,
            "Recording limit reached (60 seconds)."
        );
        ensure!(
            last_hold.elapsed() < Duration::from_secs(2),
            "Recording stopped: no key signal."
        );
        peak = peak.max(
            mic.drain(&mut samples)
                .context("Microphone input failed.")?,
        );
        if matches!(control, Ok(Control::Stop)) || worker.is_finished() {
            break;
        }
        if level.elapsed() >= Duration::from_millis(140) {
            let count = (peak.sqrt() * 12.0).round().clamp(0.0, 8.0) as usize;
            emit(
                "level",
                &format!("{}{}", "▰".repeat(count), "▱".repeat(8 - count)),
            )?;
            level = Instant::now();
            peak = 0.0;
        }
        if preview.elapsed() >= Duration::from_millis(1500) {
            // Never queue previews. Show only the latest few seconds during long holds.
            let tail = &samples[samples.len().saturating_sub(8 * rate)..];
            let _ = work.try_send((false, tail.to_vec()));
            preview = Instant::now();
        }
    }
    drop(mic);
    ensure!(
        !samples.is_empty(),
        "No audio. Check microphone access and hold Space again."
    );
    ensure!(
        samples.len() >= rate / 5,
        "Recording too short. Wait for Listening before speaking."
    );
    ensure!(
        audio::peak(&samples) >= 0.0001,
        "No input signal. Check the selected microphone and input volume."
    );
    let sent = work.send((true, samples));
    drop(work);
    let result = worker
        .join()
        .map_err(|_| anyhow::anyhow!("Decoder stopped."))??;
    ensure!(sent.is_ok(), "Decoder unavailable.");
    Ok(result)
}

// Test mode accepts signed little-endian 16 kHz mono samples, never a microphone.
fn pcm_test(path: PathBuf, language: String) -> Result<()> {
    let opts = Options {
        language,
        vocabulary: String::new(),
    };
    ensure!(opts.valid(), "Invalid language.");
    let mut bytes = Vec::new();
    let limit = MAX_SECONDS * RATE * 2;
    io::stdin().take(limit as u64 + 1).read_to_end(&mut bytes)?;
    let (frames, remainder) = bytes.as_chunks::<2>();
    ensure!(
        !frames.is_empty() && bytes.len() <= limit && remainder.is_empty(),
        "Invalid PCM input."
    );
    let samples: Vec<_> = frames
        .iter()
        .map(|&frame| f32::from(i16::from_le_bytes(frame)) / 32768.0)
        .collect();
    let text = Decoder::load(&path)
        .context("Cannot load the model.")?
        .decode(&samples, RATE, &opts)
        .context("Speech recognition failed.")?;
    emit("final", &text)
}

fn run() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    let Some(path) = args.first().map(PathBuf::from) else {
        bail!("Expected a model path.")
    };
    ensure!(path.is_file(), "Missing model. Run /local-voice setup.");
    match args.as_slice() {
        [_, flag, language] if flag == "--pcm" => pcm_test(path, language.clone()),
        [_] => {
            let mut model = None;
            loop {
                // The host closes stdin after 45 seconds of inactivity. No device is
                // open while waiting. The previous audio and options have been dropped.
                let mut line = String::new();
                if io::stdin().lock().take(8192).read_line(&mut line)? == 0 {
                    return Ok(());
                }
                ensure!(line.ends_with('\n'), "Missing start frame.");
                let frame: serde_json::Value =
                    serde_json::from_str(&line).context("Invalid start frame.")?;
                let options = Options {
                    language: frame["language"]
                        .as_str()
                        .context("Missing language.")?
                        .to_owned(),
                    vocabulary: frame["vocabulary"]
                        .as_str()
                        .context("Missing vocabulary.")?
                        .to_owned(),
                };
                ensure!(options.valid(), "Invalid language or vocabulary.");
                let (decoder, text) = dictate(path.clone(), options, model.take())?;
                model = Some(decoder);
                emit("ready", "")?;
                emit("final", &text)?;
            }
        }
        _ => bail!("Unexpected arguments."),
    }
}

fn main() -> std::process::ExitCode {
    match run() {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(err) => {
            // Only report the top-level message, never raw samples or input frames.
            let _ = emit("error", &err.to_string());
            std::process::ExitCode::FAILURE
        }
    }
}
