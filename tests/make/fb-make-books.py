"""Makes scripts/fixtures/book.epub, book.mobi and pages.tif for the e-book and TIFF tests."""
import os, io, struct, zipfile
from PIL import Image, ImageDraw
here = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'fixtures')
P = lambda n: os.path.join(here, n)
photo = open(P('photo.jpg'), 'rb').read()

# EPUB 3 with two chapters, a picture and a cover
with zipfile.ZipFile(P('book.epub'), 'w') as z:
    z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip')
    z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OPS/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
    z.writestr('OPS/book.opf', '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">x1</dc:identifier><dc:title>The Lighthouse Keeper</dc:title><dc:creator>A. Writer</dc:creator><dc:language>en</dc:language></metadata><manifest><item id="c1" href="text/one.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/two.xhtml" media-type="application/xhtml+xml"/><item id="pic" href="images/photo.jpg" media-type="image/jpeg"/><item id="cov" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/></manifest><spine><itemref idref="c1"/><itemref idref="c2"/></spine></package>')
    x = lambda body: f'<?xml version="1.0"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>t</title></head><body>{body}</body></html>'
    z.writestr('OPS/text/one.xhtml', x('<h1>Chapter One</h1><p>The keeper climbed the <b>ninety steps</b> every evening.</p><p><img src="../images/photo.jpg" alt="view"/></p>'))
    z.writestr('OPS/text/two.xhtml', x('<h1>Chapter Two</h1><p>A storm came in from the west.</p><ul><li>wind</li><li>rain</li></ul>'))
    z.writestr('OPS/images/photo.jpg', photo); z.writestr('OPS/images/cover.jpg', photo)

# MOBI (PalmDOC compression, literal runs only) with one picture
html = '<html><body><h1>Harbour Notes</h1><p>Boats leave at <b>six</b> in the morning.</p><mbp:pagebreak/><p>Second part of the notes.</p><img recindex="00001"></body></html>'.encode('cp1252')
def palm(b):
    out = bytearray(); i = 0
    while i < len(b):
        chunk = b[i:i + 8]
        if all(c == 0 or 9 <= c <= 0x7f for c in chunk): out += chunk[:1]; i += 1
        else: out.append(len(chunk)); out += chunk; i += len(chunk)
    return bytes(out)
texts = [palm(html[i:i + 4096]) for i in range(0, len(html), 4096)]
title = b'Harbour Notes'
mobi = bytearray(b'MOBI' + struct.pack('>I', 0xe8) + struct.pack('>I', 2) + struct.pack('>I', 1252) + bytes(0xe8 - 16))
rec0 = bytearray(struct.pack('>HHIHHHH', 2, 0, len(html), len(texts), 4096, 0, 0)) + mobi
struct.pack_into('>I', rec0, 84, len(rec0)); struct.pack_into('>I', rec0, 88, len(title)); rec0 += title + b'\0\0'
first_img = 1 + len(texts); struct.pack_into('>I', rec0, 108, first_img); struct.pack_into('>H', rec0, 0xf2, 0)
records = [bytes(rec0)] + texts + [photo, b'FLIS' + bytes(32)]
n = len(records); head = bytearray(b'Harbour_Notes'.ljust(32, b'\0')) + bytes(28) + b'BOOKMOBI' + bytes(8) + struct.pack('>H', n)
off = 78 + n * 8 + 2; table = b''
for i, r in enumerate(records): table += struct.pack('>II', off, i * 2); off += len(r)
open(P('book.mobi'), 'wb').write(bytes(head) + table + b'\0\0' + b''.join(records))

# Multi-page TIFF: colour page (Deflate) and black-and-white page (Group 4)
a = Image.open(P('photo.jpg')).convert('RGB')
b = Image.new('1', (850, 1100), 1); d = ImageDraw.Draw(b); d.rectangle([100, 100, 750, 200], fill=0); d.text((120, 400), 'FAX PAGE TWO', fill=0)
a.save(P('pages.tif'), save_all=True, append_images=[b], compression='tiff_adobe_deflate', dpi=(150, 150))
b.save(P('fax.tif'), compression='group4', dpi=(200, 200))
print('ok')

# A "scanned" PDF: two pages that are only pictures of text (for OCR)
from PIL import ImageFont
from reportlab.pdfgen import canvas
from reportlab.lib.pagesizes import A4
from reportlab.lib.utils import ImageReader
import random
random.seed(4)
font = ImageFont.truetype(os.path.join(here, '..', '..', 'vendor', 'pdffonts', 'DejaVuSerif.ttf'), 34)
c = canvas.Canvas(P('scanned.pdf'), pagesize=A4)
pages = [['Invoice from Harbour Supplies', 'Total due: 418.50 dollars', 'Payment is due within thirty days.'], ['Delivery notes', 'The parcel arrived on Tuesday morning.', 'Signed by the warehouse manager.']]
for lines in pages:
    im = Image.new('L', (1240, 1754), 246); d = ImageDraw.Draw(im)
    for i, ln in enumerate(lines): d.text((120, 160 + i * 80), ln, font=font, fill=25)
    for _ in range(3000): im.putpixel((random.randrange(1240), random.randrange(1754)), random.randrange(200, 255))
    im = im.rotate(0.6, fillcolor=246)
    buf = io.BytesIO(); im.save(buf, 'JPEG', quality=80); buf.seek(0)
    c.drawImage(ImageReader(buf), 0, 0, width=A4[0], height=A4[1]); c.showPage()
c.save(); print('scanned ok')

# A short article with headings and paragraphs (for chat, summary and read-aloud tests)
from reportlab.platypus import SimpleDocTemplate, Paragraph, Spacer
from reportlab.lib.styles import getSampleStyleSheet
st = getSampleStyleSheet()
story = [Paragraph('Community Garden Plan', st['Title'])]
secs = {
 'Background': ['The town council set aside an empty lot on Mill Street for a community garden in March.', 'Residents asked for a place to grow vegetables, meet neighbours and teach children about food.', 'A survey of 240 households found that most people wanted raised beds close to the bus stop.'],
 'Budget': ['The total budget for the first year is 18,400 dollars.', 'Most of the money pays for soil, timber for raised beds and a rainwater tank.', 'A local hardware shop has offered to donate tools worth about 1,200 dollars.', 'Water costs are expected to be low because the tank collects rain from the shed roof.'],
 'Timeline': ['Building starts in September once the soil has been tested for lead.', 'The first planting day is planned for the second Saturday of October.', 'Volunteers will meet every Sunday morning to water, weed and share the harvest.'],
 'Risks': ['The main risk is that volunteers lose interest after the first season.', 'To prevent this, each bed will have two named caretakers and a shared roster.', 'Vandalism is a smaller risk, and a low fence with a gate will be built along the street side.'],
}
for h_, ps in secs.items():
    story.append(Paragraph(h_, st['Heading2']))
    for p in ps: story.append(Paragraph(p + ' ' + p.split(' ', 3)[-1].capitalize() if False else p, st['BodyText']))
    story.append(Spacer(1, 6))
SimpleDocTemplate(P('article.pdf'), title='Community Garden Plan', author='Mill Street Garden Group').build(story)
print('article ok')
