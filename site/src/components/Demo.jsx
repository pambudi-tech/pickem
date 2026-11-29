import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { motion, AnimatePresence, useInView, useReducedMotion } from 'motion/react'

/* The demo is drawn on a fixed 960×600 stage and scaled to fit its screen. */
const W = 960
const H = 600
const POP_W = 332

/* ---------- timeline ---------- */
const PHASES = [
  // 01 Alt + click
  ['aIdle', 700], ['aMove', 850], ['aClick', 380], ['aPop', 1000], ['aToDl', 650], ['aDl', 1500], ['aClose', 450],
  // 02 Hover button
  ['bMove', 850], ['bHover', 650], ['bToBtn', 550], ['bClick', 350], ['bPop', 1000], ['bToDl', 600], ['bDl', 1600], ['bClose', 450],
  // 03 Right-click
  ['cMove', 800], ['cMenu', 650], ['cToItem', 600], ['cClick', 350], ['cPop', 1000], ['cToCopy', 600], ['cCopy', 1300], ['cClose', 450],
  // 04 Area
  ['dKeys', 1000], ['dOverlay', 500], ['dStart', 550], ['dDrag', 1100], ['dPop', 1100], ['dToAll', 600], ['dDl', 1800], ['reset', 600],
]
const I = Object.fromEntries(PHASES.map(([n], i) => [n, i]))
const inRange = (p, a, b) => p >= I[a] && p <= I[b]

const CHAPTERS = [
  { key: 'ALT+CLICK', start: I.aIdle, caption: 'Hold Alt and click anything' },
  { key: 'BUTTON', start: I.bMove, caption: 'Or press the little PickEm button on any image or video' },
  { key: 'RIGHT-CLICK', start: I.cMove, caption: 'Or right-click and choose Pick asset' },
  { key: 'AREA', start: I.dKeys, caption: 'Want more? Drag a box around it' },
]

/* ---------- a board of assets: photo, video, icons, GIF, poster, photos ---------- */
const PAGE = [
  { id: 'hero', a: 'sun', x: 24, y: 24, w: 560, h: 320 },
  { id: 'reel', a: 'video', x: 600, y: 24, w: 336, h: 196 },
  { id: 'icons', a: 'icons', x: 600, y: 236, w: 336, h: 108 },
  { id: 't1', a: 'sky', x: 24, y: 360, w: 216, h: 216 },
  { id: 't2', a: 'gif', x: 256, y: 360, w: 216, h: 216 },
  { id: 't3', a: 'font', x: 488, y: 360, w: 216, h: 216 },
  { id: 't4', a: 'leaf', x: 720, y: 360, w: 216, h: 216 },
]

/* ---------- popovers (rows mirror what PickEm lists) ---------- */
const POPS = {
  a: { at: { x: 300, y: 180 }, title: 2, rows: [
    { a: 'sun', nm: 'ridges.jpg', sub: 'JPG · 1600×1068', btns: ['copy', 'dl'] },
    { a: 'grain', nm: 'paper-overlay.jpg', sub: 'JPG · 1600×900', btns: ['copy', 'dl'] },
  ] },
  b: { at: { x: 908, y: 52 }, title: 2, rows: [
    { a: 'video', nm: 'Night in the city', sub: 'MP4', btns: ['open', 'copy', 'dl'] },
    { a: 'sky', nm: 'city-poster.jpg', sub: 'JPG · 1600×1067', btns: ['copy', 'dl'] },
  ] },
  c: { at: { x: 364, y: 468 }, title: 1, rows: [
    { a: 'gif', nm: 'cradle.gif', sub: 'GIF · 480×360', btns: ['copy', 'dl'] },
  ] },
  d: { at: { x: 920, y: 352 }, title: 4, rows: [
    { a: 'sky', nm: 'city-night.jpg', sub: 'JPG · 1600×1067', btns: ['copy', 'dl'] },
    { a: 'gif', nm: 'cradle.gif', sub: 'GIF · 480×360', btns: ['copy', 'dl'] },
    { a: 'font', nm: 'type-poster.jpg', sub: 'JPG · 1600×2443', btns: ['copy', 'dl'] },
    { a: 'leaf', nm: 'leaf.jpg', sub: 'JPG · 1600×1067', btns: ['copy', 'dl'] },
  ] },
}
const HD = 49, ROW = 63
const popBox = (k) => {
  const { at, rows } = POPS[k]
  const h = HD + 12 + rows.length * ROW
  return { left: Math.max(8, Math.min(at.x + 12, W - POP_W - 8)), top: Math.max(8, Math.min(at.y + 12, H - h - 8)), h }
}
const btnAt = (k, row, i) => {
  const b = popBox(k), n = POPS[k].rows[row].btns.length
  return { x: b.left + POP_W - 12 - 14 - (n - 1 - i) * 34, y: b.top + HD + 4 + row * ROW + 31 }
}
const allBtn = (k) => { const b = popBox(k); return { x: b.left + POP_W - 10 - 28 - 8 - 52, y: b.top + 24 } }

