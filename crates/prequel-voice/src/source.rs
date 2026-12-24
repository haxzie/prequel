//! Reading a recorded track back as plain mono samples.
//!
//! `AVAssetReader` does the decode and the resample: the output settings ask
//! for 32-bit float at the rate the rest of this crate speaks, so a 44.1 kHz
//! interface arrives the same way the built-in microphone does.
//!
//! **The fold to one channel is done here, not by the reader.** Asked for one
//! channel, the reader averages them: a voice on the left of a stereo pair —
//! which is what an audio interface with the microphone on input 1 records —
//! comes back 3 dB down with whatever is on input 2 mixed into it. So the
//! reader is left at the file's own width and `fold.rs` decides which channels
//! the voice is in.

use std::path::Path;

use cidre::{arc, av, cat, ns};

use crate::fold::{self, Levels};
use crate::{Error, Result};

/// One file, from its start to its end, as mono `f32`.
pub struct Mono {
    native: Native,
    /// How much of each channel goes into the voice. Its length is the file's
    /// channel count, which is one for nearly every recording made on a Mac's
    /// own microphone.
    weights: Vec<f32>,
    /// Folded and not yet handed on. The reader picks its own buffer sizes,
    /// so a read almost never lands on one of its boundaries.
    spare: Vec<f32>,
    taken: usize,
}

impl Mono {
    pub fn open(path: &Path, sample_rate: f64) -> Result<Self> {
        let mut native = Native::open(path, sample_rate)?;

        // The width comes from the first buffer, because that is the format the
        // reader actually decodes to — the track's own description can say one
        // thing about a layout and the decoder another.
        let first = native.next();
        let channels = first.as_ref().map_or(1, |buffer| buffer.channels);

        // A whole extra decode, and only for a file wider than one channel. The
        // channels have to be judged over the whole track: a voice that starts
        // a minute in would otherwise read as a dead input for that minute.
        let weights = if channels > 1 {
            measure(path, sample_rate, channels)?
        } else {
            vec![1.0]
        };

        let mut spare = Vec::new();
        if let Some(buffer) = first {
            fold_buffer(&buffer, &weights, &mut spare);
        }

        Ok(Self {
            native,
            weights,
            spare,
            taken: 0,
        })
    }

    /// Fills `into` and says how many samples arrived.
    ///
    /// Short only at the end of the file, which is how the caller knows it has
    /// run out.
    pub fn read(&mut self, into: &mut [f32]) -> usize {
        let mut filled = 0;

        while filled < into.len() {
            if self.taken == self.spare.len() && !self.refill() {
                break;
            }
            let run = (into.len() - filled).min(self.spare.len() - self.taken);
            into[filled..filled + run].copy_from_slice(&self.spare[self.taken..self.taken + run]);
            self.taken += run;
            filled += run;
        }

        filled
    }

    /// Folds one more buffer in, and says whether anything usable came back.
    fn refill(&mut self) -> bool {
        while let Some(buffer) = self.native.next() {
            self.spare.clear();
            self.taken = 0;
            fold_buffer(&buffer, &self.weights, &mut self.spare);
            if !self.spare.is_empty() {
                return true;
            }
        }
        false
    }
}

/// How many channels a recorded track holds, as its decoder hands them over.
///
/// Read from the first buffer, for the reason `Mono::open` reads it there.
pub fn channels(path: &Path, sample_rate: f64) -> Result<usize> {
    let mut native = Native::open(path, sample_rate)?;
    Ok(native.next().map_or(1, |buffer| buffer.channels))
}

/// Measures every channel of a track over its whole length.
fn measure(path: &Path, sample_rate: f64, channels: usize) -> Result<Vec<f32>> {
    let mut native = Native::open(path, sample_rate)?;
    let mut levels = Levels::new(channels);
    while let Some(buffer) = native.next() {
        if buffer.channels == channels {
            levels.push(&buffer.samples);
        }
    }

    let rms = levels.rms();
    let weights = fold::weights(&rms);
    tracing::info!(
        "{} has {channels} channels at {} dBFS; folding with {weights:?}",
        path.display(),
        rms.iter()
            .map(|level| format!("{:.0}", 20.0 * level.max(1e-10).log10()))
            .collect::<Vec<_>>()
            .join("/"),
    );
    Ok(weights)
}

/// One buffer folded with `weights`.
///
/// A buffer of a different width than the first cannot come from one track,
/// but if it did, weighting it with a list of the wrong length would read
/// samples from the wrong channels — so it is shared equally instead.
fn fold_buffer(buffer: &Buffer, weights: &[f32], into: &mut Vec<f32>) {
    if buffer.channels == weights.len() {
        fold::fold(&buffer.samples, weights, into);
    } else {
        let share = vec![1.0 / buffer.channels.max(1) as f32; buffer.channels.max(1)];
        fold::fold(&buffer.samples, &share, into);
    }
}

