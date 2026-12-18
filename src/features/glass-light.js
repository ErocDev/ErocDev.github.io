// Glass light: moves a glass element's highlight to wherever the pointer
// is over it, like light catching a real piece of glass.
//
// Contract: sets the --glass-light-x / --glass-light-y custom properties
// (percentages across the element) that styles/glass.css uses. Removes
// them when the pointer leaves, so the highlight glides back to rest.

export function addGlassLight(element) {
  const controller = new AbortController()
  const { signal } = controller

  element.addEventListener(
    'pointermove',
    (event) => {
      const box = element.getBoundingClientRect()
      const x = ((event.clientX - box.left) / box.width) * 100
      const y = ((event.clientY - box.top) / box.height) * 100
      element.style.setProperty('--glass-light-x', `${x}%`)
      element.style.setProperty('--glass-light-y', `${y}%`)
    },
    { signal },
  )

  element.addEventListener(
    'pointerleave',
    () => {
      element.style.removeProperty('--glass-light-x')
      element.style.removeProperty('--glass-light-y')
    },
    { signal },
  )

  return {
    destroy() {
      controller.abort()
      element.style.removeProperty('--glass-light-x')
      element.style.removeProperty('--glass-light-y')
    },
  }
}
