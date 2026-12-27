use anyhow::{Context, Result, ensure};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use rubato::{FftFixedInOut, Resampler};
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver};

pub const RATE: usize = 16000;
pub const MAX_SECONDS: usize = 60;

pub struct Microphone {
    _stream: cpal::Stream,
    pub rate: usize,
    input: Receiver<Vec<f32>>,
    failed: Arc<AtomicBool>,
}

impl Microphone {
    pub fn open() -> Result<Self> {
        let device = cpal::default_host()
            .default_input_device()
            .context("No input device")?;
        let format = device.default_input_config()?;
        let channels = usize::from(format.channels());
        let rate = format.sample_rate().0 as usize;
        ensure!(
            channels > 0 && rate > 0 && rate <= 384000,
            "Unsupported input format"
        );
        let (sender, input) = mpsc::sync_channel(128);
        let failed = Arc::new(AtomicBool::new(false));
        let overflow = failed.clone();
        let error = failed.clone();
        // Core Audio delivers interleaved floats. Never wait for decoding in this callback.
        let stream = device.build_input_stream(
            &format.into(),
            move |data: &[f32], _| {
                let mono = data
                    .chunks_exact(channels)
                    .map(|frame| frame.iter().sum::<f32>() / channels as f32)
                    .collect();
                if sender.try_send(mono).is_err() {
                    overflow.store(true, Ordering::Relaxed);
                }
            },
            move |_| error.store(true, Ordering::Relaxed),
            None,
        )?;
        stream.play()?;
        Ok(Self {
            _stream: stream,
            rate,
            input,
            failed,
        })
    }

    pub fn drain(&self, out: &mut Vec<f32>) -> Result<f32> {
        ensure!(!self.failed.load(Ordering::Relaxed), "Microphone stopped");
        let start = out.len();
        for chunk in self.input.try_iter() {
            ensure!(
                out.len() + chunk.len() <= self.rate * MAX_SECONDS,
                "Audio limit"
            );
            out.extend(chunk);
        }
        Ok(peak(&out[start..]))
    }
}

pub fn peak(samples: &[f32]) -> f32 {
    samples.iter().map(|x| x.abs()).fold(0., f32::max)
}

pub fn resample(samples: &[f32], rate: usize) -> Result<Vec<f32>> {
    if rate == RATE {
        return Ok(samples.to_vec());
    }
    let mut fft = FftFixedInOut::<f32>::new(rate, RATE, 1024, 1)?;
    let count = samples.len() * RATE / rate;
    let delay = fft.output_delay();
    let block = fft.input_frames_next();
    let mut output = Vec::with_capacity(count + delay + block);
    for chunk in samples.chunks(block) {
        output.extend_from_slice(&fft.process_partial(Some(&[chunk]), None)?[0]);
    }
    while output.len() < count + delay {
        output.extend_from_slice(&fft.process_partial::<&[f32]>(None, None)?[0]);
    }
    Ok(output[delay..delay + count].to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn preserves_duration_and_last_block() {
        for rate in [16000, 44100, 48000, 96000] {
            let mut input = vec![0.; rate + 55];
            input[rate - 80..].fill(0.5);
            let output = resample(&input, rate).unwrap();
            assert_eq!(output.len(), input.len() * RATE / rate);
            assert!(peak(&output[RATE - 8..]) > 0.3);
        }
    }
}