/// One decoded buffer, interleaved at the file's own width.
struct Buffer {
    samples: Vec<f32>,
    channels: usize,
}

/// The reader over a file's own channels.
struct Native {
    reader: arc::R<av::AssetReader>,
    output: arc::R<av::AssetReaderTrackOutput>,
    finished: bool,
}

impl Native {
    fn open(path: &Path, sample_rate: f64) -> Result<Self> {
        let read = |reason: String| Error::Read {
            path: path.display().to_string(),
            reason,
        };

        let text = path.to_str().ok_or_else(|| Error::Read {
            path: path.display().to_string(),
            reason: "path is not valid UTF-8".to_owned(),
        })?;
        let asset = av::UrlAsset::with_url(&ns::Url::with_fs_path_str(text, false), None)
            .ok_or_else(|| read("could not be opened as a media file".to_owned()))?;

        let track = first_audio_track(&asset).ok_or_else(|| read("holds no audio".to_owned()))?;

        let mut reader = av::AssetReader::with_asset(&asset).map_err(|e| read(format!("{e:?}")))?;

        let output = av::AssetReaderTrackOutput::with_track(
            &track,
            Some(pcm_settings(sample_rate).as_ref()),
        )
        .map_err(|e| read(format!("{e:?}")))?;

        reader
            .add_output(&output)
            .map_err(|e| read(format!("{e:?}")))?;
        reader
            .start_reading()
            .map_err(|e| read(format!("reader refused to start: {e:?}")))?;

        Ok(Self {
            reader,
            output,
            finished: false,
        })
    }

    /// The next buffer with samples in it, or none at the end.
    ///
    /// A buffer with no block is skipped rather than treated as the end: a
    /// file can legitimately contain one, and stopping there would cut the
    /// sound off at a point that moves with the file.
    fn next(&mut self) -> Option<Buffer> {
        while !self.finished {
            let Ok(Some(sample)) = self.output.next_sample_buf() else {
                self.finished = true;
                return None;
            };
            let channels = sample
                .format_desc()
                .and_then(|desc| desc.stream_basic_desc())
                .map_or(1, |asbd| asbd.channels_per_frame.max(1) as usize);
            let Some(block) = sample.data_buf() else {
                continue;
            };
            let Ok(bytes) = block.as_slice() else {
                continue;
            };

            // Safety: the output was configured for packed 32-bit float PCM,
            // so the block's bytes are exactly an `f32` array.
            let floats = unsafe {
                std::slice::from_raw_parts(bytes.as_ptr().cast::<f32>(), bytes.len() / 4)
            };
            if floats.is_empty() {
                continue;
            }

            return Some(Buffer {
                samples: floats.to_vec(),
                channels,
            });
        }
        None
    }
}

impl Drop for Native {
    fn drop(&mut self) {
        // A reader dropped part way holds its decode session until the asset
        // goes with it; cancelling says so now.
        self.reader.cancel_reading();
    }
}

/// Linear PCM, 32-bit float, at the file's own channel count.
///
/// The channel count is left out on purpose: given one, the reader folds to it
/// by averaging, which is the fold this module exists not to do.
fn pcm_settings(sample_rate: f64) -> arc::R<ns::Dictionary<ns::String, ns::Id>> {
    ns::Dictionary::with_keys_values(
        &[
            av::audio::settings::all_formats_keys::id(),
            av::audio::settings::all_formats_keys::sample_rate(),
            av::audio::settings::linear_pcm_keys::bit_depth(),
            av::audio::settings::linear_pcm_keys::is_float(),
            av::audio::settings::linear_pcm_keys::is_big_endian(),
            av::audio::settings::linear_pcm_keys::is_non_interleaved(),
        ],
        &[
            ns::Number::with_u32(cat::AudioFormat::LINEAR_PCM.0).as_ref(),
            ns::Number::with_f64(sample_rate).as_ref(),
            ns::Number::with_i32(32).as_ref(),
            ns::Number::with_bool(true).as_ref(),
            ns::Number::with_bool(false).as_ref(),
            ns::Number::with_bool(false).as_ref(),
        ],
    )
}

/// The first audio track, loaded synchronously.
fn first_audio_track(asset: &av::UrlAsset) -> Option<arc::R<av::asset::Track>> {
    let (tx, rx) = std::sync::mpsc::channel();

    asset.load_tracks_with_media_type_block(av::MediaType::audio(), move |tracks, _error| {
        let _ = tx.send(tracks.and_then(|tracks| tracks.iter().next().map(|t| t.retained())));
    });

    rx.recv_timeout(std::time::Duration::from_secs(10))
        .ok()
        .flatten()
}
