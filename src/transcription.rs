use crate::audio::{RATE, peak, resample};
use anyhow::Result;
use std::path::Path;
use whisper_rs::{FullParams, SamplingStrategy, WhisperContext, WhisperContextParameters};

pub struct Options {
    pub language: String,
    pub vocabulary: String,
}

impl Options {
    pub fn valid(&self) -> bool {
        self.vocabulary.len() <= 2048
            && !self.vocabulary.contains('\0')
            && self.language.len() <= 4
            && self.language.bytes().all(|b| b.is_ascii_lowercase())
            && (self.language == "auto" || whisper_rs::get_lang_id(&self.language).is_some())
    }
}

// A low macOS input gain can leave real speech below -54 dBFS. Keep the
// signal shape and cap gain at 20 dB. Do not amplify digital silence.
fn prepare(samples: &[f32], rate: usize) -> Result<Vec<f32>> {
    if samples.len() < rate / 5 || peak(samples) < 0.0001 {
        return Ok(Vec::new());
    }
    let mut pcm = resample(samples, rate)?;
    let gain = (0.08 / peak(&pcm)).clamp(1.0, 10.0);
    for value in &mut pcm {
        *value *= gain;
    }
    if pcm.len() < RATE {
        pcm.resize(RATE, 0.0);
    }
    Ok(pcm)
}

pub struct Decoder(WhisperContext);
impl Decoder {
    pub fn load(path: &Path) -> Result<Self> {
        whisper_rs::install_logging_hooks();
        let mut params = WhisperContextParameters::default();
        params.use_gpu(true);
        Ok(Self(WhisperContext::new_with_params(path, params)?))
    }
    pub fn decode(&self, samples: &[f32], rate: usize, opts: &Options) -> Result<String> {
        let pcm = prepare(samples, rate)?;
        if pcm.is_empty() {
            return Ok(String::new());
        }
        let mut p = FullParams::new(SamplingStrategy::Greedy { best_of: 1 });
        p.set_language(Some(&opts.language));
        p.set_translate(false);
        p.set_no_context(true);
        p.set_print_progress(false);
        p.set_print_special(false);
        p.set_print_realtime(false);
        p.set_print_timestamps(false);
        p.set_temperature_inc(0.0);
        if !opts.vocabulary.is_empty() {
            p.set_initial_prompt(&opts.vocabulary);
        }
        let mut state = self.0.create_state()?;
        state.full(p, &pcm)?;
        let mut text = String::new();
        for segment in state.as_iter() {
            if segment.no_speech_probability() < 0.8 {
                text.push_str(&segment.to_str_lossy()?);
            }
        }
        Ok(text.trim().to_owned())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_quiet_input_but_skips_silence_and_short_taps() {
        let quiet: Vec<_> = (0..48000)
            .map(|i| (i as f32 * 0.05).sin() * 0.0015)
            .collect();
        let signal = prepare(&quiet, 48000).unwrap();
        assert_eq!(signal.len(), RATE);
        assert!((0.01..0.02).contains(&peak(&signal)));
        assert!(prepare(&[0.0; RATE], RATE).unwrap().is_empty());
        assert!(prepare(&[0.5; 1600], RATE).unwrap().is_empty());
    }
    #[test]
    fn checks_language_and_prompt_before_ffi() {
        for code in ["auto", "ru", "en", "be", "zh", "de"] {
            let mut o = Options {
                language: code.into(),
                vocabulary: String::new(),
            };
            assert!(o.valid());
            o.vocabulary.push('\0');
            assert!(!o.valid());
        }
        assert!(
            !Options {
                language: "none".into(),
                vocabulary: String::new()
            }
            .valid()
        );
    }
}
