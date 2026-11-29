import { useLayoutEffect, useRef, useState } from 'react'
import { motion, AnimatePresence, useScroll, useMotionValueEvent, useTransform } from 'motion/react'

const ease = [0.23, 1, 0.32, 1]

/* step 4: the same assets as the hero board */
const TILES = ['/demo/teal-bmw.webp', '/demo/diamond-black.webp', '/demo/diamond-mine.webp', '/demo/sneakers.webp', '/demo/abstract-blue.webp', '/demo/diamonds-poster.webp']

/* small Lucide-style glyphs for the video player (ISC) */
const Ico = {
  play: <path d="M7 5v14l11-7z" fill="currentColor" stroke="none" />,
  vol: <><path d="M11 5 6 9H3v6h3l5 4z" fill="currentColor" /><path d="M15.5 8.5a5 5 0 0 1 0 7M18.5 5.5a9 9 0 0 1 0 13" /></>,
  more: <><circle cx="12" cy="5" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="19" r="1.6" fill="currentColor" /></>,
}
const Glyph = ({ k }) => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{Ico[k]}</svg>

/* the extension popover's own icons (content/picker.js) */
const POP_ICONS = {
  copy: [2.2, <><rect x="9" y="9" width="11" height="11" rx="2.5" /><path d="M5 15V6a2 2 0 0 1 2-2h8" /></>],
  dl: [2.4, <path d="M12 4v11m0 0-4.5-4.5M12 15l4.5-4.5M5 20h14" />],
  ok: [2.6, <path d="m5 12.5 4.5 4.5L19 7.5" />],
  close: [2.4, <path d="M7 7l10 10M17 7 7 17" />],
}
const PopIcon = ({ k }) => <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth={POP_ICONS[k][0]} strokeLinecap="round" strokeLinejoin="round">{POP_ICONS[k][1]}</svg>

const Check = () => <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>

const BEATS = [
  { problem: 'Right-click is turned off.', fix: 'Alt + click still works.' },
  { problem: 'Shortcuts? Easy to forget.', fix: 'Hover. Click the gem.' },
  { problem: 'That video? No save button.', fix: 'Saved. Sound included.' },
  { problem: 'A page full of images? One by one.', fix: 'Drag a box. Get them all.' },
  { problem: 'Save, find, attach. Every time.', fix: 'Copy it. Paste it anywhere.' },
]

/* scroll position → which beat, and whether we're on its problem or its fix.
   `intro` is the share of the section given to the opening line (measured, see Story) */
function stageOf(v, intro) {
  if (v < intro) return { beat: -1, fixed: false }
  const span = (1 - intro) / BEATS.length
  const i = Math.min(BEATS.length - 1, Math.floor((v - intro) / span))
  const local = (v - intro - i * span) / span
  return { beat: i, fixed: local > 0.45 }
}

function Chip({ fixed, children }) {
  return (
    <motion.div className={`chip ${fixed ? 'ok' : ''}`} initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.98 }} transition={{ duration: 0.35, ease }}>
      {children}
    </motion.div>
  )
}

/* ---------- one self-contained scene per step ----------
   Each step owns its picture and overlays. Steps swap through a single AnimatePresence (mode="wait"),
   so the outgoing scene is fully gone before the next one fades in: nothing carries over. */

const fadeUp = { initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: 10, transition: { duration: 0.2 } } }
const keyDrop = { initial: { opacity: 0, y: -14 }, animate: { opacity: 1, y: [0, 0, 3] }, exit: { opacity: 0, y: -14, transition: { duration: 0.2 } } }
const menuIn = { initial: { opacity: 0, scale: 0.96 }, animate: { opacity: 1, scale: 1 }, exit: { opacity: 0, transition: { duration: 0.15 } } }

const Ping = ({ className = 'ping', delay = 0.25 }) => (
  <motion.span className={className} initial={{ scale: 0.6, opacity: 1 }} animate={{ scale: 2.4, opacity: 0 }} transition={{ duration: 0.8, ease: 'easeOut', delay }} />
)
const Pic = ({ src }) => <div className="pic"><img src={src} alt="" draggable="false" /></div>

