// Theme toggle: a button that switches between light and dark mode.
//
// The icons and their animation are CSS (they react to data-theme on
// <html>); this only handles the click and keeps the button's label
// accurate for screen readers.

import { getTheme, setTheme, THEME_EVENT } from '../lib/theme.js'

export function addThemeToggle(button) {
  const controller = new AbortController()
  const { signal } = controller

  // The label says what pressing it will do, which is clearer than a
  // label describing the current state ("Dark mode, button" could mean
  // either).
  function updateLabel() {
    const next = getTheme() === 'dark' ? 'light' : 'dark'
    const label = `Switch to ${next} mode`
    button.setAttribute('aria-label', label)
    button.title = label
  }

  button.addEventListener(
    'click',
    () => {
      // Something else can make the button unavailable for a while (see
      // main.js); aria-disabled doesn't stop clicks by itself.
      if (button.getAttribute('aria-disabled') === 'true') return
      setTheme(getTheme() === 'dark' ? 'light' : 'dark')
    },
    { signal },
  )
  // Also catches changes that didn't come from this button (the system
  // setting changing, or another toggle).
  document.addEventListener(THEME_EVENT, updateLabel, { signal })
  updateLabel()

  return {
    destroy() {
      controller.abort()
    },
  }
}