/* hover pebble sits in the video's top-right corner */
const PEBBLE = { x: 600 + 336 - 28, y: 24 + 28 }
/* context menu: opens upward from the click point, like a real menu near the bottom edge */
const MENU = { x: 368, y: 468 - 172 }
const MENU_ITEMS = ['Back', 'Reload', '-', 'Save image as…', 'Copy image', '-', 'Pick asset']
const pickItemY = MENU.y + 6 + 4 * 28 + 2 * 9 + 14
/* area drag: around the bottom row */
const AREA_FROM = { x: 12, y: 348 }, AREA_TO = { x: 948, y: 588 }

function cursorFor(p) {
  if (p <= I.aIdle) return { x: 700, y: 520 }
  if (p <= I.aPop) return POPS.a.at
  if (p <= I.aDl) return btnAt('a', 0, 1)
  if (p === I.aClose) return { x: 520, y: 300 }
  if (p === I.bMove) return { x: 740, y: 140 }
  if (p === I.bHover) return { x: 770, y: 120 }
  if (p <= I.bClick) return PEBBLE
  if (p === I.bPop) return { x: PEBBLE.x - 6, y: PEBBLE.y + 6 }
  if (p <= I.bDl) return btnAt('b', 0, 2)
  if (p === I.bClose) return { x: 560, y: 300 }
  if (p <= I.cMenu) return POPS.c.at
  if (p <= I.cClick) return { x: MENU.x + 60, y: pickItemY }
  if (p === I.cPop) return { x: MENU.x + 60, y: pickItemY }
  if (p <= I.cCopy) return btnAt('c', 0, 0)
  if (p === I.cClose) return { x: 480, y: 280 }
  if (p <= I.dOverlay) return { x: 480, y: 280 }
  if (p === I.dStart) return AREA_FROM
  if (p <= I.dPop) return AREA_TO
  if (p <= I.dDl) return allBtn('d')
  return { x: 700, y: 520 }
}
const CLICKS = { [I.aClick]: 0, [I.aDl]: 0, [I.bClick]: 0, [I.bDl]: 0, [I.cClick]: 0, [I.cCopy]: 0, [I.dDl]: 0 }

/* ---------- small pieces ---------- */
/* real assets (see site/public/demo and the footer credits) */
const SRC = { sun: '/demo/ridges.jpg', sky: '/demo/city.jpg', gif: '/demo/cradle.gif', font: '/demo/poster.jpg', leaf: '/demo/leaf.jpg', grain: '/demo/paper.jpg' }

/* Lucide icons (ISC licence), drawn as the page's icon set */
const IconSet = () => (
  <span className="icons-row">
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21" /></svg>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" /><circle cx="12" cy="13" r="3" /></svg>
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" /></svg>
  </span>
)

function Asset({ kind }) {
  return (
    <div className={`asset a-${kind}`}>
      {SRC[kind] && <img src={SRC[kind]} alt="" loading="lazy" draggable="false" />}
      {kind === 'video' && <video src="/demo/city.mp4" poster="/demo/city.jpg" autoPlay muted loop playsInline />}
      {kind === 'icons' && <IconSet />}
    </div>
  )
}

