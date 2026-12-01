// Turns any animated image Chrome can decode (animated WebP, APNG, GIF), or the start of a video,
// into an animated GIF.
// Frames come from Chrome's built-in ImageDecoder; each frame gets its own 256-colour palette
// (median cut) and is LZW-compressed into a standard GIF89a that loops forever.
const AGGif = (() => {
  // ---------- palette: median cut on a sample of the frame's pixels ----------
  function quantize(rgba, maxColors) {
    const step = Math.max(1, Math.floor(rgba.length / 4 / 40000)); // sample ~40k pixels
    const pts = [];
    for (let i = 0; i < rgba.length; i += 4 * step) if (rgba[i + 3] >= 128) pts.push([rgba[i], rgba[i + 1], rgba[i + 2]]);
    if (!pts.length) return [[0, 0, 0]];
    let boxes = [pts];
    while (boxes.length < maxColors) {
      // split the box with the widest colour range
      let best = -1, bestRange = -1, bestCh = 0;
      boxes.forEach((b, bi) => {
        if (b.length < 2) return;
        for (let c = 0; c < 3; c++) {
          let lo = 255, hi = 0;
          for (const p of b) { if (p[c] < lo) lo = p[c]; if (p[c] > hi) hi = p[c]; }
          if (hi - lo > bestRange) { bestRange = hi - lo; best = bi; bestCh = c; }
        }
      });
      if (best < 0 || bestRange <= 0) break;
      const b = boxes[best].sort((x, y) => x[bestCh] - y[bestCh]);
      const mid = b.length >> 1;
      boxes.splice(best, 1, b.slice(0, mid), b.slice(mid));
    }
    return boxes.map(b => {
      let r = 0, g = 0, bl = 0;
      for (const p of b) { r += p[0]; g += p[1]; bl += p[2]; }
      return [Math.round(r / b.length), Math.round(g / b.length), Math.round(bl / b.length)];
    });
  }

  // Map every pixel to its nearest palette colour (cached on 5-bit-per-channel colour).
  function indexPixels(rgba, palette, transparentIndex) {
    const out = new Uint8Array(rgba.length / 4);
    const cache = new Int16Array(32768).fill(-1);
    for (let i = 0, j = 0; i < rgba.length; i += 4, j++) {
      if (transparentIndex >= 0 && rgba[i + 3] < 128) { out[j] = transparentIndex; continue; }
      const key = ((rgba[i] >> 3) << 10) | ((rgba[i + 1] >> 3) << 5) | (rgba[i + 2] >> 3);
      let idx = cache[key];
      if (idx < 0) {
        let bestD = Infinity;
        for (let k = 0; k < palette.length; k++) {
          const dr = rgba[i] - palette[k][0], dg = rgba[i + 1] - palette[k][1], db = rgba[i + 2] - palette[k][2];
          const d = dr * dr * 2 + dg * dg * 4 + db * db * 3;
          if (d < bestD) { bestD = d; idx = k; }
        }
        cache[key] = idx;
      }
      out[j] = idx;
    }
    return out;
  }

  // ---------- LZW (GIF variant) ----------
  function lzw(indices, minCodeSize) {
    const out = [];
    let cur = 0, curBits = 0;
    const emit = (code, size) => {
      cur |= code << curBits; curBits += size;
      while (curBits >= 8) { out.push(cur & 255); cur >>>= 8; curBits -= 8; }
    };
    const clear = 1 << minCodeSize, eoi = clear + 1;
    let codeSize = minCodeSize + 1, next = eoi + 1;
    let dict = new Map();
    emit(clear, codeSize);
    let prefix = indices[0];
    for (let i = 1; i < indices.length; i++) {
      const k = indices[i];
      const key = prefix * 4096 + k;
      const hit = dict.get(key);
      if (hit !== undefined) { prefix = hit; continue; }
      emit(prefix, codeSize);
      // (matches giflib: widen one step after the table passes a power of two; reset before 4096)
      if (next < 4095) {
        dict.set(key, next++);
        if (next > (1 << codeSize) && codeSize < 12) codeSize++;
      } else { emit(clear, codeSize); dict = new Map(); codeSize = minCodeSize + 1; next = eoi + 1; }
      prefix = k;
    }
    emit(prefix, codeSize);
    emit(eoi, codeSize);
    if (curBits > 0) out.push(cur & 255);
    return out;
  }

  // ---------- writer ----------
  function encode(frames, width, height) {
    const bytes = [];
    const u16 = v => bytes.push(v & 255, (v >> 8) & 255);
    const str = s => { for (const c of s) bytes.push(c.charCodeAt(0)); };
    str('GIF89a'); u16(width); u16(height); bytes.push(0x00, 0, 0); // no global colour table
    bytes.push(0x21, 0xff, 11); str('NETSCAPE2.0'); bytes.push(3, 1, 0, 0, 0); // loop forever
    for (const fr of frames) {
      const hasAlpha = fr.rgba.some((v, i) => (i & 3) === 3 && v < 128);
      const palette = quantize(fr.rgba, hasAlpha ? 255 : 256);
      const tIndex = hasAlpha ? palette.length : -1;
      if (hasAlpha) palette.push([0, 0, 0]);
      let bits = 1; while ((1 << bits) < palette.length) bits++;
      const size = 1 << bits;
      const delay = Math.max(2, Math.round(fr.delayMs / 10));
      // graphic control: delay, disposal (2 = clear when transparent), transparency
      bytes.push(0x21, 0xf9, 4, ((hasAlpha ? 2 : 1) << 2) | (hasAlpha ? 1 : 0)); u16(delay); bytes.push(hasAlpha ? tIndex : 0, 0);
      bytes.push(0x2c); u16(0); u16(0); u16(width); u16(height); bytes.push(0x80 | (bits - 1)); // local colour table
      for (let k = 0; k < size; k++) { const c = palette[k] || [0, 0, 0]; bytes.push(c[0], c[1], c[2]); }
      const minCode = Math.max(2, bits);
      bytes.push(minCode);
      const data = lzw(indexPixels(fr.rgba, palette, tIndex), minCode);
      for (let i = 0; i < data.length; i += 255) { const n = Math.min(255, data.length - i); bytes.push(n); for (let j = 0; j < n; j++) bytes.push(data[i + j]); }
      bytes.push(0);
    }
    bytes.push(0x3b);
    return new Uint8Array(bytes);
  }

  // Decode an animated image blob and re-encode it as a GIF. onProgress(0..1) is optional.
  async function fromAnimated(blob, { maxFrames = 500, maxSide = 800, onProgress } = {}) {
    if (typeof ImageDecoder === 'undefined') throw new Error('This browser can’t decode animations');
    const type = blob.type || 'image/webp';
    const dec = new ImageDecoder({ data: await blob.arrayBuffer(), type });
    await dec.tracks.ready;
    const track = dec.tracks.selectedTrack;
    const count = Math.min(track ? track.frameCount : 1, maxFrames);
    let canvas = null, ctx = null, w = 0, h = 0;
    const frames = [];
    for (let i = 0; i < count; i++) {
      const { image } = await dec.decode({ frameIndex: i });
      if (!canvas) {
        const scale = Math.min(1, maxSide / Math.max(image.displayWidth, image.displayHeight));
        w = Math.round(image.displayWidth * scale); h = Math.round(image.displayHeight * scale);
        canvas = new OffscreenCanvas(w, h); ctx = canvas.getContext('2d', { willReadFrequently: true });
      }
      ctx.clearRect(0, 0, w, h);
      ctx.drawImage(image, 0, 0, w, h);
      frames.push({ rgba: ctx.getImageData(0, 0, w, h).data, delayMs: (image.duration || 100000) / 1000 });
      image.close();
      onProgress?.((i + 1) / count * 0.5);
    }
    dec.close();
    return encodeFrames(frames, w, h, p => onProgress?.(0.5 + p * 0.5));
  }

  // Encode frame by frame (yielding now and then) so progress can update. onProgress(0..1).
  async function encodeFrames(frames, w, h, onProgress) {
    const out = [];
    const header = encode([], w, h);
    out.push(header.slice(0, header.length - 1)); // everything but the trailer
    for (let i = 0; i < frames.length; i++) {
      const one = encode([frames[i]], w, h);
      out.push(one.slice(13 + 19, one.length - 1)); // drop header (13) + loop block (19) and trailer
      frames[i] = null; // free the pixels as we go
      onProgress?.((i + 1) / frames.length);
      if (i % 5 === 4) await new Promise(r => setTimeout(r, 0)); // keep the page responsive
    }
    out.push(new Uint8Array([0x3b]));
    return new Blob(out, { type: 'image/gif' });
  }

  // The first `seconds` of a video (the whole thing if it's shorter) as a looping GIF.
  // src: a video URL or Blob. Frames are taken by seeking, so it works in hidden pages too.
  // A remote URL whose pixels can't be read (no CORS) is fetched and retried as a blob.
  async function fromVideo(src, { seconds = 10, fps = 10, maxSide = 480, onProgress } = {}) {
    try { return await videoFrames(src, { seconds, fps, maxSide, onProgress }); }
    catch (e) {
      if (src instanceof Blob || !e.retry) throw e;
      const r = await fetch(src, { credentials: 'include' });
      if (!r.ok) throw new Error('Couldn’t load the video (HTTP ' + r.status + ')');
      return videoFrames(await r.blob(), { seconds, fps, maxSide, onProgress });
    }
  }
  async function videoFrames(src, { seconds, fps, maxSide, onProgress }) {
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.preload = 'auto';
    const blobUrl = src instanceof Blob ? URL.createObjectURL(src) : null;
    if (!blobUrl) v.crossOrigin = 'anonymous';
    const fail = (msg, retry) => Object.assign(new Error(msg), { retry });
    try {
      await new Promise((res, rej) => {
        v.onloadeddata = res;
        v.onerror = () => rej(fail('Couldn’t load the video', true));
        v.src = blobUrl || src;
      });
      if (!v.videoWidth) throw fail('This file has no picture', false);
      const scale = Math.min(1, maxSide / Math.max(v.videoWidth, v.videoHeight));
      const w = Math.max(1, Math.round(v.videoWidth * scale)), h = Math.max(1, Math.round(v.videoHeight * scale));
      const canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext('2d', { willReadFrequently: true });
      const start = v.seekable.length ? v.seekable.start(0) : 0;
      const end = start + (Number.isFinite(v.duration) && v.duration > 0 ? Math.min(seconds, v.duration - start) : seconds);
      const step = 1 / fps, count = Math.max(1, Math.floor((end - start) / step + 1e-6));
      const seek = t => new Promise((res, rej) => {
        const done = () => { clearTimeout(timer); v.removeEventListener('seeked', done); res(); };
        const timer = setTimeout(() => { v.removeEventListener('seeked', done); rej(fail('The video stopped loading', false)); }, 15000);
        v.addEventListener('seeked', done);
        v.currentTime = t;
      });
      const frames = [];
      for (let i = 0; i < count; i++) {
        await seek(start + i * step + 0.001);
        ctx.drawImage(v, 0, 0, w, h);
        let rgba;
        try { rgba = ctx.getImageData(0, 0, w, h).data; }
        catch { throw fail('Video pixels are blocked', true); } // cross-origin without CORS
        frames.push({ rgba, delayMs: step * 1000 });
        onProgress?.((i + 1) / count * 0.5);
      }
      return encodeFrames(frames, w, h, p => onProgress?.(0.5 + p * 0.5));
    } finally {
      v.removeAttribute('src'); v.load();
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    }
  }

  return { fromAnimated, fromVideo, encode };
})();
