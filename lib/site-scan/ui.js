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
  const out = { overflowX: 0, wide: [], clipped: [], overlaps: [], stretched: [], covered: [], smallTargets: [], smallText: [] };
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
  if (out.overflowX > 2) {
    const wide = [];
    for (const el of document.body.querySelectorAll('*')) {
      const r = el.getBoundingClientRect();
      if (r.right > vw + 2 && shown(el) && !wide.some((w) => w.el.contains(el))) wide.push({ el, d: `${desc(el)} (${Math.round(r.right - vw)}px past the edge)` });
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
    if (out.clipped.length < 8 && /(hidden|clip)/.test(s.overflow + s.overflowX + s.overflowY) && s.textOverflow !== 'ellipsis' && !s.webkitLineClamp?.match?.(/^\d/)
      && (el.scrollWidth > el.clientWidth + 4 || el.scrollHeight > el.clientHeight + 4) && el.clientHeight > 0
      && !inScroller(el) && el.innerText.trim().length > 3) {
      out.clipped.push(desc(el));
    }
    // Text too small to read on a phone.
    if (size === 'phone' && out.smallText.length < 5 && parseFloat(s.fontSize) < 11 && el.innerText.trim().length > 15) {
      out.smallText.push(`${desc(el)} (${s.fontSize})`);
    }
  }

  // Overlapping text: two different text boxes on top of each other.
  const boxes = texts.slice(0, 600).map((el) => ({ el, r: el.getBoundingClientRect() })).filter(({ el }) => !inScroller(el));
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
      if (!opaque) out.overlaps.push(`${desc(a.el)} overlaps ${desc(b.el)}`);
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
    if (ratio > 1.15 || ratio < 0.87) out.stretched.push(`${desc(img)} (${ratio > 1 ? 'stretched wide' : 'squashed'} by ${Math.round(Math.abs(ratio - 1) * 100)}%)`);
  }

  // Fixed or sticky boxes covering a big share of the first screen (popups, banners, headers).
  for (const el of document.body.querySelectorAll('*')) {
    const s = getComputedStyle(el);
    if (s.position !== 'fixed' && s.position !== 'sticky') continue;
    if (!shown(el)) continue;
    const r = el.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, vw) - Math.max(r.left, 0));
    const h = Math.max(0, Math.min(r.bottom, vh) - Math.max(r.top, 0));
    const share = (w * h) / (vw * vh);
    if (share > 0.3 && !out.covered.some((c) => c.el.contains(el))) out.covered.push({ el, d: `${desc(el)} covers ${Math.round(share * 100)}% of the screen` });
  }
  out.covered = out.covered.slice(0, 3).map((c) => c.d);

  // Tap targets smaller than 24×24 px on a phone (WCAG 2.5.8). Like WCAG, a small target is
  // fine when nothing else tappable is within a 24 px circle around it. Text fields and
  // links inside sentences are left out.
  if (size === 'phone') {
    const targets = [...document.querySelectorAll('a[href], button, input[type=checkbox], input[type=radio], input[type=button], input[type=submit], select, [role=button], [onclick]')]
      .filter((el) => shown(el) && !inScroller(el))
      .map((el) => ({ el, r: el.getBoundingClientRect() }));
    for (const { el, r } of targets) {
      if (out.smallTargets.length >= 8) break;
      if (r.width >= 24 && r.height >= 24) continue;
      if (el.tagName === 'A' && getComputedStyle(el).display === 'inline' && el.parentElement && el.parentElement.innerText.trim().length > (el.innerText || '').trim().length + 20) continue;
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      const crowded = targets.some((o) => o.el !== el && !o.el.contains(el) && !el.contains(o.el)
        && Math.max(o.r.left - cx, 0, cx - o.r.right) ** 2 + Math.max(o.r.top - cy, 0, cy - o.r.bottom) ** 2 < 24 * 24);
      if (crowded) out.smallTargets.push(`${desc(el)} (${Math.round(r.width)}×${Math.round(r.height)}px)`);
    }
  }
  return out;
}

const SIZE_NAME = { desktop: 'desktop', tablet: 'a tablet', phone: 'a phone' };