/* exact icons from content/picker.js */
const ICON = {
  copy: { w: 2.2, el: <><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></> },
  dl: { w: 2.4, el: <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14" /> },
  open: { w: 2.2, el: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /> },
  ok: { w: 2.6, el: <path d="m5 12.5 4.5 4.5L19 7.5" /> },
  area: { w: 2.2, el: <path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3" /> },
  close: { w: 2.4, el: <path d="M7 7l10 10M17 7 7 17" /> },
}
const Svg = ({ d }) => <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth={ICON[d].w} strokeLinecap="round" strokeLinejoin="round">{ICON[d].el}</svg>

function PopBtn({ icon, state }) {
  // state: undefined | 'busy' | 'done'
  return (
    <span className={`pb icon ${state === 'done' ? 'ok' : ''} ${state === 'busy' ? 'busy' : ''}`}>
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span key={state === 'done' ? 'ok' : state === 'busy' ? `${icon}-busy` : icon} className="ic" initial={{ opacity: 0, scale: 0.5, filter: 'blur(2px)' }} animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }} exit={{ opacity: 0, scale: 0.5, filter: 'blur(2px)' }} transition={{ duration: 0.16 }}>
          {state === 'busy' && icon === 'dl' ? (
            /* DL_ANIM from content/picker.js: the arrow keeps dropping into the tray */
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><g className="drop-g"><path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5" /></g><path d="M5 20h14" /></svg>
          ) : <Svg d={state === 'done' ? 'ok' : icon} />}
        </motion.span>
      </AnimatePresence>
      {state === 'busy' && (
        <svg className="ring" viewBox="0 0 36 36"><circle className="bg" cx="18" cy="18" r="17" /><motion.circle className="fg" cx="18" cy="18" r="17" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1, ease: [0.4, 0, 0.2, 1] }} /></svg>
      )}
    </span>
  )
}

function Popover({ k, label, busy, allState }) {
  const { at, rows, title } = POPS[k]
  const b = popBox(k)
  return (
    <motion.div
      className="pop"
      style={{ left: b.left, top: b.top, width: POP_W, transformOrigin: `${at.x - b.left}px ${at.y - b.top}px` }}
      initial={{ opacity: 0, scale: 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.12 } }}
      transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
    >
      <div className="hd">
        <div className="brand"><img src="/icon48.png" alt="" /><span>PickEm</span><span className="count">{title}</span></div>
        <span className="pb icon"><Svg d="area" /></span>
        {rows.length > 1 && (
          <span className={`pb pri ${allState ? 'pressed' : ''}`}>
            <Svg d="dl" />Download all
          </span>
        )}
        <span className="pb icon"><Svg d="close" /></span>
      </div>
      <div className="list">
        {rows.map((r, ri) => (
          <motion.div key={r.nm} className="row" initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.08 + ri * 0.06, duration: 0.25 }}>
            <div className="th"><Asset kind={r.a} /></div>
            <div className="meta"><div className="nm">{r.nm}</div><div className="sub">{r.sub}</div></div>
            <div className="btns">
              {r.btns.map((ic, bi) => <PopBtn key={ic} icon={ic} state={busy && busy.row === ri && busy.btn === bi ? busy.state : undefined} />)}
            </div>
          </motion.div>
        ))}
      </div>
    </motion.div>
  )
}

function Keycaps({ keys, pressed }) {
  return (
    <motion.div className="keycaps" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 16 }} transition={{ type: 'spring', stiffness: 420, damping: 28 }}>
      {keys.map((k, i) => (
        <motion.span key={k} className="kc" animate={{ y: pressed ? 3 : 0, boxShadow: pressed ? 'inset 0 1px 0 #fff, 0 0 0 1px rgba(0,0,0,.16), 0 0 0 #b9bcc2' : 'inset 0 1px 0 #fff, 0 0 0 1px rgba(0,0,0,.16), 0 3px 0 #b9bcc2' }} transition={{ delay: pressed ? i * 0.08 : 0, duration: 0.12 }}>
          {k}
        </motion.span>
      ))}
    </motion.div>
  )
}

