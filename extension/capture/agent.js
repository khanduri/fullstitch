// Injected into the captured tab (isolated world). Exposes a small API that the
// service worker drives step by step: prepare -> scrollTo (repeated) -> restore.
(() => {
  if (globalThis.__fullstitch) return;

  const MIN_SCROLLER_SIZE = 100;
  const PAINT_SETTLE_MS = 100;
  // Fixed elements covering most of the viewport are usually backgrounds, not
  // headers or banners, so they stay visible in every tile.
  const BACKGROUND_COVERAGE = 0.8;

  let session = null;

  const isScrollableOverflow = (value) => value === 'auto' || value === 'scroll' || value === 'overlay';

  function viewportElement() {
    return document.compatMode === 'BackCompat' ? document.body : document.documentElement;
  }

  function windowCanScroll(axis) {
    const se = document.scrollingElement || document.documentElement;
    const vp = viewportElement();
    const overflow = axis === 'y' ? se.scrollHeight - vp.clientHeight : se.scrollWidth - vp.clientWidth;
    if (overflow <= 1) return false;
    const read = () => (axis === 'y' ? window.scrollY : window.scrollX);
    const before = read();
    const probe = before > 0 ? before - 1 : 1;
    window.scrollTo({ [axis === 'y' ? 'top' : 'left']: probe, behavior: 'instant' });
    const moved = read() !== before;
    window.scrollTo({ [axis === 'y' ? 'top' : 'left']: before, behavior: 'instant' });
    return moved;
  }

  function visibleArea(rect) {
    const w = Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0);
    const h = Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0);
    return w > 0 && h > 0 ? w * h : 0;
  }

  function findInnerScroller() {
    let best = null;
    let bestArea = 0;
    for (const el of document.body ? document.body.querySelectorAll('*') : []) {
      if (el.scrollHeight <= el.clientHeight + 1) continue;
      if (el.clientHeight < MIN_SCROLLER_SIZE || el.clientWidth < MIN_SCROLLER_SIZE) continue;
      if (!isScrollableOverflow(getComputedStyle(el).overflowY)) continue;
      const area = visibleArea(el.getBoundingClientRect());
      if (area > bestArea) {
        best = el;
        bestArea = area;
      }
    }
    return best;
  }

  function overrideStyle(el, props) {
    const saved = Object.keys(props).map((name) => [
      name,
      el.style.getPropertyValue(name),
      el.style.getPropertyPriority(name),
    ]);
    for (const [name, value] of Object.entries(props)) el.style.setProperty(name, value, 'important');
    session.restores.push(() => {
      for (const [name, value, priority] of saved) {
        if (value) el.style.setProperty(name, value, priority);
        else el.style.removeProperty(name);
      }
    });
  }

  // Sticky elements would otherwise follow the viewport and repeat in every tile.
  // Relative positioning with no offsets keeps them at their natural place in the flow.
  function unstickStickyElements() {
    for (const el of document.querySelectorAll('*')) {
      if (getComputedStyle(el).position !== 'sticky') continue;
      overrideStyle(el, { position: 'relative', top: 'auto', bottom: 'auto', left: 'auto', right: 'auto' });
    }
  }

  // Returns how many elements were newly hidden.
  function hideFixedElements() {
    const viewportArea = window.innerWidth * window.innerHeight;
    let hidden = 0;
    for (const el of document.querySelectorAll('*')) {
      const style = getComputedStyle(el);
      if (style.position !== 'fixed' || style.visibility === 'hidden') continue;
      if (session.scroller && el.contains(session.scroller)) continue;
      if (visibleArea(el.getBoundingClientRect()) >= viewportArea * BACKGROUND_COVERAGE) continue;
      overrideStyle(el, { visibility: 'hidden' });
      hidden++;
    }
    return hidden;
  }

  function measure() {
    const { scroller, maxHeight, maxWidth } = session;
    let clip;
    let fullWidth;
    let fullHeight;
    if (scroller) {
      const rect = scroller.getBoundingClientRect();
      const left = Math.max(rect.left + scroller.clientLeft, 0);
      const top = Math.max(rect.top + scroller.clientTop, 0);
      clip = {
        x: left,
        y: top,
        width: Math.min(scroller.clientWidth, window.innerWidth - left),
        height: Math.min(scroller.clientHeight, window.innerHeight - top),
      };
      fullWidth = session.scrollsX ? scroller.scrollWidth : clip.width;
      fullHeight = scroller.scrollHeight;
    } else {
      const se = document.scrollingElement || document.documentElement;
      const vp = viewportElement();
      clip = { x: 0, y: 0, width: vp.clientWidth, height: vp.clientHeight };
      fullWidth = session.scrollsX ? Math.max(se.scrollWidth, clip.width) : clip.width;
      fullHeight = session.scrollsY ? Math.max(se.scrollHeight, clip.height) : clip.height;
    }
    return {
      clip,
      viewportWidth: window.innerWidth,
      fullWidth: Math.min(fullWidth, maxWidth),
      fullHeight: Math.min(fullHeight, maxHeight),
      truncated: fullHeight > maxHeight || fullWidth > maxWidth,
    };
  }

  function currentScroll() {
    const { scroller } = session;
    return scroller
      ? { x: scroller.scrollLeft, y: scroller.scrollTop }
      : { x: window.scrollX, y: window.scrollY };
  }

  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // A requestAnimationFrame callback runs before paint, so a style change made now
  // is only on screen after a later frame. Slow or software-rendered machines need
  // a little extra time beyond that before the compositor shows it.
  async function waitForPaint() {
    await nextFrame();
    await nextFrame();
    await sleep(PAINT_SETTLE_MS);
  }

  function prepare({ maxHeight, maxDeviceWidth }) {
    if (session) restore();
    const scrollsY = windowCanScroll('y');
    const scroller = scrollsY ? null : findInnerScroller();
    session = {
      scroller,
      scrollsY: scroller ? true : scrollsY,
      scrollsX: scroller ? scroller.scrollWidth > scroller.clientWidth + 1 : windowCanScroll('x'),
      maxHeight,
      maxWidth: Math.floor(maxDeviceWidth / window.devicePixelRatio),
      restores: [],
    };
    session.start = currentScroll();
    unstickStickyElements();
    return { mode: scroller ? 'element' : 'window', ...measure() };
  }

  async function scrollTo(x, y) {
    if (!session) throw new Error('Capture session was not prepared');
    (session.scroller || window).scrollTo({ left: x, top: y, behavior: 'instant' });
    await nextFrame();
    await nextFrame();
    if (currentScroll().y > 0) hideFixedElements();
    const { fullHeight, truncated } = measure();
    return { ...currentScroll(), fullHeight, truncated };
  }

  // Runs right before each screenshot, once the page has reacted to the scroll.
  // Pages often reveal compact fixed headers only after scrolling, so fixed
  // elements are re-checked on every screen below the first.
  async function settle() {
    if (!session) throw new Error('Capture session was not prepared');
    const newlyHidden = currentScroll().y > 0 ? hideFixedElements() : 0;
    if (newlyHidden > 0) await waitForPaint();
    else await nextFrame();
  }

  function restore() {
    if (!session) return;
    const { restores, start, scroller } = session;
    for (let i = restores.length - 1; i >= 0; i--) restores[i]();
    (scroller || window).scrollTo({ left: start.x, top: start.y, behavior: 'instant' });
    session = null;
  }

  globalThis.__fullstitch = { prepare, scrollTo, settle, restore };
})();
