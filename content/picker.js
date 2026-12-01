// Alt+click grabber, area picker and the in-page result popover.
(() => {
  if (window.__AG_PICKER) return;
  window.__AG_PICKER = true;

  let altClickOn = true, hoverBtnOn = true;
  chrome.storage.local.get({ altClick: true, hoverBtn: true }, v => { altClickOn = v.altClick; hoverBtnOn = v.hoverBtn; });
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== 'local') return;
    if (ch.altClick) altClickOn = ch.altClick.newValue;
    if (ch.hoverBtn) { hoverBtnOn = ch.hoverBtn.newValue; if (!hoverBtnOn) hideHoverBtn(true); }
  });

  let lastContext = null;
  window.addEventListener('contextmenu', e => {
    lastContext = { x: e.clientX, y: e.clientY };
    // Alt + right-click: open PickEm directly, even where the site replaces or blocks the menu
    if (altClickOn && e.altKey && !inOurUi(e)) { swallow(e); pickAt(e.clientX, e.clientY); }
  }, true);

  // ---------- hover button: a small PickEm button on images & videos ----------
  // Sites that replace or disable right-click still get a one-click way in.
  const MIN_W = 140, MIN_H = 100;
  let hoverEl = null, hoverBtn = null, hoverTimer = null, lastMove = { x: 0, y: 0 }, moveAt = 0;
  function mediaAt(x, y) {
    let stack;
    try { stack = document.elementsFromPoint(x, y); } catch { return null; }
    for (const el of stack.slice(0, 12)) {
      if (el.id === '__ag-host') continue;
      const tag = el.tagName.toLowerCase();
      const r = el.getBoundingClientRect();
      if (r.width < MIN_W || r.height < MIN_H) continue;
      if (tag === 'img' || tag === 'video' || tag === 'canvas' || (tag === 'svg' && !el.parentElement?.closest('svg'))) return el;
      if (tag === 'body' || tag === 'html') break;
      const bg = getComputedStyle(el).backgroundImage;
      if (bg && bg.includes('url(') && r.width < innerWidth * 0.95) return el; // skip full-page backgrounds
    }
    return null;
  }
  // What of the site's own is already at this spot (a ❤️, a menu, a caption)? Returns its box, or null.
  // Big see-through layers covering the whole media (like X's video overlay) don't count.
  function blockerAt(x, y, size) {
    const media = hoverEl.getBoundingClientRect();
    const mediaArea = media.width * media.height;
    const pts = [[x + size / 2, y + size / 2], [x + 2, y + 2], [x + size - 2, y + 2], [x + 2, y + size - 2], [x + size - 2, y + size - 2]];
    let box = null;
    for (const [px, py] of pts) {
      if (px < 0 || py < 0 || px >= innerWidth || py >= innerHeight) return { left: x, right: x + size, top: y, bottom: y + size };
      // look through everything at this point for an actual control; plain layers (overlays,
      // wrappers, hover shading) are see-through as far as PickEm is concerned
      let ctrl = null;
      for (const el of document.elementsFromPoint(px, py)) {
        if (el.id === '__ag-host') continue;
        if (el === hoverEl || el.contains(hoverEl)) break; // reached the media itself
        ctrl = controlOf(el, mediaArea);
        if (ctrl) break;
      }
      if (!ctrl) continue;
      const r = ctrl.getBoundingClientRect();
      box = box ? { left: Math.min(box.left, r.left), right: Math.max(box.right, r.right), top: Math.min(box.top, r.top), bottom: Math.max(box.bottom, r.bottom) } : { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }
    return box;
  }
  // The control an element belongs to (button, link, icon, label with text), or null for plain layers
  function controlOf(el, mediaArea) {
    const small = n => { const r = n.getBoundingClientRect(); return r.width * r.height > 0 && r.width * r.height < mediaArea * 0.25; };
    const c = el.closest('button,a[href],[role=button],[role=link],[role=menuitem],input,select,label,[tabindex]:not([tabindex="-1"])');
    if (c && small(c)) return c;
    const tag = el.tagName.toLowerCase();
    if ((tag === 'img' || tag === 'svg' || el.closest('svg')) && small(el.closest('svg') || el)) return el.closest('svg') || el;
    if ([...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim()) && small(el)) return el;
    if (getComputedStyle(el).cursor === 'pointer' && small(el)) return el;
    return null;
  }
  function placeHoverBtn() {
    if (!hoverEl?.isConnected) return hideHoverBtn();
    const r = hoverEl.getBoundingClientRect();
    const size = 36, pad = 10, gap = 8;
    const L = Math.max(r.left, 0), T = Math.max(r.top, 0);
    const R = Math.min(r.right, innerWidth), B = Math.min(r.bottom, innerHeight);
    const fits = (x, y) => x >= L + 2 && y >= T && x + size <= R && y + size <= B;
    let pos = null;
    // 1. top-right (the default); if something's there, step just past it to the left, along the top
    //    (once it sits beside one of the site's buttons, it lines up with that button's center)
    let x = R - size - pad, y = T + pad;
    for (let i = 0; i < 5 && fits(x, y); i++) {
      const blk = blockerAt(x, y, size);
      if (!blk) { pos = [x, y]; break; }
      x = Math.min(x - 4, blk.left - gap - size);
      const mid = (blk.top + blk.bottom) / 2 - size / 2;
      if (blk.bottom - blk.top < 80) y = Math.max(T + 4, Math.min(B - size, Math.round(mid))); // a button-sized thing, not a whole bar
    }
    // 2. otherwise the other corners
    if (!pos) pos = [[L + pad, T + pad], [R - size - pad, B - size - pad], [L + pad, B - size - pad]].find(([cx, cy]) => fits(cx, cy) && !blockerAt(cx, cy, size));
    pos ||= [R - size - pad, T + pad];
    hoverBtn.style.left = pos[0] + 'px'; hoverBtn.style.top = pos[1] + 'px';
  }
  function showHoverBtn() {
    const r = ui();
    if (!hoverBtn) {
      hoverBtn = document.createElement('button');
      hoverBtn.className = 'hb';
      hoverBtn.dataset.tip = 'Pick this (or Alt + click)';
      // the gem is a pre-rendered 3D rotation (12 frames per 60°), shown one frame at a time
      hoverBtn.innerHTML = '<span class="gem"></span>';
      hoverBtn.querySelector('.gem').style.backgroundImage = `url("${chrome.runtime.getURL('icons/gem-spin.png')}")`;
      hoverBtn.addEventListener('click', e => {
        swallow(e);
        const { x, y } = lastMove; // the spot on the media the mouse was over
        hideHoverBtn(true);
        pickAt(x, y);
      });
    }
    if (!hoverBtn.isConnected) r.appendChild(hoverBtn);
    placeHoverBtn();
    requestAnimationFrame(() => hoverBtn.classList.add('on'));
    startGemTurns();
    setTimeout(() => hoverBtn?.classList.contains('on') && placeHoverBtn(), 250); // site controls that fade in late
  }
  // One turn shortly after the button appears, then one every 4s while it stays
  let gemTimers = [];
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  // The icon is a grid of pre-rendered frames: across = the gem turning (12), down = the star shimmering (8)
  let gemFrame = 0, starFrame = 0, starRaf = 0;
  const drawGem = () => { const g = hoverBtn?.querySelector('.gem'); if (g) g.style.backgroundPosition = `${-gemFrame * 28}px ${-starFrame * 28}px`; };
  // the star shimmers continuously while the button is up (its odd and even arms take turns)
  function runStar() {
    cancelAnimationFrame(starRaf);
    if (reduceMotion.matches) return;
    const t0 = performance.now();
    const tick = now => {
      if (!hoverBtn?.classList.contains('on')) return;
      const f = Math.floor(((now - t0) / 1500) * 8) % 8; // one shimmer cycle every 1.5s
      if (f !== starFrame) { starFrame = f; drawGem(); }
      starRaf = requestAnimationFrame(tick);
    };
    starRaf = requestAnimationFrame(tick);
  }
  // Turn the 3D gem by 120° with a smooth ease (24 frames of the 12-frame loop)
  let gemRaf = 0;
  function turnGem() {
    const gem = hoverBtn?.querySelector('.gem');
    if (!gem || !hoverBtn.classList.contains('on') || reduceMotion.matches) return;
    cancelAnimationFrame(gemRaf);
    const start = performance.now(), dur = 1100, steps = 24;
    const ease = t => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // ease-in-out
    const tick = now => {
      const t = Math.min(1, (now - start) / dur);
      gemFrame = Math.round(ease(t) * steps) % 12; drawGem();
      if (t < 1) gemRaf = requestAnimationFrame(tick);
    };
    gemRaf = requestAnimationFrame(tick);
  }
  function startGemTurns() {
    stopGemTurns();
    gemTimers = [setTimeout(turnGem, 450), setInterval(turnGem, 4000)];
    runStar();
  }
  function stopGemTurns() { gemTimers.forEach(t => { clearTimeout(t); clearInterval(t); }); gemTimers = []; cancelAnimationFrame(gemRaf); cancelAnimationFrame(starRaf); gemFrame = starFrame = 0; drawGem(); }

  function hideHoverBtn(instant) {
    clearTimeout(hoverTimer);
    stopGemTurns();
    hoverEl = null;
    if (!hoverBtn) return;
    hoverBtn.classList.remove('on');
    if (instant) hoverBtn.remove();
  }
  window.addEventListener('mousemove', e => {
    if (!hoverBtnOn || isFilePage || e.buttons) return;
    if (inOurUi(e)) return; // over the button or popup: keep it
    lastMove = { x: e.clientX, y: e.clientY };
    const now = performance.now();
    if (now - moveAt < 60) return; // throttle
    moveAt = now;
    const el = mediaAt(e.clientX, e.clientY);
    if (el === hoverEl) return;
    hideHoverBtn();
    if (!el || root?.querySelector('.pop')) return;
    hoverEl = el;
    hoverTimer = setTimeout(showHoverBtn, 350); // only after resting on it for a moment
  }, { capture: true, passive: true });
  addEventListener('scroll', () => hoverBtn?.classList.contains('on') && placeHoverBtn(), { capture: true, passive: true });
  document.addEventListener('mouseleave', () => hideHoverBtn());

  function swallow(e) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation(); }

  // Alt+click: capture phase so page handlers / overlays can't block it.
  window.addEventListener('mousedown', e => { if (altClickOn && e.altKey && e.button === 0 && !inOurUi(e)) swallow(e); }, true);
  // Is this tab just a single file (an image/SVG/video opened directly)? Then the asset is the
  // whole point of the page, so PickEm's actions show up right away — no click needed.
  const isFilePage = window === window.top && (/^(image|video|audio)\//.test(document.contentType || '') || /mpegurl|dash\+xml/i.test(document.contentType || ''));
  const XHTML = 'http://www.w3.org/1999/xhtml';
  let fileCard = null;

  // A bare .svg tab is an SVG document: HTML can't be drawn inside it. Wrap it in a minimal
  // XHTML page (the SVG stays exactly as it was) so the action card can sit next to it.
  function wrapSvgDocument() {
    const root = document.documentElement;
    if (!root || root.localName !== 'svg') return;
    const html = document.createElementNS(XHTML, 'html');
    const head = document.createElementNS(XHTML, 'head');
    const body = document.createElementNS(XHTML, 'body');
    const style = document.createElementNS(XHTML, 'style');
    style.textContent = 'html,body{margin:0;min-height:100%}body{display:grid;place-items:center;min-height:100vh;background:repeating-conic-gradient(#eef0f3 0 25%,#fff 0 50%) 0 0/16px 16px}body>svg{max-width:100vw;height:auto}';
    const title = document.createElementNS(XHTML, 'title');
    title.textContent = decodeURIComponent(location.pathname.split('/').pop() || 'SVG');
    head.append(title, style);
    document.replaceChild(html, root);
    html.append(head, body);
    body.append(root);
  }

  function showFileCard() {
    if (fileCard?.isConnected) {
      fileCard.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.03)' }, { transform: 'scale(1)' }], { duration: 260, easing: 'cubic-bezier(0.23,1,0.32,1)' });
      return;
    }
    wrapSvgDocument();
    const f = document.createElementNS(XHTML, 'iframe');
    f.src = chrome.runtime.getURL('file/file.html') + '?embed=1&u=' + encodeURIComponent(location.href);
    f.allow = 'clipboard-write';
    f.title = 'PickEm';
    f.style.cssText = 'all:initial;position:fixed;top:16px;right:16px;width:320px;height:240px;border:0;border-radius:18px;z-index:2147483647;color-scheme:light;' +
      'box-shadow:0 2px 4px rgba(30,35,50,.12),0 22px 50px rgba(0,0,0,.35);opacity:0;transform:scale(.96);transform-origin:top right;transition:opacity 200ms cubic-bezier(0.23,1,0.32,1),transform 200ms cubic-bezier(0.23,1,0.32,1)';
    f.addEventListener('load', () => { f.style.opacity = '1'; f.style.transform = 'none'; }, { once: true });
    (document.body || document.documentElement).appendChild(f);
    fileCard = f;
  }
  window.addEventListener('message', e => {
    if (!fileCard || e.source !== fileCard.contentWindow || !e.data || typeof e.data.pickem !== 'string') return;
    if (e.data.pickem === 'height') fileCard.style.height = Math.min(600, Math.max(120, +e.data.h || 0)) + 'px';
    if (e.data.pickem === 'close') { fileCard.style.opacity = '0'; const c = fileCard; fileCard = null; setTimeout(() => c.remove(), 150); }
  });
  if (isFilePage) {
    if (document.readyState === 'loading') addEventListener('DOMContentLoaded', showFileCard, { once: true });
    else showFileCard();
  }

  // Alt+Shift+A straight from the page, in case Chrome never assigned the extension shortcut
  // (it skips it when another extension or app already uses the keys). e.code, because on a
  // Mac Option+Shift+A types "Å".
  window.addEventListener('keydown', e => {
    if (!e.altKey || !e.shiftKey || e.ctrlKey || e.metaKey || e.code !== 'KeyA' || e.repeat) return;
    swallow(e);
    if (window === window.top) startArea();
    else chrome.runtime.sendMessage({ type: 'ag:areaKey' }).catch(() => {}); // draw over the whole tab
  }, true);

  window.addEventListener('click', e => {
    if (!altClickOn || !e.altKey || e.button !== 0 || inOurUi(e)) return;
    swallow(e);
    if (isFilePage) return showFileCard();
    pickAt(e.clientX, e.clientY);
  }, true);

  // Right-click menu: use the exact point that was right-clicked. If PickEm was only just
  // injected (so it missed the right-click), fall back to the image/link Chrome reported,
  // or let the user draw an area.
  async function pickContext(msg) {
    const { extOf, kindOfExt, originalOf, isWikiFilePage } = window.__AG;
    const urls = [msg.srcUrl, msg.linkUrl].filter(u => u && !isWikiFilePage(u) && (u === msg.srcUrl || kindOfExt(extOf(u))));
    const orig = msg.srcUrl && originalOf(msg.srcUrl);
    if (orig) urls.unshift(orig);
    if (orig && /\.giphy\.com\//i.test(msg.srcUrl) && urls.includes(msg.srcUrl)) urls.splice(urls.indexOf(msg.srcUrl), 1); // same animation as the GIF
    const extra = urls.map(u => ({ key: u, url: u, ext: extOf(u), kind: kindOfExt(extOf(u)) || 'image', source: 'img', original: u === orig, sameAsShown: u === orig && /\.giphy\.com\//i.test(msg.srcUrl || '') }));
    if (!lastContext) {
      if (extra.length) return show(extra, innerWidth / 2 - 160, 80, 'Assets here');
      return startArea();
    }
    flash(lastContext.x, lastContext.y);
    const res = await window.__AG.scanPoint(lastContext.x, lastContext.y);
    for (const e of extra.reverse()) if (!res.assets.some(a => a.url === e.url)) res.assets.unshift(e);
    await addStreamedVideo(res); await addModels(res); await fillCaptures(res);
    show(res.assets, lastContext.x, lastContext.y, 'Assets here', res.note);
  }

  function inOurUi(e) { return e.composedPath().some(n => n && n.id === '__ag-host'); }

  // Is the PickEm Mac helper installed? (lets Copy put real GIF/video files on the clipboard)
  let helperOn = false;
  const refreshHelper = () => chrome.runtime.sendMessage({ type: 'ag:helperStatus' }).then(v => { helperOn = !!v; }, () => {});
  refreshHelper();

  async function pickAt(x, y) {
    refreshHelper();
    hideHoverBtn(true);
    flash(x, y);
    const res = await window.__AG.scanPoint(x, y);
    await addStreamedVideo(res); await addModels(res); await fillCaptures(res);
    show(res.assets, x, y, 'Assets here', res.note);
  }

  // A <video> playing a blob: URL is fed in chunks (HLS/DASH). The real source is the
  // playlist the page downloaded, so look it up in this frame's requests + PickEm's network log.
  async function addStreamedVideo(res) {
    if (!res.blobVideos) return;
    const { extOf, kindOfExt } = window.__AG;
    const found = [];
    // Everything the page loaded, on one clock (ms since epoch)
    try {
      for (const e of performance.getEntriesByType('resource')) {
        const k = kindOfExt(extOf(e.name));
        if (k === 'stream' || k === 'video' || k === 'audio') found.push({ url: e.name, kind: k, t: performance.timeOrigin + e.startTime });
      }
    } catch {}
    const net = await chrome.runtime.sendMessage({ type: 'ag:getNetwork' }).catch(() => []) || [];
    for (const n of net) if (n.kind === 'stream' || n.kind === 'video' || n.kind === 'audio') found.push({ url: n.url, kind: n.kind, t: n.t });
    found.sort((a, b) => a.t - b.t);

    // Pages like X load many videos as you scroll. Group playlists by the video ID in their
    // path, then pick the group that matches the clicked video's thumbnail (X puts the same
    // ID in both addresses). No match → the most recently loaded video.
    const ids = u => { try { return new URL(u).pathname.match(/\d{8,}/g) || []; } catch { return []; } };
    const groupKey = u => ids(u)[0] || (() => { try { return new URL(u).pathname.replace(/\/[^/]*$/, '').replace(/\/(pl|avc1|mp4a|hevc|\d+x\d+|\d+)(\/.*)?$/, ''); } catch { return u; } })();
    const groups = new Map(); // key -> { first, last } (first playlist in a group = the master)
    for (const f of found) {
      if (f.kind !== 'stream') continue;
      const k = groupKey(f.url);
      const g = groups.get(k);
      if (!g) groups.set(k, { first: f, last: f.t, key: k }); else g.last = Math.max(g.last, f.t);
    }
    const posterIds = new Set((res.blobPosters || []).flatMap(ids));
    let chosen = [...groups.values()].filter(g => posterIds.has(g.key));
    if (!chosen.length && groups.size) chosen = [[...groups.values()].sort((a, b) => b.last - a.last)[0]];

    const seen = new Set(res.assets.map(a => a.url));
    const poster = (res.blobPosters || [])[0] || '';
    const liveEl = (window.__AG.lastBlobEls || [])[0] || null; // the <video> that was clicked
    const add = chosen.filter(g => !seen.has(g.first.url)).map(g => ({
      key: g.first.url, url: g.first.url, kind: 'stream', ext: extOf(g.first.url) || 'm3u8', source: 'network', poster, liveEl,
    }));
    const hls = groups.size > 0;
    const onYouTube = /(^|\.)(youtube\.com|youtube-nocookie\.com)$/i.test(location.hostname) || found.some(f => /googlevideo\.com/i.test(f.url));
    if (onYouTube) {
      res.assets = res.assets.filter(a => !(a.kind === 'video' && a.source === 'network'));
      res.note = 'YouTube doesn’t allow downloading videos outside its app. With YouTube Premium, use the Download button under the video.';
      return;
    }
    if (!hls) {
      // No playlist: the player fetched pieces of MP4 files (Instagram, Facebook…). Those requests
      // are chunks of a few files (picture and sound kept separately), not separate videos —
      // offer ONE video, which the background assembles into a single MP4 with sound.
      const pieces = found.filter(f => f.kind === 'video' || f.kind === 'audio').sort((a, b) => b.t - a.t);
      if (pieces.length) {
        const first = pieces[0].url.replace(/[?#].*$/, '');
        add.push({ key: 'dash:' + first, url: 'dash:' + first, kind: 'stream', ext: 'mp4', dash: true, source: 'network', poster, liveEl,
          candidates: byFile(pieces) });
      }
    }
    // With a stream on the page, loose .mp4 addresses are just its pieces — hide them.
    res.assets = res.assets.filter(a => !(a.kind === 'video' && a.source === 'network'));
    res.assets.unshift(...add);
    if (!add.length && !res.assets.some(a => a.kind === 'stream' || a.kind === 'video'))
      res.note = 'This video is streamed in pieces and PickEm hasn’t seen its source yet. Reload the page, let the video play a few seconds, then try again. If it still doesn’t appear, the video is probably DRM-protected.';
  }


  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.type === 'ag:pickContext') isFilePage ? showFileCard() : pickContext(msg);
    if (msg.type === 'ag:areaPick' && window === window.top) startArea();
    // progress for a stream being joined into an MP4 in the background
    const key = `${msg.mode || 'save'}|${msg.url}`;
    const btn = msg.url && streamButtons.get(key);
    if (btn && msg.type === 'ag:streamProgress') setBusy(btn, msg.p, btn._busyIcon);
    if (btn && msg.type === 'ag:streamDone') {
      btn.querySelector('.ring .fg')?.style.setProperty('stroke-dashoffset', '0'); setTimeout(() => endBusy(btn), 350); swapIcon(btn, SVG.ok); btn.classList.add('ok'); btn.dataset.tip = btn._doneTip;
      setTimeout(() => { swapIcon(btn, btn._icon); btn.classList.remove('ok'); btn.dataset.tip = btn._tip; }, 1500);
      streamButtons.delete(key);
    }
    if (btn && msg.type === 'ag:streamError') {
      endBusy(btn); swapIcon(btn, SVG.bad); btn.classList.add('bad'); btn.dataset.tip = msg.error; showTip(btn, true);
      setTimeout(() => { swapIcon(btn, btn._icon); btn.classList.remove('bad'); btn.dataset.tip = btn._tip; }, 4000);
      streamButtons.delete(key);
    }
  });

  // ---------- shadow-DOM UI ----------
  let host, root;
  function ui() {
    if (host && host.isConnected) return root;
    host = document.createElement('div');
    host.id = '__ag-host';
    host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;pointer-events:none;';
    root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      :host{all:initial;--ease-out:cubic-bezier(0.23,1,0.32,1)}
      *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",sans-serif}
      /* Soft skeuomorphic surface: light brushed panel, raised controls, recessed wells */
      .pop{position:fixed;pointer-events:auto;width:332px;max-height:430px;display:flex;flex-direction:column;color:#3b404c;font-size:12px;border-radius:18px;overflow:hidden;
        background:repeating-linear-gradient(90deg,rgba(255,255,255,.22) 0 1px,transparent 1px 3px),linear-gradient(#f3f4f7,#e2e5ea);
        border:1px solid #c4c8d0;box-shadow:inset 0 1px 0 #fff,0 2px 4px rgba(30,35,50,.12),0 22px 50px rgba(30,35,50,.28);
        transform-origin:var(--ox,0) var(--oy,0);transition:opacity 180ms var(--ease-out),transform 180ms var(--ease-out)}
      @starting-style{.pop{opacity:0;transform:scale(.96)}}
      .pop.out{opacity:0;pointer-events:none;transition:opacity 120ms var(--ease-out)}
      .hd{display:flex;align-items:center;gap:8px;padding:10px 10px 10px 12px;border-bottom:1px solid rgba(0,0,0,.09);box-shadow:0 1px 0 rgba(255,255,255,.8)}
      .brand{display:flex;align-items:center;gap:7px;flex:1;min-width:0;font-weight:700;font-size:13px;letter-spacing:.01em;color:#4a505d;text-shadow:0 1px 0 #fff}
      .brand img{width:20px;height:20px;filter:drop-shadow(0 1px 1px rgba(0,0,0,.18))}
      .count{font-size:10.5px;font-weight:700;color:#6c7383;padding:2px 7px;border-radius:999px;background:linear-gradient(#dfe2e7,#eceef1);box-shadow:inset 0 1px 2px rgba(0,0,0,.16),0 1px 0 #fff}
      button{all:unset;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:5px;height:28px;min-width:28px;padding:0 9px;border-radius:999px;font-size:11.5px;font-weight:600;color:#5a6070;text-shadow:0 1px 0 #fff;
        background:linear-gradient(#ffffff,#e8eaee);border:1px solid #bfc3cb;box-shadow:inset 0 1px 0 #fff,inset 0 -1px 0 rgba(0,0,0,.04),0 1px 2px rgba(30,35,50,.18),0 3px 6px rgba(30,35,50,.08);transition:box-shadow .08s,background .08s,color 120ms var(--ease-out)}
      @media (hover:hover) and (pointer:fine){button:not(.pri):hover{background:linear-gradient(#ffffff,#f0f1f4);color:#0abab5}}
      button:active{background:linear-gradient(#e3e6ea,#f2f3f6);box-shadow:inset 0 2px 4px rgba(30,35,50,.2),0 1px 0 #fff}
      button svg{width:14px;height:14px;filter:drop-shadow(0 1px 0 #fff)}
      button.icon{padding:0;width:28px;position:relative}
      .ic{display:grid;place-items:center;transition:opacity 160ms var(--ease-out),transform 160ms var(--ease-out),filter 160ms var(--ease-out)}
      @starting-style{.ic.swap{opacity:0;transform:scale(.5);filter:blur(2px)}}
      .ic.leave{position:absolute;inset:0;opacity:0;transform:scale(.5);filter:blur(2px)}
      button.pri{color:#fff;text-shadow:0 -1px 0 rgba(0,70,68,.35);border-color:#08918d;
        background:linear-gradient(#5ed8d3,#0abab5 55%,#07a5a0);box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 1px 2px rgba(0,80,78,.3),0 3px 8px rgba(10,186,181,.3)}
      button.pri svg{filter:none}
      button.pri:hover{background:linear-gradient(#6ce0db,#12c3be 55%,#08aca7)}
      button.pri:active{background:linear-gradient(#079e99,#0bb5b0);box-shadow:inset 0 2px 5px rgba(0,60,58,.35)}
      button.ok,button.ok:hover{color:#079e99}
      button.bad,button.bad:hover{color:#d0394f}
      button.busy,button.busy:hover{color:#079e99}
      /* arrow keeps dropping into the tray while the download runs */
      .drop{animation:drop 1.1s cubic-bezier(0.65,0,0.35,1) infinite}
      @keyframes drop{0%{transform:translateY(-8px);opacity:0}25%{opacity:1}65%{transform:translateY(1px);opacity:1}100%{transform:translateY(5px);opacity:0}}
      .ring{position:absolute;inset:-4px;width:calc(100% + 8px);height:calc(100% + 8px);pointer-events:none;transform:rotate(-90deg);overflow:visible;filter:none;transition:opacity 200ms var(--ease-out)}
      .ring circle{fill:none;stroke-width:2.5;stroke-linecap:round}
      .ring .bg{stroke:rgba(10,186,181,.16)}
      .ring .fg{stroke:#0abab5;stroke-dasharray:100;stroke-dashoffset:100;transition:stroke-dashoffset 300ms var(--ease-out)}
      .ring.done{opacity:0}
      @media (prefers-reduced-motion:reduce){.drop{animation:none}}
      .list{overflow:auto;padding:4px 8px 8px}
      .row{display:flex;align-items:center;gap:10px;padding:8px 4px;border-bottom:1px solid rgba(0,0,0,.07);box-shadow:0 1px 0 rgba(255,255,255,.7)}
      .row:last-child,.row:has(+ .sec){border-bottom:0;box-shadow:none}
      .sec{display:flex;align-items:center;gap:6px;padding:10px 4px 4px;position:sticky;top:-4px;z-index:1;margin:0 -8px;padding-left:12px;padding-right:12px;transition:background-color 120ms,box-shadow 120ms}
      .sec.stuck{background:#eef0f3;box-shadow:0 1px 0 rgba(0,0,0,.07),0 4px 8px -6px rgba(30,35,50,.25)}
      .sec:first-child{padding-top:4px}
      .sec-name{font-size:11px;font-weight:800;letter-spacing:.06em;color:#4a505d;text-shadow:0 1px 0 #fff}
      .sec-n{font-size:10.5px;font-weight:700;color:#7d8392;padding:1px 7px;border-radius:999px;background:rgba(0,0,0,.06);box-shadow:inset 0 1px 2px rgba(0,0,0,.08)}
      button.sec-dl{margin-left:auto;display:inline-flex;align-items:center;gap:4px;height:24px;min-width:0;padding:0 9px;border-radius:999px;font-size:11px;font-weight:700}
      button.sec-dl svg{width:13px;height:13px}
      button.sec-dl[hidden]{display:none}
      .th{width:46px;height:46px;flex:none;border-radius:10px;display:grid;place-items:center;overflow:hidden;font-size:9px;font-weight:700;color:#8a90a0;
        background:repeating-conic-gradient(#e3e5e9 0 25%,#f1f2f4 0 50%) 0 0/10px 10px;box-shadow:inset 0 2px 4px rgba(30,35,50,.22),inset 0 0 0 1px rgba(0,0,0,.06),0 1px 0 #fff}
      .th img{max-width:100%;max-height:100%}
      .th video{width:100%;height:100%;object-fit:cover;display:block}
      .meta{flex:1;min-width:0}
      .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;color:#3b404c;text-shadow:0 1px 0 rgba(255,255,255,.8)}
      .sub{color:#7d8392;font-size:11px;margin-top:2px}
      .btns{display:flex;gap:6px}
      .empty{padding:18px;color:#7d8392;text-align:center;line-height:1.45}
      .ov{position:fixed;inset:0;pointer-events:auto;cursor:crosshair;background:rgba(20,30,40,.18)}
      .sel{position:fixed;border:2px solid #0abab5;background:rgba(10,186,181,.14);border-radius:6px;box-shadow:0 0 0 1px rgba(255,255,255,.6)}
      .tip{position:fixed;top:16px;left:50%;transform:translateX(-50%);color:#4a505d;padding:8px 16px;border-radius:999px;font-size:12px;font-weight:600;pointer-events:none;text-shadow:0 1px 0 #fff;
        background:linear-gradient(#fff,#e8eaee);border:1px solid #c4c8d0;box-shadow:inset 0 1px 0 #fff,0 4px 14px rgba(30,35,50,.22)}
      .flash{position:fixed;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;border:2px solid #0abab5;animation:f .5s ease-out forwards}
      @keyframes f{to{transform:scale(2.2);opacity:0}}
      /* hover button: a raised, glossy pebble that reads clearly on top of busy photos */
      .hb{position:fixed;width:36px;height:36px;min-width:0;padding:0;border-radius:999px;pointer-events:auto;opacity:0;transform:scale(.9);
        background:radial-gradient(120% 85% at 50% 0%,#ffffff 0%,#f5f6f8 48%,#dde0e6 100%);border:1px solid rgba(140,146,158,.85);
        box-shadow:inset 0 1px 0 #fff,inset 0 -2px 3px rgba(30,35,50,.14),0 1px 1px rgba(0,0,0,.28),0 4px 12px rgba(0,0,0,.32);
        transition:opacity 150ms var(--ease-out),transform 150ms var(--ease-out),box-shadow 80ms,background 80ms}
      .hb.on{opacity:1;transform:none}
      @media (hover:hover) and (pointer:fine){.hb:hover{background:radial-gradient(120% 85% at 50% 0%,#ffffff 0%,#fafbfc 52%,#e5e8ec 100%)}}
      .hb.on:active{transform:scale(.95);background:linear-gradient(#dfe2e7,#f2f3f6);
        box-shadow:inset 0 2px 5px rgba(30,35,50,.32),inset 0 0 0 1px rgba(255,255,255,.4),0 1px 1px rgba(0,0,0,.18)}
      .hb .gem{display:block;width:28px;height:28px;background-repeat:no-repeat;background-size:336px 224px;background-position:0 0;
        filter:drop-shadow(0 1px 0 rgba(255,255,255,.95)) drop-shadow(0 1px 1px rgba(0,60,58,.25))}
      /* the sparkle shines: a gentle grow-shrink, plus a bright twinkle after each turn of the gem */
      @media (hover:none){.hb{display:none}}
      @media (prefers-reduced-motion:reduce){.hb{transform:none}}
      .tt{position:fixed;z-index:2;pointer-events:none;white-space:nowrap;max-width:260px;overflow:hidden;text-overflow:ellipsis;padding:5px 10px;border-radius:8px;font-size:11px;font-weight:600;color:#4a505d;text-shadow:0 1px 0 #fff;
        background:linear-gradient(#ffffff,#eceef1);border:1px solid #c4c8d0;box-shadow:inset 0 1px 0 #fff,0 2px 4px rgba(30,35,50,.14),0 6px 14px rgba(30,35,50,.14);
        opacity:0;transform:scale(.97);transform-origin:var(--ax,50%) 100%;transition:transform 125ms var(--ease-out),opacity 125ms var(--ease-out)}
      .tt.below{transform-origin:var(--ax,50%) 0}
      .tt[data-instant]{transition-duration:0ms}
      .tt.on{opacity:1;transform:none}
      @media (prefers-reduced-motion:reduce){
        .tt,.tt.on,.pop{transform:none}
        @starting-style{.pop{transform:none}.ic.swap{transform:none;filter:none}}
        .ic.leave{transform:none;filter:none}
      }
    </style>`;
    (document.body || document.documentElement).appendChild(host);
    // First tooltip waits (no accidental popups); once one has been seen, the next ones
    // open instantly with no animation while the user scans across buttons.
    let tipTimer = null;
    root.addEventListener('mouseover', e => {
      const b = e.target.closest?.('[data-tip]');
      clearTimeout(tipTimer);
      if (!b) return hideTip();
      if (tipWarm()) showTip(b, true);
      else tipTimer = setTimeout(() => showTip(b), 350);
    });
    root.addEventListener('mouseout', e => {
      if (e.relatedTarget && e.relatedTarget.closest?.('[data-tip]')) return; // moving straight to another button
      clearTimeout(tipTimer); hideTip();
    });
    root.addEventListener('mousedown', () => { clearTimeout(tipTimer); hideTip(true); });
    return root;
  }

  // Our own tooltip (replaces the browser's grey one)
  let tipHiddenAt = -1e9;
  const tipEl = () => root?.querySelector('.tt');
  const tipWarm = () => tipEl()?.classList.contains('on') || performance.now() - tipHiddenAt < 300;
  function showTip(el, instant = false) {
    if (!el.isConnected || !el.dataset.tip) return;
    let tt = tipEl();
    if (!tt) { tt = document.createElement('div'); tt.className = 'tt'; root.appendChild(tt); }
    tt.toggleAttribute('data-instant', instant);
    tt.textContent = el.dataset.tip;
    if (!instant) tt.classList.remove('on');
    tt.classList.remove('below');
    const r = el.getBoundingClientRect(), w = tt.offsetWidth, h = tt.offsetHeight;
    const cx = r.left + r.width / 2;
    const left = Math.max(6, Math.min(cx - w / 2, innerWidth - w - 6));
    let top = r.top - h - 8;
    if (top < 6) { top = r.bottom + 8; tt.classList.add('below'); }
    tt.style.left = left + 'px'; tt.style.top = top + 'px';
    tt.style.setProperty('--ax', (cx - left) + 'px');
    if (instant) tt.classList.add('on');
    else { void tt.offsetWidth; tt.classList.add('on'); }
  }
  function hideTip(instant = false) {
    const tt = tipEl();
    if (!tt || !tt.classList.contains('on')) return;
    tt.toggleAttribute('data-instant', instant);
    tt.classList.remove('on');
    tipHiddenAt = performance.now();
  }

  function flash(x, y) {
    const r = ui();
    const d = document.createElement('div');
    d.className = 'flash'; d.style.left = x + 'px'; d.style.top = y + 'px';
    r.appendChild(d); setTimeout(() => d.remove(), 600);
  }

  function nameOf(a) {
    if (a.svgText) return 'Inline SVG';
    if (a.shot) return 'View snapshot';
    if (a.url.startsWith('data:')) return a.source === 'canvas' ? 'Canvas snapshot' : 'Embedded image';
    try { return decodeURIComponent(new URL(a.url).pathname.split('/').pop()) || new URL(a.url).hostname; } catch { return a.url; }
  }
  // ---------- 3D viewers ----------
  // When the click lands on a 3D viewer, list the model files the page loaded (newest first).
  const MODEL_RE = /\.(glb|gltf|obj|fbx|stl|ply|usdz|dae|3mf|vrm)(\?|#|$)/i;
  const PROTECTED_3D = /(^|\.)sketchfab\.com$/i; // models there are encrypted & their terms forbid extraction
  async function addModels(res) {
    const hasModels = res.assets.some(a => a.kind === 'model');
    if (!res.hasViewer && !hasModels) return;
    if (PROTECTED_3D.test(location.hostname)) { res.assets = res.assets.filter(a => a.kind !== 'model'); return; }
    const found = new Map();
    try {
      for (const e of performance.getEntriesByType('resource')) if (MODEL_RE.test(new URL(e.name).pathname)) found.set(e.name, performance.timeOrigin + e.startTime);
    } catch {}
    const net = await chrome.runtime.sendMessage({ type: 'ag:getNetwork' }).catch(() => []) || [];
    for (const n of net) if (n.kind === 'model') found.set(n.url, Math.max(found.get(n.url) || 0, n.t));
    const seen = new Set(res.assets.map(a => a.url));
    const add = [...found.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).filter(([u]) => !seen.has(u))
      .map(([u]) => ({ key: u, url: u, kind: 'model', ext: window.__AG.extOf(u) || 'glb', source: 'network' }));
    res.assets.unshift(...add);
  }
  // Blank 3D-viewer canvases: take a real screenshot of that area (PickEm's own UI hidden meanwhile)
  async function fillCaptures(res) {
    const caps = res.assets.filter(a => a.capture && !a.url);
    if (!caps.length) return;
    const h = document.getElementById('__ag-host');
    if (h) h.style.visibility = 'hidden';
    await new Promise(r => setTimeout(r, 60));
    let shot = null;
    try { shot = await chrome.runtime.sendMessage({ type: 'ag:captureTab' }); } catch {}
    if (h) h.style.visibility = '';
    if (!shot) { res.assets = res.assets.filter(a => !(a.capture && !a.url)); return; }
    const bmp = await createImageBitmap(await (await fetch(shot)).blob());
    const k = bmp.width / innerWidth; // screenshot pixels per CSS pixel
    for (const a of caps) {
      const { x, y, w, h: hh } = a.capture;
      const c = new OffscreenCanvas(Math.round(w * k), Math.round(hh * k));
      c.getContext('2d').drawImage(bmp, Math.round(x * k), Math.round(y * k), c.width, c.height, 0, 0, c.width, c.height);
      const blob = await c.convertToBlob({ type: 'image/png' });
      a.url = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(blob); });
      a.w = c.width; a.h = c.height; a.shot = true;
    }
    // use the viewer's picture as the model rows' thumbnail
    const view = caps.find(a => a.url);
    if (view) for (const a of res.assets) if (a.kind === 'model' && !a.poster) a.poster = view.url;
  }

  // One entry per file (chunk requests of the same file collapse), newest first, up to 40 files
  function byFile(pieces) {
    const m = new Map();
    for (const p of pieces) {
      let k = p.url; try { const u = new URL(p.url); for (const q of ['bytestart', 'byteend', 'range', 'bytes']) u.searchParams.delete(q); k = u.href; } catch {}
      const cur = m.get(k);
      if (!cur || p.t > cur.t) m.set(k, { url: p.url, t: p.t });
    }
    return [...m.values()].sort((a, b) => b.t - a.t).slice(0, 40);
  }

  // Shape and length of the clicked video, so the right files can be picked from a busy feed
  const videoTarget = v => v ? { w: v.videoWidth || 0, h: v.videoHeight || 0, dur: isFinite(v.duration) ? v.duration : 0 } : null;

  // Thumbnail that mirrors the page's own <video> live (works for any stream, no download)
  function mirrorInThumb(row, a) {
    const v = a.liveEl, th = row.querySelector('.th');
    const c = document.createElement('canvas');
    c.width = 92; c.height = 92; c.style.cssText = 'width:100%;height:100%;display:block';
    const ctx = c.getContext('2d');
    let shown = false, started = false;
    const draw = () => {
      if (row.isConnected) started = true;
      if ((started && !row.isConnected) || !v.isConnected) return; // popup closed / video gone
      if (v.videoWidth) {
        const s = Math.max(c.width / v.videoWidth, c.height / v.videoHeight); // cover
        const w = v.videoWidth * s, h = v.videoHeight * s;
        try { ctx.drawImage(v, (c.width - w) / 2, (c.height - h) / 2, w, h); } catch { return; }
        if (!shown) { th.replaceChildren(c); shown = true; }
      }
      setTimeout(() => requestAnimationFrame(draw), 66); // ~15 fps is plenty for a thumbnail
    };
    setTimeout(draw, 0); // once the row is on screen
    const bits = ['MP4'];
    if (v.videoWidth) bits.push(`${v.videoWidth}×${v.videoHeight}`);
    if (isFinite(v.duration) && v.duration > 0) bits.push(fmtDur(v.duration));
    row.querySelector('.sub').textContent = bits.join(' · ');
  }

  // Swap a row's thumbnail for a silent looping clip
  function playInThumb(th, src, onReady) {
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.autoplay = true; v.playsInline = true; v.preload = 'auto';
    v.addEventListener('loadeddata', () => { th.replaceChildren(v); v.play().catch(() => {}); onReady?.(v); }, { once: true });
    v.src = src;
  }
  const fmtDur = s => { s = Math.round(s); return s >= 3600 ? `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  async function loadStreamPreview(a, row) {
    const r = await chrome.runtime.sendMessage({ type: 'ag:streamPreview', url: a.url }).catch(() => null);
    if (!r || r.error || !row.isConnected) return;
    const bits = ['MP4'];
    if (r.w && r.h) bits.push(`${r.w}×${r.h}`);
    if (r.duration) bits.push(fmtDur(r.duration));
    row.querySelector('.sub').textContent = bits.join(' · ');
    const u8 = Uint8Array.from(atob(r.b64), c => c.charCodeAt(0));
    playInThumb(row.querySelector('.th'), URL.createObjectURL(new Blob([u8], { type: r.mime || 'video/mp4' })));
  }

  // The name a downloaded video gets: the page's title, minus site suffixes like " / X"
  // The name a downloaded video gets. Usually the page title (minus " / X", "(4) " counters);
  // when the title is just the site's name, use the post around the video (its author/heading).
  function videoTitle(el) {
    const t = String(document.title || '').replace(/^\(\d+\+?\)\s*/, '').replace(/\s*[\/|–-]\s*X\s*$/i, '').replace(/\s+/g, ' ').trim();
    const brand = location.hostname.replace(/^(www|m|web)\./, '').split('.')[0];
    const generic = !t || (t.split(/\s+/).length <= 3 && t.toLowerCase().replace(/[^a-z0-9]/g, '').includes(brand.toLowerCase().replace(/[^a-z0-9]/g, '')));
    if (generic && el) {
      const ctx = postLabel(el);
      if (ctx) return `${ctx} · ${t || brand}`;
    }
    return t || location.hostname.replace(/^www\./, '') || 'Video';
  }
  // Author or heading of the post/card that contains an element
  function postLabel(el) {
    const box = el.closest('article,[role=article],[role=dialog],li,section') || el.parentElement?.parentElement?.parentElement;
    if (!box) return '';
    for (const n of box.querySelectorAll('h1,h2,h3,header a,a[role=link],a[href]')) {
      const s = (n.textContent || '').replace(/\s+/g, ' ').trim();
      if (s.length >= 2 && s.length <= 40 && !/^(follow|more|see|view|like|reply|share|\d+[smhdw]|\d)/i.test(s)) return s;
    }
    return '';
  }

  function thumbOf(a) {
    if (a.svgText) return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(a.svgText);
    if (a.kind === 'image' || a.kind === 'svg') return a.url;
    return a.poster || '';
  }

  const SVG = {
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2.5"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/></svg>',
    dl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14"/></svg>',
    ok: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
    bad: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>',
    wait: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="6" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="18" cy="12" r="1.8"/></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg>',
    gif: '<svg viewBox="0 0 24 24"><text x="12" y="15.6" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="10.5" font-weight="800" letter-spacing="-.2" fill="currentColor">GIF</text></svg>',
    area: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3"/></svg>',
  };

  const streamButtons = new Map(); // 'save|url' / 'copy|url' -> the button showing its progress
  // While downloading: the arrow loops downward and a Tiffany ring grows around the button
  const DL_ANIM = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><g class="drop"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5"/></g><path d="M5 20h14"/></svg>';
  function setBusy(btn, p, icon = DL_ANIM) {
    const pct = Math.round(p * 100);
    if (!btn.classList.contains('busy')) {
      btn.classList.add('busy');
      swapIcon(btn, icon);
      btn.querySelector('.ring')?.remove();
      btn.insertAdjacentHTML('beforeend', '<svg class="ring" viewBox="0 0 36 36"><circle class="bg" cx="18" cy="18" r="17" pathLength="100"/><circle class="fg" cx="18" cy="18" r="17" pathLength="100"/></svg>');
    }
    btn.querySelector('.ring .fg').style.strokeDashoffset = String(100 - pct);
    btn.dataset.tip = pct < 100 ? `${btn._busyWord || 'Downloading'}… ${pct}%` : (btn._busyWord === 'Copying' ? 'Copying…' : 'Saving…');
  }
  function endBusy(btn) {
    btn.classList.remove('busy');
    const ring = btn.querySelector('.ring');
    if (ring) { ring.classList.add('done'); setTimeout(() => ring.remove(), 220); }
  }

  // Crossfade a button's icon: old one shrinks/blurs out, new one grows in.
  function swapIcon(btn, svg) {
    for (const old of btn.querySelectorAll('.ic:not(.leave)')) {
      old.classList.add('leave');
      setTimeout(() => old.remove(), 170);
    }
    const ic = document.createElement('span');
    ic.className = 'ic swap';
    ic.innerHTML = svg;
    btn.appendChild(ic);
  }

  function show(assets, x, y, title, note) {
    const r = ui();
    r.querySelector('.pop')?.remove();
    hideTip(true);
    chrome.runtime.sendMessage({ type: 'ag:picked', assets, page: { host: location.hostname, url: location.href } });
    const pop = document.createElement('div');
    pop.className = 'pop';
    const W = 332, H = 430;
    const left = Math.max(8, Math.min(x + 12, innerWidth - W - 8));
    const top = Math.max(8, Math.min(y + 12, innerHeight - H - 8));
    pop.style.left = left + 'px';
    pop.style.top = top + 'px';
    // Grow out of the point that was clicked
    pop.style.setProperty('--ox', Math.max(0, Math.min(W, x - left)) + 'px');
    pop.style.setProperty('--oy', Math.max(0, Math.min(H, y - top)) + 'px');
    // Two or more file types: one section per type (JPG, PNG, SVG…), in order of first appearance
    const order = [];
    for (const a of assets) { const t = typeLabel(a); if (!order.includes(t)) order.push(t); }
    const grouped = order.length > 1;
    if (grouped) assets = order.flatMap(t => assets.filter(a => typeLabel(a) === t));
    const heads = new Map(); // type -> { el, items }
    let downloadable = assets.filter(a => a.kind !== 'stream');
    // Remove a row that turned out not to be a real asset, and keep the header in sync
    const dropRow = (row, a) => {
      if (!row.isConnected) return;
      assets = assets.filter(x => x !== a);
      downloadable = downloadable.filter(x => x !== a);
      row.style.transition = 'opacity 150ms cubic-bezier(0.23,1,0.32,1)';
      row.style.opacity = '0';
      setTimeout(() => {
        row.remove();
        const h = heads.get(row._type);
        if (h) { h.items = h.items.filter(x => x !== a); h.sync(); }
        pop.querySelector('.count').textContent = assets.length;
        if (downloadable.length < 2) pop.querySelector('[data-all]')?.remove();
        if (!assets.length && !note) pop.querySelector('.list').innerHTML = '<div class="empty">No assets found under this point.</div>';
      }, 150);
    };
    pop.innerHTML = `<div class="hd"><div class="brand"><img alt=""><span>PickEm</span><span class="count"></span></div>
      <button class="icon" data-area data-tip="Select an area">${SVG.area}</button>
      ${downloadable.length > 1 ? `<button class="pri" data-all data-tip="Download every item">${SVG.dl}Download all</button>` : ''}
      <button class="icon" data-close data-tip="Close (Esc)">${SVG.close}</button></div><div class="list"></div>`;
    pop.querySelector('.brand img').src = chrome.runtime.getURL('icons/icon48.png');
    pop.querySelector('.count').textContent = assets.length;
    const list = pop.querySelector('.list');
    if (!assets.length && !note) list.innerHTML = '<div class="empty">No assets found under this point.</div>';
    if (note) { const n = document.createElement('div'); n.className = 'empty'; n.textContent = note; list.appendChild(n); }
    assets.forEach((a, i) => {
      const type = typeLabel(a);
      if (grouped && !heads.has(type)) {
        const h = { el: document.createElement('div'), items: assets.filter(x => typeLabel(x) === type) };
        h.el.className = 'sec';
        h.el.innerHTML = `<span class="sec-name"></span><span class="sec-n"></span><button class="sec-dl" data-tip="Download every ${type} here">${SVG.dl}<span>All</span></button>`;
        h.el.querySelector('.sec-name').textContent = type;
        h.sync = () => {
          if (!h.items.length) return h.el.remove();
          h.el.querySelector('.sec-n').textContent = h.items.length;
          h.el.querySelector('.sec-dl').hidden = h.items.filter(x => x.kind !== 'stream').length < 2;
        };
        h.el.querySelector('.sec-dl').onclick = () => download(h.items.filter(x => x.kind !== 'stream'), 0);
        h.sync();
        heads.set(type, h);
        list.appendChild(h.el);
      }
      const row = document.createElement('div');
      row.className = 'row';
      row._type = type;
      const t = thumbOf(a);
      row.innerHTML = `<div class="th">${t ? '<img>' : a.kind === 'model' ? '3D' : (a.kind || '').toUpperCase()}</div><div class="meta"><div class="nm"></div><div class="sub"></div></div>`;
      if (t) row.querySelector('img').src = t;
      row.querySelector('.nm').textContent = nameOf(a);
      const setSub = () => {
        const dims = a.kind === 'model' ? '' : a.w ? `${a.w}×${a.h}` : a.rw ? `${a.rw}×${a.rh} shown` : '';
        row.querySelector('.sub').textContent = [(a.ext || a.kind || '').toUpperCase(), a.original && !a.sameAsShown ? 'Original' : '', dims].filter(Boolean).join(' · ');
      };
      setSub();
      // The thumbnail is the actual file: once it loads, show its real pixel size.
      const thumbImg = row.querySelector('img');
      if (thumbImg && (a.kind === 'image' || a.kind === 'svg')) {
        // If the image won't load here (broken/placeholder address) or is a 1×1 tracking pixel,
        // it isn't a real asset — take it out of the list.
        const check = () => {
          if (!thumbImg.naturalWidth) return dropRow(row, a);
          if (!a.svgText && thumbImg.naturalWidth <= 2 && thumbImg.naturalHeight <= 2) return dropRow(row, a);
          if (!a.svgText && a.kind === 'image') { a.w = thumbImg.naturalWidth; a.h = thumbImg.naturalHeight; setSub(); }
        };
        // (already-cached images are 'complete' before the row is on screen, so check a frame later)
        if (thumbImg.complete) setTimeout(check, 0); else { thumbImg.addEventListener('load', check, { once: true }); thumbImg.addEventListener('error', check, { once: true }); }
      }
      if (a.kind === 'stream') {
        row.querySelector('.nm').textContent = videoTitle(a.liveEl) + (a.ext === 'mpd' ? ' (DASH)' : '');
        row.querySelector('.sub').textContent = a.ext === 'mpd' ? 'DASH isn’t supported' : 'MP4';
        if (a.liveEl) mirrorInThumb(row, a);
        if (a.ext !== 'mpd' && !a.dash && !a.liveEl) loadStreamPreview(a, row);
      } else if (a.kind === 'video' && !a.url.startsWith('blob:')) {
        row.querySelector('.nm').textContent = videoTitle(); // same name the downloaded file gets
        // Direct video file: loop its first moments silently, like a GIF
        playInThumb(row.querySelector('.th'), a.url + '#t=0,4');
      }
      const btns = document.createElement('div');
      btns.className = 'btns';
      const isVideo = a.kind === 'video' || a.kind === 'stream' || a.kind === 'audio';
      const cp = document.createElement('button');
      cp.className = 'icon';
      cp.innerHTML = `<span class="ic">${SVG.copy}</span>`;
      cp.dataset.tip = copyTitle(a);
      cp.onclick = async () => {
        if (cp.classList.contains('busy')) return;
        if (a.kind === 'stream') { // join the stream into an MP4, then the helper puts the file on the clipboard
          Object.assign(cp, { _icon: SVG.copy, _tip: copyTitle(a), _doneTip: 'Copied — paste anywhere', _busyIcon: SVG.copy, _busyWord: 'Copying' });
          streamButtons.set(`copy|${a.url}`, cp);
          setBusy(cp, 0, SVG.copy);
          chrome.runtime.sendMessage({ type: 'ag:copyStream', url: a.url, candidates: a.candidates, name: videoTitle(a.liveEl), target: videoTarget(a.liveEl) });
          return;
        }
        swapIcon(cp, SVG.wait);
        try { await copyAsset(a); swapIcon(cp, SVG.ok); cp.classList.add('ok'); }
        catch (e) { swapIcon(cp, SVG.bad); cp.classList.add('bad'); cp.dataset.tip = 'Copy failed: ' + (e.message || e); showTip(cp, true); }
        setTimeout(() => { swapIcon(cp, SVG.copy); cp.classList.remove('ok', 'bad'); cp.dataset.tip = copyTitle(a); }, 1500);
      };
      if (!isVideo || (helperOn && !(a.kind === 'stream' && a.ext === 'mpd'))) btns.appendChild(cp);
      if (!(a.kind === 'stream' && a.ext === 'mpd')) {
        const dl = document.createElement('button');
        dl.className = 'icon';
        dl.innerHTML = `<span class="ic">${SVG.dl}</span>`;
        dl.dataset.tip = a.kind === 'stream' ? 'Download as MP4' : 'Download';
        // Streams are joined into one MP4 by the side panel.
        dl.onclick = () => {
          if (a.kind !== 'stream') return download([a], i);
          if (dl.classList.contains('busy')) return;
          Object.assign(dl, { _icon: SVG.dl, _tip: 'Download as MP4', _doneTip: 'Saved to Downloads' });
          streamButtons.set(`save|${a.url}`, dl);
          setBusy(dl, 0);
          chrome.runtime.sendMessage({ type: 'ag:saveStream', url: a.url, candidates: a.candidates, name: videoTitle(a.liveEl), target: videoTarget(a.liveEl) });
        };
        btns.appendChild(dl);
      }
      // Videos: copy the first 10 seconds as a GIF. Nothing is encoded until this is clicked.
      // (Only the Mac helper can put a GIF file on the clipboard; without it the GIF is saved.)
      if ((a.kind === 'video' && !a.url.startsWith('blob:')) || (a.kind === 'stream' && a.ext !== 'mpd')) {
        const gb = document.createElement('button');
        gb.className = 'icon';
        gb.innerHTML = `<span class="ic">${SVG.gif}</span>`;
        const tip = () => helperOn ? 'Copy as GIF' : 'Save as GIF';
        gb.dataset.tip = tip();
        gb.onmouseenter = () => { if (!gb.classList.contains('busy')) gb.dataset.tip = tip(); };
        gb.onclick = () => {
          if (gb.classList.contains('busy')) return;
          const mode = helperOn ? 'gifcopy' : 'gif';
          Object.assign(gb, { _icon: SVG.gif, _tip: tip(), _doneTip: helperOn ? 'Copied — paste anywhere' : 'Saved to Downloads', _busyIcon: SVG.gif, _busyWord: 'Making GIF' });
          streamButtons.set(`${mode}|${a.url}`, gb);
          setBusy(gb, 0, SVG.gif);
          chrome.runtime.sendMessage({ type: 'ag:saveGif', mode, url: a.url, kind: a.kind, candidates: a.candidates, name: videoTitle(a.liveEl), target: videoTarget(a.liveEl) });
        };
        btns.appendChild(gb);
      }
      row.appendChild(btns);
      list.appendChild(row);
    });
    // Section titles only get a backing while they're pinned to the top of the list
    if (grouped) {
      const pin = () => {
        const top = list.getBoundingClientRect().top;
        for (const h of heads.values()) h.el.classList.toggle('stuck', h.el.isConnected && h.el.getBoundingClientRect().top <= top + 0.5 && list.scrollTop > 0);
      };
      list.addEventListener('scroll', pin, { passive: true });
    }
    const close = () => { hideTip(true); pop.classList.add('out'); setTimeout(() => pop.remove(), 120); };
    pop.querySelector('[data-close]').onclick = close;
    const all = pop.querySelector('[data-all]');
    if (all) all.onclick = () => download(downloadable, 0);
    pop.querySelector('[data-area]').onclick = () => { hideTip(true); pop.remove(); startArea(); };
    r.appendChild(pop);
    // Esc or a click anywhere outside the popup closes it
    const stop = () => { removeEventListener('keydown', onKey, true); removeEventListener('pointerdown', onOutside, true); };
    const onKey = e => { if (e.key === 'Escape') { stop(); close(); } };
    const onOutside = e => { if (!pop.isConnected) return stop(); if (!inOurUi(e)) { stop(); close(); } };
    addEventListener('keydown', onKey, true);
    setTimeout(() => addEventListener('pointerdown', onOutside, true), 0); // not the click that opened it
  }

  // ---------- copy ----------
  // Animated images: GIFs, and Giphy's animated WebPs (which have a GIF twin)
  function gifUrlOf(a) {
    if (!a.url || a.url.startsWith('data:')) return null;
    if (a.ext === 'gif' || a.ext === 'apng') return a.url;
    const g = window.__AG.originalOf(a.url);
    return g && /\.gif$/i.test(g) ? g : null;
  }
  // The file type a row is filed under: its extension (JPEG counts as JPG), else its kind
  function typeLabel(a) {
    if (a.svgText) return 'SVG';
    if (a.kind === 'stream') return a.ext === 'mpd' ? 'DASH' : 'MP4';
    const e = (a.ext || '').toLowerCase();
    if (e) return ({ jpeg: 'JPG', jfif: 'JPG', tif: 'TIFF' })[e] || e.toUpperCase();
    return ({ image: 'Image', video: 'Video', audio: 'Audio', font: 'Font', model: '3D', lottie: 'Lottie' })[a.kind] || 'Other';
  }
  function copyTitle(a) {
    if (a.kind === 'model') return 'Copy file';
    if (a.kind === 'video' || a.kind === 'stream' || a.kind === 'audio') return 'Copy video';
    if (a.svgText || a.ext === 'svg') return 'Copy SVG code';
    if (a.kind === 'image' && gifUrlOf(a)) return 'Copy GIF';
    if (a.kind === 'image') return 'Copy image';
    return 'Copy link';
  }
  async function getBytes(url) {
    if (url.startsWith('data:')) {
      const [head, body] = url.split(',');
      const type = (/data:([^;,]+)/.exec(head) || [])[1] || '';
      const bin = head.includes(';base64') ? atob(body) : decodeURIComponent(body);
      return { u8: Uint8Array.from(bin, c => c.charCodeAt(0)), type };
    }
    const res = await chrome.runtime.sendMessage({ type: 'ag:fetchBytes', url });
    if (!res || res.error) throw new Error(res?.error || 'Download failed');
    return { u8: Uint8Array.from(atob(res.b64), c => c.charCodeAt(0)), type: res.type };
  }
  async function toPng(url) {
    const { u8, type } = await getBytes(url);
    const bmp = await createImageBitmap(new Blob([u8], { type }));
    const c = new OffscreenCanvas(bmp.width, bmp.height);
    c.getContext('2d').drawImage(bmp, 0, 0);
    return c.convertToBlob({ type: 'image/png' });
  }
  async function writeText(text) {
    try { await navigator.clipboard.writeText(text); }
    catch { // non-https pages: fall back to the old copy command
      const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0';
      ui().appendChild(ta); ta.select(); const ok = document.execCommand('copy'); ta.remove();
      if (!ok) throw new Error('Clipboard blocked on this page');
    }
  }
  // The clipboard only accepts a write while the click is still "fresh". Fetching first and
  // writing afterwards loses that, so we pass the clipboard a promise immediately instead.
  async function copyAsset(a) {
    const textBlob = p => p.then(t => new Blob([t], { type: 'text/plain' }));
    if (a.svgText) return navigator.clipboard.write([new ClipboardItem({ 'text/plain': textBlob(Promise.resolve(a.svgText)) })]);
    if (a.ext === 'svg') {
      const code = getBytes(a.url).then(({ u8 }) => new TextDecoder().decode(u8));
      return navigator.clipboard.write([new ClipboardItem({ 'text/plain': textBlob(code) })]);
    }
    const gif = a.kind === 'image' && gifUrlOf(a);
    if (gif && helperOn) return helperCopy(gif, gifName(gif));
    if (helperOn && a.kind === 'image' && /^https?:/.test(a.url)) {
      // real file on the clipboard; animated WebP/PNG arrive as a GIF
      const r = await chrome.runtime.sendMessage({ type: 'ag:helperCopyImage', url: a.url, name: nameOf(a) });
      if (!r || r.error) throw new Error(r?.error || 'Helper unavailable');
      return;
    }
    if (gif) return copyGif(gif);
    if (a.kind === 'video' || a.kind === 'audio') return helperCopy(a.url, `${videoTitle()}.${a.ext || 'mp4'}`);
    if (a.kind === 'model' && helperOn) return helperCopy(a.url, nameOf(a)); // without the helper: falls through to copying the link
    if (a.kind === 'image') return navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(a.url) })]);
    return writeText(a.url);
  }
  // The clipboard can't hold a GIF file. Put an <img> pointing at the GIF (apps that paste web
  // content show it animated) plus the link. Both are ready instantly — no slow download that
  // could make Chrome reject the write. If Chrome still refuses, fall back to the link alone.
  // With the Mac helper: the real file goes on the clipboard (paste into Slack, Messages, Finder…)
  async function helperCopy(url, name) {
    const r = await chrome.runtime.sendMessage({ type: 'ag:helperCopy', url, name });
    if (!r || r.error) throw new Error(r?.error || 'Helper unavailable');
  }
  const gifName = u => { try { const p = decodeURIComponent(new URL(u).pathname.split('/').filter(Boolean).slice(-2).join('-')); return p.endsWith('.gif') ? p : p + '.gif'; } catch { return 'animation.gif'; } };
  function copyGif(gifUrl) {
    const esc = gifUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const item = new ClipboardItem({
      'text/html': new Blob([`<img src="${esc}" alt="GIF">`], { type: 'text/html' }),
      'text/plain': new Blob([gifUrl], { type: 'text/plain' }),
    });
    return navigator.clipboard.write([item]).catch(e => { console.warn('PickEm: GIF copy fell back to link', e); return writeText(gifUrl); });
  }

  async function download(assets, startIndex) {
    const items = [];
    for (const a of assets) {
      let url = a.url;
      if (a.svgText) url = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(a.svgText)));
      items.push({ url, ext: a.ext || '', kind: a.kind, name: a.svgText ? 'inline-svg' : nameOf(a), hints: a.hints || '' });
    }
    chrome.runtime.sendMessage({ type: 'ag:downloadPicked', items, host: location.hostname, title: document.title, startIndex });
  }

  // ---------- area picker ----------
  function startArea() {
    const r = ui();
    if (r.querySelector('.ov')) return; // already drawing (shortcut and page key can both fire)
    const ov = document.createElement('div'); ov.className = 'ov';
    const tip = document.createElement('div'); tip.className = 'tip'; tip.textContent = 'Drag to select an area · Esc to cancel';
    const sel = document.createElement('div'); sel.className = 'sel'; sel.style.display = 'none';
    ov.append(sel); r.append(ov, tip);
    let sx, sy, dragging = false;
    const end = () => { ov.remove(); tip.remove(); removeEventListener('keydown', onKey, true); };
    const onKey = e => { if (e.key === 'Escape') end(); };
    addEventListener('keydown', onKey, true);
    ov.addEventListener('mousedown', e => { dragging = true; sx = e.clientX; sy = e.clientY; sel.style.display = 'block'; upd(e); });
    ov.addEventListener('mousemove', e => dragging && upd(e));
    ov.addEventListener('mouseup', async e => {
      dragging = false;
      const rect = { left: Math.min(sx, e.clientX), top: Math.min(sy, e.clientY), right: Math.max(sx, e.clientX), bottom: Math.max(sy, e.clientY) };
      end();
      if (rect.right - rect.left < 4 && rect.bottom - rect.top < 4) return pickAt(e.clientX, e.clientY);
      const res = await window.__AG.scan({ rect });
      await addStreamedVideo(res); await addModels(res); await fillCaptures(res);
      show(res.assets, rect.right, rect.top, 'Assets in area', res.note);
    });
    function upd(e) {
      sel.style.left = Math.min(sx, e.clientX) + 'px'; sel.style.top = Math.min(sy, e.clientY) + 'px';
      sel.style.width = Math.abs(e.clientX - sx) + 'px'; sel.style.height = Math.abs(e.clientY - sy) + 'px';
    }
  }
})();