function layoutFindings(size, r, finding) {
  const f = [];
  const on = SIZE_NAME[size];
  if (r.overflowX > 2) f.push(finding('ui', 'medium', `Page scrolls sideways on ${on} (${r.overflowX}px too wide)`, r.wide.join('; ')));
  if (r.clipped.length) f.push(finding('ui', 'medium', `Text is cut off on ${on} (${r.clipped.length} place${r.clipped.length > 1 ? 's' : ''})`, 'The box is too small for its text and hides the rest.', r.clipped.join('; ')));
  if (r.overlaps.length) f.push(finding('ui', 'medium', `Text overlaps other text on ${on}`, '', r.overlaps.join('; ')));
  if (r.stretched.length) f.push(finding('ui', 'low', `Stretched or squashed image on ${on}`, '', r.stretched.join('; ')));
  if (r.covered.length) f.push(finding('ui', 'low', `A fixed box covers much of the screen on ${on}`, 'Popups, banners or sticky headers hide the page until closed.', r.covered.join('; ')));
  if (r.smallTargets.length) f.push(finding('ui', 'low', `Buttons or links too small to tap on a phone (${r.smallTargets.length}${r.smallTargets.length >= 8 ? '+' : ''})`, 'Under 24×24 px (WCAG 2.5.8).', r.smallTargets.join('; ')));
  if (r.smallText.length) f.push(finding('ui', 'low', 'Text too small to read on a phone', 'Under 11 px.', r.smallText.join('; ')));
  return f;
}

/**
 * Click every visible menu button and toggle (aria-expanded, aria-controls, type=button,
 * summary) and check that something visibly changes. Links and form submits are never
 * clicked, so the scan never leaves the page or sends anything.
 */
async function clickChecks(page, size, finding, consoleErrors) {
  const f = [];
  const handles = await page.$$('button:not([type=submit]):not([disabled]), [role=button], [aria-expanded], summary');
  const dead = [];
  const broke = [];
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
      return { t, d: el.tagName.toLowerCase() + (el.id ? `#${el.id}` : typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : '') };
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
    const clicked = await h.click({ timeout: 2_000, noWaitAfter: true }).then(() => true).catch(() => false);
    if (!clicked) continue;
    await page.waitForTimeout(400);
    const after = await page.evaluate(() => ({ url: location.href, y: scrollY, n: window.__scanMutations })).catch(() => null);
    if (!after) break; // the page navigated away
    const label = `${info.d}${info.t ? ` "${info.t}"` : ''}`;
    if (consoleErrors.length > errorsBefore) broke.push(`${label}: ${consoleErrors[consoleErrors.length - 1].slice(0, 120)}`);
    else if (after.n === 0 && after.url === before.url && after.y === before.y) dead.push(label);
    if (after.url !== before.url) {
      await page.goBack({ timeout: 10_000 }).catch(() => {});
      break;
    }
    await page.keyboard.press('Escape').catch(() => {});
    await h.click({ timeout: 1_000, noWaitAfter: true }).catch(() => {}); // close it again
    await page.waitForTimeout(150);
  }
  const on = SIZE_NAME[size];
  if (broke.length) f.push(finding('ui', 'high', `Clicking a button causes a JavaScript error on ${on}`, '', broke.slice(0, 5).join('; ')));
  if (dead.length) f.push(finding('ui', 'medium', `Button does nothing when clicked on ${on} (${dead.length})`, 'Nothing on the page changed after clicking.', dead.slice(0, 6).join('; ')));
  return { findings: f, tried };
}

// Phone: if the main navigation's links are hidden, some menu button must reveal them.
async function phoneMenuCheck(page, finding) {
  const state = await page.evaluate(() => {
    const nav = document.querySelector('header nav, nav[aria-label], [role=navigation], nav');
    if (!nav) return null;
    const links = [...nav.querySelectorAll('a[href]')];
    const visible = links.filter((a) => { const r = a.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(a).visibility !== 'hidden'; });
    return { total: links.length, visible: visible.length };
  });
  if (!state || state.total < 3 || state.visible >= 2) return [];
  const toggle = await page.$('[aria-controls][aria-expanded], button[aria-label*="menu" i], button[class*="menu" i], button[class*="burger" i], button[class*="toggle" i], [class*="hamburger" i]');
  if (!toggle) return [finding('ui', 'high', 'No way to open the menu on a phone', `The ${state.total} menu links are hidden and no menu button was found.`)];
  await toggle.click({ timeout: 2_000 }).catch(() => {});
  await page.waitForTimeout(600);
  const opened = await page.evaluate(() => {
    const nav = document.querySelector('header nav, nav[aria-label], [role=navigation], nav');
    return [...nav.querySelectorAll('a[href]')].filter((a) => { const r = a.getBoundingClientRect(); return r.width > 1 && r.height > 1 && getComputedStyle(a).visibility !== 'hidden'; }).length;
  });
  if (opened < 2) return [finding('ui', 'high', 'Phone menu button does not open the menu', 'After tapping it, the menu links are still hidden.')];
  return [];
}

// Tab through the first links and buttons and check focus is visible on each.
async function focusCheck(page, finding) {
  const invisible = [];
  await page.evaluate(() => { document.activeElement?.blur?.(); window.scrollTo(0, 0); });
  for (let i = 0; i < 15; i++) {
    await page.keyboard.press('Tab');
    const r = await page.evaluate(() => {
      const el = document.activeElement;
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
