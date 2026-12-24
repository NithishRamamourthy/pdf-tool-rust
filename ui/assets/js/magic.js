// Recognise a file's real type from its first bytes ("magic numbers").
const at = (b, off, sig) => { for (let i = 0; i < sig.length; i++) { if (sig[i] === null) continue; if (b[off + i] !== sig[i]) return false; } return true; };
const asc = s => [...s].map(c => c.charCodeAt(0));
const str = (b, off, len) => String.fromCharCode(...b.subarray(off, off + len));

// [name, ext, mime, test]
const SIGS = [
  ['PNG image', 'png', 'image/png', b => at(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
  ['JPEG image', 'jpg', 'image/jpeg', b => at(b, 0, [0xff, 0xd8, 0xff])],
  ['GIF image', 'gif', 'image/gif', b => at(b, 0, asc('GIF87a')) || at(b, 0, asc('GIF89a'))],
  ['WebP image', 'webp', 'image/webp', b => at(b, 0, asc('RIFF')) && at(b, 8, asc('WEBP'))],
  ['AVIF image', 'avif', 'image/avif', b => at(b, 4, asc('ftyp')) && /avi[fs]/.test(str(b, 8, 4))],
  ['HEIC image', 'heic', 'image/heic', b => at(b, 4, asc('ftyp')) && /heic|heix|hevc|heim|heis|mif1/.test(str(b, 8, 4))],
  ['BMP image', 'bmp', 'image/bmp', b => at(b, 0, asc('BM')) && b.length > 26],
  ['Icon', 'ico', 'image/x-icon', b => at(b, 0, [0, 0, 1, 0])],
  ['TIFF image', 'tif', 'image/tiff', b => at(b, 0, [0x49, 0x49, 0x2a, 0]) || at(b, 0, [0x4d, 0x4d, 0, 0x2a])],
  ['Photoshop document', 'psd', 'image/vnd.adobe.photoshop', b => at(b, 0, asc('8BPS'))],
  ['JPEG XL image', 'jxl', 'image/jxl', b => at(b, 0, [0xff, 0x0a]) || at(b, 0, [0, 0, 0, 0x0c, 0x4a, 0x58, 0x4c, 0x20])],
  ['PDF document', 'pdf', 'application/pdf', b => at(b, 0, asc('%PDF'))],
  ['PostScript', 'ps', 'application/postscript', b => at(b, 0, asc('%!PS'))],
  ['Rich Text', 'rtf', 'application/rtf', b => at(b, 0, asc('{\\rtf'))],
  ['Old Office document (doc/xls/ppt)', 'doc', 'application/msword', b => at(b, 0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])],
  ['7-Zip archive', '7z', 'application/x-7z-compressed', b => at(b, 0, [0x37, 0x7a, 0xbc, 0xaf, 0x27, 0x1c])],
  ['RAR archive', 'rar', 'application/vnd.rar', b => at(b, 0, asc('Rar!'))],
  ['Gzip archive', 'gz', 'application/gzip', b => at(b, 0, [0x1f, 0x8b])],
  ['Bzip2 archive', 'bz2', 'application/x-bzip2', b => at(b, 0, asc('BZh'))],
  ['XZ archive', 'xz', 'application/x-xz', b => at(b, 0, [0xfd, 0x37, 0x7a, 0x58, 0x5a, 0])],
  ['Zstandard archive', 'zst', 'application/zstd', b => at(b, 0, [0x28, 0xb5, 0x2f, 0xfd])],
  ['TAR archive', 'tar', 'application/x-tar', b => at(b, 257, asc('ustar'))],
  ['MP3 audio', 'mp3', 'audio/mpeg', b => at(b, 0, asc('ID3')) || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)],
  ['WAV audio', 'wav', 'audio/wav', b => at(b, 0, asc('RIFF')) && at(b, 8, asc('WAVE'))],
  ['AVI video', 'avi', 'video/x-msvideo', b => at(b, 0, asc('RIFF')) && at(b, 8, asc('AVI '))],
  ['FLAC audio', 'flac', 'audio/flac', b => at(b, 0, asc('fLaC'))],
  ['Ogg media', 'ogg', 'audio/ogg', b => at(b, 0, asc('OggS'))],
  ['MIDI audio', 'mid', 'audio/midi', b => at(b, 0, asc('MThd'))],
  ['AIFF audio', 'aiff', 'audio/aiff', b => at(b, 0, asc('FORM')) && at(b, 8, asc('AIFF'))],
  ['M4A audio', 'm4a', 'audio/mp4', b => at(b, 4, asc('ftyp')) && /M4A |M4B /.test(str(b, 8, 4))],
  ['QuickTime video', 'mov', 'video/quicktime', b => at(b, 4, asc('ftyp')) && /qt  /.test(str(b, 8, 4))],
  ['3GP video', '3gp', 'video/3gpp', b => at(b, 4, asc('ftyp')) && /3g/.test(str(b, 8, 4))],
  ['MP4 video', 'mp4', 'video/mp4', b => at(b, 4, asc('ftyp'))],
  ['WebM / Matroska video', 'webm', 'video/webm', b => at(b, 0, [0x1a, 0x45, 0xdf, 0xa3])],
  ['Flash video', 'flv', 'video/x-flv', b => at(b, 0, asc('FLV'))],
  ['MPEG video', 'mpg', 'video/mpeg', b => at(b, 0, [0, 0, 1, 0xba]) || at(b, 0, [0, 0, 1, 0xb3])],
  ['WOFF font', 'woff', 'font/woff', b => at(b, 0, asc('wOFF'))],
  ['WOFF2 font', 'woff2', 'font/woff2', b => at(b, 0, asc('wOF2'))],
  ['TrueType font', 'ttf', 'font/ttf', b => at(b, 0, [0, 1, 0, 0, 0])],
  ['OpenType font', 'otf', 'font/otf', b => at(b, 0, asc('OTTO'))],
  ['Windows program', 'exe', 'application/vnd.microsoft.portable-executable', b => at(b, 0, asc('MZ'))],
  ['Linux program (ELF)', 'elf', 'application/x-elf', b => at(b, 0, [0x7f, 0x45, 0x4c, 0x46])],
  ['macOS program (Mach-O)', 'macho', 'application/x-mach-binary', b => at(b, 0, [0xcf, 0xfa, 0xed, 0xfe]) || at(b, 0, [0xfe, 0xed, 0xfa, 0xcf]) || at(b, 0, [0xca, 0xfe, 0xba, 0xbe])],
  ['WebAssembly module', 'wasm', 'application/wasm', b => at(b, 0, [0, 0x61, 0x73, 0x6d])],
  ['SQLite database', 'sqlite', 'application/vnd.sqlite3', b => at(b, 0, asc('SQLite format 3'))],
  ['Windows shortcut', 'lnk', 'application/x-ms-shortcut', b => at(b, 0, [0x4c, 0, 0, 0, 1, 0x14, 2, 0])],
  ['Disk image (ISO)', 'iso', 'application/x-iso9660-image', b => b.length > 0x8006 && at(b, 0x8001, asc('CD001'))],
  ['Apple disk image', 'dmg', 'application/x-apple-diskimage', b => at(b, 0, [0x78, 0x01, 0x73, 0x0d, 0x62, 0x62, 0x60])],
  ['Java class', 'class', 'application/java-vm', b => at(b, 0, [0xca, 0xfe, 0xba, 0xbe]) && b[7] > 40],
  ['PGP message', 'pgp', 'application/pgp-encrypted', b => at(b, 0, asc('-----BEGIN PGP'))],
  ['PEM key or certificate', 'pem', 'application/x-pem-file', b => at(b, 0, asc('-----BEGIN '))],
  ['Offgrid encrypted file', 'ogenc', 'application/octet-stream', b => at(b, 0, asc('OGENC1'))],
];

