// Service worker: network media log, context menu, shortcuts, downloads from the in-page picker.

const CONTENT_FILES = ['content/svg.js', 'content/scanner.js', 'content/picker.js'];

// PickEm stays out of its own website, so the live demo there isn't covered by the real thing.
// (The manifest's content_scripts.exclude_matches covers automatic injection; this covers ours.)
const OWN_SITE = /^https?:\/\/pickem\.pambudi\.xyz(\/|$)/;
const isOwnSite = (url) => OWN_SITE.test(url || '');

// Clicking the toolbar icon opens the side panel (falls back to a small window if the
// browser has no side panel support).
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => {});
chrome.action.onClicked.addListener((tab) => {
  // Must be called right away (no await before it) so Chrome counts it as a user click.
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(() =>
    chrome.windows.create({ url: chrome.runtime.getURL('panel/panel.html?tab=' + tab.id), type: 'popup', width: 440, height: 800 }));
});

chrome.runtime.onInstalled.addListener(async () => {
  chrome.action.setPopup({ popup: '' }).catch(() => {});
  chrome.contextMenus.removeAll(() => {
    // A single item shows directly in the right-click menu (2+ items get folded into a submenu).
    chrome.contextMenus.create({ id: 'ag-here', title: 'Pick asset', contexts: ['all'] });
  });
  // Tabs that were already open don't get content scripts automatically: add them now.
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*', 'file://*/*'] });
  for (const t of tabs) {
    if (isOwnSite(t.url)) continue;
    chrome.scripting.executeScript({ target: { tabId: t.id, allFrames: true }, files: CONTENT_FILES }).catch(() => {});
  }
});

// Send a message to the page; if PickEm isn't loaded there yet, inject it and try again.
async function sendToPage(tabId, frameId, msg) {
  try { await chrome.tabs.sendMessage(tabId, msg, { frameId }); return; } catch {}
  try {
    await chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, files: CONTENT_FILES });
    await chrome.tabs.sendMessage(tabId, { ...msg, fresh: true }, { frameId });
  } catch {}
}

chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab?.id || isOwnSite(tab.url)) return;
  if (info.menuItemId === 'ag-here') sendToPage(tab.id, info.frameId ?? 0, { type: 'ag:pickContext', srcUrl: info.srcUrl || '', linkUrl: info.linkUrl || '' });
  if (info.menuItemId === 'ag-area') sendToPage(tab.id, 0, { type: 'ag:areaPick' });
});

chrome.commands.onCommand.addListener(async (cmd) => {
  if (cmd !== 'area-pick') return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id && !isOwnSite(tab.url)) sendToPage(tab.id, 0, { type: 'ag:areaPick' });
});

// ---------- network log ----------
const MEDIA_CT = /^(video|audio)\/|mpegurl|dash\+xml|application\/(octet-stream)$/i;
const SEGMENT = /\.(ts|m4s|aac|m4a|cmfv|cmfa)(\?|$)|video\/mp2t|iso\.segment/i;
let log = {};          // tabId -> { url -> entry }
let loading = null;
let flushTimer = null;

function ensureLoaded() {
  return (loading ||= chrome.storage.session.get('netlog').then(v => { log = { ...(v.netlog || {}), ...log }; }));
}
function scheduleFlush() {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => chrome.storage.session.set({ netlog: log }).catch(() => {}), 800);
}

function header(h, name) {
  const x = (h || []).find(e => e.name.toLowerCase() === name);
  return x ? x.value : '';
}

