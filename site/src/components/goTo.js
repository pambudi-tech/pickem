/* Scroll to a section without travelling through everything in between
   (the pinned story is ~10 screens tall). Jump to just before the target,
   then slide the last stretch so it still feels like a scroll. */
export function goTo(id, e) {
  const el = id === 'top' ? document.body : document.getElementById(id)
  if (!el) return
  e?.preventDefault()
  const target = id === 'top' ? 0 : el.getBoundingClientRect().top + scrollY - 24
  const lead = innerHeight * 0.6
  const dist = target - scrollY
  if (Math.abs(dist) > lead * 1.5) {
    window.scrollTo({ top: target - Math.sign(dist) * lead, behavior: 'instant' })
  }
  requestAnimationFrame(() => window.scrollTo({ top: target, behavior: 'smooth' }))
  history.replaceState(null, '', id === 'top' ? location.pathname : `#${id}`)
}
