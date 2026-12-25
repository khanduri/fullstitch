// Assembles viewport captures into one or more tall PNG segments.
// Segments keep each canvas inside browser size limits, and a segment is
// encoded as soon as capture moves past it so memory stays bounded.

export const MAX_SEGMENT_HEIGHT = 16_384;
const MAX_SEGMENT_PIXELS = 40_000_000;

export function segmentHeightFor(width) {
  return Math.max(1, Math.min(MAX_SEGMENT_HEIGHT, Math.floor(MAX_SEGMENT_PIXELS / width)));
}

export function createStitcher({ scale, fullWidth }) {
  const width = Math.round(fullWidth * scale);
  const segmentHeight = segmentHeightFor(width);
  const open = new Map();
  const finished = [];

  function segmentContext(index) {
    let ctx = open.get(index);
    if (!ctx) {
      ctx = new OffscreenCanvas(width, segmentHeight).getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, segmentHeight);
      open.set(index, ctx);
    }
    return ctx;
  }

  async function finalize(index, height) {
    let canvas = open.get(index).canvas;
    if (height < canvas.height) {
      const cropped = new OffscreenCanvas(width, height);
      cropped.getContext('2d').drawImage(canvas, 0, 0);
      canvas = cropped;
    }
    finished[index] = await canvas.convertToBlob({ type: 'image/png' });
    open.delete(index);
  }

  return {
    width,

    // Draws the clip region of a viewport capture at document position (x, y), in CSS px.
    async draw(bitmap, clip, x, y) {
      const top = Math.round(y * scale);
      for (const index of [...open.keys()]) {
        if ((index + 1) * segmentHeight <= top) await finalize(index, segmentHeight);
      }
      const sx = Math.round(clip.x * scale);
      const sy = Math.round(clip.y * scale);
      const sw = Math.min(Math.round(clip.width * scale), bitmap.width - sx);
      const sh = Math.min(Math.round(clip.height * scale), bitmap.height - sy);
      const dx = Math.round(x * scale);
      const first = Math.floor(top / segmentHeight);
      const last = Math.floor((top + sh - 1) / segmentHeight);
      for (let index = first; index <= last; index++) {
        segmentContext(index).drawImage(bitmap, sx, sy, sw, sh, dx, top - index * segmentHeight, sw, sh);
      }
    },

    // Encodes the remaining segments and returns every segment as a PNG blob, top to bottom.
    async finish(fullHeight) {
      const height = Math.round(fullHeight * scale);
      const count = Math.max(1, Math.ceil(height / segmentHeight));
      for (let index = 0; index < count; index++) {
        if (finished[index]) continue;
        segmentContext(index);
        await finalize(index, Math.min(segmentHeight, height - index * segmentHeight));
      }
      open.clear();
      return { width, height, segments: finished.slice(0, count) };
    },
  };
}
