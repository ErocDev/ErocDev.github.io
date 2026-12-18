// The photos of me the "about me" section shuffles through, from
// public/images/about/. Any shape works: each frame crops to fit.
//
// `alt` describes the photo for screen readers. It goes with the photo
// wherever it's shown.
//
// The first three are the ones the page starts on (they're also in
// index.html, for anyone without JavaScript); the rest come in as the
// photos shuffle. The more there are, the longer before any repeats.

export const photos = [
  { src: '/images/about/waterfall.jpg', alt: 'Me looking up at a tall waterfall, surrounded by jungle' },
  { src: '/images/about/hong-kong-harbour.jpg', alt: "Hong Kong's skyline lit up at night, reflected in the harbour" },
  { src: '/images/about/cathedral.jpg', alt: 'Sunlight on the stained-glass windows of a Gothic stone cathedral' },
  { src: '/images/about/inflatable.jpg', alt: 'A giant inflatable of a sleeping anime character in a shopping centre' },
]