/* ---------- the demo ---------- */
export default function Demo() {
  const reduce = useReducedMotion()
  const wrapRef = useRef(null)
  const inView = useInView(wrapRef, { amount: 0.25 })
  const [boxW, setBoxW] = useState(W)
  const [p, setP] = useState(reduce ? I.dPop : 0)

  useLayoutEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setBoxW(e.contentRect.width))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useEffect(() => {
    if (reduce || !inView) return
    const t = setTimeout(() => setP((x) => (x + 1) % PHASES.length), PHASES[p][1])
    return () => clearTimeout(t)
  }, [p, reduce, inView])

  const cur = cursorFor(p)
  const chapter = CHAPTERS.reduce((acc, c, i) => (p >= c.start ? i : acc), 0)
  const clickDelay = CLICKS[p]
  const crosshair = inRange(p, 'dOverlay', 'dDrag')

  const dlState = (startName, doneAfter) => (p === I[startName] ? 'busy' : p > I[startName] && p <= I[doneAfter] ? 'done' : undefined)
  const flashAt = p === I.aClick ? POPS.a.at : p === I.bClick ? PEBBLE : p === I.cClick ? { x: MENU.x + 60, y: pickItemY } : null

  const dragging = inRange(p, 'dDrag', 'dDrag')
  const areaShown = inRange(p, 'dStart', 'dDrag')

  /* on phones the whole 960×600 board would shrink to ~⅓ and the popovers become unreadable,
     so the screen gets taller (4:3) and a camera zooms in and follows the action instead */
  const scale = boxW / W
  const narrow = boxW < 520
  const zoom = narrow ? scale * 1.6 : scale
  const viewH = narrow ? Math.round(boxW * 0.75) : H * scale
  const shownPop = ['a', 'b', 'c', 'd'].find((k) => inRange(p, `${k}Pop`, k === 'c' ? 'cCopy' : `${k}Dl`))
  const focus = !narrow ? null
    : shownPop ? (() => { const b = popBox(shownPop); return { x: b.left + POP_W / 2, y: b.top + b.h / 2 } })()
    : inRange(p, 'cMenu', 'cClick') ? { x: MENU.x + 105, y: MENU.y + 90 }
    : inRange(p, 'dKeys', 'dOverlay') ? { x: 480, y: 225 }
    : cur
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
  const cam = focus
    ? { x: clamp(boxW / 2 - focus.x * zoom, boxW - W * zoom, 0), y: clamp(viewH / 2 - focus.y * zoom, viewH - H * zoom, 0) }
    : { x: 0, y: 0 }

  return (
    <div className="device-wrap">
      <div className="device">
        <div className="keys" role="group" aria-label="Demo chapters">
          {CHAPTERS.map((c, i) => (
            <button key={c.key} type="button" className={`key ${i === chapter ? 'active' : ''}`} onClick={() => setP(c.start)} aria-pressed={i === chapter}>
              <span className="key-num">0{i + 1}</span>
              <span className="key-label">{c.key}</span>
            </button>
          ))}
        </div>

        <div className="device-mid">
          <div className="grille" aria-hidden="true" />
          <div className="lcd-pill">
            <AnimatePresence mode="wait">
              <motion.span key={chapter} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.25 }}>
                {CHAPTERS[chapter].caption}
              </motion.span>
            </AnimatePresence>
          </div>
          <div className="grille" aria-hidden="true" />
        </div>

        <div className="screen">
          <div className="stage-fit" ref={wrapRef} style={{ height: viewH }}>
            <motion.div className="stage" style={{ width: W, height: H, scale: zoom, transformOrigin: '0 0' }} initial={false} animate={{ opacity: p === I.reset ? 0 : 1, x: cam.x, y: cam.y }} transition={{ opacity: { duration: 0.4 }, x: { duration: 0.7, ease: [0.45, 0, 0.2, 1] }, y: { duration: 0.7, ease: [0.45, 0, 0.2, 1] } }} aria-hidden="true">
              {/* the asset board */}
              <div className="page">
                {PAGE.map((el) => (
                  <div key={el.id} className="page-el" style={{ left: el.x, top: el.y, width: el.w, height: el.h }}>
                    <Asset kind={el.a} />
                  </div>
                ))}
              </div>

              {/* 02 hover pebble */}
              <AnimatePresence>
                {inRange(p, 'bHover', 'bClick') && (
                  <motion.span className="hb" style={{ left: PEBBLE.x - 18, top: PEBBLE.y - 18 }} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: p === I.bClick ? 0.94 : 1 }} exit={{ opacity: 0, scale: 0.9 }} transition={{ duration: 0.15 }}>
                    <span className="gem" />
                  </motion.span>
                )}
              </AnimatePresence>

              {/* 03 context menu */}
              <AnimatePresence>
                {inRange(p, 'cMenu', 'cClick') && (
                  <motion.div className="ctx" style={{ left: MENU.x, top: MENU.y }} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.08 } }} transition={{ duration: 0.08 }}>
                    {MENU_ITEMS.map((m, i) => m === '-' ? <hr key={i} /> : (
                      <div key={i} className={`ctx-item ${m === 'Pick asset' ? 'pick' : ''} ${m === 'Pick asset' && p >= I.cToItem ? 'hl' : ''}`}>
                        {m === 'Pick asset' && <img src="/logo.png" alt="" />}{m}
                      </div>
                    ))}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* 04 area overlay */}
              <AnimatePresence>
                {inRange(p, 'dOverlay', 'dDrag') && (
                  <motion.div className="ov" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
                    <div className="tip">Drag to select an area · Esc to cancel</div>
                  </motion.div>
                )}
              </AnimatePresence>
              {areaShown && (
                <motion.div
                  className="sel"
                  style={{ left: AREA_FROM.x, top: AREA_FROM.y }}
                  initial={{ width: 0, height: 0 }}
                  animate={dragging || p > I.dDrag ? { width: AREA_TO.x - AREA_FROM.x, height: AREA_TO.y - AREA_FROM.y } : { width: 0, height: 0 }}
                  transition={{ duration: 0.55, ease: [0.45, 0, 0.2, 1] }}
                />
              )}

              {/* popovers */}
              <AnimatePresence>
                {inRange(p, 'aPop', 'aDl') && <Popover key="a" k="a" label="PickEm" busy={{ row: 0, btn: 1, state: dlState('aDl', 'aDl') }} />}
                {inRange(p, 'bPop', 'bDl') && <Popover key="b" k="b" label="PickEm" busy={{ row: 0, btn: 2, state: dlState('bDl', 'bDl') }} />}
                {inRange(p, 'cPop', 'cCopy') && <Popover key="c" k="c" label="PickEm" busy={{ row: 0, btn: 0, state: p === I.cCopy ? 'done' : undefined }} />}
                {inRange(p, 'dPop', 'dDl') && <Popover key="d" k="d" allState={p === I.dDl ? 'busy' : undefined} />}
              </AnimatePresence>

              {/* click flash */}
              <AnimatePresence>
                {flashAt && <motion.span key={`f${p}`} className="flash" style={{ left: flashAt.x, top: flashAt.y }} initial={{ scale: 1, opacity: 1 }} animate={{ scale: 2.2, opacity: 0 }} transition={{ duration: 0.5, ease: 'easeOut' }} />}
              </AnimatePresence>

              {/* cursor */}
              <motion.div className="cursor" initial={false} animate={{ x: cur.x, y: cur.y }} transition={{ duration: p === I.dDrag ? 0.55 : 0.6, ease: [0.45, 0, 0.2, 1] }}>
                {crosshair ? (
                  <svg width="22" height="22" viewBox="-11 -11 22 22" className="cross"><path d="M0-9v18M-9 0h18" stroke="#111" strokeWidth="1.6" /><path d="M0-9v18M-9 0h18" stroke="#fff" strokeWidth="0.6" /></svg>
                ) : (
                  <motion.svg key={`c${p}`} width="22" height="22" viewBox="0 0 24 24" animate={clickDelay !== undefined ? { scale: [1, 0.8, 1] } : { scale: 1 }} transition={{ duration: 0.22, delay: clickDelay ?? 0 }}>
                    <path d="M4 2.5 19 12l-6.6 1.4L9 19.8z" fill="#111" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
                  </motion.svg>
                )}
              </motion.div>
            </motion.div>

            {/* keys being held: pinned to the screen's corner (outside the camera) so they stay in view */}
            <div className="keycaps-anchor" style={{ left: 24 * zoom, bottom: 22 * zoom, transform: `scale(${zoom})` }} aria-hidden="true">
              <AnimatePresence>
                {inRange(p, 'aMove', 'aPop') && <Keycaps key="alt" keys={['⌥ alt']} pressed={p >= I.aClick} />}
                {inRange(p, 'dKeys', 'dOverlay') && <Keycaps key="area" keys={['⌥ alt', '⇧ shift', 'A']} pressed={p >= I.dKeys} />}
              </AnimatePresence>
            </div>
          </div>
          <div className="glare" aria-hidden="true" />
        </div>

        <div className="device-foot">
          <span className="engrave">pickem 01</span>
          <span className="boxed">v1.0</span>
        </div>
      </div>
    </div>
  )
}