/* 1 — right-click is blocked; Alt + click still works */
function SceneRightClick({ fixed }) {
  return (
    <>
      <Pic src="/demo/teal-bmw.webp" />
      <AnimatePresence>
        {!fixed && (
          <motion.div key="menu" className="menu" {...menuIn} transition={{ duration: 0.25, ease }}>
            <span>Back</span><span>Reload</span><hr /><span className="dead">Save image as…</span><span className="dead">Copy image</span>
          </motion.div>
        )}
        {fixed && <motion.div key="alt" className="alt-cap" {...keyDrop} transition={{ duration: 0.5, ease }}>⌥ alt</motion.div>}
        {fixed && <Ping key="ping" />}
      </AnimatePresence>
    </>
  )
}

/* 2 — shortcuts are easy to forget; hover and click the gem button */
function SceneButton({ fixed }) {
  return (
    <>
      <Pic src="/demo/sneakers.webp" />
      <AnimatePresence>
        {!fixed && (
          <motion.ul key="keys" className="chores shortcuts" {...fadeUp} transition={{ duration: 0.4, ease, delay: 0.1 }}>
            <li><kbd>⌥</kbd>+<kbd>click</kbd><span>save one</span></li>
            <li><kbd>⌥</kbd><kbd>⇧</kbd><kbd>A</kbd><span>save an area</span></li>
          </motion.ul>
        )}
        {fixed && (
          /* one timeline (≈2.4s): hover → gem button appears and spins → click → PickEm opens → download → ✓ */
          <motion.div key="click" className="scene-layer" initial={{ opacity: 1 }} exit={{ opacity: 0, transition: { duration: 0.2 } }}>
            {/* the gem button pops in solid (no fade), gets pressed, then goes away as PickEm opens */}
            <motion.span className="hb story-hb" initial={{ scale: 0 }} animate={{ scale: [0, 1.08, 1, 1, 0.86, 0] }} transition={{ duration: 1.1, ease: 'easeOut', times: [0, 0.18, 0.28, 0.7, 0.76, 0.86], delay: 0.25 }}>
              <span className="gem spin" />
            </motion.span>
            <motion.span className="ping gem-ping" initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: [0.6, 0.6, 2.2], opacity: [0, 1, 0] }} transition={{ duration: 1.6, times: [0, 0.66, 1], ease: 'easeOut' }} />
            <motion.div className="pop story-pop" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.25, ease, delay: 1.18 }}>
              <div className="hd">
                <div className="brand"><img src="/icon48.webp" alt="" /><span>PickEm</span><span className="count">1</span></div>
                <span className="pb icon"><PopIcon k="close" /></span>
              </div>
              <div className="list">
                <div className="row">
                  <div className="th"><img src="/demo/sneakers.webp" alt="" /></div>
                  <div className="meta"><div className="nm">sneakers.jpg</div><div className="sub">JPG · 1400×2100</div></div>
                  <div className="btns">
                    <span className="pb icon"><PopIcon k="copy" /></span>
                    <motion.span className="pb icon story-dl" initial={{ color: '#5a6070' }} animate={{ color: ['#5a6070', '#5a6070', '#07a5a0'] }} transition={{ duration: 2.05, times: [0, 0.97, 1] }}>
                      <motion.span className="ic" initial={{ opacity: 1 }} animate={{ opacity: [1, 1, 0] }} transition={{ duration: 2.05, times: [0, 0.97, 1] }}><PopIcon k="dl" /></motion.span>
                      <motion.span className="ic ic-over" initial={{ opacity: 0, scale: 0.5 }} animate={{ opacity: [0, 0, 1], scale: [0.5, 0.5, 1] }} transition={{ duration: 2.2, times: [0, 0.92, 1] }}><PopIcon k="ok" /></motion.span>
                    </motion.span>
                  </div>
                </div>
              </div>
            </motion.div>
            <span className="story-cursor" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24"><path d="M4 2.5 19 12l-6.6 1.4L9 19.8z" fill="#111" stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" /></svg>
            </span>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

