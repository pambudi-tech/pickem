import { useRef, useState } from 'react'
import { motion, AnimatePresence, useScroll, useMotionValueEvent, useTransform } from 'motion/react'

const ease = [0.23, 1, 0.32, 1]

const BEATS = [
  { problem: 'Right-click is turned off.', fix: 'Alt + click still works.' },
  { problem: 'You saved it. It’s tiny.', fix: 'PickEm gets the full size.' },
  { problem: 'That video? No save button.', fix: 'Saved. Sound included.' },
  { problem: 'So you screenshot it. Meh.', fix: 'Copy it. Paste it anywhere.' },
]

/* scroll position → which beat, and whether we're on its problem or its fix */
const INTRO = 0.1
const SPAN = (1 - INTRO) / BEATS.length
function stageOf(v) {
  if (v < INTRO) return { beat: -1, fixed: false }
  const i = Math.min(BEATS.length - 1, Math.floor((v - INTRO) / SPAN))
  const local = (v - INTRO - i * SPAN) / SPAN
  return { beat: i, fixed: local > 0.45 }
}

function Chip({ fixed, children }) {
  return (
    <motion.div className={`chip ${fixed ? 'ok' : ''}`} initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -8, scale: 0.98 }} transition={{ duration: 0.35, ease }}>
      {children}
    </motion.div>
  )
}

function Visual({ beat, fixed }) {
  const isVideo = beat === 2
  const tiny = beat === 1 && !fixed
  const cropped = beat === 3 && !fixed
  const key = `${beat}-${fixed}`

  return (
    <div className="visual">
      <div className="visual-frame">
        {/* the picture */}
        <motion.div
          className={`pic ${isVideo ? 'video' : ''}`}
          initial={false}
          animate={{
            scale: tiny ? 0.34 : cropped ? 1.18 : 1,
            filter: tiny ? 'blur(5px)' : cropped ? 'blur(1.2px)' : 'blur(0px)',
            x: cropped ? 30 : 0,
            y: cropped ? -16 : 0,
          }}
          transition={{ duration: 0.7, ease }}
        >
          {isVideo ? <video src="/demo/city.mp4" poster="/demo/city.jpg" autoPlay muted loop playsInline /> : <img src="/demo/ridges.jpg" alt="" draggable="false" />}
        </motion.div>

        {/* screenshot crop marks */}
        <AnimatePresence>
          {cropped && (
            <motion.div className="crop" initial={{ opacity: 0, scale: 1.08 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.4, ease }}>
              <i /><i /><i /><i />
            </motion.div>
          )}
        </AnimatePresence>

        {/* right-click menu with saving switched off */}
        <AnimatePresence>
          {beat === 0 && !fixed && (
            <motion.div className="menu" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, transition: { duration: 0.15 } }} transition={{ duration: 0.25, ease }}>
              <span>Back</span><span>Reload</span><hr /><span className="dead">Save image as…</span><span className="dead">Copy image</span>
            </motion.div>
          )}
        </AnimatePresence>

        {/* holding Alt */}
        <AnimatePresence>
          {beat === 0 && fixed && (
            <motion.div className="alt-cap" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: [0, 0, 3] }} exit={{ opacity: 0, y: 14 }} transition={{ duration: 0.5, ease }}>
              ⌥ alt
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {beat === 0 && fixed && (
            <motion.span className="ping" initial={{ scale: 0.6, opacity: 1 }} animate={{ scale: 2.4, opacity: 0 }} transition={{ duration: 0.8, ease: 'easeOut', delay: 0.25 }} />
          )}
        </AnimatePresence>

        {/* pasted into a chat */}
        <AnimatePresence>
          {beat === 3 && fixed && (
            <motion.div className="bubble" initial={{ opacity: 0, y: 30, scale: 0.9 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 10 }} transition={{ duration: 0.5, ease }}>
              <img className="bubble-pic" src="/demo/ridges.jpg" alt="" />
              <span>love this one 👀</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <div className="chip-row">
        <AnimatePresence mode="wait">
          {beat === 0 && !fixed && <Chip key={key}>This site blocks saving</Chip>}
          {beat === 0 && fixed && <Chip key={key} fixed>ridges.jpg — saved</Chip>}
          {beat === 1 && !fixed && <Chip key={key}>240 × 160</Chip>}
          {beat === 1 && fixed && <Chip key={key} fixed>1600 × 1068 — full size</Chip>}
          {beat === 2 && !fixed && <Chip key={key}>No way to save this</Chip>}
          {beat === 2 && fixed && <Chip key={key} fixed>night-city.mp4 — saved</Chip>}
          {beat === 3 && !fixed && <Chip key={key}>Screenshot 10.42.png</Chip>}
          {beat === 3 && fixed && <Chip key={key} fixed>Pasted, full quality</Chip>}
        </AnimatePresence>
      </div>
    </div>
  )
}

export default function Story() {
  const ref = useRef(null)
  const { scrollYProgress } = useScroll({ target: ref, offset: ['start start', 'end end'] })
  const [stage, setStage] = useState({ beat: -1, fixed: false })
  useMotionValueEvent(scrollYProgress, 'change', (v) => {
    const s = stageOf(v)
    if (s.beat !== stage.beat || s.fixed !== stage.fixed) setStage(s)
  })
  const bar = useTransform(scrollYProgress, [INTRO, 1], [0, 1])
  /* the opening line fades out as the first beat takes over */
  // computed in JS (not a range map) so Motion doesn't hand it to a native scroll timeline,
  // which spread the fade across the whole story instead of the intro window
  const introOpacity = useTransform(scrollYProgress, (v) => Math.min(1, Math.max(0, (INTRO - v) / (INTRO * 0.45))))
  const { beat, fixed } = stage
  const intro = beat < 0

  return (
    <section className="story" id="story" ref={ref} style={{ '--beats': BEATS.length }}>
      <div className="story-pin">
        {/* intro: one line, centered, nothing else; fades with scroll */}
        <motion.div className="intro wrap" style={{ opacity: introOpacity }} aria-hidden={!intro}>
          <h2>Saving things from the web is weirdly hard.</h2>
          <p className="hint">Keep scrolling</p>
        </motion.div>

        <motion.div className="wrap story-grid" initial={false} animate={{ opacity: intro ? 0 : 1 }} transition={{ duration: 0.5, ease }} aria-hidden={intro}>
          {/* left: words. The counter stays put; only the lines fade in place */}
          <div className="story-words">
            <span className="beat-num">0{Math.max(0, beat) + 1}<em>/0{BEATS.length}</em></span>
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={`b${beat}`} className="beat" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, ease }}>
                <motion.h3 className="problem" initial={false} animate={{ opacity: fixed ? 0.4 : 1, scale: fixed ? 0.82 : 1 }} style={{ transformOrigin: '0 50%' }} transition={{ duration: 0.45, ease }}>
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

        {/* progress */}
        <motion.div className="story-progress wrap" aria-hidden="true" initial={false} animate={{ opacity: intro ? 0 : 1 }} transition={{ duration: 0.5, ease }}>
          <div className="story-bar"><motion.i style={{ scaleX: bar }} /></div>
        </motion.div>
      </div>
    </section>
  )
}
