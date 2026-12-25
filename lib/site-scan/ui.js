// UI checks for any page, run at each screen size. Everything here looks at what a
// visitor sees (sizes, positions, styles) or does (clicks, Tab), never at source code.
//
//   layout   cut-off text, overlapping text, stretched images, popups covering the screen,
//            tap targets too small and text too small (phone), sideways scrolling
//   clicks   menu buttons and toggles that do nothing or throw errors when clicked,
//            phone menu that doesn't open
//   focus    keyboard focus that can't be seen
const VIEWPORTS = {
  desktop: { width: 1366, height: 900 },
  tablet: { width: 820, height: 1180 },
  phone: { width: 390, height: 844 },
};

// Runs in the page. size: 'desktop' | 'tablet' | 'phone'.
function layoutChecks(size) {
  const out = { overflowX: 0, wide: [], clipped: [], overlaps: [], stretched: [], covered: [], smallTargets: [], smallText: [], sel: {} };
  // A CSS selector for the first element behind each problem, so a screenshot can point at it.
  const cssPath = (el) => {
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
      if (e.id && /^[A-Za-z][\w-]*$/.test(e.id) && document.querySelectorAll(`#${e.id}`).length === 1) { parts.unshift(`#${e.id}`); break; }
      const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [];
      parts.unshift(same.length > 1 ? `${e.tagName.toLowerCase()}:nth-of-type(${same.indexOf(e) + 1})` : e.tagName.toLowerCase());
    }
    return parts.join(' > ');
  };
  const mark = (key, el) => { if (!out.sel[key]) out.sel[key] = cssPath(el); };
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const shown = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05 && !el.closest('[aria-hidden="true"]');
  };
  const desc = (el) => {
    let d = el.tagName.toLowerCase();
    if (el.id) d += `#${el.id}`;
    else if (typeof el.className === 'string' && el.className.trim()) d += `.${el.className.trim().split(/\s+/).slice(0, 2).join('.')}`;
    const t = (el.innerText || el.getAttribute('aria-label') || el.alt || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return t ? `${d} "${t}"` : d;
  };
  // Hidden on purpose for screen readers (.sr-only, visually-hidden) or text sized to 0.
  const srOnly = (el) => {
    for (let e = el; e && e !== document.body; e = e.parentElement) {
      const st = getComputedStyle(e);
      const r = e.getBoundingClientRect();
      if ((r.width <= 2 || r.height <= 2) && /(hidden|clip)/.test(st.overflow)) return true;
      if (st.clip && st.clip !== 'auto' && /rect\(0/.test(st.clip.replace(/px/g, ''))) return true;
      if (/inset\(50%\)|inset\(100%\)/.test(st.clipPath)) return true;
      if (/(^|\s)(sr-only|visually-hidden|screen-reader-text|visuallyhidden)(\s|$)/.test(typeof e.className === 'string' ? e.className : '')) return true;
    }
    return false;
  };
  // Text that is cut or hidden on purpose: line clamps, a fade-out over the last line, text pushed
  // off-screen or made invisible (image replacement).
  const hiddenOnPurpose = (el, s) => {
    const clamp = (v) => v && v !== 'none' && v !== 'normal';
    if (clamp(s.webkitLineClamp) || clamp(s.lineClamp)) return true;
    if (parseFloat(s.textIndent) <= -100 || parseFloat(s.fontSize) < 1 || /^(transparent|rgba\(.*,\s*0\))$/.test(s.color)) return true;
    for (const pseudo of ['::after', '::before']) {
      const p = getComputedStyle(el, pseudo);
      // A fade covers the last line only; an overlay as tall as the box hides nothing on purpose.
      if (p.content !== 'none' && p.position === 'absolute' && /gradient/.test(p.backgroundImage + p.maskImage) && parseFloat(p.height) < el.clientHeight) return true;
    }
    return false;
  };
  // Elements meant to slide sideways (carousels, scrollable strips) are skipped by most checks.
  const inScroller = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (/(auto|scroll|hidden|clip)/.test(s.overflowX) && p.scrollWidth > p.clientWidth + 2) return true;
    }
    return false;
  };

  // Sideways scrolling, and the outermost elements that stick out.
  out.overflowX = document.documentElement.scrollWidth - vw;
  // Only count it when a visitor can really move the page sideways. overflow-x: hidden or
  // clip on <html>, or on <body> when <html> leaves it visible, stops them (scripts still could).
  const htmlX = getComputedStyle(document.documentElement).overflowX;
  const bodyX = getComputedStyle(document.body).overflowX;
  if (/hidden|clip/.test(htmlX) || (htmlX === 'visible' && /hidden|clip/.test(bodyX))) out.overflowX = 0;
  if (out.overflowX > 2) {
    const y = window.scrollY;
    window.scrollTo(out.overflowX, y);
    const moved = window.scrollX > 0;
    window.scrollTo(0, y);
    if (!moved) out.overflowX = 0;
  }
  if (out.overflowX > 2) {
    const wide = [];
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.right > vw + 2 && shown(el) && !wide.some((w) => w.el.contains(el))) { wide.push({ el, d: `${desc(el)} (${Math.round(r.right - vw)}px past the edge)` }); mark('wide', el); }
      if (wide.length >= 5) break;
    }
    out.wide = wide.map((w) => w.d);
  }

  // Leaf text elements: the ones that directly hold text.
  const texts = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const seen = new Set();
  while (walker.nextNode() && texts.length < 1500) {
    const el = walker.currentNode.parentElement;
    if (!el || seen.has(el) || walker.currentNode.textContent.trim().length < 2) continue;
    if (/^(SCRIPT|STYLE|NOSCRIPT|OPTION|TEXTAREA)$/.test(el.tagName)) continue;
    seen.add(el);
    if (shown(el)) texts.push(el);
  }

  for (const el of texts) {
    const s = getComputedStyle(el);
    // Cut-off text: the box hides overflowing text, without "…" to show it on purpose.
    if (out.clipped.length < 8 && /(hidden|clip)/.test(s.overflow + s.overflowX + s.overflowY) && s.textOverflow !== 'ellipsis'
      && (el.scrollWidth > el.clientWidth + 4 || el.scrollHeight > el.clientHeight + 4) && el.clientHeight > 0
      && !inScroller(el) && !srOnly(el) && !hiddenOnPurpose(el, s) && el.innerText.trim().length > 3) {
      out.clipped.push(desc(el));
      mark('clipped', el);
    }
    // Text too small to read on a phone.
    // Text under 4 px is hidden on purpose (icon labels), not meant to be read.
    if (size === 'phone' && out.smallText.length < 5 && parseFloat(s.fontSize) < 11 && parseFloat(s.fontSize) >= 4 && !srOnly(el) && el.innerText.trim().length > 15) {
      out.smallText.push(`${desc(el)} (${s.fontSize})`);
      mark('smallText', el);
    }
  }

  // Overlapping text: two different text boxes on top of each other.
  // Text inside fixed boxes is left to the see-through check below.
  const inFixed = (el) => { for (let e = el; e && e !== document.body; e = e.parentElement) { const p = getComputedStyle(e).position; if (p === 'fixed' || p === 'sticky') return true; } return false; };
  const boxes = texts.slice(0, 600).map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ el }) => !inScroller(el) && !inFixed(el));
  for (let i = 0; i < boxes.length && out.overlaps.length < 6; i++) {
    for (let j = i + 1; j < boxes.length && out.overlaps.length < 6; j++) {
      const a = boxes[i];
      const b = boxes[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w <= 4 || h <= 4) continue;
      const smaller = Math.min(a.r.width * a.r.height, b.r.width * b.r.height);
      if ((w * h) / smaller < 0.3) continue;
      // Boxes can overlap where the text does not (a floated label with the headline wrapping around it):
      // compare the lines of text themselves.
      const lines = (el) => { const rg = document.createRange(); rg.selectNodeContents(el); return [...rg.getClientRects()]; };
      const lb = lines(b.el);
      if (!lines(a.el).some((p) => lb.some((q) => Math.min(p.right, q.right) - Math.max(p.left, q.left) > 4 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 4))) continue;
      // Only if both are actually painted where they overlap (not one hidden under a solid box).
      const x = Math.max(a.r.left, b.r.left) + w / 2;
      const y = Math.max(a.r.top, b.r.top) + h / 2;
      if (y < 0 || y > vh || x < 0 || x > vw) continue;
      const stack = document.elementsFromPoint(x, y);
      const ia = stack.findIndex((e) => a.el === e || a.el.contains(e));
      const ib = stack.findIndex((e) => b.el === e || b.el.contains(e));
      if (ia < 0 || ib < 0) continue;
      const between = stack.slice(Math.min(ia, ib) + 1, Math.max(ia, ib));
      const opaque = between.some((e) => { const bg = getComputedStyle(e).backgroundColor; return bg && !/rgba\(.*,\s*0\)$|transparent/.test(bg); });
      if (!opaque) { out.overlaps.push(`${desc(a.el)} overlaps ${desc(b.el)}`); mark('overlaps', a.el); }
    }
  }

  // Stretched or squashed images.
  for (const img of document.images) {
    if (out.stretched.length >= 6 || !img.naturalWidth || !shown(img)) continue;
    const fit = getComputedStyle(img).objectFit;
    if (fit === 'cover' || fit === 'contain' || fit === 'scale-down') continue;
    const r = img.getBoundingClientRect();
    if (r.width < 24 || r.height < 24) continue;
    const ratio = (r.width / r.height) / (img.naturalWidth / img.naturalHeight);
    if (ratio > 1.15 || ratio < 0.87) mark('stretched', img);
    if (ratio > 1.15 || ratio < 0.87) out.stretched.push(`${desc(img)} (${ratio > 1 ? 'stretched wide' : 'squashed'} by ${Math.round(Math.abs(ratio - 1) * 100)}%)`);
  }

  // Buttons and links drawn on top of each other (a close ✕ over "Accept").
  out.offEdge = [];
  out.stacked = [];
  out.seeThrough = [];
  const controls = [...document.querySelectorAll('a[href], button, [role=button], input[type=button], input[type=submit]')]
    .filter((el) => shown(el) && !srOnly(el) && !inScroller(el))
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .filter(({ r }) => r.bottom > 0 && r.top < vh);
  // A card that is one big link with small buttons on it (☆ save, ✕ hide) is a normal design, as long as
  // each button is fully on the card, on top of it wherever you tap, and clear of the card's own text.
  const onCardLink = (card, button) => {
    const [c, b] = [card.r, button.r];
    if (!card.el.matches('a[href]') || c.height < b.height * 2 || c.width < b.width * 2) return false;
    if (b.left < c.left || b.right > c.right || b.top < c.top || b.bottom > c.bottom) return false;
    const taps = [[0.5, 0.5], [0.15, 0.5], [0.85, 0.5], [0.5, 0.15], [0.5, 0.85]]
      .map(([x, y]) => [b.left + b.width * x, b.top + b.height * y])
      .filter(([x, y]) => x >= 0 && x < vw && y >= 0 && y < vh);
    if (!taps.length || !taps.every(([x, y]) => button.el.contains(document.elementFromPoint(x, y)))) return false;
    const range = document.createRange();
    const texts = document.createTreeWalker(card.el, NodeFilter.SHOW_TEXT);
    while (texts.nextNode()) {
      if (!texts.currentNode.data.trim()) continue;
      range.selectNodeContents(texts.currentNode);
      if ([...range.getClientRects()].some((t) => t.left < b.right && t.right > b.left && t.top < b.bottom && t.bottom > b.top)) return false;
    }
    return true;
  };
  for (let i = 0; i < controls.length && out.stacked.length < 4; i++) {
    for (let j = i + 1; j < controls.length && out.stacked.length < 4; j++) {
      const a = controls[i];
      const b = controls[j];
      if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
      // A banner over a page button is "covers the screen", not two buttons colliding.
      if (inFixed(a.el) !== inFixed(b.el)) continue;
      if (onCardLink(a, b) || onCardLink(b, a)) continue;
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left);
      const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (w > 4 && h > 4 && (w * h) / Math.min(a.r.width * a.r.height, b.r.width * b.r.height) > 0.25) {
        out.stacked.push(`${desc(a.el)} and ${desc(b.el)}`);
        mark('stacked', b.el);
      }
    }
  }
  // Fixed boxes (popups, cookie banners) whose buttons or text run off the screen: there is
  // no scrolling to reach them.
  const fixedBoxes = [...document.body.querySelectorAll('*')].filter((el) => {
    const st = getComputedStyle(el);
    return (st.position === 'fixed' || st.position === 'sticky') && shown(el);
  });
  for (const box of fixedBoxes) {
    for (const el of box.querySelectorAll('a, button, [role=button], p, span, h2, h3, label')) {
      if (out.offEdge.length >= 4 || !shown(el) || srOnly(el) || !(el.innerText || '').trim()) continue;
      const r = el.getBoundingClientRect();
      if (r.right > vw + 2 || r.left < -2) {
        out.offEdge.push(`${desc(el)} (${Math.round(r.right > vw ? r.right - vw : -r.left)}px off the screen)`);
        mark('offEdge', el);
      }
    }
  }
  // See-through fixed boxes: page text shows through behind the box's own text.
  for (const box of fixedBoxes) {
    if (out.seeThrough.length >= 2 || out.seeThrough.some((t) => t.el.contains(box))) continue;
    const r = box.getBoundingClientRect();
    if (r.width * r.height < vw * vh * 0.05) continue;
    let hits = 0;
    for (const t of [...box.querySelectorAll('p, span, h2, h3, div')].filter((e) => e.childElementCount === 0 && (e.innerText || '').trim().length > 10).slice(0, 8)) {
      const tr = t.getBoundingClientRect();
      const px = tr.left + Math.min(tr.width / 2, 40);
      const py = tr.top + tr.height / 2;
      const stack = document.elementsFromPoint(px, py);
      // Text drawn under another fixed bar is not seen at all, so it cannot be see-through.
      if (stack[0] && !box.contains(stack[0]) && inFixed(stack[0])) continue;
      const i = stack.findIndex((e) => !box.contains(e));
      if (i < 0) continue;
      const inside = stack.slice(0, i).filter((e) => box.contains(e));
      const opaque = inside.some((e) => { const m = getComputedStyle(e).backgroundColor.match(/rgba?\(([^)]+)\)/); if (!m) return false; const a = m[1].split(',')[3]; return a === undefined || Number(a) > 0.85; });
      const under = stack[i];
      if (!opaque && under && (under.innerText || '').trim().length > 2 && !box.contains(under) && under !== document.body && under !== document.documentElement) hits++;
    }
    if (hits) { out.seeThrough.push({ el: box, d: `${desc(box)}` }); mark('seeThrough', box); }
  }
  out.seeThrough = out.seeThrough.map((t) => t.d);

  // Fixed or sticky boxes covering a big share of the first screen (popups, banners, headers).
  for (const el of document.body.querySelectorAll('*')) {
    const s = getComputedStyle(el);
    if (s.position !== 'fixed' && s.position !== 'sticky') continue;
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    const share = (w * h) / (vw * vh);
    if (share > 0.3 && !out.covered.some((c) => c.el.contains(el))) mark('covered', el);
    if (share > 0.3 && !out.covered.some((c) => c.el.contains(el))) out.covered.push({ el, d: `${desc(el)} covers ${Math.round(share * 100)}% of the screen` });
  }
  out.covered = out.covered.slice(0, 3).map((c) => c.d);

  // Tap targets smaller than 24×24 px on a phone (WCAG 2.5.8). Like WCAG, a small target is
  // fine when a 24 px circle on its centre touches no other target. Text fields and
  // links inside sentences are left out.
  if (size === 'phone') {
    const targets = [...document.querySelectorAll('a[href], button, input[type=checkbox], input[type=radio], input[type=button], input[type=submit], select, [role=button], [onclick]')]
      .filter((el) => shown(el) && !inScroller(el))
      .map((el) => ({ el, r: el.getBoundingClientRect() }));
    for (const { el, r } of targets) {
      if (out.smallTargets.length >= 8) break;
      if (r.width >= 24 && r.height >= 24) continue;
      // Inline links inside a sentence are exempt (WCAG), including footnote links in <sup>.
      let block = el.parentElement;
      while (block && getComputedStyle(block).display === 'inline') block = block.parentElement;
      if (getComputedStyle(el).display === 'inline' && block && block.innerText.trim().length > (el.innerText || '').trim().length + 20) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const crowded = targets.some((o) => o.el !== el && !o.el.contains(el) && !el.contains(o.el)
        && Math.max(o.r.left - cx, 0, cx - o.r.right) ** 2 + Math.max(o.r.top - cy, 0, cy - o.r.bottom) ** 2 < 12 * 12);
      if (crowded) mark('smallTargets', el);
      if (crowded) out.smallTargets.push(`${desc(el)} (${Math.round(r.width)}×${Math.round(r.height)}px)`);
    }
  }
  return out;
}

