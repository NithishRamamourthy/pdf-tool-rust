// Social: images sized for each platform, and help with post text.
import { t } from './_helpers.js';
const C = 'social';
const so = (id, name, desc, mode, cfg = {}, meta = {}) => t(C, id, name, desc, 'social', { mode, ...cfg }, meta);
const share = (id, ...also) => ({ share: id, also: also.length ? also : [C] });
const pre = (id, name, preset, desc, meta = {}) => so(id, name, desc, 'maker', { preset }, { kw: 'template banner cover size', ...meta });
export default [
  so('social-image-maker', 'Social Image Maker', 'Design a post image with a headline, background and logo, in any platform size.', 'maker', {}, { prio: 4, kw: 'banner post graphic template canva' }),
  so('social-image-resizer', 'Social Image Resizer', 'Turn one picture into every social size at once: crop, fit or blur-fill.', 'resize', {}, { accepts: 'image/*', multi: true, prio: 3, kw: 'instagram twitter linkedin youtube sizes' }),
  pre('instagram-post', 'Instagram Post (1080×1080)', 'ig-post', 'A square Instagram post image with your text.'),
  pre('instagram-story', 'Instagram Story (1080×1920)', 'ig-story', 'A tall story or Reel cover image.'),
  pre('x-post-image', 'X / Twitter Post Image (1600×900)', 'x-post', 'A wide image for a post on X.'),
  pre('x-header', 'X / Twitter Header (1500×500)', 'x-header', 'A profile header banner for X.'),
  pre('linkedin-post', 'LinkedIn Post (1200×627)', 'li-post', 'An image for a LinkedIn post or article.'),
  pre('linkedin-banner', 'LinkedIn Banner (1584×396)', 'li-banner', 'A profile background banner for LinkedIn.'),
  pre('youtube-thumbnail', 'YouTube Thumbnail (1280×720)', 'yt-thumb', 'A bold video thumbnail.'),
  pre('youtube-banner', 'YouTube Banner (2560×1440)', 'yt-banner', 'A channel banner, with the text kept in the safe middle area.', { note: 'YouTube shows only the middle 1546×423 on every device, so keep text centred.' }),
  pre('open-graph-image', 'Open Graph Image (1200×630)', 'og', 'The preview image shown when a link is shared.', { also: ['dev'], kw: 'og:image link preview meta' }),
  so('profile-picture-maker', 'Profile Picture Maker', 'Crop a photo into a round or square profile picture, with a ring.', 'pfp', {}, { accepts: 'image/*', kw: 'avatar pfp circle crop' }),
  so('social-character-counter', 'Social Character Counter', 'Count characters for X, Instagram, LinkedIn, TikTok, YouTube and more.', 'counter', {}, { kw: 'tweet length limit 280' }),
  so('caption-formatter', 'Caption Formatter', 'Tidy a caption: spacing, bullets, blank lines and hashtags at the end.', 'caption', {}, { kw: 'instagram caption format' }),
  so('line-break-formatter', 'Line Break Formatter', 'Keep blank lines in Instagram and TikTok captions.', 'linebreak', {}, { kw: 'instagram spacing invisible character' }),
  so('hashtag-formatter', 'Hashtag Formatter', 'Turn words and phrases into clean, unique hashtags.', 'hashtag', {}, { kw: 'hashtags camelcase' }),
  so('thread-splitter', 'Thread Splitter', 'Split long text into numbered posts for X, Threads, Bluesky or Mastodon.', 'thread', {}, { kw: 'tweetstorm thread split' }),
  ...['meme-generator', 'add-caption-to-image', 'url-cleaner', 'utm-builder', 'code-to-image', 'extract-hashtags', 'extract-mentions', 'fancy-text', 'bold-text', 'italic-text', 'cursive-text', 'strikethrough-text', 'upside-down-text', 'small-caps-text', 'bubble-text', 'qr-code-generator'].map(id => share(id)),
];
