#!/usr/bin/env python3
"""Builds the sample files in scripts/fixtures/ used by scripts/functional.mjs.

The fixtures are committed, so you only need this to change them.
Needs Python 3 with Pillow, reportlab and pypdf, plus ffmpeg on the PATH.
"""
import io, json, math, os, random, shutil, subprocess, tarfile, zipfile, struct
from PIL import Image, ImageDraw, ImageFont
from reportlab.lib.pagesizes import A4, letter
from reportlab.pdfgen import canvas
from reportlab.lib.utils import ImageReader
from pypdf import PdfReader, PdfWriter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'fixtures')
FONT = os.path.join(HERE, '..', 'vendor', 'pdffonts', 'DejaVuSans-Bold.ttf')
os.makedirs(OUT, exist_ok=True)
P = lambda *n: os.path.join(OUT, *n)
random.seed(7)


def font(size):
    return ImageFont.truetype(FONT, size)


# ---------- Images ----------
def scene(w=640, h=480):
    im = Image.new('RGB', (w, h))
    d = ImageDraw.Draw(im)
    for y in range(h):  # sky to ground gradient
        t = y / h
        d.line([(0, y), (w, y)], fill=(int(40 + 160 * t), int(120 + 60 * t), int(220 - 150 * t)))
    d.ellipse([w * .65, h * .1, w * .85, h * .1 + w * .2], fill=(255, 210, 60))
    d.polygon([(0, h * .8), (w * .3, h * .45), (w * .6, h * .8)], fill=(60, 90, 70))
    d.polygon([(w * .35, h * .8), (w * .7, h * .5), (w, h * .8)], fill=(80, 110, 80))
    d.rectangle([0, h * .8, w, h], fill=(110, 80, 50))
    d.text((20, 20), 'OFFGRID', font=font(48), fill=(255, 255, 255))
    return im


photo = scene()
exif = Image.Exif()
exif[0x010F] = 'Offgrid Camera Co'      # Make
exif[0x0110] = 'Test Model 1'           # Model
exif[0x0132] = '2026:12:13 10:30:00'     # DateTime
gps = exif.get_ifd(0x8825)
gps[1] = 'S'; gps[2] = (33.0, 51.0, 54.0); gps[3] = 'E'; gps[4] = (151.0, 12.0, 36.0)
photo.save(P('photo.jpg'), quality=88, exif=exif)
photo.save(P('photo.png'))
photo.save(P('photo.webp'), quality=85)
photo.resize((320, 240)).save(P('photo.avif'), quality=60)
photo.resize((320, 240)).save(P('photo.bmp'))
scene(320, 240).transpose(Image.FLIP_LEFT_RIGHT).save(P('photo2.png'))

frames = []
for c in [(220, 40, 40), (40, 180, 60), (40, 80, 220)]:
    f = Image.new('RGB', (120, 90), c)
    ImageDraw.Draw(f).rectangle([30, 20, 90, 70], fill=(255, 255, 255))
    frames.append(f)
frames[0].save(P('anim.gif'), save_all=True, append_images=frames[1:], duration=200, loop=0)

logo = Image.new('RGB', (300, 200), 'white')
d = ImageDraw.Draw(logo)
d.ellipse([40, 40, 160, 160], fill=(20, 90, 200))
d.text((175, 85), 'LOGO', font=font(32), fill=(30, 30, 30))
logo.save(P('logo-white.png'))

green = Image.new('RGB', (300, 200), (0, 200, 0))
ImageDraw.Draw(green).rectangle([100, 50, 200, 150], fill=(200, 30, 30))
green.save(P('green.png'))

sig = Image.new('RGB', (400, 200), (246, 244, 238))
d = ImageDraw.Draw(sig)
pts = [(40 + i * 3, 110 + 35 * math.sin(i / 9) * math.cos(i / 23)) for i in range(110)]
d.line(pts, fill=(20, 30, 90), width=4)
d.line([(60, 150), (340, 140)], fill=(20, 30, 90), width=3)
for _ in range(400):  # paper noise
    x, y = random.randrange(400), random.randrange(200)
    sig.putpixel((x, y), (230, 228, 220))
sig.save(P('signature.png'))

# A QR code for "https://example.com/offgrid", from the matrix printed by qr-matrix.json (made with qrcode-generator).
qm = json.load(open(P('qr-matrix.json')))
n = len(qm); s = 8; q = Image.new('RGB', ((n + 8) * s, (n + 8) * s), 'white')
dq = ImageDraw.Draw(q)
for r in range(n):
    for c in range(n):
        if qm[r][c]:
            dq.rectangle([(c + 4) * s, (r + 4) * s, (c + 5) * s - 1, (r + 5) * s - 1], fill='black')
q.save(P('qr.png'))

open(P('icon.svg'), 'w').write('''<?xml version="1.0" encoding="UTF-8"?>
<!-- Made for Offgrid's tests -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="200" height="120" viewBox="0 0 200 120">
  <metadata>test fixture</metadata>
  <title>Offgrid icon</title>
  <g id="layer1">
    <rect x="0" y="0" width="200" height="120" fill="#ffffff"/>
    <circle cx="60" cy="60" r="40" fill="#1e5ac8" stroke="#000000" stroke-width="0"/>
    <path d="M 120.000 20.000 L 180.000 20.000 L 180.000 100.000 L 120.000 100.000 Z" fill="#f2b33d"/>
  </g>
</svg>
''')

