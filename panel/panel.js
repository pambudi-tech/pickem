// Side panel: scan the active tab, categorize, filter, convert and download.
const $ = s => document.querySelector(s);
const state = {
  tabId: null, windowId: null, page: null, assets: [], picked: null,
  cat: 'all', search: '', minSize: 0, selected: new Set(), blobVideos: 0, scanId: 0,
  frames: {}, // frame url -> frameId (for fetch fallback inside the page)
};
const LIST_CATS = new Set(['video', 'fonts', 'models']);
const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/ogg': 'ogg', 'font/woff2': 'woff2', 'font/woff': 'woff', 'font/ttf': 'ttf', 'font/otf': 'otf', 'application/json': 'json', 'application/vnd.apple.mpegurl': 'm3u8', 'application/x-mpegurl': 'm3u8', 'application/dash+xml': 'mpd' };
const ICON = {
  dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg>',
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/></svg>',
  gif: '<svg viewBox="0 0 24 24"><text x="12" y="15.6" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="10.5" font-weight="800" letter-spacing="-.2" fill="currentColor">GIF</text></svg>',
  open: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg>',
};

// ---------- helpers ----------
const sleep = ms => new Promise(r => setTimeout(r, ms));
const host = () => (state.page?.host || 'page').replace(/^www\./, '');
const safe = s => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f#%]+/g, '_').replace(/\s+/g, '-').replace(/^[.-]+/, '').slice(0, 60) || 'asset';
function fmtBytes(n) { if (!n) return ''; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return `${n.toFixed(n < 10 && i ? 1 : 0)} ${u[i]}`; }
function baseName(a) {
  if (a.svgText) return a.source === 'svg-sprite' ? 'sprite-icon' : 'inline-svg';
  if (a.kind === 'font' && a.family) return a.family + (a.hints?.match(/\b([1-9]00)\b/) ? '-' + RegExp.$1 : '');
  if (a.url.startsWith('data:')) return a.source === 'canvas' ? 'canvas' : 'embedded';
  try {
    const p = decodeURIComponent(new URL(a.url).pathname.split('/').filter(Boolean).pop() || new URL(a.url).hostname);
    return p.replace(/\.[a-z0-9]{2,5}$/i, '');
  } catch { return 'asset'; }
}
function displayName(a) {
  if (a.kind === 'video' || a.kind === 'stream') {
    const t = String(state.page?.title || '').replace(/\s*[\/|–-]\s*X\s*$/i, '').replace(/\s+/g, ' ').trim();
    if (t) return t; // same name the downloaded file gets
  }
  if (a.svgText) return a.source === 'svg-sprite' ? 'Sprite icon' : 'Inline SVG';
  if (a.kind === 'font' && a.family) return a.family;
  if (a.url.startsWith('data:')) return a.source === 'canvas' ? 'Canvas snapshot' : 'Embedded image';
  try { return decodeURIComponent(new URL(a.url).pathname.split('/').filter(Boolean).pop() || new URL(a.url).hostname); } catch { return a.url; }
}
function sniff(u8) {
  const s = (o, l) => String.fromCharCode(...u8.slice(o, o + l));
  if (u8[0] === 0x89 && s(1, 3) === 'PNG') return 'png';
  if (u8[0] === 0xff && u8[1] === 0xd8) return 'jpg';
  if (s(0, 3) === 'GIF') return 'gif';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'webp';
  if (s(4, 4) === 'ftyp') { const b = s(8, 4); return /avif|avis/.test(b) ? 'avif' : /M4A /.test(b) ? 'm4a' : /qt/.test(b) ? 'mov' : 'mp4'; }
  if (u8[0] === 0x1a && u8[1] === 0x45 && u8[2] === 0xdf) return 'webm';
  if (s(0, 4) === 'wOF2') return 'woff2';
  if (s(0, 4) === 'wOFF') return 'woff';
  if (s(0, 4) === 'OTTO') return 'otf';
  if (u8[0] === 0 && u8[1] === 1 && u8[2] === 0 && u8[3] === 0) return u8.length > 6 && u8[4] < 0x10 && u8[5] === 0 ? 'ttf' : 'ico';
  if (s(0, 3) === 'ID3' || (u8[0] === 0xff && (u8[1] & 0xe0) === 0xe0)) return 'mp3';
  const head = s(0, 200).trimStart();
  if (/^<\?xml|^<svg/i.test(head)) return /<svg/i.test(s(0, 1000)) ? 'svg' : 'xml';
  if (head.startsWith('{')) return 'json';
  return '';
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; await fn(items[k], k); } }));
}

// ---------- scanning ----------
const pinnedTab = +new URLSearchParams(location.search).get('tab') || null; // set when opened as a window
async function activeTab() {
  if (pinnedTab) {
    const t = await chrome.tabs.get(pinnedTab).catch(() => null);
    if (t) { state.windowId = t.windowId; return t; }
  }
  const win = await chrome.windows.getCurrent();
  state.windowId = win.id;
  const [tab] = await chrome.tabs.query({ active: true, windowId: win.id });
  return tab;
}

