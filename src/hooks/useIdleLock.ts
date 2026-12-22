import { useEffect, useEffectEvent } from 'react'

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'touchstart', 'mousemove', 'wheel'] as const

/**
 * Locks the screen after a period without input. The lock itself is only a
 * convenience: the main process still expires the session, which is the real
 * security boundary.
 */
export function useIdleLock(enabled: boolean, minutes: number, onIdle: () => void) {
  const handleIdle = useEffectEvent(onIdle)

  useEffect(() => {
    if (!enabled) return
    const delay = Math.max(1, minutes) * 60_000
    let timer = 0
    const arm = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => handleIdle(), delay)
    }
    for (const name of ACTIVITY_EVENTS) window.addEventListener(name, arm, { passive: true })
    arm()
    return () => {
      window.clearTimeout(timer)
      for (const name of ACTIVITY_EVENTS) window.removeEventListener(name, arm)
    }
  }, [enabled, minutes])
}
