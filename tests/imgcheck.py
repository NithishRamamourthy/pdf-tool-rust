"""Measure an image for the functional tests: python3 scripts/imgcheck.py OUT [REF]. Prints JSON.
Needs Pillow and numpy. Used only by the test scripts, never by the site."""
import json, sys
import numpy as np
from PIL import Image

def lap(g):
    return float(np.var(g[1:-1, 1:-1] * 4 - g[:-2, 1:-1] - g[2:, 1:-1] - g[1:-1, :-2] - g[1:-1, 2:]))

def measure(path, ref=None):
    im = Image.open(path)
    r = {'format': im.format, 'w': im.width, 'h': im.height, 'mode': im.mode, 'frames': getattr(im, 'n_frames', 1),
         'exif': bool(im.getexif()), 'icc': 'icc_profile' in im.info}
    rgba = np.asarray(im.convert('RGBA')).astype(float)
    a, rgb = rgba[..., 3], rgba[..., :3]
    g = rgb @ [0.299, 0.587, 0.114]
    r.update(mean=[round(x, 1) for x in rgb.mean((0, 1))], lum=round(float(g.mean()), 1), alphaMin=int(a.min()), alphaMax=int(a.max()),
             transparentShare=round(float((a < 10).mean()), 4),
             colors=int(len(np.unique(rgba.reshape(-1, 4).astype(np.uint8), axis=0))),
             chanLevels=[int(len(np.unique(rgb[..., i]))) for i in range(3)], maxV=int(rgb.max()), minV=int(rgb.min()),
             graySpread=round(float(np.percentile(np.abs(rgb - rgb.mean(2, keepdims=True)).max(2), 99)), 1),
             sepiaShare=round(float(((rgb[..., 0] >= rgb[..., 1] - 2) & (rgb[..., 1] >= rgb[..., 2] - 2)).mean()), 3),
             sharp=round(lap(g), 1), corner=round(float(np.concatenate([g[:20, :20].ravel(), g[-20:, -20:].ravel()]).mean()), 1),
             center=round(float(g[g.shape[0] // 2 - 20:g.shape[0] // 2 + 20, g.shape[1] // 2 - 20:g.shape[1] // 2 + 20].mean()), 1))
    if ref:
        ri = Image.open(ref).convert('RGBA').resize((im.width, im.height))
        rr = np.asarray(ri).astype(float)[..., :3]
        rg = rr @ [0.299, 0.587, 0.114]
        r['diff'] = round(float(np.abs(rgb - rr).mean()), 2)
        r['invDiff'] = round(float(np.abs(rgb - (255 - rr)).mean()), 2)
        r['refLum'] = round(float(rg.mean()), 1); r['refSharp'] = round(lap(rg), 1)
        r['refCorner'] = round(float(np.concatenate([rg[:20, :20].ravel(), rg[-20:, -20:].ravel()]).mean()), 1)
        r['flipDiff'] = round(float(np.abs(rgb - rr[:, ::-1]).mean()), 2)
        r['corr'] = round(float(np.corrcoef(g.ravel(), rg.ravel())[0, 1]), 3) if g.std() > 0 and rg.std() > 0 else 0
    return r

def region(path, box):
    im = Image.open(path).convert('RGBA'); x0, y0, x1, y1 = box
    a = np.asarray(im.crop((int(x0 * im.width), int(y0 * im.height), int(x1 * im.width), int(y1 * im.height)))).astype(float)
    rgb = a[..., :3]
    return {'mean': [round(x, 1) for x in rgb.mean((0, 1))], 'lum': round(float((rgb @ [0.299, 0.587, 0.114]).mean()), 1),
            'std': round(float(rgb.std((0, 1)).mean()), 2), 'alpha': round(float(a[..., 3].mean()), 1),
            'colors': int(len(np.unique(a.reshape(-1, 4).astype(np.uint8), axis=0)))}

if sys.argv[1] == '--region':
    print(json.dumps(region(sys.argv[3], [float(x) for x in sys.argv[2].split(',')])))
else:
    print(json.dumps(measure(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)))
