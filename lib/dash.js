// Videos streamed as byte-range chunks of separate MP4 files (Instagram, Facebook and others):
// the page plays them through a blob: URL, fetching pieces like file.mp4?bytestart=0&byteend=…
// Here we collapse those requests into the real files, work out which is picture and which is
// sound (and at what resolution), download the best of each and join them into one MP4.
const AGDash = (() => {
  const RANGE_PARAMS = /^(bytestart|byteend|range|bytes)$/i;

  // The address of the whole file behind a chunk request
  function fileUrl(u) {
    try {
      const url = new URL(u);
      for (const k of [...url.searchParams.keys()]) if (RANGE_PARAMS.test(k)) url.searchParams.delete(k);
      return url.href;
    } catch { return u; }
  }
  // Ask for bytes [start, end] the same way the page's player did (bytestart/byteend in the address),
  // falling back to a normal Range header when the address has no such markers.
  function chunkRequest(template, start, end) {
    try {
      const u = new URL(template);
      const keys = [...u.searchParams.keys()];
      if (keys.includes('bytestart') || keys.includes('byteend')) {
        u.searchParams.set('bytestart', String(start)); u.searchParams.set('byteend', String(end));
        return { url: u.href, headers: {} };
      }
      if (keys.includes('range')) { u.searchParams.set('range', `${start}-${end}`); return { url: u.href, headers: {} }; }
    } catch {}
    return { url: fileUrl(template), headers: { Range: `bytes=${start}-${end}` } };
  }
  async function getBytes(req, signal) {
    const r = await fetch(req.url, { credentials: 'include', headers: req.headers, signal });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return { u8: new Uint8Array(await r.arrayBuffer()), total: +((r.headers.get('content-range') || '').split('/')[1]) || 0 };
  }
  const isChunk = u => { try { return [...new URL(u).searchParams.keys()].some(k => RANGE_PARAMS.test(k)); } catch { return false; } };

  // Read just the start of a file: is it video or audio, how big, what timescale?
  async function probe(url, template = url) {
    let head = null;
    for (const req of [chunkRequest(template, 0, 65535), { url, headers: { Range: 'bytes=0-65535' } }]) {
      try { head = (await getBytes(req)).u8.subarray(0, 65536); break; } catch {}
    }
    if (!head || !head.length) return null;
    const { boxes, find, u32 } = AGHls;
    const moov = boxes(head).find(x => x.type === 'moov');
    if (!moov) return null;
    const hdlr = find(head, 'hdlr', moov.body, moov.end);
    const type = hdlr ? String.fromCharCode(...head.subarray(hdlr.body + 8, hdlr.body + 12)) : '';
    const tkhd = find(head, 'tkhd', moov.body, moov.end);
    const w = tkhd ? u32(head, tkhd.end - 8) >>> 16 : 0, h = tkhd ? u32(head, tkhd.end - 4) >>> 16 : 0;
    return { url, kind: type === 'vide' ? 'video' : type === 'soun' ? 'audio' : '', w, h, duration: durationOf(head, moov) };
  }

  // Total length in seconds: from the segment index (sidx), else the fragment header (mehd/mvhd)
  function durationOf(u8, moov) {
    const { boxes, find, u32 } = AGHls;
    const big = (o) => Number(new DataView(u8.buffer, u8.byteOffset + o, 8).getBigUint64(0));
    const sidx = boxes(u8).find(x => x.type === 'sidx');
    if (sidx) {
      const v = u8[sidx.body], ts = u32(u8, sidx.body + 8);
      let o = sidx.body + 12 + (v === 1 ? 16 : 8) + 2;
      const count = (u8[o] << 8) | u8[o + 1]; o += 2;
      let sum = 0;
      for (let i = 0; i < count && o + 12 <= sidx.end; i++, o += 12) sum += u32(u8, o + 4);
      if (ts && sum) return sum / ts;
    }
    const mvhd = find(u8, 'mvhd', moov.body, moov.end);
    const ts = mvhd ? u32(u8, mvhd.body + (u8[mvhd.body] === 1 ? 20 : 12)) : 0;
    const mehd = find(u8, 'mehd', moov.body, moov.end);
    if (mehd && ts) return (u8[mehd.body] === 1 ? big(mehd.body + 4) : u32(u8, mehd.body + 4)) / ts;
    if (mvhd && ts) { const d = u8[mvhd.body] === 1 ? big(mvhd.body + 24) : u32(u8, mvhd.body + 16); if (d) return d / ts; }
    return 0;
  }

  // Whole file with progress
  async function fetchAll(url, onProgress, template = url) {
    let r = null;
    try { r = await fetch(url, { credentials: 'include' }); } catch {}
    if (!r || !r.ok || r.headers.get('content-length') === '0') return fetchChunked(template, onProgress);
    const total = +r.headers.get('content-length') || 0;
    const reader = r.body.getReader();
    const parts = []; let got = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; if (total) onProgress?.(got / total); }
    const out = new Uint8Array(got); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out.length ? out : fetchChunked(template, onProgress);
  }
  async function fetchChunked(template, onProgress) {
    const SIZE = 2 * 1024 * 1024, parts = [];
    let start = 0, total = 0;
    for (let i = 0; i < 2000; i++) {
      const { u8, total: t } = await getBytes(chunkRequest(template, start, start + SIZE - 1));
      total ||= t;
      if (!u8.length) break;
      parts.push(u8); start += u8.length;
      onProgress?.(total ? start / total : 1 - 1 / (i + 2));
      if (u8.length < SIZE || (total && start >= total)) break;
    }
    const out = new Uint8Array(start); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }

  // Split a fragmented MP4 into its header and its fragments (+ how long each fragment lasts)
  function split(u8) {
    const { boxes, find, u32 } = AGHls;
    const top = boxes(u8);
    const moov = top.find(x => x.type === 'moov');
    const mdhd = moov && find(u8, 'mdhd', moov.body, moov.end);
    const timescale = mdhd ? u32(u8, mdhd.body + (u8[mdhd.body] === 1 ? 20 : 12)) : 1000;
    const init = [], segments = [], starts = [];
    let current = null;
    for (const b of top) {
      const bytes = u8.subarray(b.start, b.end);
      if (b.type === 'ftyp' || b.type === 'moov') { init.push(bytes); continue; }
      if (b.type === 'moof') {
        const tfdt = find(u8, 'tfdt', b.body, b.end);
        let t = 0;
        if (tfdt) t = u8[tfdt.body] === 1 ? Number(new DataView(u8.buffer, u8.byteOffset + tfdt.body + 4, 8).getBigUint64(0)) : u32(u8, tfdt.body + 4);
        current = [bytes]; segments.push(current); starts.push(t / timescale);
      } else if (b.type === 'mdat' && current) current.push(bytes);
    }
    if (!segments.length) return null; // not fragmented: an ordinary MP4
    const segs = segments.map(parts => { const n = parts.reduce((a, p) => a + p.length, 0); const o = new Uint8Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; });
    const durations = starts.map((t, i) => (i + 1 < starts.length ? starts[i + 1] - t : (starts.length > 1 ? (starts[starts.length - 1] - starts[0]) / (starts.length - 1) : 1)));
    const initBytes = new Uint8Array(init.reduce((a, p) => a + p.length, 0)); let k = 0; for (const p of init) { initBytes.set(p, k); k += p.length; }
    return { init: initBytes, segments: segs, durations };
  }

  // candidates: [{url, t}] most recent first. Returns [{blob, ext, suffix}] like AGHls.download.
  const NOT_ALLOWED = /(^|\.)(googlevideo\.com|youtube\.com|youtube-nocookie\.com|ytimg\.com)$/i;
  async function download(candidates, { onProgress, target } = {}) {
    if (candidates.some(c => { try { return NOT_ALLOWED.test(new URL(c.url).hostname); } catch { return false; } }))
      throw new Error('YouTube doesn’t allow downloading videos outside its app. With Premium, use YouTube’s Download button.');
    const files = [];
    const seen = new Set();
    for (const c of candidates) { const f = fileUrl(c.url); if (!seen.has(f)) { seen.add(f); files.push({ url: f, t: c.t, template: c.url }); } }
    const probed = [];
    await Promise.all(files.slice(0, 24).map(async f => { try { const p = await probe(f.url, f.template); if (p && p.kind) probed.push({ ...p, t: f.t, template: f.template }); } catch {} }));
    const videos = probed.filter(p => p.kind === 'video').sort((a, b) => b.t - a.t);
    const audios = probed.filter(p => p.kind === 'audio').sort((a, b) => b.t - a.t);
    if (!videos.length) throw new Error(probed.length ? 'Only found sound, no picture' : 'The site refused PickEm’s requests for this video');
    // Feeds preload other posts, so "most recent" isn't enough: match the clicked video's
    // shape and length (each file's header says its size and duration), then take the best quality.
    const near = (x, y, tol) => x && y && Math.abs(x - y) <= tol;
    const aspect = target && target.w && target.h ? target.w / target.h : 0;
    const dur = target && isFinite(target.dur) ? target.dur : 0;
    let pool = videos;
    if (aspect) { const m = pool.filter(x => x.w && x.h && Math.abs(x.w / x.h - aspect) / aspect < 0.03); if (m.length) pool = m; }
    if (dur) { const m = pool.filter(x => near(x.duration, dur, 1.5)); if (m.length) pool = m; }
    if (pool === videos) { const latest = videos[0].t; pool = videos.filter(x => latest - x.t < 30000); } // no hints: recent
    const v = [...pool].sort((a, b) => b.w * b.h - a.w * a.h)[0];
    const len = dur || v.duration;
    const a = (len && audios.find(x => near(x.duration, len, 1.5))) || (!len ? audios[0] : null);
    // progress: picture 0–45%, sound 45–55%, converting 55–100% (when needed)
    let vBytes = await fetchAll(v.url, p => onProgress?.(p * 0.45), v.template);
    if (vBytes.length < 1000) throw new Error('The video came back empty');
    const aBytes = a ? await fetchAll(a.url, p => onProgress?.(0.45 + p * 0.1), a.template) : null;
    // VP9/AV1 pictures don't open in QuickTime, Finder or Photos: convert them to H.264
    if (typeof AGTranscode !== 'undefined' && AGTranscode.needsConversion(vBytes))
      vBytes = await AGTranscode.toH264(vBytes, { onProgress: p => onProgress?.(0.55 + p * 0.45) });
    if (!a) return [{ blob: new Blob([vBytes], { type: 'video/mp4' }), ext: 'mp4', suffix: '' }];
    const vs = split(vBytes), as = split(aBytes);
    if (vs && as) {
      try { return [{ blob: AGHls.mergeAV(vs, as), ext: 'mp4', suffix: '' }]; } catch (e) { console.warn('PickEm: merge failed', e); }
    }
    return [{ blob: new Blob([vBytes], { type: 'video/mp4' }), ext: 'mp4', suffix: '' }, { blob: new Blob([aBytes], { type: 'audio/mp4' }), ext: 'm4a', suffix: '-audio' }];
  }

  return { fileUrl, isChunk, probe, split, download };
})();
