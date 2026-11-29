// Hidden worker page: downloads an HLS stream, joins it into one MP4 and hands back a blob URL.
// (The background service worker can't hold blobs or run mux.js, so it delegates here.)
const blobs = new Map();

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (msg.target !== 'offscreen') return;
  if (msg.type === 'off:gltfZip') {
    (async () => {
      const r = await fetch(msg.url, { credentials: 'include' });
      const text = await r.text();
      const json = JSON.parse(text);
      const name = decodeURIComponent(new URL(r.url).pathname.split('/').pop() || 'model.gltf');
      const files = [{ name, data: new TextEncoder().encode(text) }];
      const uris = [...(json.buffers || []), ...(json.images || [])].map(x => x.uri).filter(u => u && !u.startsWith('data:'));
      for (const u of [...new Set(uris)]) {
        try {
          const res = await fetch(new URL(u, r.url), { credentials: 'include' });
          if (res.ok) files.push({ name: decodeURIComponent(u).replace(/^(\.\.\/)+|^\//g, ''), data: new Uint8Array(await res.arrayBuffer()) });
        } catch {}
      }
      const url = URL.createObjectURL(AGZip.build(files));
      blobs.set(url, null);
      return { url };
    })().then(reply, e => reply({ error: String(e.message || e) }));
    return true;
  }
  if (msg.type === 'off:toGif') {
    const u8 = Uint8Array.from(atob(msg.b64), c => c.charCodeAt(0));
    AGGif.fromAnimated(new Blob([u8], { type: msg.mime })).then(async gif => {
      const out = new Uint8Array(await gif.arrayBuffer());
      let s = ''; for (let i = 0; i < out.length; i += 0x8000) s += String.fromCharCode.apply(null, out.subarray(i, i + 0x8000));
      reply({ b64: btoa(s) });
    }, e => reply({ error: String(e.message || e) }));
    return true;
  }
  if (msg.type === 'off:preview') {
    AGHls.preview(msg.url).then(async r => {
      const u8 = new Uint8Array(await r.blob.arrayBuffer());
      let bin = ''; for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
      reply({ b64: btoa(bin), mime: r.blob.type, w: r.w, h: r.h, duration: r.duration });
    }, e => reply({ error: String(e.message || e) }));
    return true;
  }
  if (msg.type === 'off:hls') run(msg);
  if (msg.type === 'off:revoke') for (const u of msg.urls) { URL.revokeObjectURL(u); blobs.delete(u); }
});

async function run({ jobId, url, mode, candidates, hint }) {
  const send = (type, extra) => chrome.runtime.sendMessage({ type, jobId, ...extra }).catch(() => {});
  try {
    let last = 0;
    const onProgress = p => { if (p - last >= 0.02 || p === 1) { last = p; send('off:progress', { p }); } };
    let parts;
    if (candidates) parts = await AGDash.download(candidates, { onProgress, target: hint }); // byte-range files (Instagram…)
    else {
      const pl = await AGHls.inspect(url);
      if (pl.encrypted) throw new Error('This video is encrypted (DRM) and can’t be saved.');
      const pick = AGHls.best(pl);
      parts = await AGHls.download(pick.url, pick.audio, { onProgress });
    }
    if (mode === 'copy') {
      // hand the joined MP4 to the background in pieces; it streams them to the Mac helper
      const u8 = new Uint8Array(await parts[0].blob.arrayBuffer());
      for (let i = 0; i < u8.length; i += 4e6) {
        const piece = u8.subarray(i, i + 4e6);
        let s = ''; for (let j = 0; j < piece.length; j += 0x8000) s += String.fromCharCode.apply(null, piece.subarray(j, j + 0x8000));
        await chrome.runtime.sendMessage({ type: 'off:chunk', jobId, b64: btoa(s) });
      }
      send('off:done', { files: [] });
      return;
    }
    const files = parts.map(x => { const u = URL.createObjectURL(x.blob); blobs.set(u, x.blob); return { url: u, ext: x.ext, suffix: x.suffix, live: !!x.live }; });
    send('off:done', { files });
  } catch (e) {
    send('off:error', { error: String(e.message || e) });
  }
}
