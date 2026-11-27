
const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const finePointer = window.matchMedia("(pointer: fine)").matches;
const lerp = (a, b, t) => a + (b - a) * t;

const mouse = { x: innerWidth / 2, y: innerHeight / 2, active: false };
addEventListener("pointermove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; mouse.active = true; }, { passive: true });
// a finger lifting, or the mouse leaving the window, stops pushing the words
addEventListener("pointerup", (e) => { if (e.pointerType !== "mouse") mouse.active = false; });
document.addEventListener("pointerleave", () => { mouse.active = false; });
addEventListener("blur", () => { mouse.active = false; });

/* ---------- Phones: finger + tilt ----------
   pointer events stop firing once a touch turns into a scroll, but touch events keep
   coming, so a finger dragged through the words still scatters them mid-scroll */
addEventListener("touchstart", (e) => {
  const t = e.touches[0]; mouse.x = t.clientX; mouse.y = t.clientY; mouse.active = true;
}, { passive: true });
addEventListener("touchmove", (e) => {
  const t = e.touches[0]; mouse.x = t.clientX; mouse.y = t.clientY; mouse.active = true;
}, { passive: true });
addEventListener("touchend", () => { mouse.active = false; }, { passive: true });
addEventListener("touchcancel", () => { mouse.active = false; }, { passive: true });

// tilt: -1..1 on each axis, smoothed. x = left/right, y = toward/away (0 = held at ~45°)
const tilt = { x: 0, y: 0, tx: 0, ty: 0, on: false };
const clamp1 = (v) => Math.max(-1, Math.min(1, v));
function onOrientation(e) {
  if (e.gamma == null || e.beta == null) return;
  tilt.on = true;
  tilt.tx = clamp1(e.gamma / 35);
  tilt.ty = clamp1((e.beta - 45) / 35);
}
// listen straight away (Android shares motion freely); where the browser wants permission
// first (iPhone), it only starts sending events after the visitor's first tap says yes
addEventListener("deviceorientation", onOrientation);
if (typeof DeviceOrientationEvent !== "undefined" && typeof DeviceOrientationEvent.requestPermission === "function") {
  addEventListener("touchend", () => {
    DeviceOrientationEvent.requestPermission().catch(() => {});
  }, { once: true });
}

/* ---------- Hero: torn concentric rings ---------- */
const ringsGroup = document.getElementById("rings");
const hero = document.querySelector(".hero");
const RING_COUNT = 11;
const RING_GAP = 62;
const SVG_NS = "http://www.w3.org/2000/svg";
const rings = Array.from({ length: RING_COUNT }, () => {
  const c = document.createElementNS(SVG_NS, "circle");
  ringsGroup.appendChild(c);
  return c;
});

let heroVisible = true;
new IntersectionObserver(([entry]) => { heroVisible = entry.isIntersecting; }).observe(hero);

const ringState = { phase: 0, cx: 500, cy: 500 };
function drawRings() {
  const span = RING_COUNT * RING_GAP;
  rings.forEach((c, i) => {
    const r = ((i * RING_GAP + ringState.phase) % span) + 20;
    const t = r / span;                       // 0 = centre, 1 = edge
    c.setAttribute("cx", ringState.cx.toFixed(1));
    c.setAttribute("cy", ringState.cy.toFixed(1));
    c.setAttribute("r", r.toFixed(1));
    c.setAttribute("stroke-width", (10 + t * 34).toFixed(1));
    c.setAttribute("opacity", Math.min(1, t * 6).toFixed(2)); // fade in at the centre
  });
}

/* ---------- Fast rings: the same torn rings drawn on a <canvas> ----------
   Safari redraws the SVG turbulence filter over the whole screen every frame, mostly on the
   CPU, which lags on iPhone/iPad. Here the warp and the torn edge are computed per point on
   each ring instead (the same idea as feTurbulence + feDisplacementMap), which is cheap. */
const ringSvg = document.querySelector(".hero__rings");
const ringCanvas = document.querySelector(".hero__canvas");
const rctx = ringCanvas.getContext("2d");

// tiny seeded value-noise
const PERM = new Uint8Array(512);
{
  const p = Array.from({ length: 256 }, (_, i) => i);
  let s = 7;
  for (let i = 255; i > 0; i--) { s = (s * 16807) % 2147483647; const j = s % (i + 1); [p[i], p[j]] = [p[j], p[i]]; }
  for (let i = 0; i < 512; i++) PERM[i] = p[i & 255];
}
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const X = xi & 255, Y = yi & 255;
  const a = PERM[PERM[X] + Y], b = PERM[PERM[X + 1] + Y], c = PERM[PERM[X] + Y + 1], d = PERM[PERM[X + 1] + Y + 1];
  const ab = a + (b - a) * u, cd = c + (d - c) * u;
  return (ab + (cd - ab) * v) / 255;            // 0..1
}
const fbm2 = (x, y) => vnoise(x, y) * 0.667 + vnoise(x * 2 + 17.3, y * 2 + 9.1) * 0.333;

