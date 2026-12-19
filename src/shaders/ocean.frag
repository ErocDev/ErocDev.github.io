// Ocean fragment shader (GLSL, run by WebGL on the graphics card).
//
// A fragment shader is a small program that runs once for every pixel,
// in parallel, every frame. It's given the pixel's position and returns
// its colour. Nothing here is a shape: the water is worked out pixel by
// pixel from noise and maths, which is what makes it look natural.
//
// Coordinates are in CSS pixels from the canvas's top left, with y going
// down, like the page, so the numbers match the JavaScript side (see
// features/ocean.js). The canvas moves with the page until you're under,
// so these aren't screen positions.
//
// Layers, in order: water colour by depth → shimmer → god rays →
// caustics → bright underside of the surface → drifting particles →
// bubbles → darker edges at depth → the deepest colour at the bottom →
// the surface line itself.
//
// LOW_QUALITY (defined by features/ocean.js on touch screens): noise
// with 3 layers instead of 4, one caustic web (broken up by noise)
// instead of two, and no far layer of specks or bubbles. The look is
// the same; the fine detail is less.

#ifdef LOW_QUALITY
#define FBM_LAYERS 3
#else
#define FBM_LAYERS 4
#endif

#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif

uniform vec2 uResolution; // canvas size, CSS px
uniform float uScale;     // drawing-buffer pixels per CSS pixel
uniform float uTime;      // seconds; the same clock the petals use
uniform float uSurface;   // the surface's resting height in the canvas, CSS px
uniform float uFloor;     // where the water is darkest (the section's bottom), likewise
uniform float uBurst;     // 1 → 0 just after going under: extra bubbles
uniform vec3 uSurfaceColor;
uniform vec3 uDeepColor;
uniform vec3 uAbyssColor;
uniform vec3 uLightColor;

/* ---------- Randomness and noise ---------- */

// A random-looking number 0 → 1 for any point; the same point always
// gives the same number.
float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

vec2 hash2(vec2 p) {
  float n = hash(p);
  return vec2(n, hash(p + n + 17.17));
}

// Smooth noise: random values on a grid, blended smoothly between.
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f); // smoothstep, so there are no creases
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}

// "Fractal" noise: several layers of noise, each finer and fainter, for
// the cloudy, natural-looking detail of real light in water. The layer
// count is a #define because WebGL 1 loops need a fixed length.
float fbm(vec2 p) {
  float value = 0.0;
  float amount = 0.5;
  for (int i = 0; i < FBM_LAYERS; i++) {
    value += amount * noise(p);
    p = p * 2.03 + vec2(1.7, 9.2);
    amount *= 0.5;
  }
  return value;
}

/* ---------- The surface ---------- */

// MUST match waveOffset in src/lib/waves.js, so the petals (drawn by
// JavaScript) float exactly on the waves drawn here.
float waveOffset(float x, float t) {
  return sin(x * 0.011 + t * 1.1) * 6.0 + sin(x * 0.027 - t * 1.7) * 3.0;
}

// Fine ripples on top: too small (about 1px) to matter for the petals.
float ripples(float x, float t) {
  return sin(x * 0.083 + t * 3.1) * 0.8 + sin(x * 0.051 - t * 2.3) * 0.6;
}

/* ---------- Light ---------- */

// Caustics: the web of bright lines that light makes through a wavy
// surface. Made with moving cells (a Voronoi pattern): the bright lines
// are where two cells meet, i.e. where the nearest two cell centres are
// about the same distance away. (Variables are called `dist`, because
// `distance` is a built-in GLSL function and some drivers reject the clash.)
// `softness`: how wide (blurry) the lines are; wider deeper down.
float caustic(vec2 p, float t, float softness) {
  vec2 cell = floor(p);
  vec2 inside = fract(p);
  float nearest = 8.0;
  float second = 8.0;
  for (int iy = -1; iy <= 1; iy++) {
    for (int ix = -1; ix <= 1; ix++) {
      vec2 offset = vec2(float(ix), float(iy));
      // Each cell's centre wanders in a small circle over time.
      vec2 centre = 0.5 + 0.45 * sin(t * 0.6 + 6.2831 * hash2(cell + offset));
      float dist = length(offset + centre - inside);
      if (dist < nearest) {
        second = nearest;
        nearest = dist;
      } else if (dist < second) {
        second = dist;
      }
    }
  }
  return 1.0 - smoothstep(0.0, softness, second - nearest);
}

