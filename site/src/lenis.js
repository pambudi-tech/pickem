import Lenis from 'lenis'
import 'lenis/dist/lenis.css'

/* Smooth (eased) page scrolling. Lenis drives the real window scroll position, so Motion's
   useScroll and the sticky hero/story keep working unchanged. Skipped when the visitor asks
   for reduced motion. */
export let lenis = null

export function startLenis() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return undefined
  lenis = new Lenis({ autoRaf: true, lerp: 0.1 })
  return () => {
    lenis?.destroy()
    lenis = null
  }
}