const WARP = 110;   // big wobble, like the SVG filter's displacement scale 90
const GRAIN = 9;    // torn edge, like the second (grain) displacement
const MAX_DPR = 1.5;   // canvas resolution cap: plenty for torn, grainy edges, far cheaper

function sizeRingCanvas() {
  const r = ringCanvas.getBoundingClientRect();
  const dpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
  ringCanvas.width = Math.max(1, Math.round(r.width * dpr));
  ringCanvas.height = Math.max(1, Math.round(r.height * dpr));
}
function drawRingsCanvas() {
  const W = ringCanvas.width, H = ringCanvas.height;
  const sc = Math.max(W, H) / 1000;                  // viewBox 1000, "slice" like the SVG
  const ox = (W - 1000 * sc) / 2, oy = (H - 1000 * sc) / 2;
  const span = RING_COUNT * RING_GAP;
  rctx.clearRect(0, 0, W, H);
  rctx.fillStyle = "#F2F0EA";
  const cx = ringState.cx, cy = ringState.cy;
  for (let i = 0; i < RING_COUNT; i++) {
    const r = ((i * RING_GAP + ringState.phase) % span) + 20;
    const t = r / span;
    const half = (10 + t * 34) / 2;   // same band thickness as the SVG circles' stroke-width
    rctx.globalAlpha = Math.min(1, t * 6);
    const n = Math.max(64, Math.ceil((2 * Math.PI * (r + half)) / 2.5));   // a point every ~2.5 units
    if (ringBuf.length < (n + 1) * 4) ringBuf = new Float32Array((n + 1) * 4 * 2);
    // pass 1: the big wobble, sampled once on the ring's centre line and shared by both
    // edges (so they bend together, like the SVG warp)
    for (let k = 0; k <= n; k++) {
      const a = (k % n) / n * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      const wx = cx + r * ca, wy = cy + r * sa;
      ringBuf[k * 4] = ca; ringBuf[k * 4 + 1] = sa;
      ringBuf[k * 4 + 2] = WARP * (fbm2(wx * 0.006, wy * 0.009) - 0.5);
      ringBuf[k * 4 + 3] = WARP * (fbm2(wx * 0.006 + 40, wy * 0.009 + 40) - 0.5);
    }
    // pass 2: outer edge forwards, inner edge backwards, each with its own fine tear
    rctx.beginPath();
    for (let side = 0; side < 2; side++) {
      const radius = side === 0 ? r + half : Math.max(1, r - half), seed = side * 57;
      for (let j = 0; j <= n; j++) {
        const k = side === 0 ? j : n - j, o = k * 4;
        const ca = ringBuf[o], sa = ringBuf[o + 1];
        const bx = cx + radius * ca, by = cy + radius * sa;
        const g = GRAIN * 0.8 * ((vnoise(bx * 0.9 + seed, by * 0.9) - 0.5) + 0.5 * (vnoise(bx * 2.1, by * 2.1 + seed) - 0.5));
        const px = ox + (bx + ringBuf[o + 2] + ca * g) * sc, py = oy + (by + ringBuf[o + 3] + sa * g) * sc;
        if (j === 0 && side === 0) rctx.moveTo(px, py); else rctx.lineTo(px, py);
      }
    }
    rctx.closePath();
    rctx.fill("nonzero");
  }
  rctx.globalAlpha = 1;
}
let ringBuf = new Float32Array(4096);

// which renderer: ?rings=svg / ?rings=canvas to compare; otherwise canvas on phones,
// tablets and Safari (where the SVG filter is slow), SVG everywhere else
const ringParam = new URLSearchParams(location.search).get("rings");
const isSafari = /^((?!chrome|android|crios|fxios|edg).)*safari/i.test(navigator.userAgent);
const useCanvasRings = ringParam ? ringParam === "canvas"
  : (!window.matchMedia("(pointer: fine)").matches || isSafari);
