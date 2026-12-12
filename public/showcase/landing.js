// Landing page hero: plays the double-click demo (index.html #demo) as a loop of 4 steps.
// The steps are drawn by landing.css from data-step. With reduced motion, it shows the
// last step (the bug caught) and stays there.
(() => {
  const demo = document.getElementById('demo');
  if (!demo) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    demo.dataset.step = '4';
    return;
  }
  const HOLD = [1400, 1500, 1700, 1700, 2600]; // ms on steps 0..4
  let step = 0;
  let timer = null;
  const next = () => {
    step = (step + 1) % HOLD.length;
    demo.dataset.step = String(step);
    timer = setTimeout(next, HOLD[step]);
  };
  // Only run while it's on screen.
  new IntersectionObserver(([e]) => {
    if (e.isIntersecting && !timer) timer = setTimeout(next, HOLD[step]);
    else if (!e.isIntersecting && timer) { clearTimeout(timer); timer = null; }
  }).observe(demo);
})();
