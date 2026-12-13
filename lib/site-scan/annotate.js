// Screenshots that point at the bug: the page at the size the bug was found, scrolled to
// the element (or the misspelt word), with a red box, a numbered badge and an arrow.
const { VIEWPORTS } = require('./ui');

// Runs in the page: draw the box and arrow and return the area to capture, or false when
// the element or word could not be found.
function drawMarker({ sel, text, label }) {
  let rect = null;
  let el = null;
  // First match that is actually on screen (sites often have a hidden mobile copy first).
  try {
    const all = sel ? [...document.querySelectorAll(sel)] : [];
    el = all.find((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }) || null;
  } catch { el = null; }
  if (el) {
    el.scrollIntoView({ block: 'center', inline: 'nearest' });
    rect = el.getBoundingClientRect();
  } else if (text) {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const i = walker.currentNode.textContent.indexOf(text);
      if (i < 0 || !walker.currentNode.parentElement?.getClientRects().length) continue;
      walker.currentNode.parentElement.scrollIntoView({ block: 'center' });
      const range = document.createRange();
      range.setStart(walker.currentNode, i);
      range.setEnd(walker.currentNode, i + text.length);
      rect = range.getBoundingClientRect();
      break;
    }
  }
  if (!rect || (rect.width < 1 && rect.height < 1)) return false;
  const vw = document.documentElement.clientWidth;
  const vh = window.innerHeight;
  const pad = 4;
  const box = {
    left: Math.max(2, rect.left - pad), top: Math.max(2, rect.top - pad),
    right: Math.min(vw - 2, rect.right + pad), bottom: Math.min(vh - 2, rect.bottom + pad),
  };
  // Arrow from empty space above-left (or below-right if there is no room) to the box corner.
  const up = box.top > 90;
  const left = box.left > 90;
  const tip = { x: left ? box.left : box.right, y: up ? box.top : box.bottom };
  // Keep the arrow and its badge inside the screen.
  const tail = { x: Math.min(Math.max(tip.x + (left ? -70 : 70), 20), vw - 20), y: Math.min(Math.max(tip.y + (up ? -60 : 60), 20), vh - 20) };
  const layer = document.createElement('div');
  layer.id = '__scan_marker';
  layer.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:2147483647';
  layer.innerHTML = `
    <div style="position:fixed;left:${box.left}px;top:${box.top}px;width:${box.right - box.left}px;height:${box.bottom - box.top}px;border:3px solid #e11d48;border-radius:4px;box-shadow:0 0 0 4000px rgba(0,0,0,.18)"></div>
    <svg width="${vw}" height="${vh}" style="position:fixed;left:0;top:0">
      <defs><marker id="__scan_head" markerWidth="10" markerHeight="10" refX="8" refY="5" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#e11d48"/></marker></defs>
      <line x1="${tail.x}" y1="${tail.y}" x2="${tip.x}" y2="${tip.y}" stroke="#e11d48" stroke-width="4" marker-end="url(#__scan_head)"/>
    </svg>
    <div style="position:fixed;left:${tail.x - 16}px;top:${tail.y - 16}px;width:32px;height:32px;border-radius:50%;background:#e11d48;color:#fff;font:700 16px/32px system-ui,sans-serif;text-align:center">${label}</div>`;
  document.documentElement.appendChild(layer);
  // The part of the screen to keep: up to 800×500 around the box and arrow.
  const w = Math.min(800, vw);
  const h = Math.min(500, vh);
  const cx = (Math.min(box.left, tail.x) + Math.max(box.right, tail.x)) / 2;
  const cy = (Math.min(box.top, tail.y - 16) + Math.max(box.bottom, tail.y + 16)) / 2;
  return { x: Math.round(Math.min(Math.max(0, cx - w / 2), vw - w)), y: Math.round(Math.min(Math.max(0, cy - h / 2), vh - h)), width: w, height: h };
}

/**
 * items: [{ f, pi }] (finding and page index), in rank order. targetFor(pi) gives the
 * page to open. Adds f.shot (a JPEG data URL) to each finding it could picture.
 */
async function annotate(browser, items, targetFor, { openPage, load }) {
  const groups = new Map();
  items.forEach((it, n) => {
    const key = `${it.pi}|${it.f.size || 'desktop'}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...it, label: n + 1 });
  });
  for (const [key, list] of groups) {
    const [pi, size] = key.split('|');
    const v = await openPage(browser, VIEWPORTS[size] || VIEWPORTS.desktop);
    try {
      await load(v.page, targetFor(Number(pi)));
      for (const { f, label } of list) {
        const drawn = (f.sel || f.text) ? await v.page.evaluate(drawMarker, { sel: f.sel, text: f.text, label }).catch(() => false) : false;
        if (!drawn) await v.page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
        const clip = drawn || { x: 0, y: 0, width: Math.min(800, v.page.viewportSize().width), height: 500 };
        const buf = await v.page.screenshot({ type: 'jpeg', quality: 70, clip }).catch(() => null);
        if (buf) { f.shot = `data:image/jpeg;base64,${buf.toString('base64')}`; f.pointed = Boolean(drawn); }
        await v.page.evaluate(() => document.getElementById('__scan_marker')?.remove()).catch(() => {});
      }
    } catch { /* page would not open again: these findings keep no picture */ } finally {
      await v.context.close();
    }
  }
}

module.exports = { annotate };