ringSvg.style.display = useCanvasRings ? "none" : "";
ringCanvas.style.display = useCanvasRings ? "" : "none";
if (useCanvasRings) { sizeRingCanvas(); addEventListener("resize", sizeRingCanvas); }
const paintRings = () => (useCanvasRings ? drawRingsCanvas() : drawRings());
let ringFrame = 0;

/* ---------- Type wall: scroll-driven marquee ---------- */
const wallRows = [...document.querySelectorAll(".wall__row")].map((row) => {
  const track = row.querySelector(".wall__track");
  const words = track.innerHTML.trim().split(/\s+(?![^<]*<\/em>)/); // keep <em>…</em> whole
  const unit = words.map((w) => `<span>${w}</span>`).join("");
  track.innerHTML = unit + unit + unit;
  return { track, speed: parseFloat(row.dataset.speed) || 1, x: 0, width: 0 };
});
function measureWall() {
  wallRows.forEach((r) => { r.width = r.track.scrollWidth / 3; });
}
let lastScroll = scrollY;
let scrollVel = 0;

/* ---------- About: reveal in order — words, then the photo, then the signature ----------
   when the about section scrolls in: the label and intro rise in, the photo wipes open from
   the bottom while it settles from a slight zoom, and once it's fully open the signature
   writes itself. timings live in styles.css (.about.is-shown) and PHOTO_DONE below. */
const aboutSection = document.querySelector(".about");
const sign = document.querySelector(".sign");
const PHOTO_DONE = 1750;   // ms until the photo has finished opening (css delay + duration)

/* the signature writes itself like a pen: the name in one stroke, a short lift, the underline
   flourish, then a quick tap for the closing dot. each stroke's speed follows its length and
   eases in as the pen lands. (a stylised signature on purpose, not the real one.) */
const finishSignature = () => sign.classList.add("is-signed");
function writeSignature(startAt) {
  if (!sign) return;
  if (reduceMotion || !sign.animate) return finishSignature();
  let at = startAt;
  sign.querySelectorAll(".sign__ink").forEach((path) => {
    const len = path.getTotalLength();
    const dot = len < 5;
    const dur = dot ? 80 : Math.max(450, len * 1.6);
    path.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], {
      duration: dur, delay: at, fill: "forwards",
      easing: dot ? "linear" : "cubic-bezier(.4,.05,.45,1)",
    });
    at += dur + (dot ? 0 : 200);                          // pen lifts before the next stroke
  });
  setTimeout(finishSignature, at);
}

if (aboutSection) {
  if (reduceMotion) {
    writeSignature(0);
  } else {
    aboutSection.classList.add("will-reveal");           // hidden states only apply with js running
    // plays once per visit, the first time the section scrolls into view
    new IntersectionObserver(([e], obs) => {
      if (!e.isIntersecting) return;
      obs.disconnect();
      aboutSection.classList.add("is-shown");
      writeSignature(PHOTO_DONE + 150);
    }, { threshold: 0.35 }).observe(aboutSection.querySelector(".about__spread"));
  }
}

/* ---------- Email, kept out of the page source ----------
   spam bots read raw html for "name@domain"; the address only gets put together here, in the
   visitor's browser, so people can still click it and it opens their mail app */
document.querySelectorAll("[data-user][data-host]").forEach((a) => {
  a.href = "mailto:" + a.dataset.user + "@" + a.dataset.host;
});

/* ---------- Photo protection: no right-click / long-press menu or dragging on photos ---------- */
const PROTECTED = ".shot, .about__photo";
document.addEventListener("contextmenu", (e) => { if (e.target.closest(PROTECTED)) e.preventDefault(); });
document.addEventListener("dragstart", (e) => { if (e.target.closest(PROTECTED)) e.preventDefault(); });

/* ---------- Generic scroll reveals ---------- */
const revealEls = document.querySelectorAll(".contact__title, .contact__mail, .work__list li, .news, .facts, .wall > .label, .work__head");
revealEls.forEach((el) => el.classList.add("reveal"));
const revealObs = new IntersectionObserver((entries) => {
  entries.forEach((e) => {
    if (e.isIntersecting) { e.target.classList.add("is-in"); revealObs.unobserve(e.target); }
  });
}, { threshold: 0.15, rootMargin: "0px 0px -8% 0px" });
revealEls.forEach((el) => revealObs.observe(el));

