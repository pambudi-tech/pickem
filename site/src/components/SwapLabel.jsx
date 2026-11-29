import { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence, useReducedMotion } from 'motion/react'

const ease = [0.23, 1, 0.32, 1]

/* A button label that crossfades between two texts without resizing the button:
   both texts share one grid cell, and an invisible copy of the longer one holds the width. */
export function SwapLabel({ on, idle, done }) {
  const reduce = useReducedMotion()
  const longer = String(done).length > String(idle).length ? done : idle
  const lift = reduce ? 0 : 5
  return (
    <span className="swap">
      <span className="swap-sizer" aria-hidden="true">{longer}</span>
      <AnimatePresence initial={false}>
        <motion.span
          key={on ? 'done' : 'idle'}
          className="swap-text"
          initial={{ opacity: 0, y: lift, filter: reduce ? 'none' : 'blur(2px)' }}
          animate={{ opacity: 1, y: 0, filter: 'blur(0px)', transition: { duration: 0.2, ease } }}
          exit={{ opacity: 0, y: -lift, filter: reduce ? 'none' : 'blur(2px)', transition: { duration: 0.15, ease } }}
        >
          {on ? done : idle}
        </motion.span>
      </AnimatePresence>
    </span>
  )
}

/* true for `ms` after `trigger()` is called (re-triggering restarts the timer) */
export function useFlash(ms = 1600) {
  const [on, setOn] = useState(false)
  const t = useRef()
  useEffect(() => () => clearTimeout(t.current), [])
  const trigger = () => {
    setOn(true)
    clearTimeout(t.current)
    t.current = setTimeout(() => setOn(false), ms)
  }
  return [on, trigger]
}
