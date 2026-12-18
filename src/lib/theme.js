// Theme: light or dark mode for the whole page.
//
// The current theme lives in one place, the `data-theme` attribute on
// <html>, so CSS can style by it (:root[data-theme="light"]) and JS can
// read it. A tiny script in index.html's <head> sets it before the page
// is first drawn; this module keeps it up to date afterwards.
//
// By default the page follows the system (the visitor's OS setting),
// including when that changes while the page is open. Choosing a theme
// different from the system's is remembered; choosing the same one as
// the system forgets the choice, so the page goes back to following it.
// That way a simple two-way toggle can still get you back to "system".

const STORAGE_KEY = 'theme' // must match the script in index.html
export const THEMES = ['dark', 'light']

// Fired on `document` whenever the theme changes; event.detail.theme
// is the new theme.
export const THEME_EVENT = 'theme:change'

const systemQuery = window.matchMedia('(prefers-color-scheme: light)')

export function getSystemTheme() {
  return systemQuery.matches ? 'light' : 'dark'
}

export function getTheme() {
  const theme = document.documentElement.dataset.theme
  return THEMES.includes(theme) ? theme : getSystemTheme()
}

// The visitor's choice. Remembered only if it differs from the system's.
export function setTheme(theme) {
  if (theme === getSystemTheme()) {
    forgetChoice()
  } else {
    saveChoice(theme)
  }
  apply(theme)
}

// Starts following system changes (when no choice has been saved).
// Returns a function that stops it.
export function watchSystemTheme() {
  const update = () => {
    if (!savedChoice()) apply(getSystemTheme())
  }
  systemQuery.addEventListener('change', update)
  return () => systemQuery.removeEventListener('change', update)
}

function apply(theme) {
  if (theme === document.documentElement.dataset.theme) return
  document.documentElement.dataset.theme = theme
  document.dispatchEvent(new CustomEvent(THEME_EVENT, { detail: { theme } }))
}

// localStorage can throw (e.g. storage blocked in some private modes),
// so every use is wrapped: the theme still works, it just isn't saved.
function savedChoice() {
  try {
    const theme = localStorage.getItem(STORAGE_KEY)
    return THEMES.includes(theme) ? theme : null
  } catch {
    return null
  }
}

function saveChoice(theme) {
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // not saved; fine
  }
}

function forgetChoice() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // nothing to forget; fine
  }
}
