// Lightbox: click an image to see it large, over a darkened page, and
// step through the others in its group.
//
// Built on <dialog> opened with showModal(), which does the hard parts
// of a modal for free: the page behind can't be clicked or tabbed into
// while it's open, and Escape closes it. Closing also comes from the ×
// button or clicking the dark area around the image.
//
// - addGroup(container, { onClose }): each <img> inside opens the
//   lightbox, and its arrows step through that container's images. Each
//   image is wrapped in a button, so it can be reached and opened from
//   the keyboard as well. onClose(index, image) reports which image was
//   showing when it closed (main.js keeps a carousel in step with it).
//   Only images count: a <video> in the container is left alone.
// - Shows the image's data-full if it has one (a bigger file, just for
//   here), else the image itself.
// - Styles: styles/lightbox.css. Returns { addGroup, destroy }.

const CHEVRON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>'
const CROSS =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/></svg>'

export function addLightbox() {
  const controller = new AbortController()
  const { signal } = controller

  // One dialog for the whole page, filled in with whichever image opens it.
  const dialog = document.createElement('dialog')
  dialog.className = 'lightbox'
  dialog.setAttribute('aria-label', 'Image preview')
  dialog.innerHTML = `
    <figure class="lightbox__figure">
      <img class="lightbox__image" alt="">
      <figcaption class="lightbox__count"></figcaption>
    </figure>
    <button class="lightbox__button lightbox__close" type="button" aria-label="Close preview">${CROSS}</button>
    <button class="lightbox__button lightbox__arrow lightbox__arrow--previous" type="button" aria-label="Previous image">${CHEVRON}</button>
    <button class="lightbox__button lightbox__arrow lightbox__arrow--next" type="button" aria-label="Next image">${CHEVRON}</button>
  `
  document.body.append(dialog)

  const figure = dialog.querySelector('.lightbox__figure')
  const image = dialog.querySelector('.lightbox__image')
  const count = dialog.querySelector('.lightbox__count')
  const arrows = dialog.querySelectorAll('.lightbox__arrow')

  let group = null // the group on show: { images, triggers, onClose }
  let index = 0

  function show(newIndex) {
    const total = group.images.length
    index = (newIndex + total) % total // wraps around
    const source = group.images[index]
    // currentSrc: the file the browser actually picked, if it has srcset.
    image.src = source.dataset.full || source.currentSrc || source.src
    image.alt = source.alt
    count.textContent = total > 1 ? `${index + 1} / ${total}` : ''
  }

  function open(newGroup, newIndex) {
    group = newGroup
    for (const arrow of arrows) arrow.hidden = group.images.length < 2
    show(newIndex)
    dialog.showModal()
  }

  /* ---------- Controls ---------- */

  dialog.querySelector('.lightbox__close').addEventListener('click', () => dialog.close(), { signal })
  arrows[0].addEventListener('click', () => show(index - 1), { signal })
  arrows[1].addEventListener('click', () => show(index + 1), { signal })

  dialog.addEventListener(
    'keydown',
    (event) => {
      const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]
      if (step === undefined) return
      event.preventDefault()
      show(index + step)
    },
    { signal },
  )

  // A click on the dark area: the dialog itself, or the empty part of the
  // figure around the image (the image and buttons are other targets).
  dialog.addEventListener(
    'click',
    (event) => {
      if (event.target === dialog || event.target === figure) dialog.close()
    },
    { signal },
  )

  // However it closed: put focus on the button for the image that was
  // showing (by default it would go back to the one first clicked, which
  // may no longer be the one in view). preventScroll: the group decides
  // what to scroll, through onClose.
  dialog.addEventListener(
    'close',
    () => {
      if (!group) return
      group.triggers[index].focus({ preventScroll: true })
      // The image too, not just its number: the group may count its
      // contents differently (a carousel whose first slide is a video).
      group.onClose?.(index, group.images[index])
    },
    { signal },
  )

  /* ---------- Groups ---------- */

  const observers = [] // watching each image's alt (see addGroup)

  function addGroup(container, { onClose } = {}) {
    const images = [...container.querySelectorAll('img')]
    const entry = { images, triggers: [], onClose }
    images.forEach((img, i) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'lightbox__trigger'
      button.setAttribute('aria-haspopup', 'dialog')
      // The label names the image. If something swaps the image (a
      // photo shuffle), its alt changes, and the label follows.
      const label = () => button.setAttribute('aria-label', `Enlarge image: ${img.alt}`)
      label()
      const observer = new MutationObserver(label)
      observer.observe(img, { attributes: true, attributeFilter: ['alt'] })
      observers.push(observer)
      img.replaceWith(button)
      button.append(img)
      button.addEventListener('click', () => open(entry, i), { signal })
      entry.triggers.push(button)
    })
  }

  return {
    addGroup,
    destroy() {
      controller.abort()
      for (const observer of observers) observer.disconnect()
      dialog.remove()
    },
  }
}