const LOAD_FAILURE = /^Refused to (execute|load|apply)/;

const SIZE_NAME = { desktop: 'desktop', tablet: 'a tablet', phone: 'a phone' };

function layoutFindings(size, r, finding) {
  const list = [];
  const on = SIZE_NAME[size];
  const f = { push: (x, key) => list.push({ ...x, sel: r.sel[key], size }) };
  if (r.overflowX > 2) f.push(finding('ui', 'medium', `Page scrolls sideways on ${on} (${r.overflowX}px too wide)`, r.wide.join('; ')), 'wide');
  if (r.clipped.length) f.push(finding('ui', 'medium', `Text is cut off on ${on} (${r.clipped.length} place${r.clipped.length > 1 ? 's' : ''})`, 'The box is too small for its text and hides the rest.', r.clipped.join('; ')), 'clipped');
  if (r.overlaps.length) f.push(finding('ui', 'medium', `Text overlaps other text on ${on}`, '', r.overlaps.join('; ')), 'overlaps');
  if (r.stretched.length) f.push(finding('ui', 'low', `Stretched or squashed image on ${on}`, '', r.stretched.join('; ')), 'stretched');
  if (r.offEdge.length) f.push(finding('ui', 'high', `A fixed bar or popup runs off the screen on ${on}`, 'Part of a box that stays put while you scroll (a header, menu bar or cookie banner) is outside the screen and cannot be scrolled to.', r.offEdge.join('; ')), 'offEdge');
  if (r.stacked.length) f.push(finding('ui', 'medium', `Buttons on top of each other on ${on}`, 'One button covers another, so the wrong one may get tapped.', r.stacked.join('; ')), 'stacked');
  if (r.seeThrough.length) f.push(finding('ui', 'medium', `See-through popup or banner on ${on}`, 'Page text shows through behind its text, which makes both hard to read.', r.seeThrough.join('; ')), 'seeThrough');
  if (r.covered.length) f.push(finding('ui', 'low', `A fixed box covers much of the screen on ${on}`, 'Popups, banners or sticky headers hide the page until closed.', r.covered.join('; ')), 'covered');
  if (r.smallTargets.length) f.push(finding('ui', 'low', `Buttons or links too small to tap on a phone (${r.smallTargets.length}${r.smallTargets.length >= 8 ? '+' : ''})`, 'Under 24×24 px (WCAG 2.5.8).', r.smallTargets.join('; ')), 'smallTargets');
  if (r.smallText.length) f.push(finding('ui', 'low', 'Text too small to read on a phone', 'Under 11 px.', r.smallText.join('; ')), 'smallText');
  return list;
}

