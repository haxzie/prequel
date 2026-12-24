//! Turning a track with several channels into the one a voice is.
//!
//! A microphone is one channel, but the device it is plugged into need not be.
//! An audio interface hands the system a stereo pair or wider, with the
//! microphone on input 1 and nothing on input 2, and ScreenCaptureKit records
//! exactly that: the voice on the left and silence on the right. Played as it
//! was written, the voice is in one ear only, in the preview and in the export.
//!
//! **Chosen, not averaged.** The obvious fold is every channel's mean, and it is
//! what `AVAssetReader` does when it is asked for one channel: the voice comes
//! back 3 dB down, and whatever is on the other inputs — a guitar on input 2, the
//! hum of a channel with nothing plugged in — is mixed into it. Instead each
//! channel is measured over the whole track and only those with something in
//! them are kept. A stereo or dual-mono microphone has two such channels and
//! comes back as their mean, which for the same voice twice is the voice.
//!
//! Pure, so the rule can be tested without a file.

/// How far below the loudest channel another can be and still count as part
/// of the voice.
///
/// Sized between the two cases it has to tell apart. A pair of the same voice
/// measures within a few decibels of itself; an input with nothing plugged in
/// sits at the interface's noise floor, forty or more below a voice. Twenty
/// keeps the first whole and drops the second.
pub const LIVE_WITHIN_DB: f64 = 20.0;

/// How much of each channel goes into the voice, from each channel's RMS over
/// the whole track.
///
/// The channels with something in them share equally and the rest get
/// nothing. A track that is silent everywhere has no loudest channel to
/// measure against, so every channel shares: it folds to silence either way,
/// and a weight of zero all round would be a fold that drops whatever the
/// measurement missed.
pub fn weights(rms: &[f64]) -> Vec<f32> {
    let loudest = rms.iter().copied().fold(0.0f64, f64::max);
    if loudest <= 0.0 || !loudest.is_finite() {
        let share = 1.0 / rms.len().max(1) as f32;
        return vec![share; rms.len()];
    }

    let floor = loudest * 10f64.powf(-LIVE_WITHIN_DB / 20.0);
    let live: Vec<bool> = rms.iter().map(|&level| level >= floor).collect();
    let count = live.iter().filter(|&&on| on).count().max(1) as f32;

    live.iter()
        .map(|&on| if on { 1.0 / count } else { 0.0 })
        .collect()
}

/// Folds interleaved frames to one channel, appending to `into`.
///
/// `weights` has one entry per channel, so its length is the frame's width. A
/// trailing partial frame cannot come from a reader that was asked for whole
/// frames and is dropped rather than read past.
pub fn fold(interleaved: &[f32], weights: &[f32], into: &mut Vec<f32>) {
    let channels = weights.len();
    if channels == 1 {
        into.extend_from_slice(interleaved);
        return;
    }

    into.extend(interleaved.chunks_exact(channels).map(|frame| {
        frame
            .iter()
            .zip(weights)
            .map(|(sample, weight)| sample * weight)
            .sum::<f32>()
    }));
}

/// Running per-channel sums of squares, for [`weights`].
pub struct Levels {
    sums: Vec<f64>,
    frames: u64,
}

impl Levels {
    pub fn new(channels: usize) -> Self {
        Self {
            sums: vec![0.0; channels],
            frames: 0,
        }
    }

    pub fn push(&mut self, interleaved: &[f32]) {
        let channels = self.sums.len();
        for frame in interleaved.chunks_exact(channels) {
            for (sum, sample) in self.sums.iter_mut().zip(frame) {
                *sum += f64::from(*sample) * f64::from(*sample);
            }
            self.frames += 1;
        }
    }

    pub fn rms(&self) -> Vec<f64> {
        let frames = self.frames.max(1) as f64;
        self.sums.iter().map(|sum| (sum / frames).sqrt()).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_voice_on_one_side_is_the_whole_voice() {
        // The interface's case: input 1 carries the voice, input 2 the floor.
        // Averaging the two would halve the voice and mix the floor into it.
        let weights = weights(&[0.05, 0.000_01]);
        assert_eq!(weights, vec![1.0, 0.0]);

        let mut out = Vec::new();
        fold(&[0.4, 0.001, -0.2, 0.0], &weights, &mut out);
        assert_eq!(out, vec![0.4, -0.2]);
    }

    #[test]
    fn the_same_voice_twice_comes_back_once() {
        // Dual-mono, which is what most USB microphones that report stereo
        // send. The mean of a voice and itself is the voice, at its own level.
        let weights = weights(&[0.05, 0.048]);
        assert_eq!(weights, vec![0.5, 0.5]);

        let mut out = Vec::new();
        fold(&[0.4, 0.4, -0.2, -0.2], &weights, &mut out);
        assert_eq!(out, vec![0.4, -0.2]);
    }

    #[test]
    fn the_voice_can_be_on_any_input() {
        // Plugged into input 2 of 4, with the rest empty.
        assert_eq!(
            weights(&[0.0, 0.03, 0.0, 0.000_1]),
            vec![0.0, 1.0, 0.0, 0.0]
        );
    }

    #[test]
    fn silence_everywhere_folds_to_silence_rather_than_nothing() {
        assert_eq!(weights(&[0.0, 0.0]), vec![0.5, 0.5]);
    }

    #[test]
    fn one_channel_passes_through_untouched() {
        let mut out = Vec::new();
        fold(&[0.1, 0.2, 0.3], &[1.0], &mut out);
        assert_eq!(out, vec![0.1, 0.2, 0.3]);
    }

    #[test]
    fn levels_are_measured_per_channel() {
        let mut levels = Levels::new(2);
        levels.push(&[0.5, 0.0, -0.5, 0.0]);
        let rms = levels.rms();
        assert!((rms[0] - 0.5).abs() < 1e-9);
        assert_eq!(rms[1], 0.0);
    }
}
