// HLS (.m3u8) downloader: fetches segments and remuxes TS -> MP4 with mux.js.
// Encrypted / DRM streams are refused.
const AGHls = (() => {
  function attrs(line) {
    const out = {};
    const re = /([A-Z0-9-]+)=("[^"]*"|[^,]*)/g; let m;
    while ((m = re.exec(line))) out[m[1]] = m[2].replace(/^"|"$/g, '');
    return out;
  }
  const resolve = (u, base) => new URL(u, base).href;

  function parse(text, base) {
    if (!/^#EXTM3U/.test(text.trim())) throw new Error('Not an HLS playlist');
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const pl = { master: false, variants: [], media: [], segments: [], map: null, encrypted: false, endlist: false };
    let pending = null, dur = 0, range = null, lastEnd = 0;
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      if (l.startsWith('#EXT-X-STREAM-INF:')) {
        pl.master = true;
        const a = attrs(l.slice(18));
        const next = lines[i + 1];
        if (next && !next.startsWith('#')) {
          pl.variants.push({ url: resolve(next, base), bandwidth: +a.BANDWIDTH || 0, resolution: a.RESOLUTION || '', audio: a.AUDIO || '', codecs: a.CODECS || '' });
          i++;
        }
      } else if (l.startsWith('#EXT-X-MEDIA:')) {
        const a = attrs(l.slice(13));
        pl.media.push({ type: a.TYPE, group: a['GROUP-ID'], name: a.NAME, default: a.DEFAULT === 'YES', url: a.URI ? resolve(a.URI, base) : null });
      } else if (l.startsWith('#EXT-X-KEY:') || l.startsWith('#EXT-X-SESSION-KEY:')) {
        const a = attrs(l.slice(l.indexOf(':') + 1));
        if (a.METHOD && a.METHOD !== 'NONE') pl.encrypted = true;
      } else if (l.startsWith('#EXT-X-MAP:')) {
        const a = attrs(l.slice(11));
        pl.map = { url: resolve(a.URI, base), range: a.BYTERANGE ? parseRange(a.BYTERANGE, 0) : null };
      } else if (l.startsWith('#EXTINF:')) {
        dur = parseFloat(l.slice(8)) || 0; pending = true;
      } else if (l.startsWith('#EXT-X-BYTERANGE:')) {
        range = parseRange(l.slice(17), lastEnd);
      } else if (l.startsWith('#EXT-X-ENDLIST')) {
        pl.endlist = true;
      } else if (!l.startsWith('#') && pending) {
        pl.segments.push({ url: resolve(l, base), duration: dur, range });
        if (range) lastEnd = range.end + 1;
        pending = null; range = null;
      }
    }
    pl.duration = pl.segments.reduce((s, x) => s + x.duration, 0);
    return pl;
  }
  function parseRange(s, prevEnd) {
    const [len, off] = s.split('@').map(Number);
    const start = isNaN(off) ? prevEnd : off;
    return { start, end: start + len - 1 };
  }

  async function fetchText(url, signal) {
    const r = await fetch(url, { credentials: 'include', signal });
    if (!r.ok) throw new Error(`HTTP ${r.status} for playlist`);
    return { text: await r.text(), url: r.url };
  }
  async function fetchBytes(seg, signal, tries = 3) {
    for (let t = 0; ; t++) {
      try {
        const headers = seg.range ? { Range: `bytes=${seg.range.start}-${seg.range.end}` } : {};
        const r = await fetch(seg.url, { credentials: 'include', signal, headers });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return new Uint8Array(await r.arrayBuffer());
      } catch (e) { if (signal?.aborted || t >= tries - 1) throw e; await new Promise(r => setTimeout(r, 500 * (t + 1))); }
    }
  }

  // Inspect a playlist URL: returns { master, variants, ... } for the UI.
  async function inspect(url, signal) {
    const { text, url: finalUrl } = await fetchText(url, signal);
    const pl = parse(text, finalUrl);
    pl.url = finalUrl;
    if (pl.master) pl.variants.sort((a, b) => b.bandwidth - a.bandwidth);
    return pl;
  }

  async function downloadMedia(url, { signal, onProgress, label }) {
    const { text, url: finalUrl } = await fetchText(url, signal);
    const pl = parse(text, finalUrl);
    if (pl.master) return downloadMedia(pl.variants.sort((a, b) => b.bandwidth - a.bandwidth)[0].url, { signal, onProgress, label });
    if (pl.encrypted) throw new Error('This stream is encrypted (DRM/protected) and can’t be saved.');
    if (!pl.segments.length) throw new Error('Playlist has no segments');
    const total = pl.segments.length;
    const out = new Array(total);
    let done = 0, next = 0;
    const worker = async () => {
      while (next < total) {
        const i = next++;
        out[i] = await fetchBytes(pl.segments[i], signal);
        done++; onProgress?.(done / total, label);
      }
    };
    await Promise.all(Array.from({ length: 6 }, worker));
    const init = pl.map ? await fetchBytes(pl.map, signal) : null;
    return { segments: out, init, live: !pl.endlist, durations: pl.segments.map(x => x.duration) };
  }

  function isTs(u8) { return u8 && u8[0] === 0x47 && (u8.length < 189 || u8[188] === 0x47); }

  function remux(parts) {
    const { segments, init } = parts;
    if (!isTs(segments[0])) {
      const blobParts = init ? [init, ...segments] : segments;
      const head = blobParts[0];
      const isWebm = head[0] === 0x1a && head[1] === 0x45;
      return { blob: new Blob(blobParts, { type: isWebm ? 'video/webm' : 'video/mp4' }), ext: isWebm ? 'webm' : 'mp4' };
    }
    if (typeof muxjs === 'undefined') return { blob: new Blob(segments, { type: 'video/mp2t' }), ext: 'ts' };
    const tm = new muxjs.mp4.Transmuxer({ keepOriginalTimestamps: false });
    const chunks = []; let initSeg = null;
    tm.on('data', seg => { if (!initSeg) initSeg = seg.initSegment; chunks.push(new Uint8Array(seg.data)); });
    for (const s of segments) { tm.push(s); tm.flush(); }
    if (!initSeg || !chunks.length) return { blob: new Blob(segments, { type: 'video/mp2t' }), ext: 'ts' };
    return { blob: new Blob([new Uint8Array(initSeg), ...chunks], { type: 'video/mp4' }), ext: 'mp4' };
  }

  // ---------- joining a separate audio track into the video (fragmented MP4) ----------
  // Sites like X keep picture and sound in two playlists. Both are fMP4: an init segment
  // (ftyp+moov) and moof+mdat fragments. We build one moov with both tracks, give the audio
  // track its own ID, then interleave the fragments in time order.
  const CONTAINERS = new Set(['moov', 'trak', 'mvex', 'moof', 'traf', 'mdia', 'minf', 'stbl', 'edts']);
  const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
  const set32 = (b, o, v) => { b[o] = v >>> 24; b[o + 1] = (v >>> 16) & 255; b[o + 2] = (v >>> 8) & 255; b[o + 3] = v & 255; };
  const typeAt = (b, o) => String.fromCharCode(b[o + 4], b[o + 5], b[o + 6], b[o + 7]);
  function boxes(b, start = 0, end = b.length) {
    const out = [];
    for (let o = start; o + 8 <= end;) {
      let size = u32(b, o), hdr = 8;
      if (size === 1) { size = Number(new DataView(b.buffer, b.byteOffset + o + 8, 8).getBigUint64(0)); hdr = 16; }
      else if (size === 0) size = end - o;
      if (size < 8 || o + size > end) break;
      out.push({ type: typeAt(b, o), start: o, end: o + size, body: o + hdr });
      o += size;
    }
    return out;
  }
  function each(b, type, fn, start = 0, end = b.length) {
    for (const x of boxes(b, start, end)) {
      if (x.type === type) fn(x);
      if (CONTAINERS.has(x.type)) each(b, type, fn, x.body, x.end);
    }
  }
  const find = (b, type, start, end) => { let r = null; each(b, type, x => { r ||= x; }, start, end); return r; };
  function box(type, parts) {
    const len = 8 + parts.reduce((n, p) => n + p.length, 0);
    const out = new Uint8Array(len); set32(out, 0, len);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    let o = 8; for (const p of parts) { out.set(p, o); o += p.length; }
    return out;
  }
  function trackIdOfTkhd(b, tkhd) { const v = b[tkhd.body]; return { off: tkhd.body + (v === 1 ? 20 : 12) }; }

  function mergeAV(video, audio) {
    const vi = video.init, ai = audio.init;
    const vMoov = boxes(vi).find(x => x.type === 'moov'), aMoov = boxes(ai).find(x => x.type === 'moov');
    const ftyp = boxes(vi).find(x => x.type === 'ftyp');
    if (!vMoov || !aMoov) throw new Error('Unexpected stream format');
    const vTkhd = find(vi, 'tkhd', vMoov.body, vMoov.end);
    const vId = u32(vi, trackIdOfTkhd(vi, vTkhd).off);
    const aId = vId + 1;

    // audio trak + trex with the new track ID
    const aTrakBox = boxes(ai, aMoov.body, aMoov.end).find(x => x.type === 'trak');
    const aTrak = ai.slice(aTrakBox.start, aTrakBox.end);
    const t = find(aTrak, 'tkhd'); set32(aTrak, trackIdOfTkhd(aTrak, t).off, aId);
    const aTrexBox = find(ai, 'trex', aMoov.body, aMoov.end);
    const aTrex = ai.slice(aTrexBox.start, aTrexBox.end); set32(aTrex, aTrex.length - 20, aId); // track_ID follows version/flags

    const parts = [];
    let mvex = null;
    for (const x of boxes(vi, vMoov.body, vMoov.end)) {
      const bytes = vi.slice(x.start, x.end);
      if (x.type === 'mvhd') set32(bytes, bytes.length - 4, aId + 1); // next_track_ID
      if (x.type === 'mvex') { mvex = box('mvex', [vi.slice(x.body, x.end), aTrex]); continue; }
      parts.push(bytes);
    }
    parts.push(aTrak);
    parts.push(mvex || box('mvex', [aTrex]));
    const moov = box('moov', parts);

    // Fragments: retag audio ones, renumber sequence numbers, interleave by time.
    const seq = [];
    const queue = (list, durs, isAudio) => { let t0 = 0; return list.map((seg, i) => { const item = { seg, t: t0, isAudio }; t0 += durs[i] || 0; return item; }); };
    const all = [...queue(video.segments, video.durations, false), ...queue(audio.segments, audio.durations, true)].sort((a, b) => a.t - b.t || a.isAudio - b.isAudio);
    let n = 1;
    for (const { seg, isAudio } of all) {
      // drop per-segment index boxes; they'd point at the wrong bytes once tracks are mixed
      const kept = boxes(seg).filter(x => x.type !== 'sidx' && x.type !== 'styp');
      const b = kept.length && kept[0].start === 0 && kept.length === boxes(seg).length ? seg.slice()
        : (() => { const len = kept.reduce((n, x) => n + x.end - x.start, 0); const o = new Uint8Array(len); let p = 0; for (const x of kept) { o.set(seg.subarray(x.start, x.end), p); p += x.end - x.start; } return o; })();
      if (isAudio) each(b, 'tfhd', x => set32(b, x.body + 4, aId));
      each(b, 'mfhd', x => set32(b, x.body + 4, n++));
      seq.push(b);
    }
    return new Blob([vi.slice(ftyp ? ftyp.start : 0, ftyp ? ftyp.end : 0), moov, ...seq], { type: 'video/mp4' });
  }

  // Pick the best variant of a master playlist and the audio track that goes with it.
  function best(pl) {
    if (!pl.master) return { url: pl.url, audio: null };
    const v = [...pl.variants].sort((a, b) => b.bandwidth - a.bandwidth)[0];
    const group = pl.media.filter(m => m.type === 'AUDIO' && m.group === v.audio && m.url);
    const a = group.find(m => m.default) || group[0];
    return { url: v.url, audio: a ? a.url : null };
  }

  // Download a chosen variant (+ its separate audio track when there is one).
  async function download(variantUrl, audioUrl, { signal, onProgress }) {
    const v = await downloadMedia(variantUrl, { signal, onProgress: p => onProgress?.(audioUrl ? p * 0.8 : p) });
    if (!audioUrl) return [{ ...remux(v), suffix: '', live: v.live }];
    const a = await downloadMedia(audioUrl, { signal, onProgress: p => onProgress?.(0.8 + p * 0.2) });
    if (v.init && a.init && !isTs(v.segments[0]) && !isTs(a.segments[0])) {
      try { return [{ blob: mergeAV(v, a), ext: 'mp4', suffix: '', live: v.live }]; } catch (e) { console.warn('PickEm: merge failed', e); }
    }
    // Fallback: two files
    const r = remux(a);
    if (r.ext === 'mp4') r.ext = 'm4a';
    return [{ ...remux(v), suffix: '', live: v.live }, { ...r, suffix: '-audio' }];
  }

  // A few seconds of the smallest variant (or the smallest at least minHeight tall), as a playable
  // MP4 (for thumbnails, and the first seconds of a video as a GIF).
  async function preview(url, { seconds = 4, maxBytes = 2.5e6, minHeight = 0 } = {}) {
    const pl = await inspect(url);
    if (pl.encrypted) throw new Error('encrypted');
    let media = pl, w = 0, h = 0;
    if (pl.master) {
      const withRes = pl.variants.filter(v => /\d+x\d+/.test(v.resolution));
      const best = [...(withRes.length ? withRes : pl.variants)].sort((a, b) => b.bandwidth - a.bandwidth)[0];
      [w, h] = (best.resolution || '').split('x').map(Number);
      const asc = [...(withRes.length ? withRes : pl.variants)].sort((a, b) => a.bandwidth - b.bandwidth);
      const tall = v => +(v.resolution || '').split('x')[1] || 0;
      const small = (minHeight && asc.find(v => tall(v) >= minHeight)) || (minHeight && withRes.length ? asc[asc.length - 1] : asc[0]);
      media = await inspect(small.url);
      if (media.encrypted) throw new Error('encrypted');
    }
    const segs = [];
    let dur = 0, bytes = 0;
    for (const s of media.segments) {
      const b = await fetchBytes(s);
      segs.push(b); bytes += b.length; dur += s.duration;
      if (dur >= seconds || bytes >= maxBytes) break;
    }
    if (!segs.length) throw new Error('no segments');
    const init = media.map ? await fetchBytes(media.map) : null;
    const out = remux({ segments: segs, init });
    return { blob: out.blob, ext: out.ext, w, h, duration: media.endlist ? media.duration : 0 };
  }

  return { inspect, download, best, preview, mergeAV, boxes, find, u32 };
})();
