// Inline SVG serialization: turns an <svg> in the page into a standalone .svg file.
(() => {
  if (window.__AG_SVG) return;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const XLINK_NS = 'http://www.w3.org/1999/xlink';
  const PAINT_PROPS = ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'opacity', 'fill-opacity', 'stroke-opacity', 'fill-rule'];
  const SHAPES = new Set(['path', 'circle', 'rect', 'ellipse', 'line', 'polyline', 'polygon', 'text', 'tspan', 'use', 'g']);
  const DEFAULTS = { fill: 'rgb(0, 0, 0)', stroke: 'none', 'stroke-width': '1px', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter', opacity: '1', 'fill-opacity': '1', 'stroke-opacity': '1', 'fill-rule': 'nonzero' };

  function hash(str) {
    let h = 5381;
    for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  }

  // Copy computed paint styles onto the clone so CSS-styled icons keep their colors.
  function bakeStyles(orig, clone) {
    const origEls = [orig, ...orig.querySelectorAll('*')];
    const cloneEls = [clone, ...clone.querySelectorAll('*')];
    const limit = Math.min(origEls.length, cloneEls.length, 3000);
    for (let i = 0; i < limit; i++) {
      const o = origEls[i], c = cloneEls[i];
      const tag = o.tagName.toLowerCase();
      if (i !== 0 && !SHAPES.has(tag)) continue;
      let cs;
      try { cs = getComputedStyle(o); } catch { continue; }
      for (const p of PAINT_PROPS) {
        if (c.hasAttribute(p) && !/currentcolor|var\(/i.test(c.getAttribute(p))) continue;
        const v = cs.getPropertyValue(p);
        if (!v) continue;
        if (v !== DEFAULTS[p] || c.hasAttribute(p) || (i === 0 && p === 'fill')) c.setAttribute(p, v);
      }
    }
  }

  // Bring in <symbol>/<g> referenced by <use href="#id"> from elsewhere in the document.
  function inlineUses(clone, root) {
    const doc = root.ownerDocument;
    let defs = null;
    const added = new Set();
    for (const use of clone.querySelectorAll('use')) {
      const href = use.getAttribute('href') || use.getAttributeNS(XLINK_NS, 'href') || '';
      if (!href.startsWith('#')) continue;
      const id = href.slice(1);
      if (clone.querySelector('#' + CSS.escape(id)) || added.has(id)) continue;
      const ref = (root.getRootNode && root.getRootNode().getElementById?.(id)) || doc.getElementById(id);
      if (!ref) continue;
      if (!defs) { defs = doc.createElementNS(SVG_NS, 'defs'); clone.insertBefore(defs, clone.firstChild); }
      const refClone = ref.cloneNode(true);
      bakeStyles(ref, refClone);
      defs.appendChild(refClone);
      added.add(id);
    }
  }

  function serialize(svg) {
    const clone = svg.cloneNode(true);
    bakeStyles(svg, clone);
    inlineUses(clone, svg);
    const rect = svg.getBoundingClientRect();
    let w = parseFloat(svg.getAttribute('width')) || Math.round(rect.width);
    let h = parseFloat(svg.getAttribute('height')) || Math.round(rect.height);
    if (!clone.getAttribute('viewBox') && w && h) clone.setAttribute('viewBox', `0 0 ${w} ${h}`);
    if (!clone.getAttribute('width') && w) clone.setAttribute('width', w);
    if (!clone.getAttribute('height') && h) clone.setAttribute('height', h);
    clone.removeAttribute('class');
    clone.removeAttribute('style');
    clone.setAttribute('xmlns', SVG_NS);
    if (clone.querySelector('[*|href]')) clone.setAttribute('xmlns:xlink', XLINK_NS);
    const color = getComputedStyle(svg).color;
    if (color) clone.setAttribute('color', color);
    const text = new XMLSerializer().serializeToString(clone);
    return { text, width: w, height: h };
  }

  function symbolToSvg(symbol) {
    const vb = symbol.getAttribute('viewBox') || '0 0 24 24';
    const parts = vb.split(/[\s,]+/).map(Number);
    const clone = symbol.cloneNode(true);
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('xmlns', SVG_NS);
    svg.setAttribute('viewBox', vb);
    svg.setAttribute('width', parts[2] || 24);
    svg.setAttribute('height', parts[3] || 24);
    for (const child of [...clone.childNodes]) svg.appendChild(child);
    return { text: new XMLSerializer().serializeToString(svg), width: parts[2] || 24, height: parts[3] || 24 };
  }

  // Is this svg just a hidden sprite container (only defs/symbols)?
  function isSpriteSheet(svg) {
    const kids = [...svg.children];
    return kids.length > 0 && kids.every(k => ['defs', 'symbol', 'style', 'title'].includes(k.tagName.toLowerCase())) && svg.querySelector('symbol');
  }

  window.__AG_SVG = { serialize, symbolToSvg, isSpriteSheet, hash };
})();
