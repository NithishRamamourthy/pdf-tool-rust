# Fixture for the privacy scanner: a JPEG with GPS and camera details, JavaScript, an attachment,
# a comment with an author, a web link, document info and an older revision.
import io, os
from PIL import Image, ImageDraw
from reportlab import rl_config
rl_config.useA85 = 0
from reportlab.pdfgen import canvas
from pypdf import PdfReader, PdfWriter
from pypdf.generic import DictionaryObject, NameObject, TextStringObject, ArrayObject, FloatObject, NumberObject
D = os.path.join(os.path.dirname(__file__), 'fixtures')
img = Image.new('RGB', (320, 200), (90, 140, 200)); dr = ImageDraw.Draw(img); dr.rectangle([40, 120, 280, 180], fill=(60, 120, 60))
ex = Image.Exif(); ex[0x010F] = 'Sample Camera Co'; ex[0x0110] = 'Model 7'; ex[0x0132] = '2026:11:02 09:30:00'
gps = {1: 'S', 2: (33.0, 52.0, 4.0), 3: 'E', 4: (151.0, 12.0, 26.0)}; ex[0x8825] = gps
jp = os.path.join(D, '_gps.jpg'); img.save(jp, 'JPEG', exif=ex.tobytes(), quality=90)
buf = io.BytesIO(); c = canvas.Canvas(buf, pagesize=(595, 842))
c.setFont('Helvetica-Bold', 18); c.drawString(60, 770, 'Site visit notes')
c.setFont('Helvetica', 11); c.drawString(60, 745, 'Contact jane.doe@example.com or call 0412 345 678 for access.')
c.drawImage(jp, 60, 480, 320, 200); c.setTitle('Site visit'); c.setAuthor('Jane Doe'); c.setCreator('NotesApp 2.0'); c.save()
r = PdfReader(io.BytesIO(buf.getvalue())); w = PdfWriter(); w.append(r)
w.add_js('app.alert("hello");')
w.add_attachment('budget.txt', b'Budget draft: 18,400')
pg = w.pages[0]
note = DictionaryObject({NameObject('/Type'): NameObject('/Annot'), NameObject('/Subtype'): NameObject('/Text'), NameObject('/Rect'): ArrayObject([FloatObject(400), FloatObject(760), FloatObject(420), FloatObject(780)]), NameObject('/T'): TextStringObject('Jane Doe'), NameObject('/Contents'): TextStringObject('Check the fence price')})
link = DictionaryObject({NameObject('/Type'): NameObject('/Annot'), NameObject('/Subtype'): NameObject('/Link'), NameObject('/Rect'): ArrayObject([FloatObject(60), FloatObject(740), FloatObject(300), FloatObject(756)]), NameObject('/Border'): ArrayObject([NumberObject(0), NumberObject(0), NumberObject(0)]), NameObject('/A'): DictionaryObject({NameObject('/S'): NameObject('/URI'), NameObject('/URI'): TextStringObject('https://tracker.example.net/open?id=42')})})
pg[NameObject('/Annots')] = ArrayObject([w._add_object(note), w._add_object(link)])
out = io.BytesIO(); w.write(out); base = out.getvalue()
# add an incremental update so an older version stays in the file
w2 = PdfWriter(io.BytesIO(base), incremental=True); w2.add_metadata({'/Title': 'Site visit (final)'})
o2 = io.BytesIO(); w2.write(o2); open(os.path.join(D, 'private.pdf'), 'wb').write(o2.getvalue()); os.remove(jp)
print('ok', o2.getvalue().count(b'%%EOF'))
# A PDF with one large, high-quality photo, for the compression levels.
import random
random.seed(7); big = Image.new('RGB', (2400, 1600)); px = big.load()
for y in range(0, 1600, 4):
    for x in range(0, 2400, 4):
        c = (int(120 + 100 * ((x / 2400) - .5)) + random.randint(-30, 30), int(150 + 60 * (y / 1600)) + random.randint(-30, 30), 180 + random.randint(-40, 40))
        for dy in range(4):
            for dx in range(4): px[x + dx, y + dy] = c
bj = os.path.join(D, '_big.jpg'); big.save(bj, 'JPEG', quality=95)
c = canvas.Canvas(os.path.join(D, 'photo-heavy.pdf'), pagesize=(595, 842)); c.setFont('Helvetica-Bold', 20); c.drawString(60, 780, 'Holiday photos'); c.drawImage(bj, 40, 300, 515, 343); c.showPage(); c.save(); os.remove(bj)
