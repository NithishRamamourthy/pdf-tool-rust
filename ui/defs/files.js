// Files: inspect, archive, hash, compare, rename and encrypt files.
import { t } from './_helpers.js';
const C = 'files';
const f = (id, name, desc, mode, meta = {}) => t(C, id, name, desc, 'files', { mode }, meta);
const share = (id, ...also) => ({ share: id, also: also.length ? also : [C] });
export default [
  f('file-inspector', 'File Inspector', 'See a file’s real type, size, dates, entropy, SHA-256 and first bytes.', 'inspect', { multi: true, also: ['security'], kw: 'properties info details magic bytes', prio: 3 }),
  f('zip-extractor', 'ZIP Extractor', 'Open ZIP, 7z, TAR, TAR.GZ and GZ files, also locked ones, and save what is inside.', 'zipx', { accepts: '.zip,.7z,.tar,.gz,.tgz,.bz2,.tbz2,.xz,.txz,.zst,.jar,.epub,.docx,.xlsx,.pptx,.apk', kw: 'unzip extract untar decompress 7z 7zip password', prio: 3 }),
  f('zip-creator', 'ZIP Creator', 'Pack files and folders into a ZIP, TAR or TAR.GZ with your choice of compression.', 'zipc', { multi: true, kw: 'compress archive zip folder tar gz', prio: 3 }),
  f('archive-browser', 'Archive Browser', 'Look through a ZIP, 7z or TAR as a folder tree and preview files without extracting.', 'browse', { accepts: '.zip,.7z,.tar,.gz,.tgz,.bz2,.tbz2,.xz,.txz,.zst,.jar,.epub,.docx,.xlsx,.pptx,.apk', kw: 'zip viewer tar list contents' }),
  f('file-type-detector', 'File Type Detector', 'Find what a file really is from its bytes, and spot wrong extensions.', 'type', { multi: true, kw: 'magic number mime signature extension' }),
  f('file-size-analyzer', 'File Size Analyzer', 'See which file types and files take the most space in a folder.', 'size', { kw: 'disk usage space largest' }),
  f('batch-rename', 'Batch Rename', 'Rename many files with patterns, numbering, find and replace and case changes.', 'rename', { multi: true, kw: 'bulk rename numbering sequence' }),
  f('duplicate-file-finder', 'Duplicate File Finder', 'Find files with identical content in a folder, by size and SHA-256.', 'dupes', { kw: 'duplicates identical copies dedupe' }),
  f('file-compare', 'File Compare', 'Check whether two files are identical and see where they differ.', 'compare', { kw: 'diff binary compare identical' }),
  f('folder-overview', 'Folder Overview', 'See a folder as a tree with file counts, sizes and a full listing.', 'folder', { kw: 'directory tree listing' }),
  f('hex-viewer', 'Hex Viewer', 'View any file byte by byte, with offset jump and text or hex search.', 'hex', { also: ['dev'], kw: 'binary hexdump bytes' }),
  f('file-hash', 'File Hash / Checksum', 'MD5, SHA-1, SHA-256, SHA-512 and CRC32 of files, and check against an expected value.', 'hash', { multi: true, also: ['dev', 'security'], kw: 'checksum sha256 md5 verify integrity', prio: 2 }),
  t(C, 'encrypt-file', 'Encrypt File', 'Lock files with a password using AES-256-GCM.', 'crypt', { mode: 'file', dir: 'enc' }, { multi: true, also: ['security'], kw: 'password protect aes lock' }),
  t(C, 'decrypt-file', 'Decrypt File', 'Unlock files made with Encrypt File.', 'crypt', { mode: 'file', dir: 'dec' }, { accepts: '.ogenc', also: ['security'], kw: 'password aes unlock' }),
  share('batch-image-processor'), share('contact-sheet'), share('mime-lookup'),
];