/* 3 — the video's menu has no download; saved, sound included */
function SceneVideo({ fixed }) {
  return (
    <>
      <div className="pic video"><video src="/demo/diamonds.mp4" poster="/demo/diamonds-poster.webp" autoPlay muted loop playsInline /></div>
      <div className="player" aria-hidden="true">
        <Glyph k="play" />
        <span className="player-track"><i /></span>
        <span className="player-time">0:12 / 0:56</span>
        <Glyph k="vol" />
        <span className={`player-more ${!fixed ? 'open' : ''}`}><Glyph k="more" /></span>
      </div>
      <AnimatePresence>
        {!fixed && (
          <motion.div key="menu" className="menu player-menu" {...menuIn} transition={{ duration: 0.25, ease, delay: 0.15 }}>
            <span>Playback speed</span><span>Picture in picture</span><hr /><span className="dead">Download</span>
          </motion.div>
        )}
        {fixed && <Ping key="ping" delay={0.15} />}
        {fixed && (
          <motion.div key="sound" className="sound-badge" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10, transition: { duration: 0.2 } }} transition={{ duration: 0.4, ease, delay: 0.5 }}>
            <span className="sound-bars"><i /><i /><i /><i /></span>Sound on
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

/* 4 — a page full of images; one box, all of them */
function SceneGrid({ fixed }) {
  return (
    <div className="tile-grid">
      {TILES.map((src, i) => (
        <div key={src} className={`tile ${!fixed && i === 0 ? 'one' : ''}`}>
          <img src={src} alt="" draggable="false" />
          <AnimatePresence>
            {(fixed || i === 0) && (
              <motion.span key="check" className="tile-check" initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.4 }} transition={{ duration: 0.3, ease, delay: fixed ? 0.45 + i * 0.07 : 0.2 }}>
                <Check />
              </motion.span>
            )}
          </AnimatePresence>
        </div>
      ))}
      <AnimatePresence>
        {fixed && <motion.div key="sel" className="area-sel" initial={{ scaleX: 0, scaleY: 0 }} animate={{ scaleX: 1, scaleY: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.55, ease: [0.45, 0, 0.2, 1] }} />}
      </AnimatePresence>
    </div>
  )
}

/* 5 — save, find, attach; or ⌘V straight into the chat */
function SceneShare({ fixed }) {
  return (
    <>
      <Pic src="/demo/teal-bmw.webp" />
      <AnimatePresence>
        {!fixed && (
          <motion.ol key="chores" className="chores" {...fadeUp} transition={{ duration: 0.4, ease, delay: 0.1 }}>
            <li><b>1</b>Save it to Downloads</li>
            <li><b>2</b>Find the file</li>
            <li><b>3</b>Attach it to the chat</li>
          </motion.ol>
        )}
        {fixed && <motion.div key="cmdv" className="alt-cap" {...keyDrop} transition={{ duration: 0.5, ease }}>⌘ V</motion.div>}
        {fixed && (
          <motion.div key="bubble" className="bubble" initial={{ opacity: 0, y: 30, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10, transition: { duration: 0.2 } }} transition={{ duration: 0.5, ease, delay: 0.25 }}>
            <img className="bubble-pic" src="/demo/teal-bmw.webp" alt="" />
            <span>love this one 👀</span>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  )
}

const SCENES = [SceneRightClick, SceneButton, SceneVideo, SceneGrid, SceneShare]
const CHIPS = [
  ['This site blocks saving', 'teal-bmw.jpg — saved'],
  ['Which key was it again?', 'sneakers.jpg — saved'],
  ['No download option', 'diamonds.mp4 — saved, with sound'],
  ['Saving 1 of 6…', '6 files — saved'],
  ['3 steps to share one picture', 'Pasted as a real file'],
]

function Visual({ beat, fixed }) {
  const Scene = SCENES[beat]
  const chip = CHIPS[beat][fixed ? 1 : 0]
  return (
    <div className="visual">
      {/* caption pill sits above the picture */}
      <div className="chip-row">
        <AnimatePresence mode="wait">
          <Chip key={`${beat}-${fixed}`} fixed={fixed}>{chip}</Chip>
        </AnimatePresence>
      </div>
      <div className="visual-frame">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={beat} className="scene" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.22, ease }}>
            <Scene fixed={fixed} />
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  )
}

/* `handoff` (0→1) is the hero→story crossfade from App: the section pins as the hero starts fading,
   and the opening line comes in over that same stretch of scroll */
