import { useEffect, useState } from 'react'

/**
 * Tracks whether Ctrl (Windows/Linux) or Cmd (macOS) is currently held, so list cards
 * can switch their cursor and click behaviour to comparison toggling before a click.
 */
export function useModifierKey(): boolean {
  const [pressed, setPressed] = useState(false)

  useEffect(() => {
    const update = (event: KeyboardEvent) => setPressed(event.ctrlKey || event.metaKey)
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