// Office Open XML and other ZIP-based formats are told apart by the names inside.
function zipKind(b) { const s = new TextDecoder('latin1').decode(b.subarray(0, Math.min(b.length, 64 * 1024)));
  if (s.includes('mimetypeapplication/epub+zip')) return ['EPUB e-book', 'epub', 'application/epub+zip'];
  if (s.includes('mimetypeapplication/vnd.oasis.opendocument.text')) return ['OpenDocument text', 'odt', 'application/vnd.oasis.opendocument.text'];
  if (s.includes('mimetypeapplication/vnd.oasis.opendocument.spreadsheet')) return ['OpenDocument spreadsheet', 'ods', 'application/vnd.oasis.opendocument.spreadsheet'];
  if (s.includes('mimetypeapplication/vnd.oasis.opendocument.presentation')) return ['OpenDocument presentation', 'odp', 'application/vnd.oasis.opendocument.presentation'];
  if (s.includes('word/')) return ['Word document', 'docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'];
  if (s.includes('xl/')) return ['Excel workbook', 'xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
  if (s.includes('ppt/')) return ['PowerPoint presentation', 'pptx', 'application/vnd.openxmlformats-officedocument.presentationml.presentation'];
  if (s.includes('AndroidManifest.xml')) return ['Android app', 'apk', 'application/vnd.android.package-archive'];
  if (s.includes('META-INF/MANIFEST.MF')) return ['Java archive', 'jar', 'application/java-archive'];
  return ['ZIP archive', 'zip', 'application/zip']; }

// Plain-text formats, recognised by content.
function textKind(b) { const n = Math.min(b.length, 8192); let bad = 0; for (let i = 0; i < n; i++) { const c = b[i]; if (c === 0) return null; if (c < 9 || (c > 13 && c < 32)) bad++; } if (bad > n * .02) return null;
  let s; try { s = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(0, n)); } catch (e) { s = new TextDecoder('latin1').decode(b.subarray(0, n)); } const t = s.replace(/^\uFEFF/, '').trimStart();
  if (/^<\?xml[\s\S]*<svg[\s>]/i.test(t) || /^<svg[\s>]/i.test(t)) return ['SVG image', 'svg', 'image/svg+xml'];
  if (/^<!doctype html|^<html[\s>]/i.test(t)) return ['HTML page', 'html', 'text/html'];
  if (/^<\?xml/.test(t)) return ['XML document', 'xml', 'application/xml'];
  if (/^[{[]/.test(t)) { try { JSON.parse(s); return ['JSON data', 'json', 'application/json']; } catch (e) { if (b.length > n) return ['JSON data (probably)', 'json', 'application/json']; } }
  if (/^#!/.test(t)) return ['Script', 'sh', 'text/x-shellscript'];
  if (/^BEGIN:VCARD/i.test(t)) return ['Contact card', 'vcf', 'text/vcard'];
  if (/^BEGIN:VCALENDAR/i.test(t)) return ['Calendar', 'ics', 'text/calendar'];
  if (/^WEBVTT/.test(t)) return ['WebVTT subtitles', 'vtt', 'text/vtt'];
  if (/^1\s*\r?\n\d\d:\d\d:\d\d,\d{3} -->/.test(t)) return ['SRT subtitles', 'srt', 'application/x-subrip'];
  const lines = t.split(/\r?\n/).slice(0, 6).filter(Boolean); if (lines.length >= 2 && lines.every(l => (l.match(/,/g) || []).length === (lines[0].match(/,/g) || []).length && /,/.test(l))) return ['CSV table', 'csv', 'text/csv'];
  if (/^#{1,6} |\n#{1,6} |\*\*\w/.test(t)) return ['Markdown text', 'md', 'text/markdown'];
  return ['Plain text', 'txt', 'text/plain']; }

export function detect(bytes) { const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if (b.length >= 4 && at(b, 0, [0x50, 0x4b, 0x03, 0x04]) || at(b, 0, [0x50, 0x4b, 0x05, 0x06])) { const [name, ext, mime] = zipKind(b); return { name, ext, mime, how: 'signature' }; }
  for (const [name, ext, mime, test] of SIGS) { try { if (test(b)) return { name, ext, mime, how: 'signature' }; } catch (e) { } }
  const tk = textKind(b); if (tk) return { name: tk[0], ext: tk[1], mime: tk[2], how: 'content' };
  return { name: 'Unknown binary data', ext: '', mime: 'application/octet-stream', how: 'none' }; }

// Extensions that mean the same thing.
const SAME = [['jpg', 'jpeg', 'jpe', 'jfif'], ['tif', 'tiff'], ['htm', 'html'], ['mid', 'midi'], ['doc', 'xls', 'ppt', 'msg'], ['mp4', 'm4v', 'mov', 'm4a', '3gp'], ['webm', 'mkv'], ['ogg', 'oga', 'ogv', 'opus'], ['aiff', 'aif'], ['txt', 'text', 'log', 'md', 'csv', 'ini', 'cfg', 'conf', 'js', 'ts', 'css', 'py', 'java', 'c', 'h', 'cpp', 'rb', 'go', 'rs', 'php', 'yml', 'yaml', 'toml', 'sh', 'bat', 'sql', 'tsv', 'env', 'json', 'xml', 'svg', 'html', 'srt', 'vtt'], ['zip', 'jar', 'apk', 'docx', 'xlsx', 'pptx', 'epub', 'odt', 'ods', 'odp', 'xpi', 'whl', 'nupkg'], ['exe', 'dll', 'sys', 'scr', 'com', 'msi'], ['pem', 'crt', 'cer', 'key', 'pub'], ['gz', 'tgz'], ['sqlite', 'db', 'sqlite3'], ['ttf', 'ttc'], ['elf', 'so', 'o', ''], ['ico', 'cur']];
export function extMatches(ext, det) { ext = (ext || '').toLowerCase(); if (!det.ext) return null; if (ext === det.ext) return true; return SAME.some(g => g.includes(ext) && g.includes(det.ext)); }

export function entropy(b) { const n = Math.min(b.length, 1 << 20); if (!n) return 0; const f = new Uint32Array(256); for (let i = 0; i < n; i++) f[b[i]]++; let e = 0; for (const c of f) if (c) { const p = c / n; e -= p * Math.log2(p); } return e; }
