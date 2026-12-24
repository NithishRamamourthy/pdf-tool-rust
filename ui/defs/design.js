// Design: colour, CSS generators, type, SVG and icon tools. Tools that live in other categories are listed here with `share`.
import { t } from './_helpers.js';

const C = 'design';
const col = (id, name, desc, mode, meta = {}) => t(C, id, name, desc, 'colors', { mode }, meta);
const css = (id, name, desc, kind, meta = {}) => t(C, id, name, desc, 'cssgen', { kind }, meta);
const art = (id, name, desc, mode, meta = {}) => t(C, id, name, desc, 'bgart', { mode }, meta);
const svg = (id, name, desc, mode, meta = {}) => t(C, id, name, desc, 'svgtools', { mode }, { accepts: '.svg,image/svg+xml', ...meta });
const share = (id, ...also) => ({ share: id, also: also.length ? also : [C] });

export default [
  col('color-picker', 'Color Picker', 'Pick a colour and get HEX, RGB, HSL, HSV, CMYK, LAB and OKLCH, plus tints and shades.', 'picker', { prio: 1, kw: 'colour hex rgb hsl eyedropper' }),
  col('palette-generator', 'Palette Generator', 'Make colour palettes from harmony rules or at random, lock the ones you like and export them.', 'palette', { prio: 1, kw: 'colour scheme complementary analogous triadic' }),
  css('gradient-generator', 'Gradient Generator', 'Build linear, radial and conic CSS gradients with any number of stops.', 'gradient', { prio: 1, kw: 'linear-gradient background' }),
  css('shadow-generator', 'Shadow Generator', 'Layer box shadows with live preview and copy the CSS.', 'box-shadow', { kw: 'box-shadow elevation' }),
  css('border-radius-generator', 'Border Radius', 'Set each corner radius and copy the shorthand.', 'border-radius', { kw: 'rounded corners' }),
  col('contrast-checker', 'Contrast Checker', 'Check text and background colours against WCAG AA and AAA, with passing suggestions.', 'contrast', { prio: 1, kw: 'wcag accessibility a11y' }),
  css('type-scale-generator', 'Type Scale', 'Build a modular type scale from a base size and ratio, with CSS variables.', 'type-scale', { kw: 'typography modular scale font sizes' }),
  t(C, 'font-pairing', 'Font Pairing', 'Try heading and body font pairs on sample text, with suggested pairs and the CSS.', 'fonts', { mode: 'pair' }, { kw: 'typography fonts combination' }),
  t(C, 'font-preview', 'Font Preview', 'Preview text in the bundled fonts, your own font files or installed fonts.', 'fonts', { mode: 'preview' }, { accepts: '.ttf,.otf,.woff,.woff2', kw: 'typeface ttf otf woff tester' }),
  svg('svg-viewer', 'SVG Viewer', 'Open an SVG safely and view it on light, dark or a checkerboard, with zoom.', 'view'),
  svg('svg-optimizer', 'SVG Optimizer', 'Shrink SVG files with SVGO, one at a time or in a batch.', 'optimize', { multi: true, kw: 'svgo minify compress' }),
  svg('svg-to-png', 'SVG to PNG', 'Render SVG to PNG, JPG or WebP at any scale.', 'topng', { multi: true, kw: 'convert rasterize' }),
  svg('svg-inspector', 'SVG Inspector', 'See an SVG\'s size, colours, element counts, IDs and fonts.', 'inspect'),
  css('spacing-calculator', 'Spacing Calculator', 'Generate a consistent spacing scale as CSS variables.', 'spacing', { kw: 'space scale margin padding tokens' }),
  css('text-shadow-generator', 'Text Shadow Generator', 'Layer text shadows for neon, 3D, outline and retro effects.', 'text-shadow'),
  css('glassmorphism-generator', 'Glassmorphism Generator', 'Frosted glass cards with backdrop blur, tint and border.', 'glass', { kw: 'glass frosted backdrop-filter' }),
  css('neumorphism-generator', 'Neumorphism Generator', 'Soft UI shapes: flat, concave, convex or pressed.', 'neumorphism', { kw: 'soft ui' }),
  css('neo-brutalism-generator', 'Neo-Brutalism Generator', 'Bold cards with thick borders and hard offset shadows.', 'neo-brutalism', { kw: 'brutalist' }),
  css('css-button-generator', 'CSS Button Generator', 'Style a button with hover, active and focus states, and copy the CSS and HTML.', 'button'),
  css('css-blob-generator', 'CSS Blob Generator', 'Organic blob shapes as SVG or pure CSS, with an optional morphing animation.', 'blob', { kw: 'shape organic svg' }),
  css('css-noise-generator', 'CSS Noise Generator', 'Add grain to a colour or gradient with an SVG noise layer in pure CSS.', 'css-noise', { kw: 'grain texture' }),
  css('css-clamp-generator', 'CSS clamp() Generator', 'Make a value that scales smoothly between two screen widths.', 'clamp', { kw: 'fluid responsive clamp' }),
  css('responsive-font-calculator', 'Responsive Font Calculator', 'A fluid type scale that grows from phone to desktop, as CSS variables.', 'responsive-font', { kw: 'fluid typography clamp' }),
  col('image-color-blindness-simulator', 'Image Color Blindness Simulator', 'See an image as people with different kinds of colour blindness see it.', 'blind', { accepts: 'image/*', also: ['image'], kw: 'colour vision deficiency protanopia deuteranopia tritanopia' }),
  art('background-generator', 'Background Generator', 'Layered waves, peaks, steps, blobs, circles and low-poly backgrounds as SVG or PNG.', 'background', { kw: 'wallpaper svg waves hero' }),
  css('mesh-gradient-generator', 'Mesh Gradient Generator', 'Soft multi-colour mesh gradients from blended radial points.', 'mesh-gradient'),
  art('pattern-generator', 'Pattern Generator', 'Seamless SVG tile patterns: dots, hexagons, waves, bricks and more.', 'pattern', { kw: 'seamless tile svg background' }),
  art('noise-texture-generator', 'Noise Texture Generator', 'Grain, smooth noise, clouds, marble and paper textures as PNG.', 'noise', { kw: 'grain texture perlin' }),
  css('css-pattern-generator', 'CSS Pattern Generator', 'Background patterns made only of CSS gradients.', 'css-pattern'),
  share('px-rem-em-converter'), share('viewport-unit-calculator'), share('8px-grid-calculator'), share('golden-ratio-calculator'),
  col('image-color-extractor', 'Image Color Extractor', 'Click any point of an image to get its colour, and see its main colours.', 'extract', { accepts: 'image/*', also: ['image'], kw: 'eyedropper pick colour from image' }),
  col('image-palette-from-image', 'Image Palette from Image', 'Pull a palette of 3 to 12 colours from a photo and export it.', 'imgpalette', { accepts: 'image/*', also: ['image'] }),
  t(C, 'favicon-generator', 'Favicon Generator', 'Turn an image into favicon.ico, PNG icons, a web manifest and the HTML tags.', 'favicon', { mode: 'image' }, { accepts: 'image/*', also: ['image'], kw: 'ico icon apple-touch manifest' }),
  t(C, 'letter-emoji-favicon', 'Letter / Emoji Favicon', 'Make a favicon from a letter, initials or an emoji.', 'favicon', { mode: 'letter' }, { kw: 'ico icon text emoji' }),
  t(C, 'image-sprite-sheet-generator', 'Image Sprite Sheet Generator', 'Pack images into one sprite sheet with CSS classes or JSON frames.', 'sprite', {}, { accepts: 'image/*', multi: true, also: ['image'], kw: 'css sprites atlas spritesheet' }),
  art('placeholder-image-generator', 'Placeholder Image Generator', 'Placeholder images of any size and colour, as PNG, JPG, WebP or SVG.', 'placeholder', { also: ['image'], kw: 'dummy image mockup' }),
  share('css-formatter'), share('css-playground'), share('code-to-image'), share('lorem-ipsum'), share('aspect-ratio-calculator'), share('dpi-print-size'),
];