/**
 * Click every visible menu button and toggle (aria-expanded, aria-controls, type=button,
 * summary) and check that something visibly changes. Links and form submits are never
 * clicked, so the scan never leaves the page or sends anything.
 */
// What a button can leave open: its own aria state, open dialogs and open details.
const openState = (el) => `${el.getAttribute('aria-expanded')}|${el.getAttribute('aria-pressed')}|${document.querySelectorAll('dialog[open], details[open], [aria-modal=true]').length}`;

async function clickChecks(page, size, finding, consoleErrors) {
  const f = [];
  const handles = await page.$$('button:not([type=submit]):not([disabled]), [role=button], [aria-expanded], summary');
  const dead = [];
  const broke = [];
  let deadSel = null;
  let brokeSel = null;
  let tried = 0;
  for (const h of handles) {
    if (tried >= 25) break;
    const info = await h.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      if (r.width < 2 || r.height < 2 || s.visibility === 'hidden' || s.display === 'none' || el.closest('form') || el.closest('a[href]')) return null;
      if (el.tagName === 'A' && el.getAttribute('href') && !/^#|^javascript:/i.test(el.getAttribute('href'))) return null;
      const t = (el.innerText || el.getAttribute('aria-label') || el.title || '').trim().replace(/\s+/g, ' ').slice(0, 40);
      // Skip consent buttons: accepting or rejecting cookies changes the site for the visitor.
      if (/accept|reject|agree|consent|cookie|allow all|decline|close|dismiss|×|✕/i.test(t)) return null;
      let sel = el.tagName.toLowerCase();
      for (let e = el, parts = []; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
        if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) { parts.unshift(`#${e.id}`); sel = parts.join(' > '); break; }
        const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [];
        parts.unshift(same.length > 1 ? `${e.tagName.toLowerCase()}:nth-of-type(${same.indexOf(e) + 1})` : e.tagName.toLowerCase());
        sel = parts.join(' > ');
      }
      return { t, sel, d: el.tagName.toLowerCase() + (el.id ? `#${el.id}` : typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : '') };
    }).catch(() => null);
    if (!info) continue;
    tried++;
    const before = await page.evaluate(() => {
      window.__scanMutations = 0;
      window.__scanObserver?.disconnect();
      window.__scanObserver = new MutationObserver((m) => { window.__scanMutations += m.length; });
      window.__scanObserver.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true });
      return { url: location.href, y: scrollY };
    });
    const errorsBefore = consoleErrors.length;
    const stateBefore = await h.evaluate(openState).catch(() => null);
    // On screen but under an open dialog or modal: the click can only time out, so do not wait the full 2 s. Other covers (a banner) may slide away.
    const covered = await h.evaluate((el) => {
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) return false;
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return Boolean(top) && !el.contains(top) && !top.contains(el) && Boolean(top.closest('dialog[open], [aria-modal="true"]'));
    }).catch(() => false);
    const clicked = await h.click({ timeout: covered ? 300 : 2_000, noWaitAfter: true }).then(() => true).catch(() => false);
    if (!clicked) continue;
    // Full 400 ms: a spinner at once can still be followed by an uncaught error, which must be blamed on this button.
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({ url: location.href, y: scrollY, n: window.__scanMutations })).catch(() => null);
    if (!after) break; // the page navigated away
    const label = `${info.d}${info.t ? ` "${info.t}"` : ''}`;
    // A tracker or ad that fails to load during the click window is not the button's fault.
    const caused = consoleErrors.slice(errorsBefore).filter((e) => e.startsWith('Uncaught') || !LOAD_FAILURE.test(e));
    if (caused.length) { broke.push(`${label}: ${caused[caused.length - 1].slice(0, 120)}`); brokeSel = brokeSel || info.sel; }
    else if (after.n === 0 && after.url === before.url && after.y === before.y) { dead.push(label); deadSel = deadSel || info.sel; }
    if (after.url !== before.url) {
      await page.goBack({ timeout: 10_000 }).catch(() => {});
      break;
    }
    const stateOpen = await h.evaluate(openState).catch(() => null);
    await page.keyboard.press('Escape').catch(() => {});
    // Close it again, unless Escape already put it back as it was (a second click would reopen a dialog).
    const stateAfter = await h.evaluate(openState).catch(() => null);
    if (stateOpen === stateBefore || stateAfter !== stateBefore) {
      const reachable = await h.isVisible().catch(() => false);
      if (reachable) {
        await h.click({ timeout: 1_000, noWaitAfter: true }).catch(() => {});
        await page.waitForTimeout(150);
      }
    }
  }
  const on = SIZE_NAME[size];
  if (broke.length) f.push({ ...finding('ui', 'high', `Clicking a button causes a JavaScript error on ${on}`, '', broke.slice(0, 5).join('; ')), sel: brokeSel, size });
  if (dead.length) f.push({ ...finding('ui', 'medium', `Button does nothing when clicked on ${on} (${dead.length})`, 'Nothing on the page changed after clicking.', dead.slice(0, 6).join('; ')), sel: deadSel, size });
  return { findings: f, tried };
}

