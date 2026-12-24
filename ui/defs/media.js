// Audio and video tools. Audio editing runs on the Web Audio API; video work uses ffmpeg.wasm.
import { t } from './_helpers.js';
const C = 'media';
const AUD = 'audio/*,video/*,.mp3,.wav,.ogg,.oga,.opus,.flac,.m4a,.aac,.wma,.aiff,.aif,.webm,.mp4';
const VID = 'video/*,.mp4,.webm,.mov,.mkv,.avi,.m4v,.3gp,.ogv,.flv,.wmv,.ts';
const a = (id, name, desc, mode, meta = {}) => t(C, id, name, desc, 'audio', { mode }, { accepts: AUD, ...meta });
const v = (id, name, desc, mode, meta = {}) => t(C, id, name, desc, 'video', { mode }, { accepts: VID, ...meta });
const r = (id, name, desc, mode, meta = {}) => t(C, id, name, desc, 'recorder', { mode }, meta);
const share = id => ({ share: id, also: [C] });

export default [
  // Audio
  a('audio-inspector', 'Audio Inspector', 'See an audio file\'s length, sample rate, channels, peak and loudness.', 'inspect', { prio: 6, kw: 'info details peak rms loudness' }),
  a('audio-waveform-viewer', 'Audio Waveform Viewer', 'See the waveform, zoom in, play from any point and save it as an image.', 'waveform', { kw: 'wave png visualize' }),
  a('audio-trimmer', 'Audio Trimmer', 'Cut a part out of an audio file, or keep just one part, with fades at the edges.', 'trim', { prio: 8, kw: 'cut clip ringtone' }),
  a('audio-spectrogram', 'Audio Spectrogram', 'Show the frequencies in a recording over time as a heat map.', 'spectrogram', { kw: 'frequency fft spectrum' }),
  a('change-audio-volume', 'Change Audio Volume', 'Make audio louder or quieter, with protection against clipping.', 'volume', { kw: 'louder quieter gain boost db' }),
  a('audio-fade-in-out', 'Audio Fade In / Out', 'Add a smooth fade at the start, the end or both.', 'fade', { kw: 'fade' }),
  a('change-audio-speed', 'Change Audio Speed', 'Speed audio up or slow it down, changing the pitch with it.', 'speed', { kw: 'faster slower playback rate' }),
  a('change-tempo-keep-pitch', 'Change Tempo (Keep Pitch)', 'Speed audio up or slow it down without changing the pitch.', 'tempo', { kw: 'time stretch bpm' }),
  a('pitch-shifter', 'Pitch Shifter', 'Raise or lower the pitch by semitones while keeping the length.', 'pitch', { kw: 'key transpose semitone' }),
  a('reverse-audio', 'Reverse Audio', 'Play audio backwards.', 'reverse', { kw: 'backwards' }),
  a('normalize-audio', 'Normalize Audio', 'Bring audio to a set peak level or average loudness.', 'normalize', { kw: 'level loudness peak' }),
  a('remove-silence', 'Remove Silence', 'Cut out quiet gaps from a recording.', 'silence', { kw: 'gaps pauses trim' }),
  a('stereo-mono', 'Stereo ↔ Mono', 'Mix stereo to mono, make mono stereo, keep one side or swap the sides.', 'channels', { kw: 'channels left right' }),
  a('audio-to-wav-converter', 'Audio to WAV Converter', 'Convert audio to WAV, or to MP3, OGG, Opus, FLAC or M4A, with a new sample rate.', 'convert', { multi: true, kw: 'mp3 wav ogg flac m4a convert' }),
  a('audio-joiner', 'Audio Joiner', 'Join audio files into one, with a gap or a crossfade between them.', 'join', { multi: true, kw: 'merge combine concat' }),
  t(C, 'frequency-sweep', 'Frequency Sweep', 'Make a tone that glides between two frequencies, for testing speakers and hearing.', 'audio', { mode: 'sweep' }, { kw: 'chirp test speaker hz' }),
  t(C, 'binaural-beats', 'Binaural Beats', 'Play two slightly different tones, one in each ear, with presets and a timer.', 'audio', { mode: 'binaural' }, { kw: 'focus sleep meditation headphones' }),
  t(C, 'dtmf-tone-generator', 'DTMF Tone Generator', 'Play phone keypad tones, or save a number as audio.', 'audio', { mode: 'dtmf' }, { kw: 'phone keypad touch tone' }),
  // Video
  v('video-metadata', 'Video Metadata', 'See a video\'s length, size, frame rate, codecs, bitrate and tags.', 'meta', { kw: 'info details codec' }),
  v('video-frame-extractor', 'Video Frame Extractor', 'Save frames from a video as images, every few seconds or at set times.', 'frames', { kw: 'screenshot still images' }),
  v('video-thumbnails', 'Video Thumbnails', 'Make one image with a grid of frames from across a video.', 'thumbs', { kw: 'contact sheet preview grid' }),
  v('video-to-gif', 'Video to GIF', 'Turn part of a video into a looping GIF.', 'gif', { prio: 8, kw: 'animated gif clip' }),
  v('extract-audio-from-video', 'Extract Audio from Video', 'Save a video\'s sound as MP3, M4A, WAV, OGG or FLAC.', 'extractAudio', { prio: 6, kw: 'mp3 sound rip' }),
  v('trim-video', 'Trim Video', 'Cut a video down to the part you want.', 'trim', { prio: 8, kw: 'cut clip shorten' }),
  v('crop-video', 'Crop Video', 'Crop a video to an area or shape, like square or 9:16.', 'crop', { kw: 'aspect ratio vertical' }),
  v('compress-video', 'Compress Video', 'Make a video file smaller, by quality, resolution or a target size.', 'compress', { prio: 9, kw: 'smaller reduce size mb' }),
  v('resize-video', 'Resize Video', 'Change a video\'s resolution, with bars or cropping for exact sizes.', 'resize', { kw: 'scale 720p 1080p' }),
  v('remove-audio-from-video', 'Remove Audio from Video', 'Make a silent copy of a video.', 'mute', { kw: 'mute silent' }),
  v('rotate-flip-video', 'Rotate / Flip Video', 'Turn a video 90 or 180 degrees, or mirror it.', 'rotate', { kw: 'sideways mirror' }),
  v('change-video-speed', 'Change Video Speed', 'Make slow motion or a timelapse from a video.', 'speed', { kw: 'slow motion timelapse fast' }),
  v('video-converter', 'Video Converter (WebM / MP4)', 'Convert videos between MP4, WebM, MOV, MKV, HEVC, OGV and GIF.', 'convert', { prio: 8, kw: 'mp4 webm mov mkv convert' }),
  t(C, 'images-to-gif', 'Images to GIF', 'Put a set of images together as an animated GIF.', 'gif', { mode: 'maker' }, { accepts: 'image/*', multi: true, also: ['image'], kw: 'slideshow animation' }),
  // Recorders
  r('screen-recorder', 'Screen Recorder', 'Record your screen, a window or a tab, with sound and your microphone.', 'screen', { prio: 7, kw: 'capture screencast' }),
  r('webcam-recorder', 'Webcam Recorder', 'Record video from your webcam, with sound.', 'webcam', { kw: 'camera video' }),
  r('voice-recorder', 'Voice Recorder', 'Record from your microphone and save as MP3, WAV, OGG or M4A.', 'voice', { prio: 6, kw: 'microphone audio memo' }),
  share('gif-frame-extractor'), share('webcam-photo'), share('gif-maker'),
];