/* ---------- Phones: the project row in the middle of the screen lights up ---------- */
if (!finePointer) {
  const workList = document.querySelector(".work__list");
  const rowObs = new IntersectionObserver((entries) => {
    entries.forEach((e) => e.target.classList.toggle("is-active", e.isIntersecting));
    workList.classList.toggle("has-active", !!workList.querySelector(".project.is-active"));
  }, { rootMargin: "-45% 0px -45% 0px" });   // a thin band across the screen's middle
  workList.querySelectorAll(".project").forEach((p) => rowObs.observe(p));
}

/* ---------- Cursor + project preview ---------- */
/* (the pointer itself is the MacBook-style arrow/hand set in styles.css) */
const preview = document.querySelector(".preview");
const prev = { x: mouse.x, y: mouse.y, rot: 0 };

if (finePointer) {
  const previewLogo = preview.querySelector(".preview__logo");
  const previewLabel = preview.querySelector(".preview__label");
  document.querySelectorAll(".project").forEach((p) => {
    p.addEventListener("pointerenter", () => {
      preview.style.setProperty("--tone", p.dataset.tone);
      previewLogo.src = p.dataset.logo;
      previewLogo.classList.toggle("is-wordmark", p.dataset.logo.includes("wrap-"));
      previewLabel.textContent = p.dataset.label || (p.hasAttribute("href") ? "View on GitHub ↗" : "Case study coming soon");
      preview.classList.add("is-on");
    });
    p.addEventListener("pointerleave", () => {
      preview.classList.remove("is-on");
    });
  });
}

/* ---------- Contact heading: english + 6 translations ----------
   desktop: each hover shows the NEXT language (no timer); moving off brings english back.
     hover → malayalam, leave → english, hover → spanish … after chinese it starts over.
   phones: each tap shows the next language, and after the last one it's english again. */
const contactTitle = document.querySelector(".contact__title");
const langLayers = [...contactTitle.querySelectorAll(".contact__alt")];   // ml, es, fr, ar, hi, zh
let langIndex = -1;        // what's showing now; -1 = english
let lastLang = -1;         // the last translation shown, so the next hover moves on from it
function showLang(i) {
  langIndex = i;
  if (i >= 0) lastLang = i;
  contactTitle.classList.toggle("is-alt", i >= 0);
  langLayers.forEach((el, k) => el.classList.toggle("is-on", k === i));
}
if (finePointer) {
  contactTitle.querySelectorAll(".contact__en .l").forEach((l) => {
    l.addEventListener("pointerenter", () => {
      // gliding from one english line to another is still the same hover
      if (langIndex === -1) showLang((lastLang + 1) % langLayers.length);
    });
    l.addEventListener("pointerleave", (e) => {
      if (!e.relatedTarget || !e.relatedTarget.closest(".contact__en .l")) showLang(-1);
    });
  });
} else {
  contactTitle.addEventListener("click", () => {
    const next = langIndex + 1;
    showLang(next >= langLayers.length ? -1 : next);
  });
}

// same size as the english unless a language's longest line can't fit the screen;
// then just that language shrinks (line spacing stays the english one either way)
function fitLanguages() {
  const avail = contactTitle.parentElement.clientWidth
    - parseFloat(getComputedStyle(contactTitle.parentElement).paddingLeft)
    - parseFloat(getComputedStyle(contactTitle.parentElement).paddingRight);
  langLayers.forEach((layer) => {
    layer.style.setProperty("--fit", 1);
    const widest = Math.max(...[...layer.querySelectorAll(".l")].map((l) => l.scrollWidth));
    layer.style.setProperty("--fit", widest > avail ? (avail / widest).toFixed(3) : 1);
  });
}