// Phone: if the main navigation's links are hidden, some menu button must reveal them.
async function phoneMenuCheck(page, finding) {
  const count = () => page.evaluate(() => [...document.querySelectorAll('a[href], button, [role=menuitem]')]
    .filter((a) => { const r = a.getBoundingClientRect(); const st = getComputedStyle(a); return r.width > 1 && r.height > 1 && r.bottom > 0 && r.top < innerHeight && st.visibility !== 'hidden' && Number(st.opacity) > 0.05; }).length);
  const state = await page.evaluate(() => {
    const nav = document.querySelector('header nav, nav[aria-label], [role=navigation], nav');
    if (!nav) return null;
    const items = [...nav.querySelectorAll('a[href], button')];
    const visible = items.filter((a) => { const r = a.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(a).visibility !== 'hidden'; });
    return { total: items.length, visible: visible.length };
  });
  if (!state || state.total < 3 || state.visible >= 2) return [];
  const toggles = (await page.$$('[aria-controls][aria-expanded], button[aria-label*="menu" i], [id*="hamburger" i], [class*="hamburger" i], button[class*="menu" i], button[class*="burger" i], button[class*="nav" i][class*="toggle" i]'));
  const shownToggles = [];
  for (const t of toggles) if (await t.isVisible().catch(() => false)) shownToggles.push(t);
  if (!shownToggles.length) return [{ ...finding('ui', 'high', 'No way to open the menu on a phone', `The ${state.total} menu items are hidden and no menu button was found.`), size: 'phone' }];
  // Open counts when the button says it is expanded or more items become visible.
  for (const t of shownToggles.slice(0, 3)) {
    const before = await count();
    await t.click({ timeout: 2_000 }).catch(() => {});
    await page.waitForTimeout(700);
    const expanded = await t.getAttribute('aria-expanded').catch(() => null);
    if (expanded === 'true' || (await count()) >= before + 2) return [];
  }
  return [{ ...finding('ui', 'high', 'Phone menu button does not open the menu', 'After tapping it, no more menu items appear.'), size: 'phone' }];
}