# ---------- PDFs ----------
def make_pdf(path, pages, size=A4, title='Offgrid test document', watermark=False, image_on=2):
    c = canvas.Canvas(path, pagesize=size)
    c.setTitle(title); c.setAuthor('Offgrid Tests'); c.setSubject('Fixture'); c.setKeywords('offgrid, test')
    w, h = size
    for i in range(1, pages + 1):
        c.setFont('Helvetica-Bold', 28)
        c.drawString(72, h - 100, f'Page {i}')
        c.setFont('Helvetica', 12)
        c.drawString(72, h - 140, f'The quick brown fox jumps over the lazy dog on page {i}.')
        c.drawString(72, h - 160, 'Contact: jane.doe@example.com, invoice INV-0042.')
        if i == image_on:
            c.drawImage(ImageReader(photo.resize((320, 240))), 72, h - 450, 240, 180)
        if watermark:
            c.saveState(); c.setFont('Helvetica-Bold', 80); c.setFillColorRGB(.8, .8, .8)
            c.translate(w / 2, h / 2); c.rotate(45); c.drawCentredString(0, 0, 'DRAFT'); c.restoreState()
        c.showPage()
    c.save()


make_pdf(P('doc.pdf'), 4)
make_pdf(P('doc-b.pdf'), 2, size=letter, title='Second document')
make_pdf(P('watermarked.pdf'), 2, watermark=True)

# Front and back scans: fronts are pages 1,3,5; backs were scanned in reverse (6,4,2).
for name, nums in [('scan-front.pdf', [1, 3, 5]), ('scan-back.pdf', [6, 4, 2])]:
    c = canvas.Canvas(P(name), pagesize=A4)
    for n_ in nums:
        c.setFont('Helvetica-Bold', 40); c.drawString(72, 700, f'Sheet side {n_}'); c.showPage()
    c.save()

# A form with a text field and a checkbox.
c = canvas.Canvas(P('form.pdf'), pagesize=A4)
c.drawString(72, 760, 'Name:')
c.acroForm.textfield(name='name', x=120, y=750, width=200, height=20, value='Jane Doe')
c.drawString(72, 720, 'Agree:')
c.acroForm.checkbox(name='agree', x=120, y=715, size=14, checked=True)
c.showPage(); c.save()

r = PdfReader(P('doc.pdf')); wr = PdfWriter()
for pg in r.pages: wr.add_page(pg)
wr.encrypt(user_password='secret', owner_password='owner-secret', algorithm='AES-256')
wr.write(P('locked.pdf'))

r = PdfReader(P('doc.pdf')); wr = PdfWriter()
for pg in r.pages[:1]: wr.add_page(pg)
wr.add_attachment('notes.txt', b'Attached notes for the test.\n')
wr.write(P('attach.pdf'))

# ---------- Text and data ----------
open(P('a.txt'), 'w').write('hello world\nsecond line\n')
open(P('b.txt'), 'w').write('hello world\nchanged line\nthird line\n')
shutil.copy(P('a.txt'), P('a-copy.txt'))
open(P('notes.md'), 'w').write('# Notes\n\nSome **bold** text and a [link](https://example.com).\n\n## Section two\n\n- one\n- two\n')
open(P('page.html'), 'w').write('<!doctype html><html><head><title>Fixture page</title></head><body><h1>Hello page</h1><p>This is <b>bold</b> text.</p><ul><li>One</li><li>Two</li></ul></body></html>\n')
rows = [
    ['id', 'name', 'city', 'score', 'joined'],
    ['1', 'Ana Silva', 'Sydney', '92.5', '2024-01-15'],
    ['2', 'Ben Ong', 'Perth', '78', '2024-03-02'],
    ['3', 'Chen Wei', 'Sydney', '', '2024-05-20'],
    ['4', 'Dana Kim', 'Melbourne', '88', '2024-06-11'],
    ['2', 'Ben Ong', 'Perth', '78', '2024-03-02'],
    ['5', 'Eli Park', 'Brisbane', '65.5', '2024-08-30'],
]
open(P('data.csv'), 'w').write('\n'.join(','.join(r_) for r_ in rows) + '\n')
json.dump([{'id': int(r_[0]), 'name': r_[1], 'city': r_[2], 'score': float(r_[3]) if r_[3] else None} for r_ in rows[1:5]], open(P('data.json'), 'w'), indent=2)

# ---------- Archives ----------
with zipfile.ZipFile(P('arch.zip'), 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr('a.txt', 'hello world\nsecond line\n'); z.writestr('b.txt', 'second file\n'); z.writestr('sub/c.txt', 'nested file\n')
with tarfile.open(P('arch.tgz'), 'w:gz') as t:
    for nm, data in [('a.txt', b'hello world\nsecond line\n'), ('sub/c.txt', b'nested file\n')]:
        ti = tarfile.TarInfo(nm); ti.size = len(data); t.addfile(ti, io.BytesIO(data))

# ---------- Media ----------
ff = lambda *a: subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *a], check=True)
ff('-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=25:duration=3', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=3',
   '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-g', '25', '-c:a', 'aac', '-b:a', '64k', '-shortest', '-movflags', '+faststart', P('clip.mp4'))
# A detailed, high-bitrate clip for the compressor (the small clip above is already well compressed).
ff('-f', 'lavfi', '-i', 'testsrc2=size=480x360:rate=25:duration=2', '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', P('clip-hq.mp4'))
ff('-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono:d=1', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=1',
   '-filter_complex', '[0][1][2]concat=n=3:v=0:a=1,aformat=sample_rates=44100:channel_layouts=mono,volume=0.5', P('tone_gap.wav'))
ff('-f', 'lavfi', '-i', 'sine=frequency=440:duration=3', '-ac', '2', '-b:a', '128k', P('tone.mp3'))
print('fixtures written to', OUT)