/* ---------- Contact: DVD-style bouncing social doodles ---------- */
const contactSection = document.querySelector(".contact");
const arena = document.querySelector(".bounce");   // the doodles stay inside this box
const BOUNCE_COLORS = ["#F2F0EA", "#F2B53A", "#5BBF5A"];   // paper, sun, stem
const BOUNCE_SPEED = 1.4;                                   // px per frame
const bouncers = [...document.querySelectorAll(".bounce li")].map((el, i) => {
  const angle = (0.6 + i * 1.9) % (Math.PI * 2);            // different heading for each
  return {
    el, link: el.querySelector("a"),
    x: 0, y: 0,
    vx: Math.cos(angle) * BOUNCE_SPEED || BOUNCE_SPEED,
    vy: Math.sin(angle) * BOUNCE_SPEED || BOUNCE_SPEED,
    color: i % BOUNCE_COLORS.length,
    paused: false,
  };
});
bouncers.forEach((b) => {
  b.link.style.color = BOUNCE_COLORS[b.color];
  // hold still under the pointer (or keyboard focus) so it's easy to click
  b.link.addEventListener("pointerenter", () => { b.paused = true; });
  b.link.addEventListener("pointerleave", () => { b.paused = false; });
  b.link.addEventListener("focus", () => { b.paused = true; });
  b.link.addEventListener("blur", () => { b.paused = false; });
});
// size the arena: it starts just right of the english heading / email
function layoutArena() {
  const secLeft = contactSection.getBoundingClientRect().left;
  const textEls = [...document.querySelectorAll(".contact__en .l, .contact__mail")];
  const textRight = Math.max(...textEls.map((e) => e.getBoundingClientRect().right)) - secLeft;
  const left = Math.ceil(textRight + 32);
  const room = contactSection.clientWidth - left;
  contactSection.classList.toggle("is-stacked", room < 220);
  arena.style.left = `${left}px`;
}
function placeBouncers() {
  layoutArena();
  // start spread out across the arena
  const W = arena.clientWidth, H = arena.clientHeight;
  bouncers.forEach((b, i) => {
    const size = b.el.offsetWidth;
    b.x = (W - size) * (0.1 + i * 0.4);
    b.y = (H - size) * (0.2 + (i % 2) * 0.5);
    b.el.style.transform = `translate3d(${b.x}px,${b.y}px,0)`;
  });
}
let contactVisible = false;
new IntersectionObserver(([e]) => { contactVisible = e.isIntersecting; }).observe(contactSection);

// while a translation is showing, EACH of its lines is a solid block the doodles bounce
// off, so the wall follows that language's text like a staircase
const WALL_PAD = 10;
function translationWalls() {
  const layer = contactTitle.querySelector(".contact__alt.is-on");
  if (!layer) return [];
  const a = arena.getBoundingClientRect();
  const range = document.createRange();
  return [...layer.querySelectorAll(".l")].map((l) => {
    const r = l.getBoundingClientRect();          // the line's height
    range.selectNodeContents(l);
    const ink = range.getBoundingClientRect();    // the words' own width: right-aligned arabic
                                                  // lines are full-width boxes, so hug the words
    return {
      x1: ink.left - a.left - WALL_PAD, x2: ink.right - a.left + WALL_PAD,
      y1: r.top - a.top + 6,            y2: r.bottom - a.top - 6,   // trim the line-box slack
    };
  });
}
// push a doodle out of one block along the shortest way out, and bounce it
function resolveBlock(b, size, r, W, H) {
  if (b.x >= r.x2 || b.x + size <= r.x1 || b.y >= r.y2 || b.y + size <= r.y1) return false;
  const exits = [
    { d: r.x2 - b.x,          ok: r.x2 + size <= W, go: () => { b.x = r.x2;        b.vx =  Math.abs(b.vx); } },
    { d: b.x + size - r.x1,   ok: r.x1 - size >= 0, go: () => { b.x = r.x1 - size; b.vx = -Math.abs(b.vx); } },
    { d: r.y2 - b.y,          ok: r.y2 + size <= H, go: () => { b.y = r.y2;        b.vy =  Math.abs(b.vy); } },
    { d: b.y + size - r.y1,   ok: r.y1 - size >= 0, go: () => { b.y = r.y1 - size; b.vy = -Math.abs(b.vy); } },
  ].filter((e) => e.ok).sort((p, q) => p.d - q.d);
  if (!exits.length) return false;
  exits[0].go();
  return true;
}
// doodles bounce off each other instead of piling up (equal-mass circle collision)
function collideBouncers() {
  for (let i = 0; i < bouncers.length; i++) {
    for (let j = i + 1; j < bouncers.length; j++) {
      const p = bouncers[i], q = bouncers[j];
      const size = p.el.offsetWidth * 0.8;                  // a bit under the box: the doodle itself
      const dx = q.x - p.x, dy = q.y - p.y;
      const dist = Math.hypot(dx, dy) || 0.01;
      if (dist >= size) continue;
      const nx = dx / dist, ny = dy / dist, push = (size - dist) / 2;
      if (!p.paused) { p.x -= nx * push; p.y -= ny * push; }
      if (!q.paused) { q.x += nx * push; q.y += ny * push; }
      const rel = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny;
      if (rel < 0) {                                        // only if moving toward each other
        if (!p.paused) { p.vx += rel * nx; p.vy += rel * ny; }
        if (!q.paused) { q.vx -= rel * nx; q.vy -= rel * ny; }
      }
    }
  }
}