/* ---------- Things in the water ---------- */

// Marine snow: tiny specks drifting slowly down. One speck per grid
// cell (in some cells), at a random spot.
float snow(vec2 p, float t, float cell) {
  p.y -= t * 6.0; // sinking
  p.x += sin(t * 0.4 + p.y * 0.02) * 4.0; // swaying
  vec2 index = floor(p / cell);
  vec2 inside = fract(p / cell) - 0.5;
  vec2 spot = (hash2(index) - 0.5) * 0.7;
  float present = step(0.55, hash(index + 7.3));
  float size = 0.6 + hash(index + 3.1) * 1.4;
  float dist = length((inside - spot) * cell);
  return present * (1.0 - smoothstep(0.0, size, dist));
}

// One layer of rising bubbles, each shaded as a little sphere of air.
//
// Returns two amounts for this pixel: x = light to add, y = how much to
// darken. A real bubble is mostly see-through; what you notice is:
// - a bright rim, because a curved surface seen edge-on reflects light
//   (the "Fresnel" effect: glancing angles reflect more);
// - a sharp highlight near the top, from the light above;
// - a small bright spot near the bottom, where the bubble focuses light
//   like a lens;
// - a slightly darker lower edge, where light is bent away.
//
// The settings:
//   cell        grid cell size (px): one possible bubble per cell
//   columns     share of columns that have bubbles at all (1 = all;
//               low with narrow cells = separate streams from one spot)
//   density     share of cells in those columns with a bubble
//   speed       rising speed, px per second
//   size, sizeRange   radius = size + random 0 → sizeRange, px
//   spread      how far from the cell's centre a bubble can be (0 → 1)
//   focus       1 = sharp and clear (near), 0 = small, soft, faint (far)
vec2 bubbleLayer(
  vec2 p, float t, vec2 cell, float columns, float density,
  float speed, float size, float sizeRange, float spread, float focus
) {
  // Whole columns rise together, each at its own speed.
  float columnIndex = floor(p.x / cell.x);
  float column = hash(vec2(columnIndex, cell.x));
  if (column > columns) return vec2(0.0);
  p.y += t * speed * (0.7 + column * 0.6);

  vec2 index = floor(p / cell);
  float seed = hash(index + 2.7);
  if (seed < 1.0 - density) return vec2(0.0);

  float radius = size + hash(index + 9.1) * sizeRange;
  vec2 spot = (hash2(index) - 0.5) * cell * vec2(spread, spread * 0.6);
  // Zig-zagging as it rises (bubbles don't go straight up).
  spot.x += sin(t * (3.0 + seed * 4.0) + seed * 20.0) * radius * 0.6;
  vec2 q = (fract(p / cell) - 0.5) * cell - spot;

  // Bigger bubbles are flattened and wobble in shape; small ones stay
  // round (surface tension wins at small sizes).
  float wobble = smoothstep(3.0, 7.0, radius);
  float squash = 1.0 + wobble * (0.12 + 0.08 * sin(t * 9.0 + seed * 31.0));
  q.x /= squash;
  q.y *= squash;

  // Out-of-focus bubbles have soft edges.
  float blur = mix(2.2, 0.6, focus);
  float dist = length(q);
  float coverage = 1.0 - smoothstep(radius - blur, radius + blur * 0.5, dist);
  if (coverage <= 0.0) return vec2(0.0);

  // Treat the circle as the front of a sphere: n is the direction its
  // surface faces at this pixel (z = towards us).
  vec2 disc = q / radius;
  vec3 n = normalize(vec3(disc, sqrt(max(0.0, 1.0 - dot(disc, disc)))));
  float rim = pow(1.0 - n.z, 2.5);
  // y goes down on screen, so "from above" is negative y.
  float highlight = pow(max(dot(n, normalize(vec3(-0.45, -0.65, 0.6))), 0.0), 28.0);
  float focused = pow(max(dot(n, normalize(vec3(0.25, 0.7, 0.65))), 0.0), 40.0) * 0.45;
  float lightAmount = rim * 0.55 + highlight * 1.3 + focused + 0.05;
  float shade = smoothstep(0.2, 1.0, disc.y) * rim * 0.35;

  float strength = coverage * mix(0.45, 1.0, focus);
  return vec2(lightAmount, shade) * strength;
}

