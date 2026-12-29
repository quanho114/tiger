import { useLayoutEffect, useRef } from 'react'

export function useTabLens(active: number) {
  const nav = useRef<HTMLElement>(null)
  const motion = useRef({ x: active, v: 0 })

  useLayoutEffect(() => {
    const bar = nav.current
    if (!bar || active < 0) return
    const lens = bar.querySelector<HTMLElement>('.tiger-bottom-nav__lens')!
    const links = bar.querySelectorAll('a')
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    const state = motion.current
    if (state.x < 0) state.x = active
    let goal = active
    let frame = 0
    let last = 0
    let pointer: number | null = null
    let start = 0
    let dragging = false

    function draw() {
      const speed = Math.min(1, Math.abs(state.v) / 8)
      const stretch = speed * 10
      lens.style.left = `calc(${(state.x + .02) * 100 / links.length}% - ${stretch}px)`
      lens.style.width = `calc(${96 / links.length}% + ${2 * stretch}px)`
      lens.style.transform = `scaleY(${1 - speed / 7})`
      lens.style.setProperty('--light', String(speed))
      lens.style.setProperty('--angle', `${state.v < 0 ? 180 + speed * 35 : -35 * speed}deg`)
    }

    function tick(now: number) {
      const dt = Math.min(.025, (now - last) / 1000) / 4
      last = now
      // Follow the finger tightly, then settle with a softer spring.
      for (let i = 0; i < 4; i++) {
        state.v += ((goal - state.x) * (dragging ? 950 : 335) - state.v * (dragging ? 56 : 28)) * dt
        state.x += state.v * dt
      }
      if (reduced.matches || Math.abs(state.x - goal) + Math.abs(state.v) < .002) {
        state.x = goal
        state.v = frame = 0
      } else frame = requestAnimationFrame(tick)
      draw()
    }

    function move(target: number) {
      goal = target
      if (frame) return
      last = performance.now()
      tick(last)
    }

    const position = (e: PointerEvent) => {
      const rect = links[0].getBoundingClientRect()
      return Math.max(0, Math.min(links.length - 1, (e.clientX - rect.left) / rect.width - .5))
    }
    function down(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return
      pointer = e.pointerId
      start = e.clientX
    }
    function slide(e: PointerEvent) {
      if (pointer !== e.pointerId) return
      if (!dragging) {
        if (Math.abs(e.clientX - start) < 6) return
        dragging = true
        bar!.setPointerCapture(e.pointerId)
      }
      move(position(e))
    }
    function end(e: PointerEvent) {
      if (e.type === 'lostpointercapture' && e.target !== bar) return
      if (pointer !== e.pointerId) return
      pointer = null
      if (!dragging) return
      dragging = false
      const target = e.type === 'pointerup' ? Math.round(position(e)) : active
      move(target)
      // Pointer capture sends the native click to the nav, not the original link.
      if (target !== active) links[target].click()
    }
    const controller = new AbortController()
    const options = { signal: controller.signal }
    bar.addEventListener('pointerdown', down, options)
    bar.addEventListener('pointermove', slide, options)
    bar.addEventListener('pointerup', end, options)
    bar.addEventListener('pointercancel', end, options)
    bar.addEventListener('lostpointercapture', end, options)
    move(active)
    return () => {
      controller.abort()
      cancelAnimationFrame(frame)
    }
  }, [active])
  return nav
}
