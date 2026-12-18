// Disclosure: a button that shows and hides another element, the one
// its aria-controls names (e.g. the project picker's drawer).
//
// All it does is flip aria-expanded on the button. CSS shows or hides
// the element from that (and animates it), so the look always matches
// what screen readers are told: "All projects, button, collapsed".
// It also closes on Escape, or on a click anywhere outside the button
// and the element.
//
// - close({ focusButton: true }) also moves keyboard focus back to the
//   button, for when the focused thing is about to be hidden.
// - onChange(open) is called whenever it opens or closes, for anything
//   CSS can't do alone.
// - Returns { open, close, toggle, isOpen, destroy }.

export function addDisclosure(button, { onChange } = {}) {
  const controller = new AbortController()
  const { signal } = controller
  const target = document.getElementById(button.getAttribute('aria-controls'))

  const isOpen = () => button.getAttribute('aria-expanded') === 'true'

  function set(open, { focusButton = false } = {}) {
    const changed = open !== isOpen()
    button.setAttribute('aria-expanded', String(open))
    if (!open && focusButton) button.focus()
    if (changed) onChange?.(open)
  }

  button.addEventListener('click', () => set(!isOpen()), { signal })

  document.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || !isOpen()) return
      // If focus was inside, it would be left on something now hidden.
      set(false, { focusButton: target?.contains(document.activeElement) })
    },
    { signal },
  )

  document.addEventListener(
    'click',
    (event) => {
      if (isOpen() && !button.contains(event.target) && !target?.contains(event.target)) {
        set(false)
      }
    },
    { signal },
  )

  return {
    open: () => set(true),
    close: (options) => set(false, options),
    toggle: () => set(!isOpen()),
    isOpen,
    destroy() {
      controller.abort()
    },
  }
}