async function scan() {
  const myScan = ++state.scanId;
  const tab = await activeTab();
  if (!tab) return;
  state.tabId = tab.id;
  state.selected.clear();
  state.picked = null;
  state.assets = [];
  if (state.cat === 'picked') state.cat = 'all';
  $('#host').textContent = tab.url ? new URL(tab.url).hostname.replace(/^www\./, '') : '—';
  $('#favicon').src = tab.favIconUrl || '../icons/icon32.png';
  $('#summary').textContent = 'Scanning…';
  render();

  if (!/^(https?|file):/.test(tab.url || '')) {
    $('#summary').textContent = 'This page can’t be scanned';
    showEmpty('Chrome doesn’t let extensions read this kind of page (browser settings, Web Store, new tab). Open a normal website.');
    return;
  }

  let results = [];
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['content/svg.js', 'content/scanner.js', 'content/picker.js'] }).catch(() => {});
    results = await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, func: () => window.__AG ? window.__AG.scan() : null });
  } catch (e) {
    $('#summary').textContent = 'Scan failed';
    showEmpty('Couldn’t read this page: ' + e.message + (/file:/.test(tab.url) ? '\nFor local files, turn on “Allow access to file URLs” for this extension.' : ''));
    return;
  }
  if (myScan !== state.scanId) return;

  const map = new Map();
  let blobVideos = 0;
  state.frames = {};
  for (const r of results) {
    const res = r.result;
    if (!res) continue;
    state.frames[res.page.url] = r.frameId;
    if (r.frameId === 0) state.page = res.page;
    blobVideos += res.blobVideos || 0;
    for (const a of res.assets) {
      a.frameId = r.frameId;
      const prev = map.get(a.key);
      if (!prev) map.set(a.key, a);
      else { prev.rw = Math.max(prev.rw || 0, a.rw || 0); prev.rh = Math.max(prev.rh || 0, a.rh || 0); prev.hints = (prev.hints || '') + ' ' + (a.hints || ''); }
    }
  }
  state.page ||= { host: new URL(tab.url).hostname, url: tab.url, title: tab.title };
  state.blobVideos = blobVideos;

  // Merge the background network log (lazy images, videos, streams, lottie json)
  const net = await chrome.runtime.sendMessage({ type: 'ag:getNetwork', tabId: tab.id }).catch(() => []) || [];
  for (const n of net) {
    if (map.has(n.url)) { const p = map.get(n.url); p.bytes ||= n.bytes; continue; }
    let ext = '';
    try { ext = (/\.([a-z0-9]{2,5})$/i.exec(new URL(n.url).pathname) || [])[1]?.toLowerCase() || ''; } catch {}
    ext ||= MIME_EXT[n.ct] || '';
    map.set(n.url, { key: n.url, url: n.url, kind: n.kind, ext, source: 'network', bytes: n.bytes, ct: n.ct, frameId: 0 });
  }

  let assets = [...map.values()];
  $('#summary').textContent = `Analyzing ${assets.length} items…`;
  await resolveLottie(assets);
  assets = assets.filter(a => a.kind !== 'lottie-candidate' && !(a.capture && !a.url)); // viewer screenshots only work from the page popup
  // With an HLS stream on the page, loose .mp4 network requests are just its pieces
  if (assets.some(a => a.kind === 'stream' && !/\.mpd(\?|$)/.test(a.url))) assets = assets.filter(a => !(a.kind === 'video' && a.source === 'network'));
  else if (blobVideos && (/(^|\.)(youtube\.com|youtube-nocookie\.com)$/i.test(state.page?.host || '') || assets.some(a => /googlevideo\.com/i.test(a.url || '')))) {
    assets = assets.filter(a => !((a.kind === 'video' || a.kind === 'audio') && a.source === 'network')); // YouTube: no downloads
  }
  else if (blobVideos) {
    // No playlist but a streamed <video>: the network .mp4 requests are chunks of a few files
    // (picture and sound separately). Show ONE video that the background assembles.
    const pieces = assets.filter(a => (a.kind === 'video' || a.kind === 'audio') && a.source === 'network');
    if (pieces.length) {
      assets = assets.filter(a => !pieces.includes(a));
      const first = pieces[0].url.replace(/[?#].*$/, '');
      const byUrl = new Map(net.map(n => [n.url, n.t]));
      assets.unshift({ key: 'dash:' + first, url: 'dash:' + first, kind: 'stream', ext: 'mp4', dash: true, source: 'network', frameId: 0,
        candidates: pieces.map(p => ({ url: p.url, t: byUrl.get(p.url) || 0 })).sort((a, b) => b.t - a.t).slice(0, 60) });
    }
  }
  await probeSizes(assets, myScan);
  if (myScan !== state.scanId) return;
  assets = assets.filter(a => !a.tiny);
  for (const a of assets) a.cat = agClassify(a);
  state.assets = assets;
  updateSummary();
  render();
  checkPendingStream();
}

// A stream download click in the page popup leaves the stream URL here for us.
async function checkPendingStream() {
  if (state.tabId == null) return;
  const key = 'pendingStream_' + state.tabId;
  const url = (await chrome.storage.session.get(key))[key];
  if (!url) return;
  await chrome.storage.session.remove(key);
  const a = state.assets.find(x => x.url === url) || { key: url, url, kind: 'stream', ext: 'm3u8', source: 'network', cat: 'video' };
  state.cat = 'video';
  render();
  downloadStream(a);
}

async function resolveLottie(assets) {
  const cands = assets.filter(a => a.kind === 'lottie-candidate' || (a.kind === 'lottie' && a.ext === 'json')).slice(0, 30);
  await pool(cands, 6, async a => {
    try {
      const ctl = new AbortController(); setTimeout(() => ctl.abort(), 6000);
      const r = await fetch(a.url, { credentials: 'include', signal: ctl.signal });
      const len = +r.headers.get('content-length') || 0;
      if (!r.ok || len > 8e6) return;
      const j = await r.json();
      if (j && j.v && Array.isArray(j.layers) && j.fr) {
        a.kind = 'lottie'; a.ext = 'json'; a.w = j.w; a.h = j.h; a.lottieName = j.nm;
        a.bytes ||= len;
      }
    } catch {}
  });
}

function probeOne(a) {
  return new Promise(res => {
    const img = new Image();
    const t = setTimeout(() => { img.src = ''; res(); }, 5000);
    img.onload = () => { clearTimeout(t); a.w = img.naturalWidth; a.h = img.naturalHeight; if (a.w <= 2 && a.h <= 2) a.tiny = true; res(); };
    img.onerror = () => { clearTimeout(t); a.noPreview = true; res(); };
    img.src = thumbSrc(a);
  });
}
async function probeSizes(assets, myScan) {
  const need = assets.filter(a => (a.kind === 'image' || a.kind === 'svg') && !a.svgText && (!a.w || a.source === 'css' || a.source === 'network'));
  let done = 0;
  await pool(need, 16, async a => {
    if (myScan !== state.scanId) return;
    await probeOne(a);
    if (++done % 20 === 0) $('#summary').textContent = `Analyzing ${done}/${need.length} images…`;
  });
}

function updateSummary() {
  const n = state.assets.length;
  $('#summary').textContent = n ? `${n} assets found` : 'No assets found';
}

// ---------- rendering ----------
function thumbSrc(a) {
  if (a.svgText) return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(a.svgText);
  if (a.kind === 'image' || a.kind === 'svg') return a.url;
  return a.poster || '';
}

function current() {
  const list = state.cat === 'picked' ? (state.picked || []) : state.assets;
  const q = state.search.toLowerCase();
  return list.filter(a => {
    if (state.cat !== 'all' && state.cat !== 'picked' && a.cat !== state.cat) return false;
    if (state.minSize && (a.kind === 'image' || a.kind === 'svg')) { if (Math.max(a.w || 0, a.h || 0, a.rw || 0, a.rh || 0) < state.minSize) return false; }
    if (q && !((a.url || '') + ' ' + displayName(a) + ' ' + (a.hints || '')).toLowerCase().includes(q)) return false;
    return true;
  });
}

function renderCats() {
  const counts = {};
  for (const a of state.assets) counts[a.cat] = (counts[a.cat] || 0) + 1;
  const nav = $('#cats');
  nav.innerHTML = '';
  const chip = (id, label, n, extra = '') => {
    const b = document.createElement('button');
    b.className = `chip ${state.cat === id ? 'active' : ''} ${extra}`;
    b.innerHTML = `${label}<b>${n}</b>`;
    b.onclick = () => { state.cat = id; render(); };
    nav.appendChild(b);
  };
  if (state.picked) chip('picked', 'Picked', state.picked.length, 'picked');
  chip('all', 'All', state.assets.length);
  for (const c of AG_CATEGORIES) if (counts[c.id]) chip(c.id, c.label, counts[c.id]);
}

function subline(a) {
  const bits = [];
  const ext = (a.ext || (a.kind === 'stream' ? (/mpd/.test(a.url) ? 'dash' : 'hls') : a.kind) || '').toUpperCase();
  if (ext) bits.push(ext);
  if (a.original && !a.sameAsShown) bits.push('Original');
  if (a.w && a.h) bits.push(`${a.w}×${a.h}`);
  else if (a.rw && a.rh) bits.push(`${a.rw}×${a.rh} shown`);
  if (a.bytes) bits.push(fmtBytes(a.bytes));
  return bits.join(' · ');
}

function render() {
  renderCats();
  const grid = $('#grid');
  const items = current();
  const listMode = LIST_CATS.has(state.cat);
  grid.className = 'grid' + (listMode ? ' list' : '');
  grid.innerHTML = '';
  $('#empty').hidden = true;
  noticeFor();
  if (!items.length && state.assets.length + (state.picked?.length || 0)) showEmpty('Nothing matches these filters.');
  const frag = document.createDocumentFragment();
  // Two or more file types in view: one section per type (JPG, PNG, SVG…), in order of first appearance
  const groups = new Map();
  for (const a of items) { const t = typeLabel(a); if (!groups.has(t)) groups.set(t, []); groups.get(t).push(a); }
  if (groups.size > 1) {
    for (const [t, list] of groups) {
      frag.appendChild(sectionHead(t, list));
      for (const a of list) frag.appendChild(card(a, listMode));
    }
  } else for (const a of items) frag.appendChild(card(a, listMode));
  grid.appendChild(frag);
  updateSel();
}

// The file type a card is filed under: its extension (JPEG counts as JPG), else its kind
function typeLabel(a) {
  if (a.svgText) return 'SVG';
  if (a.kind === 'stream') return /mpd/.test(a.url || '') ? 'DASH' : 'HLS';
  const e = (a.ext || '').toLowerCase();
  if (e) return ({ jpeg: 'JPG', jfif: 'JPG', tif: 'TIFF' })[e] || e.toUpperCase();
  return ({ image: 'Image', video: 'Video', audio: 'Audio', font: 'Font', model: '3D', lottie: 'Lottie' })[a.kind] || 'Other';
}

function sectionHead(label, list) {
  const h = document.createElement('div');
  h.className = 'sec';
  h._keys = list.map(a => a.key);
  h.innerHTML = `<span class="sec-name"></span><span class="sec-n">${list.length}</span><button class="link sec-sel"></button>`;
  h.querySelector('.sec-name').textContent = label;
  h.querySelector('.sec-sel').onclick = () => {
    const all = h._keys.every(k => state.selected.has(k));
    for (const k of h._keys) all ? state.selected.delete(k) : state.selected.add(k);
    render();
  };
  return h;
}

function noticeFor() {
  const n = $('#notice');
  const hasStreams = state.assets.some(a => a.kind === 'stream');
  if ((state.cat === 'video' || state.cat === 'all') && state.blobVideos && !hasStreams) {
    n.hidden = false;
    n.textContent = 'This page streams its video in pieces. Play the video for a few seconds, then press Rescan — the stream will appear under Video. DRM-protected video (Netflix, Spotify, paid courses) can’t be saved.';
  } else if (state.cat === 'picked') {
    n.hidden = false; n.textContent = 'Assets you grabbed with Alt+click, right-click or the area picker.';
  } else n.hidden = true;
}

function card(a, listMode) {
  const el = document.createElement('div');
  el.className = 'card' + (state.selected.has(a.key) ? ' sel' : '');
  const th = document.createElement('div');
  th.className = 'thumb';
  const src = thumbSrc(a);
  if (a.kind === 'font') {
    th.innerHTML = '<span class="font-prev">Aa</span>';
    loadFontPreview(a, th.firstChild);
  } else if (a.kind === 'video' && !a.poster && !/^blob:/.test(a.url)) {
    const v = document.createElement('video'); v.muted = true; v.preload = 'metadata'; v.src = a.url + '#t=0.5';
    th.appendChild(v);
  } else if (src && !a.noPreview) {
    const img = document.createElement('img'); img.loading = 'lazy'; img.src = src; img.alt = '';
    img.onerror = () => { th.innerHTML = `<span class="ph">${(a.ext || a.kind || '?').toUpperCase()}</span>`; };
    if (Math.max(a.w || 0, a.h || 0) <= 48) th.classList.add('small');
    th.appendChild(img);
  } else {
    th.innerHTML = `<span class="ph">${a.kind === 'lottie' ? 'LOTTIE' : a.kind === 'stream' ? 'STREAM' : (a.ext || a.kind || '?').toUpperCase()}</span>`;
  }
  const info = document.createElement('div');
  info.className = 'info';
  info.innerHTML = '<div class="nm"></div><div class="sub"></div>';
  info.querySelector('.nm').textContent = a.lottieName || displayName(a);
  info.querySelector('.sub').textContent = subline(a);
  if (a.kind === 'stream') {
    const isDash = /\.mpd(\?|$)/.test(a.url) || /dash/.test(a.ct || '');
    info.querySelector('.sub').innerHTML = a.dash ? '<span class="tag">Video · joined into one MP4</span>' : `<span class="tag ${isDash ? 'warn' : ''}">${isDash ? 'DASH · not supported' : 'HLS stream'}</span>`;
  }
  const check = document.createElement('div'); check.className = 'check';
  const acts = document.createElement('div'); acts.className = 'acts';
  const act = (html, title, fn, cls = '') => {
    const b = document.createElement('button'); b.className = 'act ' + cls; b.innerHTML = html; b.title = title;
    b.onclick = e => { e.stopPropagation(); fn(b); };
    acts.appendChild(b);
  };
  if (a.kind === 'stream') {
    if (a.dash) act(ICON.dl, 'Download as MP4', () => { chrome.runtime.sendMessage({ type: 'ag:saveStream', url: a.url, candidates: a.candidates, tabId: state.tabId }); toast('Downloading in the background — it’ll land in Downloads', 1); hideToast(2500); });
    else if (!/\.mpd(\?|$)/.test(a.url)) act(ICON.dl, 'Download as MP4', () => downloadStream(a));
  } else act(ICON.dl, 'Download', () => downloadItems([a], 'files'));
  // Videos: copy the first 10 seconds as a GIF. Nothing is encoded until this is clicked.
  // (Only the Mac helper can put a GIF file on the clipboard; without it the GIF is saved.)
  if ((a.kind === 'video' && /^https?:/.test(a.url)) || (a.kind === 'stream' && !/\.mpd(\?|$)/.test(a.url))) act(ICON.gif, 'Copy as GIF', async () => {
    if (gifJobs.has(a.url)) return;
    const helper = !!(await chrome.runtime.sendMessage({ type: 'ag:helperStatus' }).catch(() => false));
    gifJobs.set(a.url, helper);
    toast('Making GIF…', 0);
    chrome.runtime.sendMessage({ type: 'ag:saveGif', mode: helper ? 'gifcopy' : 'gif', url: a.url, kind: a.kind, candidates: a.candidates, name: videoName(), tabId: state.tabId });
  });
  const isSvg = a.svgText || a.ext === 'svg' || a.kind === 'svg';
  act(ICON.copy, isSvg ? 'Copy SVG code' : a.kind === 'image' && (a.ext === 'gif' || a.ext === 'apng') ? 'Copy GIF' : a.kind === 'image' ? 'Copy image' : 'Copy link', async b => {
    try {
      if (isSvg) {
        // Hand the clipboard a promise right away so the click still counts as the user's action
        const code = a.svgText ? Promise.resolve(a.svgText) : getBytes(a).then(r => new TextDecoder().decode(r.data));
        await navigator.clipboard.write([new ClipboardItem({ 'text/plain': code.then(t => new Blob([t], { type: 'text/plain' })) })]);
      }
      else if ((a.kind === 'video' || a.kind === 'audio' || (a.kind === 'image' && (a.ext === 'gif' || a.ext === 'apng'))) && /^https?:/.test(a.url) && await chrome.runtime.sendMessage({ type: 'ag:helperStatus' })) {
        // Mac helper installed: put the real file on the clipboard
        const r = await chrome.runtime.sendMessage({ type: 'ag:helperCopy', url: a.url, name: isAV(a) ? `${videoName()}.${a.ext || 'mp4'}` : `${safe(baseName(a))}.${a.ext}` });
        if (!r || r.error) throw new Error(r?.error || 'Helper unavailable');
      }
      else if (a.kind === 'image' && (a.ext === 'gif' || a.ext === 'apng') && /^https?:/.test(a.url)) await copyGif(a.url);
      else if (a.kind === 'image') await navigator.clipboard.write([new ClipboardItem({ 'image/png': imageAsPng(a) })]);
      else await navigator.clipboard.writeText(a.url);
      b.innerHTML = '✓';
    } catch (e) { b.innerHTML = '✕'; b.title = 'Copy failed: ' + e.message; }
    setTimeout(() => { b.innerHTML = ICON.copy; }, 1200);
  });
  if (a.kind !== 'video' && a.kind !== 'stream') act(ICON.open, 'Open in new tab', () => {
    const url = a.svgText ? URL.createObjectURL(new Blob([a.svgText], { type: 'image/svg+xml' })) : a.url;
    chrome.tabs.create({ url, index: undefined, active: true });
  });
  el.append(th, info, check, acts);
  el.title = a.url && !a.url.startsWith('data:') ? a.url : displayName(a);
  el.onclick = () => {
    if (state.selected.has(a.key)) state.selected.delete(a.key); else state.selected.add(a.key);
    el.classList.toggle('sel');
    updateSel();
  };
  return el;
}

const fontCache = new Map();
async function loadFontPreview(a, el) {
  try {
    let fam = fontCache.get(a.url);
    if (!fam) {
      fam = 'agf' + fontCache.size;
      const ff = new FontFace(fam, `url("${a.url}")`);
      document.fonts.add(await ff.load());
      fontCache.set(a.url, fam);
    }
    el.style.fontFamily = fam;
  } catch {}
}

function updateSel() {
  const vis = current();
  const visSel = vis.filter(a => state.selected.has(a.key)).length;
  $('#selCount').textContent = visSel ? `${visSel} selected` : `${vis.length} in view`;
  const n = visSel || vis.filter(a => a.kind !== 'stream').length;
  $('#download').textContent = visSel ? `Download ${visSel} selected` : `Download all ${n} in view`;
  $('#download').disabled = !n;
  for (const h of document.querySelectorAll('#grid .sec')) h.querySelector('.sec-sel').textContent = h._keys.every(k => state.selected.has(k)) ? 'Clear' : 'Select';
  $('#modeRow').hidden = n < 2; // one file always saves straight into the download folder
}

function showEmpty(text) {
  const e = $('#empty'); e.hidden = false; e.textContent = text;
  $('#grid').innerHTML = '';
}

// ---------- fetching & converting ----------
async function getBytes(a) {
  if (a.svgText) return { data: new TextEncoder().encode(a.svgText), type: 'image/svg+xml' };
  try {
    const r = await fetch(a.url, { credentials: 'include' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return { data: new Uint8Array(await r.arrayBuffer()), type: (r.headers.get('content-type') || '').split(';')[0].trim() };
  } catch (e) {
    // Fallback: fetch from inside the page (same cookies/referrer as the site).
    const [res] = await chrome.scripting.executeScript({ target: { tabId: state.tabId, frameIds: [a.frameId || 0] }, func: u => window.__AG.fetchAsDataUrl(u).catch(err => ({ error: String(err) })), args: [a.url] });
    if (!res?.result || res.result.error) throw e;
    const r = await fetch(res.result);
    return { data: new Uint8Array(await r.arrayBuffer()), type: r.headers.get('content-type') || '' };
  }
}

function svgSize(text, a) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  const s = doc.documentElement;
  let w = parseFloat(s.getAttribute('width')), h = parseFloat(s.getAttribute('height'));
  const vb = (s.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
  if ((!w || !h) && vb.length === 4) { w = vb[2]; h = vb[3]; }
  if (!w || !h) { w = a.w || a.rw || 256; h = a.h || a.rh || 256; }
  return { w, h };
}

async function rasterizeSvg(bytes, a, scale) {
  let text = new TextDecoder().decode(bytes);
  const { w, h } = svgSize(text, a);
  if (!/<svg[^>]*\swidth=/.test(text)) text = text.replace(/<svg/, `<svg width="${w}" height="${h}"`);
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    await new Promise((res, rej) => { img.onload = res; img.onerror = () => rej(new Error('SVG render failed')); img.src = url; });
    const c = new OffscreenCanvas(Math.round(w * scale), Math.round(h * scale));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return new Uint8Array(await (await c.convertToBlob({ type: 'image/png' })).arrayBuffer());
  } finally { URL.revokeObjectURL(url); }
}

// The clipboard can't hold a GIF file. Put an <img> pointing at the GIF (apps that paste web
// content show it animated) plus the link. Both are ready instantly — no slow download that
// could make Chrome reject the write. If Chrome still refuses, fall back to the link alone.
const writeText = t => navigator.clipboard.writeText(t);
function copyGif(gifUrl) {
  const esc = gifUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const item = new ClipboardItem({
    'text/html': new Blob([`<img src="${esc}" alt="GIF">`], { type: 'text/html' }),
    'text/plain': new Blob([gifUrl], { type: 'text/plain' }),
  });
  return navigator.clipboard.write([item]).catch(e => { console.warn('PickEm: GIF copy fell back to link', e); return writeText(gifUrl); });
}

async function imageAsPng(a) {
  const { data, type } = await getBytes(a);
  const bmp = await createImageBitmap(new Blob([data], { type }));
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  c.getContext('2d').drawImage(bmp, 0, 0);
  return c.convertToBlob({ type: 'image/png' });
}

async function convertRaster(bytes, type, target) {
  const bmp = await createImageBitmap(new Blob([bytes], { type }));
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d');
  if (target === 'jpg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(bmp, 0, 0);
  const mime = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[target];
  return new Uint8Array(await (await c.convertToBlob({ type: mime, quality: 0.92 })).arrayBuffer());
}

// Returns { data, ext } after applying the chosen conversions.
async function prepare(a) {
  const { data, type } = await getBytes(a);
  let ext = sniff(data) || a.ext || MIME_EXT[type] || '';
  if (ext === 'xml' && a.ext) ext = a.ext;
  const svgMode = $('#svgMode').value, fmt = $('#fmt').value;
  if (ext === 'svg' && svgMode !== 'svg') {
    return { data: await rasterizeSvg(data, a, +svgMode.slice(3)), ext: 'png' };
  }
  const still = ['jpg', 'png', 'webp', 'avif', 'bmp', 'ico'].includes(ext) && !a.animated;
  if (still && fmt !== 'original' && fmt !== ext) {
    try { return { data: await convertRaster(data, type || 'image/' + ext, fmt), ext: fmt }; } catch {}
  }
  return { data, ext: ext || 'bin' };
}

// Videos/audio go straight into Downloads, named after the page
const isAV = a => a.kind === 'video' || a.kind === 'audio';
function videoName() {
  const t = String(state.page?.title || '').replace(/\s*[\/|–-]\s*X\s*$/i, '').replace(/\s+/g, ' ').trim();
  return safe(t || host() || 'video').slice(0, 80);
}

function fileName(a, ext, n) {
  return `${safe(host())}_${a.cat}_${String(n).padStart(3, '0')}_${safe(baseName(a))}.${ext}`;
}

// ---------- downloads ----------
// GIFs from videos are made in the background; it reports progress here
const gifJobs = new Map(); // url -> copying through the Mac helper?
chrome.runtime.onMessage.addListener(msg => {
  if ((msg.mode !== 'gif' && msg.mode !== 'gifcopy') || !gifJobs.has(msg.url)) return;
  if (msg.type === 'ag:streamProgress') toast(`Making GIF ${Math.round(msg.p * 100)}%`, msg.p);
  if (msg.type === 'ag:streamDone') { toast(gifJobs.get(msg.url) ? 'GIF copied — paste anywhere' : 'GIF saved to Downloads (copying needs the Mac helper)', 1); gifJobs.delete(msg.url); hideToast(2500); }
  if (msg.type === 'ag:streamError') { gifJobs.delete(msg.url); toast(msg.error || 'Couldn’t make the GIF', 0); hideToast(4000); }
});
let abortCtl = null;
let toastTimer = null;
function toast(text, p) {
  clearTimeout(toastTimer);
  $('#toast').classList.remove('out');
  $('#toast').hidden = false;
  $('#toastText').textContent = text;
  if (p != null) $('#toastBar').style.width = Math.round(p * 100) + '%';
}
function hideToast(delay = 0) {
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    $('#toast').classList.add('out'); // slide back down the edge it came from
    toastTimer = setTimeout(() => { $('#toast').hidden = true; $('#toast').classList.remove('out'); $('#toastBar').style.width = '0'; }, 160);
  }, delay);
}
$('#toastCancel').onclick = () => abortCtl?.abort();

async function saveBlob(blob, path) {
  const url = URL.createObjectURL(blob);
  try { await chrome.downloads.download({ url, filename: path, conflictAction: 'uniquify' }); }
  finally { setTimeout(() => URL.revokeObjectURL(url), 120000); }
}

async function downloadItems(items, mode) {
  items = items.filter(a => a.kind !== 'stream');
  if (!items.length) return;
  abortCtl = new AbortController();
  const signal = abortCtl.signal;
  // Categories are only for browsing in the panel: files are always saved flat, never in folders.
  if (items.length === 1) mode = 'files'; // a single file: no ZIP, straight into the download folder
  const counters = {};
  const files = [], failed = [];
  let done = 0;
  toast(`Preparing ${items.length} file${items.length > 1 ? 's' : ''}…`, 0);
  await pool(items, 6, async a => {
    if (signal.aborted) return;
    const cat = a.cat || 'other';
    const n = (counters[cat] = (counters[cat] || 0) + 1);
    try {
      if (a.kind === 'model' && a.ext === 'gltf') { // bundle with its .bin/textures (done in the background)
        await chrome.runtime.sendMessage({ type: 'ag:downloadPicked', items: [{ url: a.url, ext: 'gltf', kind: 'model', name: baseName(a) }], host: host() });
        toast(`Downloading ${++done}/${items.length}`, done / items.length);
        return;
      }
      const fmtChange = $('#fmt').value !== 'original' || ($('#svgMode').value !== 'svg' && (a.kind === 'svg' || a.ext === 'svg'));
      if (mode === 'files' && !fmtChange && a.ext && /^https?:/.test(a.url) && !a.svgText) {
        // Let the browser download it directly (keeps cookies, handles huge videos).
        const fname = isAV(a) ? `${videoName()}${n > 1 ? '-' + n : ''}.${a.ext}` : fileName(a, a.ext, n);
        await chrome.downloads.download({ url: a.url, filename: fname, conflictAction: 'uniquify' });
      } else {
        const { data, ext } = await prepare(a);
        const name = fileName(a, ext, n);
        if (mode === 'zip') files.push({ name, data });
        else await saveBlob(new Blob([data]), isAV(a) ? `${videoName()}${n > 1 ? '-' + n : ''}.${ext}` : name);
      }
    } catch (e) { failed.push(`${a.url || displayName(a)}  —  ${e.message}`); }
    toast(`Downloading ${++done}/${items.length}`, done / items.length);
  });
  if (signal.aborted) { toast('Cancelled'); return hideToast(1200); }
  if (mode === 'zip' && files.length) {
    if (failed.length) files.push({ name: '_failed.txt', data: new TextEncoder().encode(failed.join('\n')) });
    toast('Building ZIP…', 1);
    const d = new Date(); const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
    await saveBlob(AGZip.build(files), `${safe(host())}-assets-${stamp}.zip`);
  }
  toast(failed.length ? `Done — ${failed.length} couldn’t be downloaded` : 'Done', 1);
  hideToast(failed.length ? 4000 : 1500);
}

$('#download').onclick = () => {
  const vis = current();
  const sel = vis.filter(a => state.selected.has(a.key));
  downloadItems(sel.length ? sel : vis, $('#mode').value);
};

// ---------- HLS streams ----------
async function chooseVariant(pl) {
  if (!pl.master) return { url: pl.url };
  const box = $('#hlsOptions'); box.innerHTML = '';
  const dlg = $('#hlsDialog');
  return new Promise(res => {
    for (const v of pl.variants) {
      const b = document.createElement('button'); b.type = 'button';
      const audio = v.audio && pl.media.find(m => m.type === 'AUDIO' && m.group === v.audio && m.url && (m.default || true));
      b.textContent = `${v.resolution || 'Audio/unknown'} · ${(v.bandwidth / 1e6).toFixed(1)} Mbps${audio ? ' · separate audio' : ''}`;
      b.onclick = () => { dlg.close(); res({ url: v.url, audio: audio?.url || null }); };
      box.appendChild(b);
    }
    dlg.onclose = () => res(null);
    dlg.showModal();
  });
}

async function downloadStream(a) {
  abortCtl = new AbortController();
  try {
    toast('Reading stream…', 0);
    const pl = await AGHls.inspect(a.url, abortCtl.signal);
    if (pl.encrypted) throw new Error('This stream is encrypted (DRM/protected) and can’t be saved.');
    hideToast();
    const choice = await chooseVariant(pl);
    if (!choice) return;
    toast('Downloading stream…', 0);
    const parts = await AGHls.download(choice.url, choice.audio, { signal: abortCtl.signal, onProgress: p => toast(`Downloading stream ${Math.round(p * 100)}%`, p) });
    toast('Saving…', 1);
    const n = (state.assets.filter(x => x.kind === 'stream').indexOf(a) + 1) || 1;
    for (const p of parts) await saveBlob(p.blob, `${videoName()}${n > 1 ? '-' + n : ''}${p.suffix}.${p.ext}`);
    toast(parts[0].live ? 'Saved (live stream — only what’s currently available)' : 'Saved', 1);
    hideToast(2500);
  } catch (e) {
    toast(abortCtl.signal.aborted ? 'Cancelled' : e.message, 0);
    hideToast(4000);
  }
}

// ---------- picked assets from the page ----------
async function loadPicked() {
  if (state.tabId == null) return;
  const key = 'picked_' + state.tabId;
  const v = await chrome.storage.session.get(key);
  const p = v[key];
  if (!p) return;
  await probeSizes(p.assets.filter(a => !a.w), state.scanId);
  for (const a of p.assets) { a.cat = agClassify(a); a.frameId ??= 0; }
  state.picked = p.assets;
  state.cat = 'picked';
  state.selected.clear();
  render();
}
chrome.storage.onChanged.addListener((ch, area) => {
  if (area === 'session' && state.tabId != null && ch['picked_' + state.tabId]?.newValue) loadPicked();
  if (area === 'session' && state.tabId != null && ch['pendingStream_' + state.tabId]?.newValue && state.assets.length) checkPendingStream();
});

// ---------- wiring ----------
$('#rescan').onclick = scan;
$('#pickArea').onclick = () => state.tabId && chrome.tabs.sendMessage(state.tabId, { type: 'ag:areaPick' }, { frameId: 0 }).catch(() => {});
$('#settingsBtn').onclick = () => { $('#settings').hidden = !$('#settings').hidden; $('#settingsBtn').classList.toggle('on', !$('#settings').hidden); };
$('#search').oninput = e => { state.search = e.target.value; render(); };
$('#minSize').oninput = e => { state.minSize = +e.target.value; $('#minVal').textContent = e.target.value; render(); };
$('#selAll').onclick = () => { for (const a of current()) state.selected.add(a.key); render(); };
$('#selNone').onclick = () => { state.selected.clear(); render(); };

const prefs = ['fmt', 'svgMode', 'mode'];
chrome.storage.local.get({ altClick: true, hoverBtn: true, fmt: 'original', svgMode: 'svg', mode: 'zip' }, v => {
  $('#altClick').checked = v.altClick;
  $('#hoverBtn').checked = v.hoverBtn;
  for (const p of prefs) $('#' + p).value = v[p];
});
$('#altClick').onchange = e => chrome.storage.local.set({ altClick: e.target.checked });
$('#hoverBtn').onchange = e => chrome.storage.local.set({ hoverBtn: e.target.checked });
for (const p of prefs) $('#' + p).onchange = e => chrome.storage.local.set({ [p]: e.target.value });

let rescanTimer = null;
const queueScan = () => { clearTimeout(rescanTimer); rescanTimer = setTimeout(scan, 400); };
chrome.tabs.onActivated.addListener(info => { if (info.windowId === state.windowId) queueScan(); });
chrome.tabs.onUpdated.addListener((id, info) => { if (id === state.tabId && info.status === 'complete') queueScan(); });

scan();
