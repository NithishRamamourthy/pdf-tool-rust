// The list of picture effects: their names, settings and one-click looks. The Rust engine (crates/img/src/fx.rs) does the work, for the previews and for the saved files.
import { makeCanvas } from './ui.js';

export const copyCanvas = (c) => { const [o, x] = makeCanvas(c.width, c.height); x.drawImage(c, 0, 0); return o; };
// params: [key, label, min, max, default] | [key, label, 'color' | 'check', default] | [key, label, ...[value, name]]
export const FX = {
  adjust: { name: 'Adjust', params: [['brightness', 'Brightness', -100, 100, 0], ['contrast', 'Contrast', -100, 100, 0], ['saturation', 'Saturation', -100, 100, 0], ['exposure', 'Exposure', -100, 100, 0], ['warmth', 'Warmth', -100, 100, 0], ['tint', 'Tint', -100, 100, 0], ['highlights', 'Highlights', -100, 100, 0], ['shadows', 'Shadows', -100, 100, 0]] },
  grayscale: { name: 'Grayscale', params: [['amount', 'Amount', 0, 100, 100], ['mode', 'Method', ['luma', 'Luminance'], ['avg', 'Average'], ['red', 'Red channel'], ['green', 'Green channel'], ['blue', 'Blue channel']]] },
  sepia: { name: 'Sepia', params: [['amount', 'Amount', 0, 100, 100]] },
  invert: { name: 'Invert', params: [['amount', 'Amount', 0, 100, 100]] },
  duotone: { name: 'Duotone', params: [['dark', 'Shadows', 'color', '#1e1b4b'], ['light', 'Highlights', 'color', '#fde047'], ['contrast', 'Contrast', -50, 100, 10]] },
  posterize: { name: 'Posterize', params: [['levels', 'Levels', 2, 16, 4]] },
  threshold: { name: 'Black & white threshold', params: [['t', 'Threshold', 0, 255, 128], ['dither', 'Dithering', ['none', 'None'], ['fs', 'Floyd–Steinberg'], ['atk', 'Atkinson'], ['bayer', 'Ordered (Bayer)']]] },
  emboss: { name: 'Emboss', params: [['strength', 'Strength', 1, 5, 2], ['color', 'Keep colour', 'check', false]] },
  edges: { name: 'Edge detection', params: [['mode', 'Method', ['sobel', 'Sobel'], ['laplace', 'Laplacian']], ['invert', 'Dark lines on white', 'check', true], ['boost', 'Strength', 1, 5, 2]] },
  sketch: { name: 'Pencil sketch', params: [['radius', 'Stroke softness', 1, 30, 8], ['darkness', 'Darkness', 0, 100, 40], ['color', 'Keep colour', 'check', false]] },
  halftone: { name: 'Halftone', params: [['size', 'Dot spacing', 3, 40, 10], ['angle', 'Angle', 0, 90, 45], ['ink', 'Ink', 'color', '#111111'], ['paper', 'Paper', 'color', '#ffffff'], ['cmyk', 'Colour (CMYK)', 'check', false]] },
  pixelate: { name: 'Pixelate', params: [['size', 'Block size', 2, 80, 12], ['shape', 'Shape', ['square', 'Squares'], ['circle', 'Circles']]] },
  colorize: { name: 'Colorize', params: [['color', 'Colour', 'color', '#2563eb'], ['amount', 'Strength', 0, 100, 70]] },
  vignette: { name: 'Vignette', params: [['amount', 'Strength', 0, 100, 60], ['size', 'Size', 0, 100, 55], ['color', 'Colour', 'color', '#000000'], ['round', 'Round', 'check', false]] },
  grain: { name: 'Film grain', params: [['amount', 'Amount', 0, 100, 30], ['size', 'Grain size', 1, 4, 1], ['mono', 'Mono grain', 'check', true]] },
  blur: { name: 'Blur', params: [['radius', 'Radius', 0, 60, 6]] },
  sharpen: { name: 'Sharpen', params: [['amount', 'Amount', 0, 300, 80], ['radius', 'Radius', 1, 10, 2]] },
  gamma: { name: 'Gamma', params: [['gamma', 'Gamma ×100', 20, 400, 100]] },
  hue: { name: 'Hue shift', params: [['deg', 'Shift', -180, 180, 90]] },
  solarize: { name: 'Solarize', params: [['t', 'Threshold', 0, 255, 128]] },
};
// One-click looks for the effects gallery: a list of [fx, params] steps.
export const LOOKS = {
  'Vivid': [['adjust', { contrast: 15, saturation: 35, brightness: 3 }]], 'Muted': [['adjust', { saturation: -45, contrast: -10, brightness: 6 }]], 'Warm': [['adjust', { warmth: 45, saturation: 10 }]], 'Cool': [['adjust', { warmth: -45, tint: -5 }]],
  'Vintage': [['sepia', { amount: 55 }], ['adjust', { contrast: -10, brightness: 6 }], ['vignette', { amount: 45, size: 50, color: '#2b1a0a' }], ['grain', { amount: 14, size: 1, mono: true }]],
  'Noir': [['grayscale', { amount: 100, mode: 'luma' }], ['adjust', { contrast: 40 }], ['vignette', { amount: 55, size: 45, color: '#000000' }]], 'Fade': [['adjust', { contrast: -30, brightness: 12, saturation: -20 }]],
  'Dramatic': [['adjust', { contrast: 45, shadows: -20, highlights: 15, saturation: -10 }], ['vignette', { amount: 40, size: 55, color: '#000000' }]], 'Golden hour': [['adjust', { warmth: 60, exposure: 8, contrast: 8 }], ['vignette', { amount: 25, size: 60, color: '#5a2d00' }]],
  'Pop art': [['posterize', { levels: 4 }], ['adjust', { saturation: 60 }]], 'Comic': [['posterize', { levels: 5 }], ['sharpen', { amount: 150, radius: 2 }]], 'Cyanotype': [['duotone', { dark: '#0b2a4a', light: '#e8f4ff', contrast: 10 }]],
  'Lomo': [['adjust', { contrast: 30, saturation: 25 }], ['vignette', { amount: 70, size: 40, color: '#000000' }]], 'Dreamy': [['blur', { radius: 2 }], ['adjust', { brightness: 12, contrast: -15, saturation: 10 }]], 'Film': [['adjust', { contrast: 10, saturation: -10, warmth: 10 }], ['grain', { amount: 25, size: 1, mono: true }]],
};
export function defaults(k) { const o = {}; for (const pr of FX[k].params) { const [key, , a, b, d] = pr; o[key] = Array.isArray(a) ? a[0] : a === 'color' || a === 'check' ? b : d; } return o; }
/** Steps for the engine, with every setting filled in. `k`: how much smaller a preview is than the real picture, so sizes in pixels shrink with it. */
export const fxStep = (steps, amount = 1, k = 1) => ({ do: 'fx', amount, list: steps.map(([n, p]) => { const o = { ...defaults(n), ...p }; if (k < 1) for (const key of ({ blur: ['radius'], sharpen: ['radius'], sketch: ['radius'], halftone: ['size'], pixelate: ['size'], grain: ['size'] })[n] || []) o[key] *= k; return [n, o]; }) });