chrome.webRequest.onHeadersReceived.addListener((d) => {
  if (d.tabId < 0) return;
  (async () => {
    await ensureLoaded();
    if (d.type === 'main_frame') { log[d.tabId] = {}; scheduleFlush(); return; }
    const ct = header(d.responseHeaders, 'content-type').split(';')[0].trim().toLowerCase();
    const len = +header(d.responseHeaders, 'content-length') || 0;
    const url = d.url;
    const path = url.split('?')[0].toLowerCase();
    let kind = '';
    if (/\.m3u8$/.test(path) || /mpegurl/.test(ct)) kind = 'stream';
    else if (/\.mpd$/.test(path) || /dash\+xml/.test(ct)) kind = 'stream';
    else if (SEGMENT.test(path) || SEGMENT.test(ct)) return;
    else if (/^video\//.test(ct) || /\.(mp4|webm|mov|m4v|ogv)$/.test(path)) kind = 'video';
    else if (/^audio\//.test(ct) || /\.(mp3|wav|flac|ogg|opus)$/.test(path)) kind = 'audio';
    else if (/\.lottie$/.test(path)) kind = 'lottie';
    else if (/\.(glb|gltf|obj|fbx|stl|ply|usdz|dae|3mf|vrm)$/.test(path) || /^model\//.test(ct)) kind = 'model';
    else if (/\.json$/.test(path) && (d.type === 'xmlhttprequest' || d.type === 'other') && len > 2000) kind = 'lottie-candidate';
    else if (d.type === 'image' && /^image\//.test(ct) && len > 3000) kind = ct === 'image/svg+xml' ? 'svg' : 'image';
    else if (d.type === 'font' || /^font\//.test(ct)) kind = 'font';
    if (!kind) return;
    if ((kind === 'video' || kind === 'audio') && (d.statusCode === 206 || /[?&](range|bytes)=/.test(url)) && d.type === 'xmlhttprequest') return; // MSE chunks
    const tab = (log[d.tabId] ||= {});
    const keys = Object.keys(tab);
    if (keys.length > 600) delete tab[keys[0]];
    tab[url] = { url, kind, ct, bytes: len, t: Date.now() };
    scheduleFlush();
  })();
}, { urls: ['<all_urls>'] }, ['responseHeaders']);

chrome.tabs.onRemoved.addListener(async (id) => { await ensureLoaded(); delete log[id]; scheduleFlush(); });

// ---------- stream downloads (HLS -> one MP4) ----------
const jobs = new Map(); // jobId -> { tabId, frameId, url, name }
let offscreenReady = null;
function ensureOffscreen() {
  return (offscreenReady ||= (async () => {
    if (await chrome.offscreen.hasDocument?.()) return;
    await chrome.offscreen.createDocument({ url: 'offscreen/offscreen.html', reasons: ['BLOBS'], justification: 'Join video stream pieces into one MP4 file for download' });
  })().catch(e => { offscreenReady = null; throw e; }));
}
// Videos go straight into Downloads, named after the page (e.g. the post's title)
function videoName(title, host) {
  const t = String(title || '').replace(/^\(\d+\+?\)\s*/, '').replace(/\s*[\/|–-]\s*X\s*$/i, '').replace(/\s+/g, ' ').trim();
  return safe(t || host || 'video').slice(0, 80);
}
async function saveStream(tab, url, frameId, mode = 'save', candidates = null, name = '', target = null, kind = 'stream') {
  const jobId = Math.random().toString(36).slice(2);
  let host = ''; try { host = new URL(tab.url).hostname.replace(/^www\./, ''); } catch {}
  jobs.set(jobId, { tabId: tab.id, frameId, url, mode, name: name ? safe(name).slice(0, 80) : videoName(tab.title, host) });
  const tell = (type, extra) => chrome.tabs.sendMessage(tab.id, { type, url, mode, ...extra }, { frameId }).catch(() => {});
  try {
    await ensureOffscreen();
    tell('ag:streamProgress', { p: 0 });
    chrome.runtime.sendMessage({ target: 'offscreen', type: 'off:hls', jobId, url, mode, candidates, hint: target, kind });
  } catch (e) { jobs.delete(jobId); tell('ag:streamError', { error: String(e.message || e) }); }
}

// ---------- Mac helper: real files on the clipboard (optional, see mac-app/) ----------
const HELPER = 'com.pickem.helper';
let helperCache = { ok: null, t: 0 };
function helperAvailable() {
  if (helperCache.ok !== null && Date.now() - helperCache.t < 15000) return Promise.resolve(helperCache.ok);
  return new Promise(res => {
    try {
      chrome.runtime.sendNativeMessage(HELPER, { cmd: 'ping' }, r => {
        const ok = !chrome.runtime.lastError && !!(r && r.ok);
        helperCache = { ok, t: Date.now() }; res(ok);
      });
    } catch { helperCache = { ok: false, t: Date.now() }; res(false); }
  });
}
function b64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); }
// Opens a connection to the helper; returns { push(u8), finish() } that streams a file to it.
// Long names (Google photo IDs run 100+ characters) are cut short, but the extension always stays.
function fitName(name, max = 80) {
  name = String(name || 'file').replace(/=(?:s|w|h)\d+[a-z0-9-]*(?=\.[a-z0-9]{2,5}$|$)/i, ''); // drop Google's "=s0" size suffix
  const m = /\.([a-z0-9]{2,5})$/i.exec(name);
  const ext = m ? m[0] : '', base = ext ? name.slice(0, -ext.length) : name;
  return (base.slice(0, max - ext.length) || 'file') + ext;
}
function helperFile(name) {
  name = fitName(name);
  const port = chrome.runtime.connectNative(HELPER);
  const result = new Promise((res, rej) => {
    port.onMessage.addListener(m => { if (m.done) { res(m); port.disconnect(); } if (m.error) { rej(new Error(m.error)); port.disconnect(); } });
    port.onDisconnect.addListener(() => rej(new Error(chrome.runtime.lastError?.message || 'Helper closed')));
  });
  result.catch(() => {});
  port.postMessage({ cmd: 'begin', name });
  return {
    push(u8) { for (let i = 0; i < u8.length; i += 4e6) port.postMessage({ cmd: 'chunk', b64: b64(u8.subarray(i, i + 4e6)) }); },
    finish() { port.postMessage({ cmd: 'end' }); return result; },
  };
}
async function helperCopyUrl(url, name) {
  const r = await fetch(url, { credentials: 'include' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const u8 = new Uint8Array(await r.arrayBuffer());
  const f = helperFile(withExt(name, sniffExt(u8)));
  f.push(u8);
  return f.finish();
}
const copyJobs = new Map(); // jobId -> helperFile for stream copies

// Image type from the file's first bytes (Google photo links have no extension, so the name can't tell)
function sniffExt(u8) {
  const s = (o, n) => String.fromCharCode(...u8.subarray(o, o + n));
  if (u8[0] === 0xff && u8[1] === 0xd8 && u8[2] === 0xff) return 'jpg';
  if (u8[0] === 0x89 && s(1, 3) === 'PNG') return 'png';
  if (s(0, 3) === 'GIF') return 'gif';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP') return 'webp';
  if (s(4, 4) === 'ftyp') { const b = s(8, 4); if (/^avi[fs]$/.test(b)) return 'avif'; if (/^(heic|heix|mif1|msf1)$/.test(b)) return 'heic'; }
  if (s(0, 2) === 'BM') return 'bmp';
  if (/^\s*(<\?xml[^>]*>\s*)?<svg[\s>]/i.test(s(0, Math.min(u8.length, 256)))) return 'svg';
  return '';
}
const MIME_EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/heic': 'heic', 'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
// "photo" + jpg -> "photo.jpg"; a name already ending in the right extension is left alone
function withExt(name, ext) {
  if (!ext) return name;
  const m = /\.([a-z0-9]{2,5})$/i.exec(name);
  if (m && (m[1].toLowerCase() === ext || (ext === 'jpg' && /^jpe?g$/i.test(m[1])))) return name;
  return name.replace(/\.(jpe?g|jfif|png|gif|webp|avif|heic|bmp|svg)$/i, '') + '.' + ext;
}

// File type of a link without an extension: the server's Content-Type, else the first bytes
async function probeExt(url) {
  try {
    const h = await fetch(url, { method: 'HEAD', credentials: 'include' });
    const x = MIME_EXT[(h.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()];
    if (h.ok && x) return x;
  } catch {}
  try {
    const r = await fetch(url, { credentials: 'include' });
    const x = MIME_EXT[(r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()];
    const rd = r.body.getReader(); const { value } = await rd.read(); rd.cancel().catch(() => {});
    return (value && sniffExt(value)) || x || '';
  } catch { return ''; }
}

// 'gif' | 'anim' (animated WebP/PNG) | 'still'
function animationOf(u8) {
  const s = (o, n) => String.fromCharCode(...u8.subarray(o, o + n));
  if (s(0, 3) === 'GIF') return 'gif';
  if (s(0, 4) === 'RIFF' && s(8, 4) === 'WEBP' && s(12, 4) === 'VP8X' && (u8[20] & 0x02)) return 'anim';
  if (u8[0] === 0x89 && s(1, 3) === 'PNG') { const head = s(0, Math.min(u8.length, 8192)); const a = head.indexOf('acTL'), d = head.indexOf('IDAT'); if (a > 0 && (d < 0 || a < d)) return 'anim'; }
  return 'still';
}
async function helperCopyImage(url, name) {
  const r = await fetch(url, { credentials: 'include' });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  let u8 = new Uint8Array(await r.arrayBuffer());
  const kind = animationOf(u8);
  if (kind === 'anim') { // animated WebP/APNG -> a real GIF that every app understands
    await ensureOffscreen();
    const res = await chrome.runtime.sendMessage({ target: 'offscreen', type: 'off:toGif', b64: b64(u8), mime: (r.headers.get('content-type') || 'image/webp').split(';')[0] });
    if (!res || res.error) throw new Error(res?.error || 'Couldn’t convert to GIF');
    u8 = Uint8Array.from(atob(res.b64), c => c.charCodeAt(0));
    name = name.replace(/\.[a-z0-9]{2,5}$/i, '') + '.gif';
  }
  const f = helperFile(withExt(name, sniffExt(u8))); // so Finder and apps see it as a picture

  f.push(u8);
  return { ...(await f.finish()), kind };
}

// ---------- messages ----------
function safe(s) { return String(s || '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, '_').replace(/^\.+/, '').slice(0, 80) || 'asset'; }

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.type === 'ag:areaKey' && sender.tab?.id != null) { sendToPage(sender.tab.id, 0, { type: 'ag:areaPick' }); return; }
  if (msg.type === 'off:chunk') {
    // pieces of a joined stream on their way to the Mac helper
    const job = jobs.get(msg.jobId);
    if (!job) { reply(false); return; }
    let f = copyJobs.get(msg.jobId);
    if (!f) { f = helperFile(`${job.name}.${job.mode === 'gifcopy' ? 'gif' : 'mp4'}`); copyJobs.set(msg.jobId, f); }
    f.push(Uint8Array.from(atob(msg.b64), c => c.charCodeAt(0)));
    reply(true);
    return;
  }
  if (msg.type === 'off:progress' || msg.type === 'off:done' || msg.type === 'off:error') {
    const job = jobs.get(msg.jobId);
    if (!job) return;
    const tell = (type, extra) => {
      chrome.tabs.sendMessage(job.tabId, { type, url: job.url, mode: job.mode, ...extra }, { frameId: job.frameId }).catch(() => {});
      chrome.runtime.sendMessage({ type, url: job.url, mode: job.mode, ...extra }).catch(() => {}); // side panel
    };
    if (msg.type === 'off:done' && (job.mode === 'copy' || job.mode === 'gifcopy')) {
      jobs.delete(msg.jobId);
      const f = copyJobs.get(msg.jobId); copyJobs.delete(msg.jobId);
      (f ? f.finish() : Promise.reject(new Error('Nothing to copy')))
        .then(() => tell('ag:streamDone', {}), e => tell('ag:streamError', { error: e.message }));
      return;
    }
    if (msg.type === 'off:error') copyJobs.delete(msg.jobId);
    if (msg.type === 'off:progress') tell('ag:streamProgress', { p: msg.p });
    if (msg.type === 'off:error') { jobs.delete(msg.jobId); tell('ag:streamError', { error: msg.error }); }
    if (msg.type === 'off:done') {
      jobs.delete(msg.jobId);
      (async () => {
        for (const f of msg.files) await chrome.downloads.download({ url: f.url, filename: `${job.name}${f.suffix}.${f.ext}`, conflictAction: 'uniquify' }).catch(() => {});
        tell('ag:streamDone', {});
        setTimeout(() => chrome.runtime.sendMessage({ target: 'offscreen', type: 'off:revoke', urls: msg.files.map(f => f.url) }).catch(() => {}), 120000);
      })();
    }
    return;
  }
  if (msg.type === 'ag:getNetwork') {
    ensureLoaded().then(() => reply(Object.values(log[msg.tabId ?? sender.tab?.id] || {})));
    return true;
  }
  if (msg.type === 'ag:fetchBytes') {
    (async () => {
      try {
        const r = await fetch(msg.url, { credentials: 'include' });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const u8 = new Uint8Array(await r.arrayBuffer());
        if (u8.length > 40e6) throw new Error('File too large to copy');
        let bin = '';
        for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
        reply({ b64: btoa(bin), type: (r.headers.get('content-type') || '').split(';')[0] });
      } catch (e) { reply({ error: String(e.message || e) }); }
    })();
    return true;
  }
  if (msg.type === 'ag:openTab') {
    const t = sender.tab;
    chrome.tabs.create({ url: msg.url, active: true, ...(t ? { index: t.index + 1, openerTabId: t.id, windowId: t.windowId } : {}) }).catch(() => {});
    return;
  }
  if (msg.type === 'ag:captureTab') {
    // screenshot of what's on screen (for 3D viewers, whose canvas can't be read directly)
    if (!sender.tab) { reply(null); return; }
    chrome.tabs.captureVisibleTab(sender.tab.windowId, { format: 'png' }).then(reply, () => reply(null));
    return true;
  }
  if (msg.type === 'ag:streamPreview') {
    // A few seconds of the stream as a tiny MP4 for the popup thumbnail
    ensureOffscreen()
      .then(() => chrome.runtime.sendMessage({ target: 'offscreen', type: 'off:preview', url: msg.url }))
      .then(r => reply(r || { error: 'no preview' }), e => reply({ error: String(e.message || e) }));
    return true;
  }
  if (msg.type === 'ag:helperStatus') { helperAvailable().then(reply); return true; }
  if (msg.type === 'ag:helperCopy') {
    helperCopyUrl(msg.url, msg.name).then(r => reply({ ok: true, path: r.path }), e => reply({ error: String(e.message || e) }));
    return true;
  }
  if (msg.type === 'ag:helperCopyImage') {
    helperCopyImage(msg.url, msg.name).then(r => reply({ ok: true, kind: r.kind }), e => reply({ error: String(e.message || e) }));
    return true;
  }
  if (msg.type === 'ag:copyStream') {
    if (sender.tab) saveStream(sender.tab, msg.url, sender.frameId ?? 0, 'copy', msg.candidates || null, msg.name || '', msg.target || null);
    return;
  }
  if (msg.type === 'ag:saveStream') {
    // Join the stream into one MP4 in the background and save it straight to Downloads.
    // (from the side panel there's no sender tab, so it names the tab)
    const run = t => saveStream(t, msg.url, msg.tabId ? 0 : (sender.frameId ?? 0), 'save', msg.candidates || null, msg.name || '', msg.target || null);
    if (sender.tab) run(sender.tab);
    else if (msg.tabId) chrome.tabs.get(msg.tabId).then(run, () => {});
    return;
  }
  if (msg.type === 'ag:saveGif') {
    // The first 10 seconds of a video (direct file or stream) as a GIF: copied through the
    // Mac helper (mode 'gifcopy'), or saved to Downloads (mode 'gif')
    const run = t => saveStream(t, msg.url, msg.tabId ? 0 : (sender.frameId ?? 0), msg.mode === 'gifcopy' ? 'gifcopy' : 'gif', msg.candidates || null, msg.name || '', msg.target || null, msg.kind || 'video');
    if (sender.tab) run(sender.tab);
    else if (msg.tabId) chrome.tabs.get(msg.tabId).then(run, () => {});
    return;
  }
  if (msg.type === 'ag:picked') {
    const tabId = sender.tab?.id;
    if (tabId != null) chrome.storage.session.set({ ['picked_' + tabId]: { assets: msg.assets, page: msg.page, t: Date.now() } });
    return;
  }
  if (msg.type === 'ag:downloadPicked') {
    const host = safe((msg.host || 'page').replace(/^www\./, ''));
    msg.items.forEach((it, i) => {
      let ext = it.ext || (it.kind === 'svg' ? 'svg' : '');
      let base = safe(it.name.replace(/\.[a-z0-9]{2,5}$/i, ''));
      const isAV = it.kind === 'video' || it.kind === 'audio';
      const name = isAV ? `${videoName(msg.title, host)}${i ? '-' + (i + 1) : ''}${ext ? '.' + ext : ''}`
        : it.kind === 'model' ? `${base}${ext ? '.' + ext : ''}` // straight to Downloads, no subfolders
        : `${host}_${String(i + 1).padStart(2, '0')}_${base}${ext ? '.' + ext : ''}`;
      if (it.kind === 'model' && ext === 'gltf') { // .gltf points at separate .bin/texture files: bundle them
        ensureOffscreen().then(() => chrome.runtime.sendMessage({ target: 'offscreen', type: 'off:gltfZip', url: it.url }))
          .then(r => { if (r && r.url) chrome.downloads.download({ url: r.url, filename: name.replace(/\.gltf$/, '.zip'), conflictAction: 'uniquify' }); })
          .catch(() => {});
        return;
      }
      // No extension in the link (Google photos and other CDNs): ask the server what it is first
      (ext || !/^https?:/.test(it.url) ? Promise.resolve(name) : probeExt(it.url).then(x => withExt(name, x)))
        .then(n => chrome.downloads.download({ url: it.url, filename: n, conflictAction: 'uniquify' })).catch(() =>
          chrome.downloads.download({ url: it.url, conflictAction: 'uniquify' }).catch(() => {}));
    });
    return;
  }
});
