// Quick actions for a tab that shows a single file (an .svg/.png/.mp4 opened on its own).
const $ = s => document.querySelector(s);
const IMG = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'ico', 'apng', 'jfif', 'tif', 'tiff']);
const VID = new Set(['mp4', 'webm', 'mov', 'm4v', 'ogv']);
const AUD = new Set(['mp3', 'm4a', 'wav', 'ogg', 'oga', 'flac', 'opus']);
const CT_EXT = { 'image/svg+xml': 'svg', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/bmp': 'bmp', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a', 'audio/wav': 'wav', 'audio/ogg': 'ogg' };

const f = { url: '', host: 'file', base: 'file', ext: '', kind: '', bytes: null, type: '', w: 0, h: 0, svgText: '' };
let format = 'original';

function fmtBytes(n) { if (!n) return ''; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (n >= 1024 && i < 3) { n /= 1024; i++; } return `${n.toFixed(n < 10 && i ? 1 : 0)} ${u[i]}`; }
const safe = s => String(s || '').replace(/[\\/:*?"<>|\x00-\x1f#%]+/g, '_').replace(/\s+/g, '-').slice(0, 80) || 'file';
function showError(msg) { $('#err').hidden = false; $('#err').textContent = msg; }

const params = new URLSearchParams(location.search);
const embedded = params.has('embed'); // shown inside the file's own tab
if (embedded) document.documentElement.classList.add('embed');

async function load() {
  if (params.get('u')) f.url = params.get('u');
  else {
    const pinned = +params.get('tab') || null;
    const tab = pinned ? await chrome.tabs.get(pinned) : (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
    f.url = tab.url;
  }
  const u = new URL(f.url);
  f.host = u.hostname.replace(/^www\./, '') || 'local';
  const last = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() || 'file');
  f.ext = (/\.([a-z0-9]{2,5})$/i.exec(last) || [])[1]?.toLowerCase() || '';
  f.base = last.replace(/\.[a-z0-9]{2,5}$/i, '');
  $('#name').textContent = last;

  if (f.ext === 'm3u8' || f.ext === 'mpd' || /mpegurl|dash\+xml/i.test(params.get('ct') || '')) return loadStream();
  if (!f.ext || IMG.has(f.ext) || f.ext === 'svg') {
    // Images are small enough to fetch whole: gives exact size, type and lets us convert/copy
    const r = await fetch(f.url, { credentials: 'include' });
    if (!r.ok) throw new Error(`Couldn’t load the file (HTTP ${r.status})`);
    f.type = (r.headers.get('content-type') || '').split(';')[0].trim();
    f.ext ||= CT_EXT[f.type] || '';
    f.blob = await r.blob();
    f.bytes = f.blob.size;
    // Animated? (WebP keeps a flag in its header; GIF/APNG are treated as animated)
    const head = new Uint8Array(await f.blob.slice(0, 32).arrayBuffer());
    const tag = (o, n) => String.fromCharCode(...head.slice(o, o + n));
    f.animated = (tag(0, 4) === 'RIFF' && tag(12, 4) === 'VP8X' && (head[20] & 0x02) !== 0) || ['gif', 'apng'].includes(f.ext);
    // Giphy keeps a GIF version of every animation next to its WebP/MP4
    const g = /^(https?:\/\/(?:media\d*|i)\.giphy\.com\/media\/(?:v1\.[^/]+\/)?[^/]+)\/[^/?#]+\.(?:webp|mp4)(?:[?#].*)?$/i.exec(f.url);
    if (g) f.gifTwin = `${g[1]}/giphy.gif`;
    if (f.gifTwin || (f.animated && f.ext !== 'gif')) format = 'gif'; // animations default to GIF
  }
  f.kind = f.ext === 'svg' ? 'svg' : IMG.has(f.ext) ? 'image' : VID.has(f.ext) ? 'video' : AUD.has(f.ext) ? 'audio' : (f.type.split('/')[0] || 'file');
  if (f.kind === 'svg') f.svgText = await f.blob.text();

  const well = $('#well');
  if (f.kind === 'video' || f.kind === 'audio') {
    const v = document.createElement(f.kind); v.src = f.url; v.controls = true; v.muted = true; v.preload = 'metadata';
    v.onloadedmetadata = () => { f.w = v.videoWidth || 0; f.h = v.videoHeight || 0; renderSub(); };
    well.replaceChildren(v);
    if (f.kind === 'audio') well.style.height = '80px';
  } else {
    const img = document.createElement('img');
    img.src = URL.createObjectURL(f.blob);
    await img.decode().catch(() => {});
    f.w = img.naturalWidth; f.h = img.naturalHeight;
    if (f.kind === 'svg') { const d = svgSize(f.svgText); f.w = d.w; f.h = d.h; }
    well.replaceChildren(img);
  }
  renderSub();
  renderFormats();
  if (f.kind !== 'svg' && f.kind !== 'image') { $('#copyLbl').textContent = 'Copy link'; updateHelperLabels(); }
}

// ---------- stream links (.m3u8): saved as one MP4 with sound ----------
const fmtDur = s => { s = Math.round(s); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
async function loadStream() {
  f.kind = 'stream';
  const id = (new URL(f.url).pathname.match(/\d{8,}/) || [])[0];
  // name: video-<ID> on sites like X; otherwise <site>-video (playlists are often just "master"/"index")
  f.base = id ? `video-${id}` : (/^(master|index|playlist|prog_index|manifest|main|chunklist.*)$/i.test(f.base || '') || !f.base ? `${f.host.replace(/^(www|video|cdn|media)\./, '')}-video` : f.base);
  $('#name').textContent = `${f.base}.mp4`;
  $('#copyLbl').textContent = 'Copy link';
  updateHelperLabels();
  $('#dlLbl').textContent = 'Download MP4';
  if (f.ext === 'mpd') { $('#sub').textContent = 'DASH stream · not supported'; $('#download').disabled = true; return; }
  $('#sub').textContent = 'Stream · MP4';
  const pl = await AGHls.inspect(f.url);
  if (pl.encrypted) { $('#sub').textContent = 'Encrypted (DRM) · can’t be saved'; $('#download').disabled = true; return; }
  f.pick = AGHls.best(pl);
  renderFormats();
  const bits = ['MP4'];
  const v = pl.master ? [...pl.variants].sort((a, b) => b.bandwidth - a.bandwidth)[0] : null;
  if (v?.resolution) bits.push(v.resolution.replace('x', '×'));
  try { const m = pl.master ? await AGHls.inspect(f.pick.url) : pl; if (m.endlist && m.duration) bits.push(fmtDur(m.duration)); } catch {}
  $('#sub').textContent = bits.join(' · ');
  // the tab already plays the video; the standalone popup shows a looping preview instead
  if (!embedded) AGHls.preview(f.url).then(r => {
    const vid = document.createElement('video');
    vid.muted = vid.loop = vid.autoplay = vid.playsInline = true; vid.src = URL.createObjectURL(r.blob);
    $('#well').replaceChildren(vid);
  }).catch(() => {});
}

// Download progress on the wide button: arrow loops downward, Tiffany outline grows around the pill
const DL_ANIM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><g class="drop"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5"/></g><path d="M5 20h14"/></svg>';
const DL_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg>';
const OK_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
function startProgress(btn) {
  const r = btn.getBoundingClientRect(), w = r.width + 6, h = r.height + 6;
  btn.classList.add('busy');
  btn.querySelector('.ic').innerHTML = DL_ANIM;
  btn.insertAdjacentHTML('beforeend', `<svg class="outline" viewBox="0 0 ${w} ${h}" style="width:${w}px;height:${h}px"><rect class="bg" x="1.5" y="1.5" width="${w - 3}" height="${h - 3}" rx="${(h - 3) / 2}" pathLength="100"/><rect class="fg" x="1.5" y="1.5" width="${w - 3}" height="${h - 3}" rx="${(h - 3) / 2}" pathLength="100"/></svg>`);
}
function setProgress(btn, p) {
  const pct = Math.round(p * 100);
  btn.querySelector('.outline .fg').style.strokeDashoffset = String(100 - pct);
  $('#dlLbl').textContent = pct < 100 ? `${isVid() && format === 'gif' ? 'Making GIF' : 'Downloading'} ${pct}%` : 'Saving…';
}
function endProgress(btn, ok) {
  const o = btn.querySelector('.outline');
  if (ok && o) o.querySelector('.fg').style.strokeDashoffset = '0';
  setTimeout(() => { o?.classList.add('done'); setTimeout(() => o?.remove(), 220); btn.classList.remove('busy'); }, ok ? 300 : 0);
  btn.querySelector('.ic').innerHTML = ok ? OK_ICON : DL_ICON;
  $('#dlLbl').textContent = ok ? 'Saved' : 'Failed';
  btn.classList.toggle('ok', ok);
  setTimeout(() => { btn.querySelector('.ic').innerHTML = DL_ICON; $('#dlLbl').textContent = dlDefault(); btn.classList.remove('ok'); }, 1500 + (ok ? 300 : 0));
}

function renderSub() {
  $('#sub').textContent = [(f.ext || f.kind).toUpperCase(), f.animated && f.ext !== 'gif' ? 'animated' : '', f.w && f.h ? `${Math.round(f.w)}×${Math.round(f.h)}` : '', fmtBytes(f.bytes)].filter(Boolean).join(' · ');
}

function formatsFor() {
  // Videos: the file itself, or its first 10 seconds as a GIF (made only when copied or saved)
  if (f.kind === 'video') return [['original', (f.ext || 'mp4').toUpperCase()], ['gif', 'GIF']];
  if (f.kind === 'stream' && f.pick) return [['original', 'MP4'], ['gif', 'GIF']];
  if (f.kind === 'svg') return [['original', 'SVG'], ['png1', 'PNG 1×'], ['png2', 'PNG 2×'], ['png4', 'PNG 4×']];
  // Animations: keep them moving; still formats are labeled so it's clear they're one frame
  // Any animation (WebP, APNG…) can be saved as GIF: Giphy's own GIF when it has one, otherwise converted here
  if (f.kind === 'image' && (f.gifTwin || (f.animated && f.ext !== 'gif'))) return [['gif', 'GIF'], ['original', f.ext.toUpperCase()], ['png', 'PNG still']];
  if (f.kind === 'image' && !['gif', 'apng'].includes(f.ext)) {
    const orig = f.ext === 'jpeg' ? 'jpg' : f.ext;
    return [['original', orig.toUpperCase()], ...[['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WebP']].filter(([k]) => k !== orig)];
  }
  return [];
}

function renderFormats() {
  const list = formatsFor();
  $('#formatsWrap').hidden = !list.length;
  const track = $('#formats');
  track.replaceChildren();
  for (const [key, label] of list) {
    const b = document.createElement('button');
    b.className = 'seg'; b.type = 'button'; b.role = 'radio'; b.textContent = label;
    b.setAttribute('aria-checked', String(key === format));
    b.onclick = () => { format = key; for (const x of track.children) x.setAttribute('aria-checked', String(x === b)); updateLabels(); };
    track.appendChild(b);
  }
  updateLabels();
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

function updateLabels() {
  if (f.kind === "svg") $("#copyLbl").textContent = format === "original" ? "Copy code" : "Copy image";
  else if (f.kind === "image") $("#copyLbl").textContent = isAnim() ? (format === "gif" || f.ext === "gif" ? "Copy GIF" : "Copy animation") : "Copy image";
  if (isVid()) $('#dlLbl').textContent = dlDefault();
  updateHelperLabels();
}

const isVid = () => f.kind === 'video' || f.kind === 'stream';
const dlDefault = () => isVid() && format === 'gif' ? 'Download GIF' : f.kind === 'stream' ? 'Download MP4' : 'Download';

// ---------- conversion ----------
function svgSize(text) {
  const s = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
  let w = parseFloat(s.getAttribute('width')), h = parseFloat(s.getAttribute('height'));
  const vb = (s.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
  if ((!w || !h) && vb.length === 4) { w = vb[2]; h = vb[3]; }
  return { w: w || 512, h: h || 512 };
}
async function svgToPng(scale) {
  const { w, h } = svgSize(f.svgText);
  let text = f.svgText;
  if (!/<svg[^>]*\swidth=/.test(text)) text = text.replace(/<svg/, `<svg width="${w}" height="${h}"`);
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  try {
    const img = new Image(); img.src = url; await img.decode();
    const c = new OffscreenCanvas(Math.round(w * scale), Math.round(h * scale));
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await c.convertToBlob({ type: 'image/png' });
  } finally { URL.revokeObjectURL(url); }
}
async function rasterTo(target) {
  const bmp = await createImageBitmap(f.blob);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext('2d');
  if (target === 'jpg') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); }
  ctx.drawImage(bmp, 0, 0);
  return c.convertToBlob({ type: { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[target], quality: 0.92 });
}
// The animation as a GIF: Giphy's own file if there is one, otherwise converted frame by frame
async function gifBlob(label = $('#dlLbl')) {
  if (f.gifTwin) {
    const r = await fetch(f.gifTwin, { credentials: 'include' });
    if (r.ok) return r.blob();
  }
  const keep = label.textContent;
  try { return await AGGif.fromAnimated(f.blob, { onProgress: p => { label.textContent = `Converting ${Math.round(p * 100)}%`; } }); }
  finally { label.textContent = keep; }
}
// Blob + extension for the chosen format
async function output() {
  if (format === 'gif') return { blob: await gifBlob(), ext: 'gif', suffix: '' };
  if (f.kind === 'svg' && format !== 'original') return { blob: await svgToPng(+format.slice(3)), ext: 'png', suffix: `@${format.slice(3)}x` };
  if (f.kind === 'image' && format !== 'original') return { blob: await rasterTo(format), ext: format, suffix: '' };
  return { blob: f.blob, ext: f.ext || 'bin', suffix: '' };
}

// ---------- actions ----------
function flashLabel(el, text, ok = true) {
  const btn = el.closest('.btn'); const prev = el.dataset.prev || el.textContent;
  el.dataset.prev = prev; el.textContent = text; btn.classList.toggle('ok', ok);
  clearTimeout(el._t); el._t = setTimeout(() => { el.textContent = el.dataset.prev; delete el.dataset.prev; btn.classList.remove('ok'); }, 1400);
}

// ---------- Mac helper (optional): real GIF/video files on the clipboard ----------
let helperOn = false;
try { chrome.runtime.sendMessage({ type: 'ag:helperStatus' }).then(v => { helperOn = !!v; updateHelperLabels(); }, () => {}); } catch {}
const isAnim = () => f.kind === 'image' && (format === 'gif' || (format === 'original' && f.animated));
const animUrl = () => (format === 'gif' && f.gifTwin) || f.url;
const animName = () => format === 'gif' && f.gifTwin ? `${safe(f.base)}.gif` : `${safe(f.base)}.${f.ext}`;
function updateHelperLabels() {
  if (!helperOn) return;
  if (isVid() && format === 'gif') $('#copyLbl').textContent = 'Copy GIF';
  else if (f.kind === 'stream' || f.kind === 'video' || f.kind === 'audio') $('#copyLbl').textContent = 'Copy video';
  else if (isAnim()) $('#copyLbl').textContent = format === 'gif' || f.ext === 'gif' ? 'Copy GIF' : 'Copy animation';
}
// Stream the bytes of a file to the helper, which puts it on the clipboard
function sendToHelper(u8, name) {
  return new Promise((res, rej) => {
    const port = chrome.runtime.connectNative('com.pickem.helper');
    port.onMessage.addListener(m => { if (m.done) { res(m); port.disconnect(); } if (m.error) { rej(new Error(m.error)); port.disconnect(); } });
    port.onDisconnect.addListener(() => rej(new Error(chrome.runtime.lastError?.message || 'Helper closed')));
    port.postMessage({ cmd: 'begin', name });
    for (let i = 0; i < u8.length; i += 4e6) {
      const piece = u8.subarray(i, i + 4e6);
      let s = ''; for (let j = 0; j < piece.length; j += 0x8000) s += String.fromCharCode.apply(null, piece.subarray(j, j + 0x8000));
      port.postMessage({ cmd: 'chunk', b64: btoa(s) });
    }
    port.postMessage({ cmd: 'end' });
  });
}
async function helperCopyStream() {
  const btn = $('#copy');
  btn.classList.add('busy'); $('#copyLbl').textContent = 'Copying 0%';
  try {
    const parts = await AGHls.download(f.pick.url, f.pick.audio, { onProgress: p => { $('#copyLbl').textContent = `Copying ${Math.round(p * 100)}%`; } });
    await sendToHelper(new Uint8Array(await parts[0].blob.arrayBuffer()), `${safe(f.base)}.mp4`);
    btn.classList.remove('busy'); $('#copyLbl').textContent = 'Copy video'; flashLabel($('#copyLbl'), 'Copied');
  } catch (e) { btn.classList.remove('busy'); $('#copyLbl').textContent = 'Copy video'; flashLabel($('#copyLbl'), 'Failed', false); showError(e.message); }
}

$('#copy').onclick = () => {
  if ($('#copy').classList.contains('busy')) return;
  if (helperOn && isVid() && format === 'gif') { // make the GIF here, then the helper puts the file on the clipboard
    const btn = $('#copy');
    btn.classList.add('busy');
    videoGifBlob(p => { $('#copyLbl').textContent = `Making GIF ${Math.round(p * 100)}%`; })
      .then(async gif => sendToHelper(new Uint8Array(await gif.arrayBuffer()), `${safe(f.base)}.gif`))
      .then(() => { btn.classList.remove('busy'); $('#copyLbl').textContent = 'Copy GIF'; flashLabel($('#copyLbl'), 'Copied'); },
            e => { btn.classList.remove('busy'); $('#copyLbl').textContent = 'Copy GIF'; flashLabel($('#copyLbl'), 'Failed', false); showError(e.message); });
    return;
  }
  if (helperOn && f.kind === 'stream' && f.pick) return helperCopyStream();
  if (helperOn && format === 'gif' && !f.gifTwin) { // convert here, then hand the GIF file to the helper
    $('#copy').classList.add('busy');
    gifBlob($('#copyLbl')).then(async gif => sendToHelper(new Uint8Array(await gif.arrayBuffer()), `${safe(f.base)}.gif`))
      .then(() => { $('#copy').classList.remove('busy'); flashLabel($('#copyLbl'), 'Copied'); },
            e => { $('#copy').classList.remove('busy'); flashLabel($('#copyLbl'), 'Failed', false); showError(e.message); });
    return;
  }
  if (helperOn && (isAnim() || f.kind === 'video' || f.kind === 'audio')) {
    const name = isAnim() ? animName() : `${safe(f.base)}.${f.ext || 'mp4'}`;
    flashLabel($('#copyLbl'), 'Copying…');
    chrome.runtime.sendMessage({ type: 'ag:helperCopy', url: isAnim() ? animUrl() : f.url, name }).then(r => {
      if (!r || r.error) throw new Error(r?.error || 'Helper unavailable');
      flashLabel($('#copyLbl'), 'Copied');
    }).catch(e => { flashLabel($('#copyLbl'), 'Failed', false); showError(e.message); });
    return;
  }
  // Give the clipboard a promise straight away so the click still counts
  let job;
  if (f.kind === 'svg' && format === 'original') job = navigator.clipboard.write([new ClipboardItem({ 'text/plain': new Blob([f.svgText], { type: 'text/plain' }) })]);
  else if (f.kind === 'svg') job = navigator.clipboard.write([new ClipboardItem({ 'image/png': svgToPng(+format.slice(3)) })]);
  else if (isAnim()) job = copyGif(animUrl());
  else if (f.kind === 'image') job = navigator.clipboard.write([new ClipboardItem({ 'image/png': f.ext === 'png' ? f.blob : rasterTo('png') })]);
  else job = navigator.clipboard.writeText(f.url);
  job.then(() => flashLabel($('#copyLbl'), 'Copied'), e => { flashLabel($('#copyLbl'), 'Failed', false); showError(e.message); });
};

// The first 10 seconds of the video as a GIF. onProgress(0..1)
async function videoGifBlob(onProgress) {
  let src = f.url, from = 0;
  if (f.kind === 'stream') { src = (await AGHls.preview(f.url, { seconds: 10, maxBytes: 150e6, minHeight: 480 })).blob; from = 0.3; onProgress(from); }
  return AGGif.fromVideo(src, { seconds: 10, onProgress: p => onProgress(from + p * (1 - from)) });
}

$('#download').onclick = async () => {
  const btn = $('#download');
  if (isVid() && format === 'gif') { // the first 10 seconds as a GIF, made now
    if (btn.classList.contains('busy')) return;
    startProgress(btn);
    try {
      const gif = await videoGifBlob(p => setProgress(btn, p));
      const url = URL.createObjectURL(gif);
      await chrome.downloads.download({ url, filename: `${safe(f.base)}.gif`, conflictAction: 'uniquify' });
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      endProgress(btn, true);
    } catch (e) { endProgress(btn, false); showError(e.message); }
    return;
  }
  if (f.kind === 'stream') {
    if (btn.classList.contains('busy') || !f.pick) return;
    startProgress(btn);
    try {
      const parts = await AGHls.download(f.pick.url, f.pick.audio, { onProgress: p => setProgress(btn, p) });
      for (const x of parts) {
        const url = URL.createObjectURL(x.blob);
        await chrome.downloads.download({ url, filename: `${safe(f.base)}${x.suffix}.${x.ext}`, conflictAction: 'uniquify' }); // straight to Downloads
        setTimeout(() => URL.revokeObjectURL(url), 120000);
      }
      endProgress(btn, true);
    } catch (e) { endProgress(btn, false); showError(e.message); }
    return;
  }
  btn.disabled = true;
  try {
    if (!f.blob) { // video/audio: let the browser download it directly
      await chrome.downloads.download({ url: f.url, filename: `${safe(f.base)}.${f.ext || 'bin'}`, conflictAction: 'uniquify' }); // videos go straight to Downloads
    } else {
      const { blob, ext, suffix } = await output();
      const url = URL.createObjectURL(blob);
      await chrome.downloads.download({ url, filename: `${safe(f.base)}${suffix}.${ext}`, conflictAction: 'uniquify' }); // straight to Downloads
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    }
    flashLabel($('#dlLbl'), 'Saved');
  } catch (e) { flashLabel($('#dlLbl'), 'Failed', false); showError(e.message); }
  btn.disabled = false;
};

load().catch(e => { $('#ph').textContent = 'Couldn’t read this file'; showError(e.message); });

// Embedded: tell the page how tall the card is, and let × close it
if (embedded) {
  const post = () => parent.postMessage({ pickem: 'height', h: Math.ceil($('.card').getBoundingClientRect().height) }, '*');
  new ResizeObserver(post).observe($('.card'));
  post();
  $('#close').onclick = () => parent.postMessage({ pickem: 'close' }, '*');
}
