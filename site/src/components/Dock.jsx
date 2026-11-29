import { useEffect, useRef, useState } from 'react'
import { motion, useScroll, useMotionValueEvent } from 'motion/react'
import { goTo } from './goTo.js'
import { SwapLabel, useFlash } from './SwapLabel.jsx'

const LINKS = [
  { id: 'install', label: 'INSTALL' },
  { id: 'faq', label: 'FAQ' },
]

/* LCD-strip navbar: dot-matrix labels on black glass; tiffany brackets mark the section you're in */
export default function Dock() {
  const [hover, setHover] = useState(null)
  const [active, setActive] = useState(null)

  useEffect(() => {
    const els = LINKS.map((l) => document.getElementById(l.id)).filter(Boolean)
    const io = new IntersectionObserver((entries) => {
      entries.forEach((e) => {
        if (e.isIntersecting) setActive(e.target.id)
        else setActive((cur) => (cur === e.target.id ? null : cur))
      })
    }, { rootMargin: '-45% 0px -50% 0px' })
    els.forEach((el) => io.observe(el))
    const onTop = () => { if (scrollY < 200) setActive(null) }
    addEventListener('scroll', onTop, { passive: true })
    return () => { io.disconnect(); removeEventListener('scroll', onTop) }
  }, [])

  const lit = hover ?? active
  const [sent, flash] = useFlash()

  /* the gem turns as you scroll: gem-spin.webp is the extension's pre-rendered 3D turn
     (12 frames across) with a shimmering sparkle (8 frames down) */
  const gemRef = useRef(null)
  const { scrollY } = useScroll()
  useMotionValueEvent(scrollY, 'change', (y) => {
    const el = gemRef.current
    if (!el) return
    const turn = ((Math.floor(y / 14) % 12) + 12) % 12
    const star = ((Math.floor(y / 40) % 8) + 8) % 8
    el.style.backgroundPosition = `${-turn * 24}px ${-star * 24}px`
  })

  return (
    <motion.nav className="lcd-nav" aria-label="Main" initial={{ y: -40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 320, damping: 28, delay: 0.2 }}>
      <a className="lcd-gem" href="#top" aria-label="PickEm home" onClick={(e) => goTo('top', e)}>
        <span className="gem-spin" ref={gemRef} />
        {/* slides out on hover (CSS) */}
        <span className="lcd-gem-label" aria-hidden="true"><span>PickEm</span></span>
      </a>

      <div className="lcd-links" onMouseLeave={() => setHover(null)}>
        {LINKS.map((l, i) => (
          <span key={l.id} className="lcd-item">
            {i > 0 && <i className="lcd-dot" aria-hidden="true" />}
            <a
              href={`#${l.id}`}
              onClick={(e) => goTo(l.id, e)}
              className={`lcd-link ${lit === l.id ? 'on' : ''}`}
              aria-current={active === l.id ? 'location' : undefined}
              onMouseEnter={() => setHover(l.id)}
              onFocus={() => setHover(l.id)}
              onBlur={() => setHover(null)}
            >
              {lit === l.id && (
                <motion.span layoutId="lcd-sel" className="lcd-sel" aria-hidden="true" transition={{ type: 'spring', stiffness: 520, damping: 38 }}>
                  <b>[</b><b>]</b><span className="lcd-caret" />
                </motion.span>
              )}
              {l.label}
            </a>
          </span>
        ))}
      </div>

      <motion.a className="lcd-get" href="/pickem.zip" download whileTap={{ scale: 0.95 }} onClick={flash} aria-label="Download PickEm">
        <SwapLabel on={sent} idle="↓ GET" done="✓ OK" />
      </motion.a>
    </motion.nav>
  )
}