// Tab through the first links and buttons and check focus is visible on each.
async function focusCheck(page, finding) {
  const invisible = [];
  await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      let el = document.activeElement;
      // Focus can sit inside a shadow root (custom elements): judge the element that really has it.
      while (el && el.shadowRoot && el.shadowRoot.activeElement) el = el.shadowRoot.activeElement;
      if (!el || el === document.body) return null;
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) return { skip: true };
      const f = getComputedStyle(el);
      const focusedLook = [f.outlineStyle !== 'none' && parseFloat(f.outlineWidth) > 0, f.boxShadow !== 'none', f.backgroundColor, f.color, f.borderColor, f.textDecorationLine];
      el.blur();
      const u = getComputedStyle(el);
      const plainLook = [u.outlineStyle !== 'none' && parseFloat(u.outlineWidth) > 0, u.boxShadow !== 'none', u.backgroundColor, u.color, u.borderColor, u.textDecorationLine];
      el.focus({ preventScroll: true });
      const t = (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 30);
      return { same: JSON.stringify(focusedLook) === JSON.stringify(plainLook), d: `${el.tagName.toLowerCase()}${t ? ` "${t}"` : ''}` };
    }).catch(() => null);
    if (!r) break;
    if (!r.skip && r.same) invisible.push(r.d);
  }
  return invisible.length >= 3
    ? [finding('a11y', 'medium', `Keyboard focus can't be seen (${invisible.length} of the first 15 Tab stops)`, 'Nothing changes on the focused element, so keyboard users get lost.', invisible.slice(0, 5).join('; '))]
    : [];
}

// First screen as a small JPEG data URL, kept as evidence in the report.
async function screenshot(page) {
  const buf = await page.screenshot({ type: 'jpeg', quality: 60, fullPage: false }).catch(() => null);
  return buf ? `data:image/jpeg;base64,${buf.toString('base64')}` : null;
}

module.exports = { VIEWPORTS, layoutChecks, layoutFindings, clickChecks, phoneMenuCheck, focusCheck, screenshot };
