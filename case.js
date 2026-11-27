/* ==========================================================
   Case study pages — motion
   on open: the label, logo, title, intro line and facts come in one after another.
   on scroll: each section, list item, screenshot and the next-project link rises in once.
   the hidden starting states only apply while <html> has the "anim" class, which the
   inline script in each page's <head> adds (skipped for reduced motion), so nothing ever
   stays hidden if this file fails to load.
   ========================================================== */
(() => {
  const root = document.documentElement;
  if (!root.classList.contains("anim")) return;

  // stagger the facts row (role / platform / stack ...)
  document.querySelectorAll(".case__meta > div").forEach((el, i) => el.style.setProperty("--i", i));

  // entrance, on the next frame so the starting state is painted first
  requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add("case-in")));

  // scroll reveals
  const targets = document.querySelectorAll(".case__block, .case__list li, .shot, .case__next");
  // list items, and the two screenshots, come in one after another
  document.querySelectorAll(".case__list, .case__shots").forEach((group) =>
    group.querySelectorAll("li, .shot").forEach((el, i) => el.style.setProperty("--i", i))
  );
  const io = new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (!e.isIntersecting) return;
      e.target.classList.add("is-up");
      io.unobserve(e.target);
    });
  }, { threshold: 0.15, rootMargin: "0px 0px -8% 0px" });
  targets.forEach((el) => io.observe(el));
})();
