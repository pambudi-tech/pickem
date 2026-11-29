// Category rules. First match wins.
const AG_CATEGORIES = [
  { id: 'photos', label: 'Photos' },
  { id: 'thumbnails', label: 'Thumbnails' },
  { id: 'avatars', label: 'Avatars' },
  { id: 'icons', label: 'Icons' },
  { id: 'logos', label: 'Logos & Favicons' },
  { id: 'svg', label: 'SVG' },
  { id: 'backgrounds', label: 'Backgrounds' },
  { id: 'animated', label: 'GIF & Animation' },
  { id: 'video', label: 'Video & Audio' },
  { id: 'models', label: '3D models' },
  { id: 'fonts', label: 'Fonts' },
];

function agClassify(a) {
  const h = a.hints || '';
  const nat = Math.max(a.w || 0, a.h || 0);
  const ren = Math.max(a.rw || 0, a.rh || 0);
  const size = nat || ren;
  const shown = ren || nat;
  if (a.kind === 'video' || a.kind === 'audio' || a.kind === 'stream') return 'video';
  if (a.kind === 'font') return 'fonts';
  if (a.kind === 'model') return 'models';
  if (a.kind === 'lottie' || a.ext === 'gif' || a.ext === 'apng' || a.animated) return 'animated';
  if (a.source === 'icon' || /\blogo|brand|wordmark|site-?mark|navbar-brand|favicon/.test(h) || /logo/i.test(a.url || '')) {
    if (!(nat > 900 && a.source !== 'icon')) return 'logos';
  }
  const iconHint = /\bicons?\b|icon[-_]|[-_]icon|\bico\b|glyph|emoji|badge|chevron|arrow|caret|sprite/.test(h);
  if (a.kind === 'svg') return (shown && shown <= 64) || iconHint || a.inButton || a.source === 'svg-sprite' ? 'icons' : 'svg';
  const square = a.w && a.h ? Math.abs(a.w / a.h - 1) < 0.15 : a.rw && a.rh ? Math.abs(a.rw / a.rh - 1) < 0.15 : false;
  if (/avatar|profile|\buser|author|gravatar|\bpfp|headshot|member|owner|commenter/.test(h + ' ' + (a.url || '').toLowerCase()) && size <= 800 && shown >= 20) return 'avatars';
  if (a.round && square && shown >= 20 && shown <= 240) return 'avatars';
  if ((shown && shown <= 40) || (size && size <= 64) || (iconHint && size <= 160) || (a.inButton && shown <= 64)) return 'icons';
  if (a.source === 'css' && size > 480) return 'backgrounds';
  if (size && size <= 480) return 'thumbnails';
  return 'photos';
}
