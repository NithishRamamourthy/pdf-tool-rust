// PDF tools. `group` puts a tool under a heading on the PDF page. `alias` lists older ids that open the same tool.
import { t } from './_helpers.js';
const C = 'pdf';
const PDF = 'application/pdf';
const share = (id, ...also) => ({ share: id, also: also.length ? also : [C] });
const pg = (id, name, desc, op, meta = {}) => t(C, id, name, desc, 'pdfpages', { op }, { accepts: PDF, ...meta });
const st = (id, name, desc, op, meta = {}) => t(C, id, name, desc, 'pdfstamp', { op }, { accepts: PDF, ...meta });
const sec = (id, name, desc, op, meta = {}) => t(C, id, name, desc, 'pdfsec', { op }, { accepts: PDF, also: ['security'], ...meta });
const inf = (id, name, desc, mode, meta = {}) => t(C, id, name, desc, 'pdfinfo', { mode }, { accepts: PDF, ...meta });
const vw = (id, name, desc, mode, cfg = {}, meta = {}) => t(C, id, name, desc, 'pdfview', { mode, ...cfg }, { accepts: PDF, ...meta });
const ed = (id, name, desc, mode, meta = {}) => t(C, id, name, desc, 'pdfedit', { mode }, { accepts: PDF, ...meta });
const mk = (id, name, desc, mode, accepts, meta = {}) => t(C, id, name, desc, 'pdfmake', { mode }, { accepts, ...meta });

const G = (group, id, name, desc, mod, cfg = {}, meta = {}) => ({ id, name, desc, cat: C, group, mod, cfg, ...meta });
const P = (group, id, name, desc, mod, cfg = {}, meta = {}) => G(group, id, name, desc, mod, cfg, { accepts: PDF, ...meta });
const grp = (group, list) => list.map(x => ({ ...x, group }));

