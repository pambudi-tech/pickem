import { useState } from 'react'
import { motion, AnimatePresence, MotionConfig } from 'motion/react'
import Demo from './components/Demo.jsx'
import Story from './components/Story.jsx'
import Dock from './components/Dock.jsx'
import { goTo } from './components/goTo.js'

const ease = [0.23, 1, 0.32, 1]

function DownloadKey({ big }) {
  return (
    <motion.a className={`hw-key primary ${big ? 'big' : ''}`} href="/pickem.zip" download whileTap={{ y: 3 }}>
      Download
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
  const [copied, setCopied] = useState(false)
  const copy = () => {
    try {
      navigator.clipboard.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }, () => {})
    } catch { /* clipboard unavailable */ }
  }
  return (
    <button type="button" className="copy-field" onClick={copy}>
      <code>{text}</code>
      <span className="copy-btn">{copied ? 'Copied' : 'Copy'}</span>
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
            <motion.span className="plate-toggle" animate={{ rotate: open === i ? 45 : 0 }} transition={{ duration: 0.25, ease }} aria-hidden="true"><svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg></motion.span>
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

const rise = { hide: { opacity: 0, y: 12 }, show: { opacity: 1, y: 0, transition: { duration: 0.6, ease } } }
const word = { hide: { opacity: 0, y: '0.6em' }, show: { opacity: 1, y: 0, transition: { duration: 0.6, ease } } }

export default function App() {
  return (
    <MotionConfig reducedMotion="user">
      <Dock />

      <header className="hero" id="top">
        <div className="wrap">
          <motion.div className="hero-copy" initial="hide" animate="show" variants={{ show: { transition: { staggerChildren: 0.22 } } }}>
            <h1>
              <motion.span className="w" variants={word}>Saw it.&nbsp;</motion.span>
              <motion.span className="w" variants={word}>Want it.&nbsp;</motion.span>
              <motion.span className="w accent" variants={word}>PickEm.</motion.span>
            </h1>
            <motion.p className="lede" variants={rise}>
              The easiest way to keep any image or video you find online.
            </motion.p>
          </motion.div>

          <motion.div className="hero-device" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.9, ease, delay: 0.4 }}>
            <Demo />
          </motion.div>
        </div>
      </header>

      <Story />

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
          <h2>Stop screenshotting.<br /><span>Start picking.</span></h2>
          <DownloadKey big />
        </motion.div>
      </main>

      <footer className="foot">
        <div className="wrap foot-in">
          <span className="engrave big">pickem</span>
          <span className="foot-meta">Made by <a href="https://pambudi.xyz">Pambudi</a></span>
        </div>
      </footer>
      <p className="credits">
        Demo images: <a href="https://unsplash.com/photos/ibikgDapcp4">Sven Pieren</a>, <a href="https://unsplash.com/photos/f2DL8oI-7N8">Takashi Watanabe</a>, <a href="https://unsplash.com/photos/Mc2vQZK6FH0">Thimo van Leeuwen</a>, <a href="https://unsplash.com/photos/iXHdGk8JVYU">Martin Péchy</a> and <a href="https://unsplash.com/photos/NxbuURLQqp8">Plufow Le Studio</a> on Unsplash.
        Video: <a href="https://www.pexels.com/video/night-in-city-12282674/">Vladyslav Huivyk</a> on Pexels.
        GIF: <a href="https://commons.wikimedia.org/wiki/File:Newtons_cradle_animation_book_2.gif">DemonDeLuxe</a>, <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>.
        Icons: <a href="https://lucide.dev">Lucide</a>.
      </p>
    </MotionConfig>
  )
}
