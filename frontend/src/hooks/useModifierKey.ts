import { useEffect, useState } from 'react'

/** Whether the browser runs on macOS or iOS, where Cmd (not Ctrl) is the action modifier. */
export function isApplePlatform(): boolean {
  if (typeof navigator === 'undefined') {
    return false
  }
  return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent)
}

/**
 * Whether an event carries the platform's compare modifier: Cmd on macOS (where Ctrl-click
 * opens the context menu) and Ctrl elsewhere.
 */
export function hasCompareModifier(event: { ctrlKey: boolean; metaKey: boolean }): boolean {
  return isApplePlatform() ? event.metaKey : event.ctrlKey
}

/** Name of the platform's compare modifier, for hints such as "Cmd-click to compare". */
export function compareModifierLabel(): 'Cmd' | 'Ctrl' {
  return isApplePlatform() ? 'Cmd' : 'Ctrl'
}

/**
 * Tracks whether the platform's compare modifier (Cmd on macOS, Ctrl elsewhere) is held,
 * so list cards can switch their cursor and click behaviour to comparison toggling before
 * a click.
 */
export function useModifierKey(): boolean {
  const [pressed, setPressed] = useState(false)

  useEffect(() => {
    const update = (event: KeyboardEvent) => setPressed(hasCompareModifier(event))
    const reset = () => setPressed(false)

    window.addEventListener('keydown', update)
    window.addEventListener('keyup', update)
    window.addEventListener('blur', reset)
    return () => {
      window.removeEventListener('keydown', update)
      window.removeEventListener('keyup', update)
      window.removeEventListener('blur', reset)
    }
  }, [])

  return pressed
}
