// Tabs: a set of tabs where choosing one shows its panel and hides the
// others. Follows the ARIA tabs pattern, so screen readers announce it
// as "tab, 2 of 5, selected": https://www.w3.org/WAI/ARIA/apg/patterns/tabs/
//
// The markup does the describing; this only keeps it up to date:
// - buttons with role="tab", each naming its panel in aria-controls;
// - panels with role="tabpanel" (and aria-labelledby → their tab);
// - aria-selected="true" on the tab to start on (else the first).
//
// Keyboard: only the selected tab is in the Tab order (a "roving
// tabindex"), so Tab goes from the tabs straight into the panel instead
// of stepping through every tab. Arrow keys move between tabs, selecting
// as they go (both directions work, as the tabs are a row on phones and
// a column on wide screens); Home and End jump to the first and last.
//
// Tabs can be hidden (the `hidden` attribute, e.g. by a search filter):
// the arrow keys skip them. Call refresh() after hiding or showing any,
// so Tab still has a tab to land on if the selected one was hidden.
//
// - Adds .is-ready to the container once set up: CSS shows the tabs only
//   then, so without JavaScript the panels just stack.
// - Returns { select(index), refresh, destroy }.

export function addTabs(container) {
  const controller = new AbortController()
  const { signal } = controller
  const tabs = [...container.querySelectorAll('[role="tab"]')]
  const panels = tabs.map((tab) => document.getElementById(tab.getAttribute('aria-controls')))
  let current = Math.max(
    tabs.findIndex((tab) => tab.getAttribute('aria-selected') === 'true'),
    0,
  )

  const visibleTabs = () => tabs.filter((tab) => !tab.hidden)

  function select(index, { focus = false } = {}) {
    current = index
    tabs.forEach((tab, i) => {
      const selected = i === index
      tab.setAttribute('aria-selected', String(selected))
      panels[i]?.toggleAttribute('hidden', !selected)
    })
    updateTabOrder()
    if (focus) tabs[index].focus()
  }

  // The one tab Tab lands on: the selected tab, or, if it's hidden, the
  // first one still showing (else Tab would skip the tabs altogether).
  function updateTabOrder() {
    const target = tabs[current].hidden ? visibleTabs()[0] : tabs[current]
    for (const tab of tabs) tab.tabIndex = tab === target ? 0 : -1
  }

  // One listener on the container instead of one per tab ("event
  // delegation"). closest(): the click may land on a span inside a tab.
  container.addEventListener(
    'click',
    (event) => {
      const index = tabs.indexOf(event.target.closest('[role="tab"]'))
      // Clicking the open tab again does nothing, rather than replaying
      // the panel's entrance.
      if (index !== -1 && index !== current) select(index)
    },
    { signal },
  )

  container.addEventListener(
    'keydown',
    (event) => {
      // Moves are counted among the tabs showing, so hidden ones are
      // skipped over.
      const visible = visibleTabs()
      const index = visible.indexOf(event.target)
      if (index === -1) return // a key pressed inside a panel
      const moves = {
        ArrowDown: index + 1,
        ArrowRight: index + 1,
        ArrowUp: index - 1,
        ArrowLeft: index - 1,
        Home: 0,
        End: visible.length - 1,
      }
      if (!(event.key in moves)) return
      // Otherwise the arrow keys would also scroll the page.
      event.preventDefault()
      // Wraps around: down from the last tab goes to the first.
      const next = visible[(moves[event.key] + visible.length) % visible.length]
      select(tabs.indexOf(next), { focus: true })
    },
    { signal },
  )

  select(current)
  container.classList.add('is-ready')

  return {
    select: (index) => select(index),
    refresh: updateTabOrder,
    destroy() {
      controller.abort()
      container.classList.remove('is-ready')
    },
  }
}
