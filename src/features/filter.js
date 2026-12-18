// Filter: a search field that hides the items that don't match what's
// typed (e.g. the project cards, by name, skill or year).
//
// - Each word typed must appear somewhere in the item, in any order and
//   any case: "react 2025" finds projects that use React *and* are from
//   2025. Part of a word counts too ("java" finds JavaScript).
// - What's searched: the text of the item's [data-filter-text] elements
//   (so you choose which parts count), or all its text if it has none.
// - Non-matching items get the `hidden` attribute; CSS and screen
//   readers both treat that as gone.
// - status: an element (ideally role="status", so screen readers read
//   out changes) that says how many match: "2 of 5 projects", or that
//   nothing does. Empty while the search is empty.
// - Escape clears the search first. Only when it's already empty does
//   Escape carry on to anything else listening (e.g. closing a drawer).
// - clearButton (optional): shown only while there's text; clicking it
//   empties the search and puts the cursor back in the field (the
//   button is about to hide, and focus would otherwise be lost).
// - onChange(visibleItems) is called after every change, for anything
//   that depends on which items show (e.g. the tabs' keyboard order).
// - Returns { clear, destroy }.

export function addFilter(input, { items, status, clearButton, noun = 'items', onChange }) {
  const controller = new AbortController()
  const { signal } = controller

  // Each item's searchable text, worked out once, in lower case so the
  // search can ignore case. Whitespace squashed: the HTML's line breaks
  // and indents would otherwise sit in the middle of it.
  const texts = items.map((item) => {
    const parts = item.querySelectorAll('[data-filter-text]')
    const text = parts.length > 0 ? [...parts].map((part) => part.textContent).join(' ') : item.textContent
    return text.replace(/\s+/g, ' ').toLowerCase()
  })

  function update() {
    const query = input.value.trim()
    // Split into words; an empty search gives no words, which every item
    // matches (every() of nothing is true), so all show again.
    const words = query.toLowerCase().split(/\s+/).filter(Boolean)
    const visible = items.filter((item, i) => {
      const matches = words.every((word) => texts[i].includes(word))
      item.hidden = !matches
      return matches
    })

    if (clearButton) clearButton.hidden = input.value === ''

    if (status) {
      if (words.length === 0) {
        status.textContent = ''
      } else if (visible.length === 0) {
        status.textContent = `No ${noun} match “${query}”.`
      } else {
        status.textContent = `${visible.length} of ${items.length} ${noun}`
      }
    }
    onChange?.(visible)
  }

  // `input` fires on every change to the text: typing, pasting, deleting,
  // and the browser's own clear (×) button in search fields.
  input.addEventListener('input', update, { signal })

  input.addEventListener(
    'keydown',
    (event) => {
      if (event.key !== 'Escape' || input.value === '') return
      // Stop here: otherwise the same key press would also reach (say)
      // the drawer and close it, when all that was meant was "clear".
      event.stopPropagation()
      event.preventDefault()
      input.value = ''
      update()
    },
    { signal },
  )

  clearButton?.addEventListener(
    'click',
    () => {
      input.value = ''
      update()
      input.focus()
    },
    { signal },
  )

  // The browser may refill the field after a refresh or going Back.
  if (input.value !== '') update()

  return {
    clear() {
      input.value = ''
      update()
    },
    destroy() {
      controller.abort()
      for (const item of items) item.hidden = false
      if (status) status.textContent = ''
      if (clearButton) clearButton.hidden = true
    },
  }
}
