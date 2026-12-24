# A phone photo of a paper page lying at an angle on a dark desk, for Scan to PDF.
import os, random
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter
D = os.path.join(os.path.dirname(__file__), 'fixtures'); random.seed(3)
W, H = 850, 1100; paper = Image.new('RGB', (W, H), (250, 248, 242)); d = ImageDraw.Draw(paper)
try: big = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 64); small = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 30)
except Exception: big = small = ImageFont.load_default()
d.text((70, 80), 'RECEIPT', fill=(20, 20, 20), font=big)
for i, t in enumerate(['Corner Hardware Store', 'Hammer          24.90', 'Nails (box)      6.50', 'Paint 2 L       38.00', 'Total           69.40']): d.text((70, 220 + i * 70), t, fill=(30, 30, 30), font=small)
quad = [(380, 140), (1180, 190), (1230, 1090), (330, 1050)]  # TL TR BR BL in the photo
def coeffs(dst, src):
    A = []; B = []
    for (x, y), (u, v) in zip(dst, src): A += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]; B += [u, v]
    return np.linalg.solve(np.array(A, float), np.array(B, float)).tolist()
c = coeffs(quad, [(0, 0), (W, 0), (W, H), (0, H)])
PW, PH = 1600, 1200; photo = Image.new('RGB', (PW, PH)); px = photo.load()
for y in range(PH):
    for x in range(PW): n = random.randint(-8, 8); px[x, y] = (70 + n + x // 80, 48 + n, 32 + n)
warped = paper.transform((PW, PH), Image.PERSPECTIVE, c, Image.BICUBIC)
mask = Image.new('L', (PW, PH), 0); ImageDraw.Draw(mask).polygon(quad, fill=255)
photo.paste(warped, (0, 0), mask)
# uneven light: darker towards the bottom right
arr = np.array(photo).astype(float); yy, xx = np.mgrid[0:PH, 0:PW]; arr *= (1 - .25 * (xx / PW) * (yy / PH))[..., None]
Image.fromarray(arr.clip(0, 255).astype('uint8')).filter(ImageFilter.GaussianBlur(.6)).save(os.path.join(D, 'desk-photo.jpg'), quality=88)
print('ok')
