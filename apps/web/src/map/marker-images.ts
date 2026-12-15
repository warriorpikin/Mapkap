import { getIcon, parseMarkerImageId } from '@kampusone/map-engine';

const PIXEL_RATIO = 2;
const SIZE = 26; // CSS px; the style scales with icon-size

function canvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function drawIcon(ctx: CanvasRenderingContext2D, path: string, cx: number, cy: number, box: number, color: string) {
  const p = new Path2D(path);
  ctx.save();
  ctx.translate(cx - box / 2, cy - box / 2);
  ctx.scale(box / 24, box / 24);
  ctx.fillStyle = color;
  ctx.fill(p, 'evenodd');
  ctx.restore();
}

/**
 * Draw a marker for an image id of the form k1-<icon>-<hex>-<variant>.
 *  v = verified (filled, with a check badge)
 *  u = unverified KampusOne data (outlined)
 *  o = OpenStreetMap data (filled, no badge)
 */
export function drawMarker(id: string): ImageData | null {
  const parsed = parseMarkerImageId(id);
  if (!parsed) return null;
  const px = SIZE * PIXEL_RATIO;
  const [, ctx] = canvas(px);
  const r = px / 2 - 3 * PIXEL_RATIO;
  const c = px / 2;
  const icon = getIcon(parsed.icon);

  ctx.shadowColor = 'rgba(0,0,0,0.28)';
  ctx.shadowBlur = 3 * PIXEL_RATIO;
  ctx.shadowOffsetY = 1 * PIXEL_RATIO;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  if (parsed.variant === 'u') {
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 2.2 * PIXEL_RATIO;
    ctx.strokeStyle = parsed.color;
    ctx.stroke();
    drawIcon(ctx, icon.path, c, c, r * 1.15, parsed.color);
  } else {
    ctx.fillStyle = parsed.color;
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.lineWidth = 1.6 * PIXEL_RATIO;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    drawIcon(ctx, icon.path, c, c, r * 1.15, '#ffffff');
  }

  if (parsed.variant === 'v') {
    const br = 4.2 * PIXEL_RATIO;
    const bx = px - br - 1;
    const by = px - br - 1;
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fillStyle = '#188038';
    ctx.fill();
    ctx.lineWidth = 1.2 * PIXEL_RATIO;
    ctx.strokeStyle = '#ffffff';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(bx - br * 0.45, by + br * 0.02);
    ctx.lineTo(bx - br * 0.1, by + br * 0.38);
    ctx.lineTo(bx + br * 0.5, by - br * 0.35);
    ctx.lineWidth = 1.3 * PIXEL_RATIO;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  return ctx.getImageData(0, 0, px, px);
}

/** Direction cone shown in front of the user's location dot. */
export function drawHeadingCone(color: string): ImageData {
  const px = 64 * PIXEL_RATIO;
  const [, ctx] = canvas(px);
  const c = px / 2;
  const g = ctx.createRadialGradient(c, c, 0, c, c, c);
  g.addColorStop(0, color + 'aa');
  g.addColorStop(1, color + '00');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.moveTo(c, c);
  ctx.arc(c, c, c, -Math.PI / 2 - 0.55, -Math.PI / 2 + 0.55);
  ctx.closePath();
  ctx.fill();
  return ctx.getImageData(0, 0, px, px);
}

export const MARKER_PIXEL_RATIO = PIXEL_RATIO;

/** Small preview (data URL) of a marker for legends and pickers. */
export function markerDataUrl(icon: string, color: string, variant: 'v' | 'u' | 'o' = 'o'): string {
  const data = drawMarker(`k1-${icon}-${color.replace('#', '').toLowerCase()}-${variant}`);
  if (!data) return '';
  const [c, ctx] = canvas(data.width);
  ctx.putImageData(data, 0, 0);
  return c.toDataURL();
}