export default [
  // Essentials
  P('essentials', 'merge-pdf', 'Merge PDFs', 'Join any number of PDFs into one. Drag files into order and pick pages from each.', 'pdfpages', { op: 'merge' }, { prio: 10, multi: true, sym: 'Mg', kw: 'combine join' }),
  P('essentials', 'compress-pdf', 'Compress PDF', 'Make a PDF smaller with Light, Medium or Heavy compression.', 'pdfsec', { op: 'compress' }, { prio: 10, sym: 'Cp', kw: 'reduce shrink size smaller' }),
  P('essentials', 'split-pdf', 'Split PDF', 'Split into single pages, every N pages, or ranges you choose.', 'pdfpages', { op: 'split' }, { prio: 9, sym: 'Sp', kw: 'separate break' }),
  P('essentials', 'pdf-to-jpg', 'PDF to JPG', 'Turn pages into JPG pictures, up to 600 DPI.', 'pdfview', { mode: 'toimg', fmt: 'jpeg' }, { prio: 9, sym: 'Jp', kw: 'image picture jpeg export' }),
  G('essentials', 'word-to-pdf', 'Word to PDF', 'Convert .docx documents to PDF with headings, lists, tables and pictures.', 'pdfmake', { mode: 'word' }, { accepts: '.docx', prio: 9, sym: 'Wd', kw: 'docx doc convert' }),
  P('essentials', 'pdf-to-word', 'PDF to Word', 'Turn a PDF into an editable .docx file.', 'pdfconv', { mode: 'docx' }, { prio: 9, sym: 'Dx', kw: 'docx convert editable' }),
  G('essentials', 'images-to-pdf', 'Images to PDF', 'Combine JPG, PNG, WebP and other pictures into one PDF, in the order you choose.', 'pdfmake', { mode: 'images' }, { accepts: 'image/*', multi: true, prio: 9, sym: 'Im', kw: 'jpg png photos convert batch', also: ['image'] }),
  // Edit & organize
  P('edit', 'edit-pdf-text', 'Edit PDF Text', 'Click any line to change its words, add new text boxes and sign with a drawn signature.', 'edittext', {}, { prio: 9, sym: 'Ed', kw: 'edit change text typo signature write' }),
  P('edit', 'organize-pages', 'Organize Pages', 'See every page, then drag to reorder, rotate or delete, and save.', 'pdfedit', { mode: 'organize' }, { prio: 8, multi: true, sym: 'Or', kw: 'reorder arrange sort move pages', alias: ['pdf-page-organizer'] }),
  P('edit', 'rotate-pdf', 'Rotate PDF', 'Turn all pages, or just some, by 90, 180 or 270 degrees.', 'pdfpages', { op: 'rotate' }, { sym: 'Ro', kw: 'turn orientation', alias: ['rotate-pdf-pages'] }),
  P('edit', 'crop-resize-pdf', 'Crop & Resize', 'Trim page margins, or change pages to A4, Letter or any size.', 'pdfpages', { op: 'cropresize' }, { sym: 'Cr', kw: 'trim margins page size a4 letter scale' }),
  P('edit', 'add-watermark', 'Add Watermark', 'Stamp text or a picture across pages, with size, angle and opacity.', 'pdfstamp', { op: 'watermark' }, { sym: 'Wm', kw: 'stamp confidential draft logo', alias: ['add-watermark-pdf'] }),
  P('edit', 'page-numbers', 'Add Page Numbers', 'Number pages with your own format, position and starting number.', 'pdfstamp', { op: 'numbers' }, { sym: 'Pn', kw: 'paginate numbering', alias: ['add-page-numbers-pdf'] }),
  P('edit', 'headers-footers', 'Headers & Footers', 'Add header and footer text with dates, file name and page numbers.', 'pdfstamp', { op: 'header' }, { sym: 'Hf', kw: 'header footer running', alias: ['pdf-header-footer'] }),
  P('edit', 'extract-text', 'Extract Text', 'Copy out the text of a PDF, page by page, as plain text.', 'pdfview', { mode: 'totext' }, { sym: 'Tx', kw: 'copy text txt', also: ['text'], alias: ['pdf-to-text'] }),
  P('edit', 'delete-pdf-pages', 'Delete PDF Pages', 'Remove pages you do not need, and find blank pages automatically.', 'pdfpages', { op: 'delete' }, { sym: 'Dl', kw: 'remove pages blank' }),
  P('edit', 'extract-pdf-pages', 'Extract PDF Pages', 'Save chosen pages as a new PDF.', 'pdfpages', { op: 'extract' }, { sym: 'Ex', kw: 'select pages save' }),
  P('edit', 'sign-pdf', 'Sign PDF', 'Draw, type or upload a signature and place it on the page with the date.', 'pdfedit', { mode: 'sign' }, { sym: 'Sg', kw: 'signature esign' }),
  P('edit', 'annotate-pdf', 'Annotate PDF', 'Highlight, underline, strike out, draw and add notes.', 'pdfedit', { mode: 'annotate' }, { sym: 'An', kw: 'comment markup highlight', alias: ['pdf-annotator'] }),
  // Security & privacy
  P('secure', 'encrypt-pdf', 'Encrypt PDF', 'Lock a PDF with a password using AES-256 encryption.', 'pdfsec', { op: 'protect' }, { prio: 8, sym: 'En', kw: 'password protect lock', also: ['security'], alias: ['protect-pdf'] }),
  P('secure', 'remove-password', 'Remove Password', 'Unlock a PDF you know the password for, right on your device.', 'pdfsec', { op: 'unlock' }, { prio: 8, sym: 'Un', kw: 'unlock decrypt', also: ['security'], alias: ['unlock-pdf'] }),
  P('secure', 'redact-pdf', 'Redact PDF', 'Black out text and areas for good. Marked pages are rebuilt so nothing hidden can be copied.', 'pdfedit', { mode: 'redact' }, { sym: 'Rd', kw: 'black out hide censor', also: ['security'] }),
  P('secure', 'flatten-pdf', 'Flatten PDF', 'Lock form answers into the page and remove annotations and scripts.', 'pdfedit', { mode: 'flatten' }, { sym: 'Fl', kw: 'form fields lock javascript', alias: ['flatten-pdf-form'] }),
  P('secure', 'privacy-scanner', 'Privacy Risk Scanner', 'Find hidden author names, software, dates, GPS in photos, scripts and attachments, then strip them.', 'privacy', { mode: 'scan' }, { prio: 7, sym: 'Pr', kw: 'metadata gps exif hidden clean' }),
  P('secure', 'redaction-checker', 'Redaction Checker', 'Check whether blacked-out text in a PDF is really gone, or still hiding under the boxes.', 'privacy', { mode: 'redcheck' }, { sym: 'Rc', kw: 'redaction leak black box' }),
  // Convert & export
  G('convert', 'create-pdf', 'Create PDF', 'Write a document in a rich-text editor and save it as a PDF.', 'importer', { mode: 'create' }, { sym: 'Cn', kw: 'new write editor document' }),
  G('convert', 'markdown-to-pdf', 'Markdown to PDF', 'Turn Markdown files into formatted PDFs with headings, lists, tables and code.', 'pdfmake', { mode: 'markdown' }, { accepts: '.md,.markdown,text/markdown', sym: 'Md', kw: 'md convert', also: ['text'] }),
  G('convert', 'html-to-pdf', 'HTML to PDF', 'Open an HTML file or paste code and save it as a PDF.', 'pdfmake', { mode: 'html' }, { accepts: '.html,.htm', sym: 'Ht', kw: 'web page convert', also: ['dev'] }),
  G('convert', 'excel-to-pdf', 'Excel to PDF', 'Turn spreadsheet sheets (.xlsx, .xls, .ods) into PDF tables.', 'pdfmake', { mode: 'excel' }, { accepts: '.xlsx,.xls,.ods', sym: 'Xl', kw: 'xlsx sheets convert' }),
  G('convert', 'csv-to-pdf', 'CSV to PDF', 'Build a neat, formatted table PDF from CSV data.', 'pdfmake', { mode: 'excel' }, { accepts: '.csv,text/csv', sym: 'Cv', kw: 'csv table convert' }),
  G('convert', 'pptx-to-pdf', 'PowerPoint to PDF', 'Convert .pptx slides to a PDF, one slide per page.', 'pdfmake', { mode: 'pptx' }, { accepts: '.pptx', sym: 'Pp', kw: 'pptx slides convert', note: 'Slides are redrawn, so complex designs can look a little different from PowerPoint.', alias: ['powerpoint-to-pdf'] }),
  P('convert', 'pdf-to-pptx', 'PDF to PowerPoint', 'Make each page an editable slide with its text in text boxes.', 'pdfconv', { mode: 'pptx' }, { sym: 'Ps', kw: 'pptx slides convert' }),
  P('convert', 'pdf-to-excel', 'PDF to Excel', 'Pull tables out of a PDF into an .xlsx workbook, one sheet per page.', 'pdfconv', { mode: 'xlsx' }, { sym: 'Px', kw: 'xlsx table extract spreadsheet' }),
  P('convert', 'pdf-to-csv', 'PDF to CSV', 'Export the tables in a PDF as CSV files.', 'pdfconv', { mode: 'csv' }, { sym: 'Pc', kw: 'csv table extract' }),
  P('convert', 'pdf-to-html', 'PDF to HTML', 'Turn a PDF into a web page with selectable text.', 'pdfview', { mode: 'tohtml' }, { sym: 'Ph', kw: 'web convert' }),
  P('convert', 'pdf-to-epub', 'PDF to EPUB', 'Make an e-book that reflows on e-readers, with chapters from the PDF.', 'pdfconv', { mode: 'epub' }, { sym: 'Ep', kw: 'ebook kindle kobo reader' }),
  P('convert', 'pdf-to-audio', 'PDF to Audio', 'Listen to a PDF read aloud with the voices on this computer.', 'smart', { mode: 'audio' }, { sym: 'Au', kw: 'speech read aloud tts listen' }),
  G('convert', 'ebook-to-pdf', 'eBook to PDF', 'Convert EPUB, MOBI and AZW3 e-books (without DRM) to PDF.', 'importer', { mode: 'ebook' }, { accepts: '.epub,.mobi,.azw3,.azw,.prc', sym: 'Eb', kw: 'epub mobi kindle convert' }),
  P('convert', 'pdf-to-zip', 'PDF to ZIP', 'Save every page as a picture, all in one ZIP file.', 'pdfconv', { mode: 'zip' }, { sym: 'Zp', kw: 'images archive pages' }),
  P('convert', 'invert-pdf', 'Invert PDF Colours', 'Make a PDF dark, sepia or greyscale for easier reading or printing.', 'pdfconv', { mode: 'invert' }, { sym: 'Iv', kw: 'dark mode night grayscale sepia' }),
  P('convert', 'pdf-to-png', 'PDF to PNG', 'Save pages as lossless PNG pictures.', 'pdfview', { mode: 'toimg', fmt: 'png' }, { sym: 'Pg', kw: 'image export lossless' }),
  P('convert', 'pdf-to-tiff', 'PDF to TIFF', 'Save pages as one multi-page TIFF, in colour, grey or black and white.', 'pdfconv', { mode: 'tiff' }, { sym: 'Tf', kw: 'tif fax g4 archive' }),
  G('convert', 'png-to-pdf', 'PNG to PDF', 'Turn screenshots and PNG pictures into a PDF.', 'pdfmake', { mode: 'images' }, { accepts: 'image/png', multi: true, sym: 'Pd', kw: 'screenshot convert' }),
  G('convert', 'tiff-to-pdf', 'TIFF to PDF', 'Convert single or multi-page TIFF files to PDF.', 'importer', { mode: 'tiff' }, { accepts: '.tif,.tiff,image/tiff', multi: true, sym: 'Ti', kw: 'tif fax convert' }),
  G('convert', 'txt-to-pdf', 'TXT to PDF', 'Turn plain text into a tidy PDF. Bring your own font for any script.', 'pdfmake', { mode: 'text' }, { accepts: '.txt,text/plain', sym: 'Tt', kw: 'text plain convert', also: ['text'], alias: ['text-to-pdf'] }),
  // Smart tools
  P('smart', 'chat-with-pdf', 'Chat with PDF', 'Ask questions about a PDF and get answers quoted from its pages, with page numbers.', 'smart', { mode: 'chat' }, { prio: 7, sym: 'Ch', kw: 'ask question ai search' }),
  P('smart', 'summarize-pdf', 'PDF Summarizer', 'Get a summary as key bullets, a detailed outline or a quick paragraph.', 'smart', { mode: 'summary' }, { prio: 7, sym: 'Su', kw: 'summary tldr ai' }),
  P('smart', 'compare-pdfs', 'Compare PDFs', 'See two PDFs side by side with synced scrolling, and spot text and visual changes.', 'pdfview', { mode: 'compare' }, { sym: 'Cm', kw: 'diff difference versions' }),
  P('smart', 'repair-pdf', 'Repair PDF', 'Try to recover a damaged or cut-off PDF.', 'repair', {}, { sym: 'Rp', kw: 'fix broken corrupt recover' }),
  P('inspect', 'pdf-size-analyzer', 'PDF Size Analyzer', 'See what makes a PDF big: pictures, fonts, pages or other data.', 'pdfinfo', { mode: 'size' }, { sym: 'Sz', kw: 'why large weight' }),
  // Scan & share
  G('convert', 'scan-to-pdf', 'Scan to PDF', 'Use your camera or photos of documents. Pages are cropped, straightened and cleaned up.', 'scan', {}, { accepts: 'image/*', multi: true, prio: 7, sym: 'Sc', kw: 'camera webcam phone document scanner' }),
  G('share', 'p2p-share', 'P2P Share', 'Send files straight from this computer to another, with no server in between.', 'p2p', {}, { sym: 'P2', net: true, kw: 'send transfer peer webrtc', cat: 'files' }),
  G('share', 'collab-whiteboard', 'Collaborative Whiteboard', 'Draw together on a shared canvas in real time, then save it as PDF or PNG.', 'whiteboard', {}, { sym: 'Wb', net: true, kw: 'draw sketch collaborate', cat: 'design' }),
  // Business
  G('biz', 'gst-invoice', 'GST Invoice Generator', 'Make GST tax invoices with CGST, SGST or IGST worked out for you.', 'gst', {}, { prio: 6, sym: 'Gs', kw: 'india tax invoice bill hsn', cat: 'biz' }),
  G('biz', 'pos-billing', 'POS Billing', 'Ring up sales with a product list and cart, then print a receipt.', 'pos', {}, { sym: 'Po', kw: 'point of sale shop receipt cashier', cat: 'biz' }),
  P('secure', 'fingerprint-pdf', 'Fingerprint PDF', 'Add invisible marks to each copy you send, then trace a leaked copy back to its recipient.', 'privacy', { mode: 'fingerprint' }, { sym: 'Fp', kw: 'trace leak watermark invisible' }),

  ...grp('edit', [
    ed('pdf-editor', 'PDF Editor', 'Add text, white-out, shapes, drawings, pictures, ticks and signatures to any PDF.', 'edit', { prio: 10, kw: 'edit write fill add text' }),
    ed('pdf-studio', 'PDF Studio', 'See every page as a thumbnail, then combine files, reorder, rotate, duplicate, delete and insert blank pages in one place.', 'organize', { prio: 9, multi: true, kw: 'organize workspace all in one' }),
    ed('reorder-pdf-pages', 'Reorder Pages', 'Drag page thumbnails into a new order and save.', 'organize', { kw: 'rearrange sort move pages' }),
    pg('duplicate-pdf-pages', 'Duplicate Pages', 'Repeat pages, in place or at the end, as many times as you like.', 'duplicate', { kw: 'copy repeat' }),
    pg('reverse-pdf-pages', 'Reverse Pages', 'Flip the page order so the last page comes first.', 'reverse', { kw: 'backwards order' }),
    pg('remove-pdf-pages-by-range', 'Remove Pages by Range', 'Remove pages by typing ranges like 2-5, 9, odd or last.', 'delete', { kw: 'delete range' }),
    pg('extract-odd-even-pages', 'Extract Odd or Even Pages', 'Keep only the odd or only the even pages.', 'oddeven', { kw: 'odd even' }),
    pg('n-up-pdf', 'N-up PDF (Pages per Sheet)', 'Put 2, 4, 6, 8, 9 or 16 pages on each sheet.', 'nup', { kw: 'pages per sheet handout' }),
    pg('pdf-booklet-maker', 'PDF Booklet Maker', 'Rearrange pages so they print as a folded, stapled booklet.', 'booklet', { kw: 'saddle stitch imposition' }),
    pg('crop-pdf', 'Crop PDF', 'Trim the edges of pages by millimetres.', 'crop', { kw: 'trim margins' }),
    pg('resize-pdf-pages', 'Resize PDF Pages', 'Change pages to A4, Letter or any size, scaling the content to fit.', 'resize', { kw: 'a4 letter scale page size' }),
    pg('add-margins-to-pdf', 'Add Margins to PDF', 'Add white space around the content of every page.', 'margins', { kw: 'padding binding' }),
    pg('merge-front-back-scans', 'Merge Front & Back Scans', 'Combine a fronts scan and a backs scan into one PDF in the right order.', 'frontback', { multi: true, kw: 'duplex scanner interleave' }),
    st('add-date-to-pdf', 'Add Date to PDF', 'Stamp today’s date, or any date, on your pages.', 'date', { kw: 'date stamp' }),
    st('bates-numbering', 'Bates Numbering', 'Add legal-style Bates numbers with a prefix, suffix and padding.', 'bates', { kw: 'legal numbering' }),
  ]),

  ...grp('secure', [
    sec('change-pdf-password', 'Change PDF Password', 'Change or remove a PDF password.', 'password', { kw: 'new password' }),
    sec('restrict-pdf-permissions', 'Restrict PDF Permissions', 'Stop printing, copying or editing without a password to open.', 'restrict', { kw: 'permissions no copy no print' }),
    inf('remove-pdf-metadata', 'Remove PDF Metadata', 'Strip author, software, dates and hidden XMP data from a PDF.', 'stripmeta', { also: ['security'], kw: 'privacy clean' }),
    ed('remove-pdf-watermark', 'Remove PDF Watermark', 'Remove watermarks that are stored as watermark objects or plain text.', 'unwatermark', { kw: 'delete watermark' }),
  ]),

  ...grp('convert', [
    vw('pdf-to-images', 'PDF to Images', 'Save every page, or chosen pages, as PNG, JPG or WebP at the resolution you pick.', 'toimg', {}, { also: ['image'], kw: 'pdf to png jpg export pages' }),
    vw('extract-pdf-images', 'Extract PDF Images', 'Save the pictures inside a PDF as separate image files.', 'extractimg', {}, { also: ['image'], kw: 'get pictures' }),
    vw('pdf-screenshot', 'PDF Screenshot', 'Capture all or part of a page as a crisp PNG.', 'screenshot', {}, { kw: 'snapshot capture crop' }),
    vw('pdf-to-webp', 'PDF to WebP', 'Save PDF pages as WebP images.', 'toimg', { fmt: 'webp' }, { kw: 'convert webp' }),
  ]),

  ...grp('inspect', [
    vw('pdf-viewer', 'PDF Viewer', 'Read a PDF with zoom, search, page jump and printing.', 'viewer', {}, { prio: 8, kw: 'open read view' }),
    inf('pdf-metadata', 'PDF Metadata', 'See and edit title, author, subject, keywords and dates.', 'meta', { kw: 'properties info author title' }),
    inf('pdf-structure-inspector', 'PDF Structure Inspector', 'Browse the internal object tree of a PDF.', 'structure', { kw: 'objects catalog trailer debug' }),
    inf('pdf-page-counter', 'PDF Page Counter', 'Count pages in one or many PDFs at once.', 'count', { multi: true, kw: 'how many pages' }),
    inf('pdf-page-size', 'PDF Page Size & Orientation', 'See the size and orientation of every page.', 'pagesize', { kw: 'dimensions a4 letter landscape portrait' }),
    inf('pdf-version-checker', 'PDF Version Checker', 'Find out which PDF version a file uses.', 'version', { multi: true, kw: 'version 1.4 1.7' }),
    inf('pdf-font-inspector', 'PDF Font Inspector', 'List the fonts used in a PDF and whether they are embedded.', 'fonts', { kw: 'fonts embedded' }),
    inf('pdf-attachment-extractor', 'PDF Attachment Extractor', 'Save files attached inside a PDF.', 'attachments', { kw: 'embedded files attachments' }),
    inf('pdf-color-space-inspector', 'PDF Color Space Inspector', 'See whether pages and images use RGB, CMYK, grey or spot colours.', 'colorspace', { kw: 'cmyk rgb print' }),
    inf('pdf-word-counter', 'PDF Word Counter', 'Count words, characters and sentences in a PDF, per page and in total.', 'words', { also: ['text'], kw: 'count words' }),
    vw('pdf-presentation-mode', 'PDF Presentation Mode', 'Show a PDF as full-screen slides with keyboard control and a timer.', 'present', {}, { kw: 'slideshow present fullscreen' }),
  ]),
  share('latex-editor'),
];
