// Page scanner: finds every asset in the DOM (and the frame's resource timing log).
(() => {
  if (window.__AG) return;
  const S = window.__AG_SVG;

  const IMG_EXT = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'svg', 'bmp', 'ico', 'tif', 'tiff', 'apng', 'jfif', 'heic']);
  const VIDEO_EXT = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv', 'mkv']);
  const AUDIO_EXT = new Set(['mp3', 'm4a', 'aac', 'wav', 'ogg', 'oga', 'flac', 'opus']);
  const FONT_EXT = new Set(['woff', 'woff2', 'ttf', 'otf', 'eot']);
  const STREAM_EXT = new Set(['m3u8', 'mpd']);
  const MODEL_EXT = new Set(['glb', 'gltf', 'obj', 'fbx', 'stl', 'ply', 'usdz', 'dae', '3mf', 'vrm']);
  const LAZY_ATTRS = ['data-src', 'data-lazy-src', 'data-original', 'data-lazy', 'data-hi-res-src', 'data-full', 'data-full-src', 'data-zoom-image', 'data-large_image', 'data-large-src', 'data-image', 'data-bg', 'data-background', 'data-background-image'];
  const LAZY_SRCSET = ['data-srcset', 'data-lazy-srcset'];
  const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'image/bmp': 'bmp' };

  function abs(u) {
    if (!u) return null;
    u = String(u).trim();
    if (!u || u.startsWith('javascript:') || u === 'about:blank' || u === 'none') return null;
    try { return new URL(u, document.baseURI).href; } catch { return null; }
  }

  function extOf(url) {
    if (!url) return '';
    if (url.startsWith('data:')) {
      const m = /^data:([^;,]+)/.exec(url);
      return (m && MIME_EXT[m[1].toLowerCase()]) || '';
    }
    try {
      const p = new URL(url).pathname;
      const m = /\.([a-z0-9]{2,5})$/i.exec(p);
      if (m) return m[1].toLowerCase();
      const q = new URL(url).searchParams.get('format') || new URL(url).searchParams.get('fm');
      if (q && IMG_EXT.has(q.toLowerCase())) return q.toLowerCase();
    } catch {}
    return '';
  }

  // MediaWiki sites (Wikipedia, Wikimedia Commons, Fandom…) serve resized copies at
  //   …/thumb/a/ab/Name.svg/330px-Name.svg.png  — the original lives at …/a/ab/Name.svg
  function originalOf(url) {
    if (!/^https?:/.test(url)) return null;
    // Giphy shows animated WebP/MP4 renditions; the full GIF lives next to them as giphy.gif
    const g = /^(https?:\/\/(?:media\d*|i)\.giphy\.com\/media\/(?:v1\.[^/]+\/)?[^/]+)\/[^/?#]+\.(?:webp|mp4)(?:[?#].*)?$/i.exec(url);
    if (g) return `${g[1]}/giphy.gif`;
    // Google photos (Maps, Photos, Blogger…) are resized by a suffix: …/photoId=w203-h152-k-no.
    // "=s0" asks for the original upload. Profile pictures (/a/, /a-/) are left alone.
    const gu = /^(https?:\/\/[a-z0-9-]+\.(?:googleusercontent|ggpht)\.com\/(?!a\/|a-\/)[^?#=]+)=([^?#/]*)$/i.exec(url);
    if (gu) return /(?:^|-)[wsh]\d+/.test(gu[2]) && !/^s0(?:-|$)/.test(gu[2]) ? `${gu[1]}=s0` : null;
    const m = /^(https?:\/\/[^?#]*?)\/thumb\/((?:[0-9a-f]\/[0-9a-f]{2}\/)?[^/?#]+\.[a-z0-9]{2,5})\/[^/?#]*?\d+px-[^/?#]+(?:[?#].*)?$/i.exec(url);
    if (!m) return null;
    // Wikimedia serves thumbnails from thumb.wikimedia.org but originals from upload.wikimedia.org
    const base = m[1].replace(/^(https?:\/\/)thumb\.wikimedia\.org/i, '$1upload.wikimedia.org');
    return `${base}/${m[2]}`;
  }

  // Google Maps draws the open photo on a WebGL canvas (right-click gives only a snapshot),
  // but the page URL names it: …!6shttps:%2F%2Flh3.googleusercontent.com%2F…%3Dw203-h152-k-no!7i4032!8i3024…
  function mapsPhotoOf(href = location.href) {
    if (!/^https:\/\/(?:www\.)?google\.[a-z.]+\/maps[/?@]/i.test(href)) return null;
    const m = /!6s(https?:[^!?#]+)/i.exec(href);
    if (!m) return null;
    let u; try { u = decodeURIComponent(m[1]); } catch { return null; }
    if (!/^https:\/\/[a-z0-9-]+\.(?:googleusercontent|ggpht)\.com\//i.test(u)) return null;
    const w = +(/!7i(\d+)/.exec(href) || [])[1] || 0, h = +(/!8i(\d+)/.exec(href) || [])[1] || 0;
    return { url: originalOf(u) || u, w, h };
  }
  function addMapsPhoto(C, ctx) {
    const p = mapsPhotoOf();
    if (p) C.add({ url: p.url, key: p.url, source: 'img', original: true, ...(ctx || {}), w: p.w, h: p.h, hints: 'maps photo' });
  }

  // Wiki "File:Name.svg" description pages are HTML, not the file itself
  function isWikiFilePage(url) {
    try { return /\/(?:wiki\/)?(?:File|Image|Datei|Fichier|Archivo|Bestand|Plik|Файл|ファイル):/i.test(decodeURIComponent(new URL(url).pathname)); } catch { return false; }
  }

  function kindOfExt(ext) {
    if (ext === 'svg') return 'svg';
    if (IMG_EXT.has(ext)) return 'image';
    if (VIDEO_EXT.has(ext)) return 'video';
    if (AUDIO_EXT.has(ext)) return 'audio';
    if (FONT_EXT.has(ext)) return 'font';
    if (STREAM_EXT.has(ext)) return 'stream';
    if (ext === 'lottie') return 'lottie';
    if (MODEL_EXT.has(ext)) return 'model';
    return '';
  }

  // Pick the largest candidate from a srcset string.
  function bestFromSrcset(srcset) {
    if (!srcset) return null;
    let best = null, bestScore = -1;
    for (const part of srcset.split(/,\s+(?=\S)/)) {
      const [u, d] = part.trim().split(/\s+/);
      if (!u) continue;
      let score = 1;
      if (d) score = parseFloat(d) * (d.endsWith('w') ? 1 : 1000);
      if (score > bestScore) { bestScore = score; best = u; }
    }
    return abs(best);
  }

  function cssUrls(value) {
    const out = [];
    if (!value || value === 'none') return out;
    const re = /url\((['"]?)(.*?)\1\)/g;
    let m;
    while ((m = re.exec(value))) out.push(m[2]);
    if (/image-set\(/.test(value)) {
      const re2 = /image-set\(([^)]*)\)/g;
      while ((m = re2.exec(value))) {
        for (const q of m[1].matchAll(/"([^"]+)"/g)) out.push(q[1]);
      }
    }
    return out.map(abs).filter(Boolean);
  }

  function hintsOf(el) {
    const bits = [];
    let n = el, depth = 0;
    while (n && n.nodeType === 1 && depth < 3) {
      bits.push(n.id, typeof n.className === 'string' ? n.className : n.getAttribute?.('class'));
      if (depth === 0) bits.push(n.getAttribute('alt'), n.getAttribute('title'), n.getAttribute('aria-label'), n.getAttribute('data-testid'));
      n = n.parentElement; depth++;
    }
    return bits.filter(Boolean).join(' ').toLowerCase().slice(0, 300);
  }

  function isRound(el, w, h) {
    for (const n of [el, el.parentElement]) {
      if (!n) continue;
      const r = getComputedStyle(n).borderTopLeftRadius;
      if (!r) continue;
      if (r.includes('%')) { if (parseFloat(r) >= 40) return true; continue; }
      const px = parseFloat(r);
      const rect = n.getBoundingClientRect();
      const m = Math.min(rect.width || w, rect.height || h);
      if (m && px >= m * 0.4) return true;
    }
    return false;
  }

  function ctxOf(el) {
    const r = el.getBoundingClientRect();
    return {
      rw: Math.round(r.width), rh: Math.round(r.height),
      hints: hintsOf(el),
      inButton: !!el.closest('button,[role=button]'),
      inNav: !!el.closest('nav,header,footer,[role=navigation],[role=banner]'),
      round: r.width > 0 ? isRound(el, r.width, r.height) : false,
    };
  }

  // ---------- collector ----------
  function makeCollector() {
    const map = new Map();
    let blobVideos = 0;
    const blobPosters = [];
    function add(a) {
      if (!a.url && !a.svgText && !a.capture) return;
      if (a.url && a.url.startsWith('data:') && a.url.length < 200 && !/svg/.test(a.url)) return; // spacer gifs
      // A resized thumbnail whose original file can be worked out: list the original first.
      const orig = a.url && !a.original && originalOf(a.url);
      if (orig && /\.giphy\.com\//i.test(a.url)) {
        // Giphy's WebP/MP4 is just a lighter copy of the same GIF — list the GIF only
        return add({ ...a, url: orig, key: orig, ext: '', kind: '', w: 0, h: 0, original: true, sameAsShown: true });
      }
      if (orig) add({ ...a, url: orig, key: orig, ext: '', kind: '', w: 0, h: 0, original: true });
      a.ext = a.ext || extOf(a.url);
      a.kind = a.kind || kindOfExt(a.ext) || 'image';
      a.key = a.key || a.url;
      const prev = map.get(a.key);
      if (!prev) { map.set(a.key, a); return; }
      prev.rw = Math.max(prev.rw || 0, a.rw || 0);
      prev.rh = Math.max(prev.rh || 0, a.rh || 0);
      prev.round = prev.round || a.round;
      prev.inButton = prev.inButton || a.inButton;
      prev.inNav = prev.inNav || a.inNav;
      if (a.hints && !(prev.hints || '').includes(a.hints)) prev.hints = ((prev.hints || '') + ' ' + a.hints).slice(0, 500);
      if (prev.source === 'network' && a.source !== 'network') prev.source = a.source;
      if (!prev.w && a.w) { prev.w = a.w; prev.h = a.h; }
      if (!prev.poster && a.poster) prev.poster = a.poster;
    }
    const blobEls = [];
    return { add, map, blobPosters, blobEls, noteBlobVideo: (poster, el) => { blobVideos++; if (poster) blobPosters.push(poster); if (el) blobEls.push(el); }, get blobVideos() { return blobVideos; } };
  }

  function fromElement(el, C) {
    const tag = el.tagName.toLowerCase();
    let ctx = null;
    const c = () => (ctx ||= ctxOf(el));

    if (tag === 'img') {
      const urls = new Set();
      const best = bestFromSrcset(el.getAttribute('srcset')) || bestFromSrcset(LAZY_SRCSET.map(a => el.getAttribute(a)).find(Boolean));
      const pic = el.closest('picture');
      let picBest = null;
      if (pic) for (const s of pic.querySelectorAll('source')) picBest = picBest || bestFromSrcset(s.getAttribute('srcset') || s.getAttribute('data-srcset'));
      const main = best || picBest || abs(el.currentSrc) || abs(el.getAttribute('src'));
      if (main) urls.add(main);
      for (const a of LAZY_ATTRS) { const v = abs(el.getAttribute(a)); if (v) urls.add(v); }
      const shownUrl = abs(el.currentSrc) || abs(el.getAttribute('src'));
      const hasSrcset = el.hasAttribute('srcset') || !!picBest;
      for (const u of urls) {
        const isShown = u === shownUrl;
        // naturalWidth is density-corrected for srcset images, so only trust it for plain src
        const nat = isShown && !hasSrcset && el.naturalWidth ? { w: el.naturalWidth, h: el.naturalHeight } : {};
        // lazy URLs aren't what's rendered (placeholder), so don't inherit its on-screen size
        const ctxv = isShown || u === main ? c() : { ...c(), rw: 0, rh: 0 };
        if (u === main && !isShown && LAZY_ATTRS.some(a => abs(el.getAttribute(a)) === u)) { ctxv.rw = 0; ctxv.rh = 0; }
        C.add({ url: u, source: 'img', ...ctxv, ...nat });
      }
    } else if (tag === 'svg') {
      if (el.parentElement && el.parentElement.closest('svg')) return; // nested svg, handled by root
      if (S.isSpriteSheet(el)) {
        for (const sym of el.querySelectorAll('symbol')) {
          const r = S.symbolToSvg(sym);
          C.add({ key: 'svg:' + S.hash(r.text), svgText: r.text, kind: 'svg', ext: 'svg', source: 'svg-sprite', w: r.width, h: r.height, rw: 0, rh: 0, hints: ('sprite ' + (sym.id || '')).toLowerCase() });
        }
        return;
      }
      const ct = c();
      if (!ct.rw && !ct.rh && !el.getAttribute('width')) return;
      try {
        const r = S.serialize(el);
        C.add({ key: 'svg:' + S.hash(r.text), svgText: r.text, kind: 'svg', ext: 'svg', source: 'inline-svg', w: r.width, h: r.height, ...ct });
      } catch {}
    } else if (tag === 'video' || tag === 'audio') {
      const srcs = [el.currentSrc, el.getAttribute('src'), ...[...el.querySelectorAll('source')].map(s => s.getAttribute('src'))].map(abs).filter(Boolean);
      let any = false;
      for (const u of new Set(srcs)) {
        if (u.startsWith('blob:')) { C.noteBlobVideo(abs(el.getAttribute('poster')), el); continue; }
        any = true;
        const ext = extOf(u);
        C.add({ url: u, kind: kindOfExt(ext) === 'stream' ? 'stream' : tag, source: tag, w: el.videoWidth || 0, h: el.videoHeight || 0, poster: abs(el.getAttribute('poster')), ...c() });
      }
      const poster = abs(el.getAttribute('poster'));
      if (poster) C.add({ url: poster, source: 'poster', ...c() });
      void any;
    } else if (tag === 'canvas') {
      if (el.width >= 64 && el.height >= 64 && C.canvases++ < 20) {
        addMapsPhoto(C, c()); // Google Maps photo viewer: the real file, listed before the snapshot
        // 3D viewers (WebGL) clear their picture after drawing, so a snapshot comes out blank:
        // then ask for a real screenshot of that area instead.
        let blank = true;
        try {
          const t = document.createElement('canvas'); t.width = t.height = 24;
          const g = t.getContext('2d'); g.drawImage(el, 0, 0, 24, 24);
          const px = g.getImageData(0, 0, 24, 24).data;
          for (let i = 3; i < px.length; i += 4) if (px[i] > 8) { blank = false; break; }
        } catch { blank = false; } // can't read it (other site's content): leave as is
        const r = el.getBoundingClientRect();
        if (blank) {
          C.hasViewer = true;
          if (r.width >= 64 && r.height >= 64) C.add({ key: 'capture:' + Math.round(r.x) + ':' + Math.round(r.y), capture: { x: r.x, y: r.y, w: r.width, h: r.height }, url: '', ext: 'png', kind: 'image', source: 'canvas', ...c() });
        } else {
          try {
            const d = el.toDataURL('image/png');
            if (d.length > 2000) C.add({ key: 'canvas:' + S.hash(d.slice(-2000)), url: d, ext: 'png', kind: 'image', source: 'canvas', w: el.width, h: el.height, ...c() });
          } catch {}
        }
      }
    } else if (tag === 'a') {
      const u = abs(el.getAttribute('href'));
      const ext = extOf(u);
      const k = kindOfExt(ext);
      // Skip wiki "File:Name.svg" description pages — they're HTML, not the file
      if (u && k && k !== 'font' && !isWikiFilePage(u)) C.add({ url: u, kind: k, source: 'link', ...c(), rw: 0, rh: 0 });
    } else if (tag === 'object' || tag === 'embed') {
      const u = abs(el.getAttribute('data') || el.getAttribute('src'));
      if (u && kindOfExt(extOf(u))) C.add({ url: u, source: tag, ...c() });
    } else if (tag === 'model-viewer') {
      C.hasViewer = true;
      const vr = el.getBoundingClientRect(); // its canvas is hidden inside: screenshot the element's area
      if (vr.width >= 64 && vr.height >= 64) C.add({ key: 'capture:' + Math.round(vr.x) + ':' + Math.round(vr.y), capture: { x: vr.x, y: vr.y, w: vr.width, h: vr.height }, url: '', ext: 'png', kind: 'image', source: 'canvas', ...c() });
      for (const at of ['src', 'ios-src']) { const u = abs(el.getAttribute(at)); if (u) C.add({ url: u, kind: 'model', source: 'model', ...c() }); }
      const poster = abs(el.getAttribute('poster')); if (poster) C.add({ url: poster, source: 'poster', ...c() });
    } else if (/^(lottie-player|dotlottie-player|dotlottie-wc)$/.test(tag) || el.hasAttribute('data-animation-path') || el.hasAttribute('data-lottie')) {
      const u = abs(el.getAttribute('src') || el.getAttribute('data-animation-path') || el.getAttribute('data-lottie') || el.getAttribute('path'));
      if (u) C.add({ url: u, kind: 'lottie', ext: extOf(u) || 'json', source: 'lottie', ...c() });
    } else if (tag === 'input' && el.type === 'image') {
      const u = abs(el.getAttribute('src'));
      if (u) C.add({ url: u, source: 'img', ...c() });
    } else if (tag === 'image' || tag === 'feimage') { // <image> inside svg
      const u = abs(el.getAttribute('href') || el.getAttributeNS('http://www.w3.org/1999/xlink', 'href'));
      if (u) C.add({ url: u, source: 'img', ...c() });
    }

    // Lazy backgrounds on any element
    for (const a of ['data-bg', 'data-background', 'data-background-image']) {
      if (el.hasAttribute(a)) for (const u of cssUrls(el.getAttribute(a)).concat(abs(el.getAttribute(a)) || [])) if (kindOfExt(extOf(u)) === 'image' || kindOfExt(extOf(u)) === 'svg') C.add({ url: u, source: 'css', ...c() });
    }

    // CSS images (backgrounds, masks, pseudo-elements)
    if (tag === 'svg' || el.closest('svg')) return;
    const cs = getComputedStyle(el);
    const props = [cs.backgroundImage, cs.maskImage || cs.webkitMaskImage, cs.listStyleImage, cs.borderImageSource, tag === 'img' ? '' : cs.content];
    for (const v of props) for (const u of cssUrls(v)) C.add({ url: u, source: 'css', ...c() });
    for (const pseudo of ['::before', '::after']) {
      const ps = getComputedStyle(el, pseudo);
      if (!ps.content || ps.content === 'none') continue;
      for (const v of [ps.backgroundImage, ps.maskImage || ps.webkitMaskImage, ps.content]) {
        for (const u of cssUrls(v)) {
          const w = parseFloat(ps.width) || 0, h = parseFloat(ps.height) || 0;
          C.add({ url: u, source: 'css', ...c(), rw: Math.round(w) || c().rw, rh: Math.round(h) || c().rh });
        }
      }
    }
  }

  function* walk(root) {
    for (const el of root.querySelectorAll('*')) {
      yield el;
      if (el.shadowRoot) yield* walk(el.shadowRoot);
    }
  }

  function fromDocument(C) {
    addMapsPhoto(C);
    // icons + social images
    for (const l of document.querySelectorAll('link[rel]')) {
      const rel = l.rel.toLowerCase();
      const u = abs(l.getAttribute('href'));
      if (!u) continue;
      if (/icon|apple-touch|mask-icon/.test(rel)) {
        const sz = (l.getAttribute('sizes') || '').split('x');
        C.add({ url: u, source: 'icon', hints: 'favicon ' + rel, w: +sz[0] || 0, h: +sz[1] || 0 });
      } else if (rel === 'preload' || rel === 'prefetch') {
        const as = l.getAttribute('as');
        if (as === 'image' || as === 'font' || as === 'video') C.add({ url: u, source: 'preload', kind: kindOfExt(extOf(u)) || (as === 'font' ? 'font' : as === 'video' ? 'video' : 'image') });
      }
    }
    const fav = abs('/favicon.ico');
    if (fav && location.protocol.startsWith('http') && window === window.top) C.add({ url: fav, source: 'icon', hints: 'favicon' });
    for (const m of document.querySelectorAll('meta[property="og:image"],meta[name="og:image"],meta[name="twitter:image"],meta[property="twitter:image"],meta[itemprop="image"],meta[name="msapplication-TileImage"]')) {
      const u = abs(m.getAttribute('content'));
      if (u) C.add({ url: u, source: 'meta', hints: (m.getAttribute('property') || m.getAttribute('name') || '').toLowerCase() });
    }
    for (const m of document.querySelectorAll('meta[property="og:video"],meta[property="og:video:url"],meta[property="og:video:secure_url"]')) {
      const u = abs(m.getAttribute('content'));
      if (u && kindOfExt(extOf(u))) C.add({ url: u, source: 'meta' });
    }

    // fonts from readable stylesheets
    const visit = (rules, base) => {
      for (const r of rules) {
        if (r.type === CSSRule.FONT_FACE_RULE) {
          const fam = (r.style.getPropertyValue('font-family') || '').replace(/["']/g, '').trim();
          const weight = r.style.getPropertyValue('font-weight') || '';
          const style = r.style.getPropertyValue('font-style') || '';
          const src = r.style.getPropertyValue('src');
          const re = /url\((['"]?)(.*?)\1\)/g; let m;
          while ((m = re.exec(src))) {
            let u; try { u = new URL(m[2], base).href; } catch { continue; }
            if (u.startsWith('data:') && u.length > 5e6) continue;
            C.add({ url: u, kind: 'font', ext: extOf(u) || (/woff2/.test(src) ? 'woff2' : 'woff'), source: 'font', family: fam, hints: `${fam} ${weight} ${style}`.trim().toLowerCase() });
          }
        } else if (r.cssRules) visit(r.cssRules, base);
      }
    };
    for (const sheet of document.styleSheets) {
      try { visit(sheet.cssRules, sheet.href || document.baseURI); } catch {}
    }

    // Anything else this frame loaded (lazy images that left the DOM, fonts, media, lottie json)
    try {
      for (const e of performance.getEntriesByType('resource')) {
        const u = e.name;
        if (!u || u.startsWith('data:')) continue;
        const ext = extOf(u);
        let kind = kindOfExt(ext);
        if (!kind && ext === 'json' && /lottie|anim|bodymovin|json\/.*\.json/i.test(u)) kind = 'lottie-candidate';
        if (!kind && ext === 'json' && (e.initiatorType === 'fetch' || e.initiatorType === 'xmlhttprequest') && /lottie|animation|anim/i.test(u)) kind = 'lottie-candidate';
        if (!kind) continue;
        if ((kind === 'video' || kind === 'audio') && (/[?&](range|bytes)=/.test(u))) continue;
        if (kind === 'image' && e.encodedBodySize && e.encodedBodySize < 300) continue; // pixels
        C.add({ url: u, kind, source: 'network', bytes: e.encodedBodySize || e.transferSize || 0 });
      }
    } catch {}
  }

  async function blobToDataUrl(u) {
    const r = await fetch(u, { credentials: 'include' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const b = await r.blob();
    if (b.size > 15e6) throw new Error('too big');
    return await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.onerror = rej; fr.readAsDataURL(b); });
  }

  async function finalize(C) {
    const out = [];
    for (const a of C.map.values()) {
      if (a.url && a.url.startsWith('blob:')) {
        try { a.url = await blobToDataUrl(a.url); a.fromBlob = true; } catch { continue; }
      }
      a.frame = location.href;
      out.push(a);
    }
    return out;
  }

  // Full-page scan (or limited to a rectangle in viewport coords).
  async function scan(opts = {}) {
    const C = makeCollector();
    C.canvases = 0;
    const rect = opts.rect;
    for (const el of walk(document)) {
      if (rect) {
        const r = el.getBoundingClientRect();
        if (r.right < rect.left || r.left > rect.right || r.bottom < rect.top || r.top > rect.bottom || (!r.width && !r.height)) continue;
      }
      try { fromElement(el, C); } catch {}
    }
    if (!rect) fromDocument(C);
    window.__AG.lastBlobEls = C.blobEls;
    return { assets: await finalize(C), blobVideos: C.blobVideos, blobPosters: C.blobPosters, page: { url: location.href, title: document.title, host: location.hostname, top: window === window.top } };
  }

  // Assets under a single point (beats overlays: uses the whole element stack).
  async function scanPoint(x, y) {
    const C = makeCollector();
    C.canvases = 0;
    const stack = document.elementsFromPoint(x, y);
    const seen = new Set();
    for (const el of stack) {
      if (el === document.documentElement || el === document.body) continue;
      const target = el.closest('svg') && !el.closest('svg').parentElement?.closest('svg') ? el.closest('svg') : el;
      if (seen.has(target)) continue;
      seen.add(target);
      try { fromElement(target, C); } catch {}
      // Small wrappers (e.g. a card) — also include direct media children
      if (target.querySelectorAll) for (const m of target.querySelectorAll(':scope > img, :scope > picture > img, :scope > video, :scope > svg')) { if (!seen.has(m)) { seen.add(m); try { fromElement(m, C); } catch {} } }
      if (seen.size > 25) break;
    }
    window.__AG.lastBlobEls = C.blobEls;
    return { assets: await finalize(C), blobVideos: C.blobVideos, blobPosters: C.blobPosters, hasViewer: !!C.hasViewer, page: { url: location.href, title: document.title, host: location.hostname } };
  }

  async function fetchAsDataUrl(u) { return blobToDataUrl(u); }

  window.__AG = { scan, scanPoint, fetchAsDataUrl, extOf, kindOfExt, originalOf, isWikiFilePage, mapsPhotoOf };
})();
