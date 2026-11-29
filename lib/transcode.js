// Converts a fragmented MP4's picture from VP9/AV1 (which Mac apps like QuickTime, Finder and Photos
// can't show) to H.264, using Chrome's built-in hardware video decoder/encoder (WebCodecs).
// Output is a fragmented MP4 (picture only) that AGHls.mergeAV can join with the original sound.
const AGTranscode = (() => {
  const { boxes, find, u32 } = AGHls;
  const big = (u8, o) => Number(new DataView(u8.buffer, u8.byteOffset + o, 8).getBigUint64(0));

  // What's inside: codec, size, timescale, and every frame (data + timing + keyframe flag)
  function readVideo(u8) {
    const moov = boxes(u8).find(x => x.type === 'moov');
    if (!moov) return null;
    const mdhd = find(u8, 'mdhd', moov.body, moov.end);
    const timescale = mdhd ? u32(u8, mdhd.body + (u8[mdhd.body] === 1 ? 20 : 12)) : 90000;
    const tkhd = find(u8, 'tkhd', moov.body, moov.end);
    const width = tkhd ? u32(u8, tkhd.end - 8) >>> 16 : 0, height = tkhd ? u32(u8, tkhd.end - 4) >>> 16 : 0;
    const stsd = find(u8, 'stsd', moov.body, moov.end);
    if (!stsd) return null;
    const entry = stsd.body + 8; // after version/flags + entry count
    const entryEnd = entry + u32(u8, entry);
    const type = String.fromCharCode(...u8.subarray(entry + 4, entry + 8));
    const codedW = (u8[entry + 32] << 8) | u8[entry + 33], codedH = (u8[entry + 34] << 8) | u8[entry + 35];
    let codec = '', description;
    const sub = boxes(u8, entry + 86, entryEnd); // visual sample entry header is 86 bytes
    if (type === 'vp09') {
      const c = sub.find(b => b.type === 'vpcC');
      const p = c ? c.body + 4 : 0;
      codec = c ? `vp09.${String(u8[p]).padStart(2, '0')}.${String(u8[p + 1]).padStart(2, '0')}.${String(u8[p + 2] >> 4).padStart(2, '0')}` : 'vp09.00.10.08';
    } else if (type === 'av01') {
      const c = sub.find(b => b.type === 'av1C');
      if (c) {
        const b1 = u8[c.body + 1], b2 = u8[c.body + 2];
        const profile = b1 >> 5, level = b1 & 31, tier = (b2 >> 7) ? 'H' : 'M';
        const depth = (b2 >> 6) & 1 ? ((b2 >> 5) & 1 ? 12 : 10) : 8;
        codec = `av01.${profile}.${String(level).padStart(2, '0')}${tier}.${String(depth).padStart(2, '0')}`;
        description = u8.slice(c.body, c.end);
      } else codec = 'av01.0.08M.08';
    } else return { type, codec: type, width, height }; // avc1/hvc1…: already fine on a Mac

    // defaults for fragments
    const trex = find(u8, 'trex', moov.body, moov.end);
    const dDur = trex ? u32(u8, trex.body + 12) : 0, dSize = trex ? u32(u8, trex.body + 16) : 0, dFlags = trex ? u32(u8, trex.body + 20) : 0;
    const samples = [];
    for (const moof of boxes(u8).filter(b => b.type === 'moof')) {
      for (const traf of boxes(u8, moof.body, moof.end).filter(b => b.type === 'traf')) {
        const kids = boxes(u8, traf.body, traf.end);
        const tfhd = kids.find(b => b.type === 'tfhd'), tfdt = kids.find(b => b.type === 'tfdt');
        const tf = u32(u8, tfhd.body) & 0xffffff;
        let o = tfhd.body + 8, base = moof.start, fDur = dDur, fSize = dSize, fFlags = dFlags;
        if (tf & 0x1) { base = big(u8, o); o += 8; }
        if (tf & 0x2) o += 4;
        if (tf & 0x8) { fDur = u32(u8, o); o += 4; }
        if (tf & 0x10) { fSize = u32(u8, o); o += 4; }
        if (tf & 0x20) { fFlags = u32(u8, o); o += 4; }
        let t = tfdt ? (u8[tfdt.body] === 1 ? big(u8, tfdt.body + 4) : u32(u8, tfdt.body + 4)) : 0;
        for (const trun of kids.filter(b => b.type === 'trun')) {
          const flags = u32(u8, trun.body) & 0xffffff, v = u8[trun.body];
          const count = u32(u8, trun.body + 4);
          let p = trun.body + 8, pos = base;
          if (flags & 0x1) { pos = base + (u32(u8, p) | 0); p += 4; }
          let first = null; if (flags & 0x4) { first = u32(u8, p); p += 4; }
          for (let i = 0; i < count; i++) {
            const dur = flags & 0x100 ? u32(u8, (p += 4) - 4) : fDur;
            const size = flags & 0x200 ? u32(u8, (p += 4) - 4) : fSize;
            let sf = flags & 0x400 ? u32(u8, (p += 4) - 4) : (i === 0 && first !== null ? first : fFlags);
            let cto = 0; if (flags & 0x800) { cto = v === 1 ? (u32(u8, p) | 0) : u32(u8, p); p += 4; }
            samples.push({ data: u8.subarray(pos, pos + size), dts: t, cts: t + cto, dur, key: !(sf & 0x10000) });
            pos += size; t += dur;
          }
        }
      }
    }
    return { type, codec, description, width: codedW || width, height: codedH || height, timescale, samples };
  }

  const needsConversion = u8 => { const v = readVideo(u8); return !!v && (v.type === 'vp09' || v.type === 'av01'); };

  async function toH264(u8, { onProgress } = {}) {
    const v = readVideo(u8);
    if (!v || !v.samples || !v.samples.length) throw new Error('Couldn’t read the video frames');
    const us = t => Math.round(t / v.timescale * 1e6);
    const total = v.samples.length;
    const durS = (v.samples[total - 1].cts - v.samples[0].cts) / v.timescale || 1;
    const fps = Math.min(60, Math.max(1, Math.round(total / durS)));
    const W = v.width & ~1, H = v.height & ~1; // H.264 needs even sizes

    // pick an H.264 profile/level big enough for the frame size
    let encCfg = null;
    for (const codec of ['avc1.640028', 'avc1.640032', 'avc1.640033', 'avc1.4d0033', 'avc1.42e033']) {
      const cfg = { codec, width: W, height: H, bitrate: Math.round(Math.min(16e6, Math.max(1.5e6, W * H * fps * 0.07))), framerate: fps, avc: { format: 'avc' }, hardwareAcceleration: 'prefer-hardware', latencyMode: 'quality' };
      if ((await VideoEncoder.isConfigSupported(cfg)).supported) { encCfg = cfg; break; }
    }
    if (!encCfg) throw new Error('This browser can’t encode H.264');
    const decCfg = { codec: v.codec, codedWidth: v.width, codedHeight: v.height, ...(v.description ? { description: v.description } : {}) };
    if (!(await VideoDecoder.isConfigSupported(decCfg)).supported) throw new Error(`This browser can’t decode ${v.type}`);

    const muxer = new Mp4Muxer.Muxer({ target: new Mp4Muxer.ArrayBufferTarget(), video: { codec: 'avc', width: W, height: H, frameRate: fps }, fastStart: 'fragmented', firstTimestampBehavior: 'offset' });
    let failure = null, encoded = 0, lastKey = -1e12;
    const encoder = new VideoEncoder({ output: (chunk, meta) => { muxer.addVideoChunk(chunk, meta); encoded++; onProgress?.(encoded / total); }, error: e => { failure = e; } });
    encoder.configure(encCfg);
    const decoder = new VideoDecoder({
      output: frame => {
        const key = frame.timestamp - lastKey >= 2e6; // a keyframe every ~2s keeps it seekable
        if (key) lastKey = frame.timestamp;
        try { encoder.encode(frame, { keyFrame: key }); } finally { frame.close(); }
      },
      error: e => { failure = e; },
    });
    decoder.configure(decCfg);
    for (const s of v.samples) {
      if (failure) throw failure;
      while (decoder.decodeQueueSize > 8 || encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 4));
      decoder.decode(new EncodedVideoChunk({ type: s.key ? 'key' : 'delta', timestamp: us(s.cts), duration: us(s.dur), data: s.data }));
    }
    await decoder.flush();
    await encoder.flush();
    if (failure) throw failure;
    decoder.close(); encoder.close();
    muxer.finalize();
    return new Uint8Array(muxer.target.buffer);
  }

  return { readVideo, needsConversion, toH264 };
})();