function stepBouncers() {
  const W = arena.clientWidth, H = arena.clientHeight;
  const walls = translationWalls();
  collideBouncers();
  for (const b of bouncers) {
    if (b.paused) continue;
    const size = b.el.offsetWidth;
    b.x += b.vx; b.y += b.vy;
    let hit = false;
    // phones: tilting steers the doodles downhill (speed stays the same, only direction bends)
    if (tilt.on) { b.vx += tilt.x * 0.09; b.vy += tilt.y * 0.09; }
    // keep a steady DVD speed even after doodle-on-doodle bumps
    const sp = Math.hypot(b.vx, b.vy) || 1;
    b.vx *= BOUNCE_SPEED / sp; b.vy *= BOUNCE_SPEED / sp;
    for (const r of walls) if (resolveBlock(b, size, r, W, H)) hit = true;
    if (b.x <= 0)            { b.x = 0;            b.vx =  Math.abs(b.vx); hit = true; }
    if (b.x >= W - size)     { b.x = W - size;     b.vx = -Math.abs(b.vx); hit = true; }
    if (b.y <= 0)            { b.y = 0;            b.vy =  Math.abs(b.vy); hit = true; }
    if (b.y >= H - size)     { b.y = H - size;     b.vy = -Math.abs(b.vy); hit = true; }
    if (hit) {   // DVD moment: new colour on every bounce
      b.color = (b.color + 1) % BOUNCE_COLORS.length;
      b.link.style.color = BOUNCE_COLORS[b.color];
    }
    b.el.style.transform = `translate3d(${b.x.toFixed(1)}px,${b.y.toFixed(1)}px,0)`;
  }
}

/* ---------- One loop for everything ---------- */
function frame() {
  // ease the tilt so small hand wobbles don't make things jitter
  tilt.x = lerp(tilt.x, tilt.tx, 0.08);
  tilt.y = lerp(tilt.y, tilt.ty, 0.08);

  // scroll velocity (smoothed)
  const s = scrollY;
  scrollVel = lerp(scrollVel, s - lastScroll, 0.12);
  lastScroll = s;

  // rings
  if (heroVisible) {
    ringState.phase += 0.35 + Math.abs(scrollVel) * 0.15;
    // phones: tilting slides the rings' centre around; otherwise they lean toward the cursor
    const tx = tilt.on ? 500 + tilt.x * 170 : 500 + (mouse.x / innerWidth - 0.5) * 140;
    const ty = tilt.on ? 500 + tilt.y * 170 : 500 + (mouse.y / innerHeight - 0.5) * 140;
    ringState.cx = lerp(ringState.cx, tx, 0.04);
    ringState.cy = lerp(ringState.cy, ty, 0.04);
    // canvas rings move slowly, so 30 redraws a second look the same and cost half
    ringFrame = (ringFrame + 1) % 2;
    if (!useCanvasRings || ringFrame === 0) paintRings();
  }

  // type wall
  wallRows.forEach((r) => {
    if (!r.width) return;
    r.x -= r.speed * (0.6 + Math.abs(scrollVel) * 0.35) * Math.sign(scrollVel || 1);
    r.x = ((r.x % r.width) - r.width) % r.width;
    r.track.style.transform = `translate3d(${r.x.toFixed(2)}px,0,0)`;
  });

  if (contactVisible) stepBouncers();

  // project preview card follows the pointer
  if (finePointer) {

    const dx = mouse.x - prev.x;
    prev.x = lerp(prev.x, mouse.x, 0.12);
    prev.y = lerp(prev.y, mouse.y, 0.12);
    prev.rot = lerp(prev.rot, Math.max(-12, Math.min(12, dx * 0.15)), 0.1);
    // sit beside the pointer (not on top of the title), flip left near the right edge
    const side = mouse.x + 40 + 280 > innerWidth ? -40 - 280 : 40;
    preview.style.translate = `${prev.x + side}px ${prev.y}px`;
    preview.style.rotate = `${prev.rot}deg`;
  }

  requestAnimationFrame(frame);
}

function start() {
  measureWall();
  fitLanguages();
  placeBouncers();
  paintRings();
  if (reduceMotion) return; // static, still beautiful
  requestAnimationFrame(frame);
}
addEventListener("resize", () => { measureWall(); fitLanguages(); layoutArena(); });
// the translation fonts can arrive after the page's own fonts; re-fit when they do
if (document.fonts) document.fonts.addEventListener("loadingdone", fitLanguages);
(document.fonts ? document.fonts.ready : Promise.resolve()).then(start);