export default function Story({ handoff, handoffAt }) {
  const ref = useRef(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] })
  const { scrollY } = useScroll()
  const [stage, setStage] = useState({ beat: -1, fixed: false })

  // the opening line owns the first 1.7 screens of scroll: 0.6 crossfading in, 0.8 holding, 0.3 fading out
  const geo = useRef({ intro: 0.14, outStart: 0.1 })
  useLayoutEffect(() => {
    const measure = () => {
      const el = ref.current
      if (!el) return
      const vh = window.innerHeight, len = Math.max(1, el.offsetHeight - vh)
      geo.current = { intro: Math.min(0.5, (1.7 * vh) / len), outStart: Math.min(0.45, (1.4 * vh) / len) }
    }
    measure()
    addEventListener('resize', measure)
    return () => removeEventListener('resize', measure)
  }, [])

  useMotionValueEvent(scrollYProgress, 'change', (v) => {
    const s = stageOf(v, geo.current.intro)
    // compare against the latest state, not the one captured when this handler was made
    setStage((cur) => (s.beat === cur.beat && s.fixed === cur.fixed ? cur : s))
  })
  /* the opening line: in with the hero's fade-out (blurry → sharp), out as the first beat takes over.
     Computed in JS (not a range map) so Motion doesn't hand it to a native scroll timeline. */
  // one source (page scroll) for both halves, so the fade-in stays exactly in step with the hero's fade-out
  const introOpacity = useTransform(scrollY, (y) => {
    const el = ref.current
    if (!el) return 0
    const { intro, outStart } = geo.current
    const v = (y - el.offsetTop) / Math.max(1, el.offsetHeight - window.innerHeight)
    return Math.min(handoffAt(y), Math.min(1, Math.max(0, (intro - v) / (intro - outStart))))
  })
  const introFilter = useTransform(handoff, (p) => `blur(${((1 - p) * 16).toFixed(1)}px)`)
  /* progress line for the whole section: appears with "Saving things…" (same handoff as the line itself),
     fills from the start of the section to the end, fades out just before the section lets go */
  const storyV = (y) => {
    const el = ref.current
    return el ? (y - el.offsetTop) / Math.max(1, el.offsetHeight - window.innerHeight) : 0
  }
  const clamp01 = (n) => Math.min(1, Math.max(0, n))
  const barFill = useTransform(scrollY, (y) => clamp01(storyV(y)))
  const barOpacity = useTransform(scrollY, (y) => Math.min(handoffAt(y), clamp01((1 - storyV(y)) / 0.02)))
  const { beat, fixed } = stage
  const intro = beat < 0

  return (
    <section className="story" id="story" ref={ref} style={{ '--beats': BEATS.length }}>
      <div className="story-pin">
        {/* intro: one line, centered, nothing else; fades with scroll */}
        <motion.div className="intro wrap" style={{ opacity: introOpacity, filter: introFilter }} aria-hidden={!intro}>
          <h2>Saving things from the web is weirdly hard.</h2>
          <p className="hint">Keep scrolling</p>
        </motion.div>

        <motion.div className="wrap story-grid" initial={false} animate={{ opacity: intro ? 0 : 1 }} transition={{ duration: intro ? 0.18 : 0.5, ease }} aria-hidden={intro}>
          {/* left: words. The counter stays put; only the lines fade in place */}
          <div className="story-words">
            <span className="beat-num">0{Math.max(0, beat) + 1}<em>/0{BEATS.length}</em></span>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={`b${Math.max(0, beat)}`} className="beat" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, ease }}>
                <motion.h3 className="problem" initial={false} animate={{ opacity: fixed ? 0.4 : 1, scale: fixed ? 0.82 : 1 }} style={{ transformOrigin: '50% 50%' }} transition={{ duration: 0.45, ease }}>
                  <motion.span className="strike" initial={false} animate={{ backgroundSize: fixed ? '100% 0.08em' : '0% 0.08em' }} transition={{ duration: 0.45, ease }}>
                    {BEATS[Math.max(0, beat)].problem}
                  </motion.span>
                </motion.h3>
                <motion.h3 className="fix" initial={false} animate={{ opacity: fixed ? 1 : 0 }} transition={{ duration: 0.4, ease, delay: fixed ? 0.1 : 0 }}>
                  {BEATS[Math.max(0, beat)].fix}
                </motion.h3>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* right: the picture */}
          <div className="story-visual">
            <Visual beat={Math.max(0, beat)} fixed={!intro && fixed} />
          </div>
        </motion.div>

        <motion.div className="story-progress" style={{ opacity: barOpacity }} aria-hidden="true">
          <motion.i style={{ scaleX: barFill }} />
        </motion.div>
      </div>
    </section>
  )
}
