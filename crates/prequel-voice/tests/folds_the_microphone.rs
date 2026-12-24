//! A microphone recorded through an audio interface, made into one channel.
//!
//! The case is a mono XLR microphone on input 1 of an interface that reports a
//! stereo pair: the take has the voice on the left and the interface's floor on
//! the right, and played as written it is in one ear only. These assert the
//! numbers that say the fold is right rather than merely mono — the level the
//! voice comes back at, where it starts, and how long the track still is.

use std::path::{Path, PathBuf};
use std::process::Command;

use prequel_encode::{AudioWriter, AudioWriterConfig};
use prequel_voice::{SAMPLE_RATE, channels, to_mono};

const SECONDS: f64 = 3.0;
/// Where the tone starts, so a track that slid in time is visible.
const ONSET_SECONDS: f64 = 1.0;

fn scratch(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(name);
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).expect("create scratch directory");
    dir
}

fn tone(index: usize) -> f32 {
    let at = index as f64 / SAMPLE_RATE;
    if at < ONSET_SECONDS {
        return 0.0;
    }
    (0.3 * (2.0 * std::f64::consts::PI * 440.0 * at).sin()) as f32
}

/// A floor far below the voice, the way an input with nothing in it measures.
fn floor(index: usize) -> f32 {
    if index.is_multiple_of(2) {
        0.000_05
    } else {
        -0.000_05
    }
}

/// A stereo `.m4a`, AAC, the way capture writes an interface's pair.
fn write_stereo(path: &Path, left: impl Fn(usize) -> f32, right: impl Fn(usize) -> f32) {
    let config = AudioWriterConfig::new(SAMPLE_RATE, 2).offline();
    let mut writer = AudioWriter::create(path, &config).expect("create the writer");

    let frames = (SECONDS * SAMPLE_RATE) as usize;
    let samples: Vec<f32> = (0..frames).flat_map(|i| [left(i), right(i)]).collect();
    for chunk in samples.chunks(8192) {
        writer
            .append_pcm(chunk, SAMPLE_RATE)
            .expect("append the samples");
    }
    writer.finish().expect("finish the track");
}

/// Decodes one channel of a file to `f32` at the crate's rate.
fn decode_channel(path: &Path, channel: usize) -> Vec<f32> {
    let raw = path.with_extension(format!("c{channel}.f32"));
    let status = Command::new("ffmpeg")
        .args(["-y", "-loglevel", "error", "-i"])
        .arg(path)
        .args(["-af", &format!("pan=mono|c0=c{channel}")])
        .args(["-f", "f32le", "-ar", "48000"])
        .arg(&raw)
        .status()
        .expect("run ffmpeg");
    assert!(
        status.success(),
        "ffmpeg could not decode {}",
        path.display()
    );

    std::fs::read(&raw)
        .expect("read the decoded samples")
        .chunks_exact(4)
        .map(|four| f32::from_le_bytes([four[0], four[1], four[2], four[3]]))
        .collect()
}

fn rms_db(samples: &[f32]) -> f64 {
    let sum: f64 = samples.iter().map(|s| f64::from(*s) * f64::from(*s)).sum();
    20.0 * (sum / samples.len().max(1) as f64)
        .sqrt()
        .max(1e-12)
        .log10()
}

/// The span after the onset, clear of AAC's priming at either end.
fn voiced(samples: &[f32]) -> &[f32] {
    let from = ((ONSET_SECONDS + 0.2) * SAMPLE_RATE) as usize;
    let to = ((SECONDS - 0.2) * SAMPLE_RATE) as usize;
    &samples[from.min(samples.len())..to.min(samples.len())]
}

#[test]
fn a_voice_on_the_left_comes_back_whole_in_one_channel() {
    let dir = scratch("prequel-voice-fold-left");
    let input = dir.join("mic.m4a");
    let output = dir.join("mic.mono.m4a");
    write_stereo(&input, tone, floor);

    assert_eq!(channels(&input).expect("count the input"), 2);
    let frames = to_mono(&input, &output).expect("fold the track");
    assert_eq!(channels(&output).expect("count the output"), 1);

    let recorded = rms_db(voiced(&decode_channel(&input, 0)));
    let folded = rms_db(voiced(&decode_channel(&output, 0)));

    // At the voice's own level. Averaging the pair — what the reader does when
    // asked for one channel — lands 3 dB down at best and 6 at worst, so a
    // tolerance of one cannot pass a fold that averaged.
    assert!(
        (folded - recorded).abs() < 1.0,
        "the voice was {recorded:.1} dB on the left and came back at {folded:.1} dB"
    );

    // Not moved and not shortened: the export lines this file up against the
    // picture by the track's offset alone.
    assert!(
        (frames as f64 / SAMPLE_RATE - SECONDS).abs() < 0.05,
        "{frames} frames written for a {SECONDS} s take"
    );
    let onset = decode_channel(&output, 0)
        .iter()
        .position(|s| s.abs() > 0.05)
        .map(|at| at as f64 / SAMPLE_RATE)
        .expect("the tone is in the output");
    assert!(
        (onset - ONSET_SECONDS).abs() < 0.01,
        "the tone started at {onset:.3} s, not {ONSET_SECONDS} s"
    );
}

#[test]
fn the_same_voice_on_both_sides_comes_back_at_its_own_level() {
    // Dual-mono, which is what most USB microphones that report stereo send.
    // The fold must not double it.
    let dir = scratch("prequel-voice-fold-both");
    let input = dir.join("mic.m4a");
    let output = dir.join("mic.mono.m4a");
    write_stereo(&input, tone, tone);

    to_mono(&input, &output).expect("fold the track");

    let recorded = rms_db(voiced(&decode_channel(&input, 0)));
    let folded = rms_db(voiced(&decode_channel(&output, 0)));
    assert!(
        (folded - recorded).abs() < 1.0,
        "the voice was {recorded:.1} dB on each side and came back at {folded:.1} dB"
    );
}
