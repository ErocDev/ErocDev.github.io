// Random helpers.

// A random item from a list (undefined if the list is empty).
export function pickRandom(list) {
  return list[Math.floor(Math.random() * list.length)]
}