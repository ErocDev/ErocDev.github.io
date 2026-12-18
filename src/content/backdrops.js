// The images the hero can show as a dot-matrix backdrop, from
// public/images/backdrops/. Any size works: each is cropped to fill the
// screen and shrunk to one pixel per dot.
//
// `src` can also be a looping video (.mp4, .webm, .mov or .m4v): it
// plays muted, its colours moving across the dots. An optional `still`,
// an image of the same scene, is shown instead to people who prefer
// reduced motion.
//
// `theme` is the colour mode the image belongs to: 'dark' or 'light'.
// The page shows images of the current theme, and the shuffle button
// picks a random different one of that theme.

export const backdrops = [
  // Dark
  { src: '/images/backdrops/riverside-night.png', theme: 'dark' },
  { src: '/images/backdrops/city-desk-night.jpg', theme: 'dark' },
  { src: '/images/backdrops/village-night.jpg', theme: 'dark' },
  { src: '/images/backdrops/study-night.jpg', theme: 'dark' },
  { src: '/images/backdrops/cabin-fireplace.jpg', theme: 'dark' },
  { src: '/images/backdrops/snowy-street-night.jpg', theme: 'dark' },

  // Light
  { src: '/images/backdrops/cafe-morning.png', theme: 'light' },
  { src: '/images/backdrops/lakeside-park.png', theme: 'light' },
  { src: '/images/backdrops/beach-sunset.jpg', theme: 'light' },
  { src: '/images/backdrops/snowy-hot-spring.jpg', theme: 'light' },
  { src: '/images/backdrops/tree-meadow.jpg', theme: 'light' },
  { src: '/images/backdrops/autumn-forest.jpg', theme: 'light' },
  { src: '/images/backdrops/sky-castle.jpg', theme: 'light' },
]
