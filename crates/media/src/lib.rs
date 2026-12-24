//! Audio and video, through the ffmpeg program that ships beside the app.
//!
//! `media.ffmpeg` runs one checked command, `media.probe` and `media.frames` look at a video, and the audio operations stream
//! samples from ffmpeg through Rust and back, so an hour of sound never has to fit in memory.
use og_core::Op;

mod audio;
mod ff;
mod frames;
mod gen;
mod guard;
mod probe;
mod wave;
#[cfg(test)]
mod tests;

pub use ff::stop_all;

pub const OPS: &[Op] = &[
    ("media.ffmpeg", ff::op),
    ("media.probe", probe::op),
    ("media.frames", frames::op),
    ("media.audio_info", audio::info),
    ("media.audio_peaks", audio::peaks),
    ("media.audio_spectrogram", audio::spectrogram),
    ("media.audio_edit", audio::edit),
    ("media.audio_make", gen::op),
];