/* ---------- Putting it together ---------- */

void main() {
  // gl_FragCoord is in drawing-buffer pixels from the bottom left; turn
  // it into CSS pixels from the top left.
  vec2 css = gl_FragCoord.xy / uScale;
  float x = css.x;
  float y = uResolution.y - css.y;
  float t = uTime;

  float surface = uSurface + waveOffset(x, t) + ripples(x, t);
  float depth = y - surface; // px under the moving surface (negative above)

  // Above the water: nothing (fully see-through).
  if (depth < -4.0) {
    gl_FragColor = vec4(0.0);
    return;
  }
  float d = max(depth, 0.0);
  // Depth below the resting line. Patterns use this, so they move with
  // the page as you scroll, as if you were sinking past them.
  float below = y - uSurface;

  // 1. Water colour: bright near the top, darker with depth, near-black
  //    at the section's bottom. Light is absorbed as it goes down.
  float span = max(uFloor - uSurface, uResolution.y * 1.5);
  float rel = clamp(below / span, 0.0, 1.0);
  vec3 color = mix(uSurfaceColor, uDeepColor, smoothstep(0.0, 0.3, rel));
  color = mix(color, uAbyssColor, smoothstep(0.2, 1.0, rel));
  // Slight cloudiness, so it isn't a perfectly clean gradient.
  color *= 0.94 + 0.12 * fbm(vec2(x, below) * 0.0025 + vec2(t * 0.02, 0.0));

  // 2. Shimmer: a slowly moving distortion for the light below, like
  //    looking through moving water.
  vec2 warp = vec2(
    fbm(vec2(x, below) * 0.004 + vec2(0.0, t * 0.15)),
    fbm(vec2(x, below) * 0.004 + vec2(5.2, -t * 0.12))
  ) - 0.5;

  // 3. God rays: soft shafts of light leaning down from the surface,
  //    broken up along their length, fading with depth.
  float lean = 0.3;
  float across = (x - below * lean) * 0.0045 + warp.x * 0.5;
  float rays = smoothstep(0.42, 0.8, fbm(vec2(across, t * 0.07)));
  rays *= 0.55 + 0.45 * fbm(vec2(across * 2.5, below * 0.003 - t * 0.15));
  float rayFade = exp(-d / (uResolution.y * 0.6)) * smoothstep(0.0, 40.0, d);
  color += uLightColor * rays * rayFade * 0.3;

  // 4. Caustics. One web of lines on its own looks like cracked glass,
  //    so: bend it strongly (the warp) so the lines curve, then multiply
  //    two webs of different sizes and speeds, so only where they cross
  //    lights up: sparse, uneven, organic filaments, like real ones.
  //    Deeper down the lines soften and fade, as the light spreads out.
  float causticFade = exp(-d / 320.0);
  if (causticFade > 0.01) {
    float softness = 0.2 + d * 0.0008;
    vec2 cp = vec2(x, below) * 0.008 + warp * 3.0;
#ifdef LOW_QUALITY
    // One web, broken into patches by a single noise lookup (much
    // cheaper than a second web): only some stretches of line light up.
    float web = caustic(cp, t, softness) *
      smoothstep(0.5, 0.85, noise(cp * 1.37 + vec2(3.1, 7.4) + t * 0.3));
#else
    float web = caustic(cp, t, softness) * caustic(cp * 1.37 + vec2(3.1, 7.4), t * 1.25, softness);
#endif
    // Some patches brighter than others, slowly changing.
    web *= 0.4 + 0.9 * fbm(vec2(x, below) * 0.003 + t * 0.05);
    color += uLightColor * web * causticFade * 0.35;
  }

  // 5. The underside of the surface glows where light comes through,
  //    with little glints moving along it.
  float band = exp(-d / 16.0);
  float glint = noise(vec2(x * 0.12 + t * 1.5, t * 0.9));
  color = mix(color, uLightColor, band * (0.2 + 0.3 * glint));

  // 6. Marine snow in two layers (one with LOW_QUALITY). The far layer
  //    moves at 60% of the scroll speed (parallax), which makes the
  //    water feel deep.
  float specks = snow(vec2(x, below), t, 46.0) * 0.5;
#ifndef LOW_QUALITY
  specks += snow(vec2(x + 31.0, below * 0.6), t * 0.8, 30.0) * 0.3;
#endif
  color += uLightColor * specks * (0.35 + 0.65 * (1.0 - rel)) * smoothstep(0.0, 30.0, d) * 0.5;

  // 7. Bubbles, in three layers:
  //    - near: scattered, bigger, sharp, wobbling;
  //    - far: tiny, soft and faint, moving at 70% of the scroll
  //      (parallax), like the far specks;
  //    - streams: chains of small bubbles rising from single spots.
  //    (LOW_QUALITY leaves out the far layer.)
  //    More of them just after going under (uBurst). They fade out as
  //    they reach the surface.
  vec2 bubble =
    bubbleLayer(vec2(x, below), t, vec2(64.0), 1.0, 0.07 + 0.35 * uBurst,
      65.0, 2.0, 5.5, 0.4, 1.0) +
    bubbleLayer(vec2(x + 41.0, below), t, vec2(36.0, 16.0), 0.07 + 0.3 * uBurst, 0.75,
      55.0, 0.9, 1.6, 0.1, 0.8);
#ifndef LOW_QUALITY
  bubble += bubbleLayer(vec2(x + 17.0, below * 0.7), t, vec2(30.0), 1.0, 0.05 + 0.3 * uBurst,
    40.0, 0.7, 1.6, 0.6, 0.15);
#endif
  bubble *= smoothstep(4.0, 24.0, d);
  color *= 1.0 - bubble.y;
  color += uLightColor * bubble.x;

  // 8. Darker towards the edges of the screen as it gets deep.
  vec2 uv = vec2(x, y) / uResolution;
  color *= 1.0 - 0.35 * rel * smoothstep(0.2, 0.9, length(uv - 0.5) * 1.4);

  // Exactly the deepest colour at the section's bottom, where the canvas
  // ends and the footer carries that colour on (styles/footer.css). Over
  // the last stretch, so there's no seam between them.
  color = mix(color, uAbyssColor, smoothstep(uFloor - uResolution.y * 0.4, uFloor, y));

  // 9. The surface line: a soft, bright edge with a smooth (anti-
  //    aliased) boundary instead of a hard pixel step.
  float alpha = smoothstep(-1.5, 0.5, depth);
  float edge = exp(-abs(depth) / 1.3);
  color = mix(color, uLightColor, edge * 0.65);
  alpha = max(alpha, edge * 0.85);

  // The canvas expects "premultiplied" alpha: colour already multiplied
  // by its transparency.
  gl_FragColor = vec4(color * alpha, alpha);
}
