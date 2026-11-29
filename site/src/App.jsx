import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { motion, AnimatePresence, MotionConfig, useAnimationControls, useScroll, useTransform } from 'motion/react'
import Demo from './components/Demo.jsx'
import Story from './components/Story.jsx'
import Dock from './components/Dock.jsx'
import { goTo } from './components/goTo.js'
import { SwapLabel, useFlash } from './components/SwapLabel.jsx'
import { startLenis, lenis } from './lenis.js'

const ease = [0.23, 1, 0.32, 1]

function DownloadKey({ big }) {
  // the download itself happens in the browser; the label confirms it here
  const [sent, flash] = useFlash()
  return (
    <motion.a className={`hw-key primary ${big ? 'big' : ''}`} href="/pickem.zip" download whileTap={{ y: 3 }} onClick={flash}>
      <SwapLabel on={sent} idle="Download" done="✓ Downloading" />
    </motion.a>
  )
}

function Heading({ title, sub }) {
  return (
    <motion.div className="sec-head" initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.6 }} transition={{ duration: 0.6, ease }}>
      <h2>{title}</h2>
      {sub && <p>{sub}</p>}
    </motion.div>
  )
}

function CopyField({ text }) {
  const [copied, flash] = useFlash(1500)
  const copy = () => {
    try {
      navigator.clipboard.writeText(text).then(flash, () => {})
    } catch { /* clipboard unavailable */ }
  }
  return (
    <button type="button" className="copy-field" onClick={copy}>
      <code>{text}</code>
      <span className={`copy-btn ${copied ? 'ok' : ''}`}><SwapLabel on={copied} idle="Copy" done="✓ Copied" /></span>
    </button>
  )
}

const STEPS = [
  { t: 'Download it', d: 'Grab the file and unzip it. Keep the folder somewhere safe.' },
  { t: 'Open your extensions', d: 'Paste this into your address bar, then turn on Developer mode.', copy: 'chrome://extensions' },
  { t: 'Add PickEm', d: 'Click Load unpacked and choose the folder. That’s it.' },
]

const FAQ = [
  ['Is it free?', 'Yes. No account, no sign-up.'],
  ['Does it collect my data?', 'No. Everything stays on your computer.'],
  ['Which browsers does it work in?', 'Chrome, Arc, Brave and Edge.'],
]

function Faq() {
  const [open, setOpen] = useState(0)
  return (
    <div className="faq">
      {FAQ.map(([q, a], i) => (
        <div key={q} className={`plate ${open === i ? 'open' : ''}`}>
          <button type="button" className="plate-q" onClick={() => setOpen(open === i ? -1 : i)} aria-expanded={open === i}>
            <span>{q}</span>
            {/* outer span takes the press (scale), inner one the open/close rotation, so they never fight */}
            <span className="plate-press" aria-hidden="true">
              <motion.span className="plate-toggle" animate={{ rotate: open === i ? 45 : 0 }} transition={{ duration: 0.25, ease }}><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg></motion.span>
            </span>
          </button>
          <AnimatePresence initial={false}>
            {open === i && (
              <motion.div className="plate-a" initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.3, ease }}>
                <p>{a}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      ))}
    </div>
  )
}

/* hero entrance: everything resolves in place, out of a blur (no sliding).
   A gentler curve than the UI ease, so the focus pull reads as smooth rather than snappy. */
const easeSoft = [0.33, 1, 0.68, 1]
const blurIn = (blur, duration) => ({
  hide: { opacity: 0, filter: `blur(${blur}px)` },
  show: { opacity: 1, filter: 'blur(0px)', transition: { duration, ease: easeSoft } },
})
const rise = blurIn(10, 1.2)
const word = blurIn(14, 1.2)

