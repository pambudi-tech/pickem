import { lenis } from '../lenis.js'

/* Scroll to a section without travelling through everything in between
   (the pinned story is ~20 screens tall). Jump to just before the target,
   then slide the last stretch so it still feels like a scroll. */
export function goTo(id, e) {
  const el = id === 'top' ? document.body : document.getElementById(id)
  if (!el) return
  e?.preventDefault()
  const target = id === 'top' ? 0 : el.getBoundingClientRect().top + scrollY - 24
  const lead = innerHeight * 0.6
  const dist = target - scrollY
  const far = Math.abs(dist) > lead * 1.5
  if (lenis) {
    // through Lenis, so its eased scroll and ours don't fight
    if (far) lenis.scrollTo(target - Math.sign(dist) * lead, { immediate: true, force: true })
    lenis.scrollTo(target, { duration: 1.1, force: true })
  } else {
    if (far) window.scrollTo({ top: target - Math.sign(dist) * lead, behavior: 'instant' })
    requestAnimationFrame(() => window.scrollTo({ top: target, behavior: 'smooth' }))
  }
  history.replaceState(null, '', id === 'top' ? location.pathname : `#${id}`)
}