export default function App() {
  useEffect(() => startLenis(), [])

  /* Back to top: land on the hero straight away (no other section flashes by), then let the hero
     rise into place from below, so it still reads as moving up the page. */
  const heroRise = useAnimationControls()
  const backToTop = (e) => {
    e.preventDefault()
    if (lenis) lenis.scrollTo(0, { immediate: true, force: true })
    else window.scrollTo({ top: 0, behavior: 'instant' })
    history.replaceState(null, '', location.pathname)
    heroRise.start({ y: ['22vh', '0vh'], opacity: [0, 1], transition: { duration: 0.9, ease: [0.22, 1, 0.36, 1] } })
  }

  /* Hero → story handoff. The hero scrolls only until its bottom edge is in view (not at all if it
     already fits), then sticks. If it had to scroll, it rests there for HOLD of a screen first, so the
     end of the demo isn't rushed. The next HANDOFF of a screen crossfades it out while the story's
     opening line fades in, blurry → sharp, in the same place. */
  const HANDOFF = 0.6
  const HOLD = 0.3
  const heroRef = useRef(null)
  const heroH = useRef(0)
  const [heroPx, setHeroPx] = useState(0)
  const [heroTall, setHeroTall] = useState(false)
  useLayoutEffect(() => {
    const el = heroRef.current
    if (!el) return
    const measure = () => { heroH.current = el.offsetHeight; setHeroPx(el.offsetHeight); setHeroTall(el.offsetHeight > window.innerHeight) }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    addEventListener('resize', measure)
    return () => { ro.disconnect(); removeEventListener('resize', measure) }
  }, [])
  const { scrollY } = useScroll()
  const handoffAt = useRef((y) => {
    const vh = window.innerHeight
    const tall = heroH.current > vh
    const start = tall ? heroH.current - vh + HOLD * vh : 0
    return Math.min(1, Math.max(0, (y - start) / (HANDOFF * vh)))
  }).current
  const handoff = useTransform(scrollY, handoffAt)
  const heroOpacity = useTransform(handoff, (p) => 1 - p)
  const heroFilter = useTransform(handoff, (p) => `blur(${(p * 10).toFixed(1)}px)`)
  const heroPointer = useTransform(handoff, (p) => (p > 0.9 ? 'none' : 'auto'))

  return (
    <MotionConfig reducedMotion="user">
      <Dock />

      <div className="hero-zone" style={{ '--hero-h': heroPx ? `${heroPx}px` : '100svh', '--hero-hold': heroTall ? `${HOLD * 100}svh` : '0px' }}>
      <motion.header className="hero" id="top" ref={heroRef} style={{ opacity: heroOpacity, filter: heroFilter, pointerEvents: heroPointer }}>
        <motion.div className="wrap" animate={heroRise}>
          {/* media first, words underneath */}
          <motion.div className="hero-device" initial={{ opacity: 0, filter: 'blur(18px)' }} animate={{ opacity: 1, filter: 'blur(0px)' }} transition={{ duration: 1.4, ease: easeSoft, delay: 0.1 }}>
            <Demo />
          </motion.div>

          <motion.div className="hero-copy" initial="hide" animate="show" variants={{ show: { transition: { delayChildren: 0.55, staggerChildren: 0.22 } } }}>
            <h1>
              <motion.span className="w" variants={word}>The web is full&nbsp;</motion.span>
              <motion.span className="w" variants={word}>of gems.</motion.span>
              <motion.span className="w accent" variants={word}>PickEm.</motion.span>
            </h1>
            <motion.p className="lede" variants={rise}>
              The easiest way to keep any image or video you find online.
            </motion.p>
          </motion.div>
        </motion.div>

        {/* scroll cue: fades out with the hero */}
        <motion.div className="scroll-cue" aria-hidden="true" initial={{ opacity: 0, filter: 'blur(6px)' }} animate={{ opacity: 1, filter: 'blur(0px)' }} transition={{ duration: 1, ease: easeSoft, delay: 1.9 }}>
          <span className="scroll-mouse"><i /></span>
          <span className="scroll-label">Scroll to see more</span>
        </motion.div>
      </motion.header>
      </div>

      <Story handoff={handoff} handoffAt={handoffAt} />

      <main className="wrap">
        <section id="install">
          <Heading title="Ready in a minute." />
          <div className="steps">
            {STEPS.map((s, i) => (
              <motion.div key={s.t} className="step" initial={{ opacity: 0, y: 24 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.5 }} transition={{ duration: 0.5, ease, delay: i * 0.12 }}>
                <div className="step-top">
                  <span className="step-num">0{i + 1}</span>
                </div>
                <h3>{s.t}</h3>
                <p>{s.d}</p>
                {s.copy && <CopyField text={s.copy} />}
              </motion.div>
            ))}
          </div>
          <motion.p className="mac-note" initial={{ opacity: 0, y: 12 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.8 }} transition={{ duration: 0.5, ease, delay: 0.3 }}>
            <span className="boxed">Optional</span>
            <span>On a Mac? Add the small helper so GIFs and videos paste as real files. The steps are in the README inside the folder.</span>
          </motion.p>
        </section>

        <section id="faq">
          <Heading title="Questions." />
          <Faq />
        </section>

        <motion.div className="final" initial={{ opacity: 0, y: 40 }} whileInView={{ opacity: 1, y: 0 }} viewport={{ once: true, amount: 0.5 }} transition={{ duration: 0.7, ease }}>
          <h2>Gotta <span>PickEm</span> All.</h2>
          <DownloadKey big />
          <a className="to-top" href="#top" onClick={backToTop}>
            <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" /></svg>
            Back to top
          </a>
        </motion.div>
      </main>

      <footer className="foot">
        <div className="wrap foot-in">
          <span className="foot-meta">Made by <span className="foot-seal" aria-hidden="true" /><a href="https://pambudi.xyz">Pambudi</a></span>
          <p className="credits">
            Demo images: <a href="https://unsplash.com/photos/vXwbsSohY9I">Romain Water</a>, <a href="https://unsplash.com/photos/7HwNaKAFAsw">A Chosen Soul</a>, <a href="https://unsplash.com/photos/b9ew1hC3ijo">atelierbyvineeth</a>, <a href="https://unsplash.com/photos/knld0quVNGE">Steve A Johnson</a> and <a href="https://unsplash.com/photos/CdEhjEF1C4M">Chinigraphy</a> on Unsplash.
            Video: <a href="https://www.pexels.com/video/close-up-shot-of-diamonds-855854/">Pixabay</a> on Pexels.
            GIF: <a href="https://giphy.com/gifs/simpsons-diamond-mining-mW8AagawqElzCm4cSK">The Simpsons</a> via GIPHY.
            Icons: <a href="https://lucide.dev">Lucide</a>.
          </p>
        </div>
      </footer>
    </MotionConfig>
  )
}
