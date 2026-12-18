export type PostcardAspect = 'landscape' | 'portrait' | 'square';

export interface PostcardOptions {
  aspect: PostcardAspect;
  worldName: string;
  note?: string;
  extraWatercolour?: boolean;
  date?: Date;
  /** L6: the season the place was in when the card was made ("初冬"), stamped before the world's name. */
  seasonText?: string;
}

export interface ComposedPostcard {
  dataUrl: string;
  thumbUrl: string;
  dateText: string;
}

const SERIF = '"LXGW WenKai", "Kaiti SC", "STKaiti", "KaiTi", "Songti SC", "Noto Serif SC", Georgia, serif';

export function formatPostcardDate(date: Date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}.${m}.${d}`;
}

export function aspectRatioValue(aspect: PostcardAspect): number {
  if (aspect === 'portrait') return 4 / 5;
  if (aspect === 'square') return 1;
  return 16 / 9;
}

/** Share of the view the photo-mode frame may use: the same box is drawn on screen and cropped into the card. */
export const PHOTO_FRAME_MAX_W = 0.84;
export const PHOTO_FRAME_MAX_H = 0.72;

/** The centred photo frame inside a `w` x `h` view, for `aspect` (what you see framed is what the card keeps). */
export function photoFrameRect(w: number, h: number, aspect: PostcardAspect): { x: number; y: number; w: number; h: number } {
  const ratio = aspectRatioValue(aspect);
  let fw = w * PHOTO_FRAME_MAX_W;
  let fh = fw / ratio;
  if (fh > h * PHOTO_FRAME_MAX_H) {
    fh = h * PHOTO_FRAME_MAX_H;
    fw = fh * ratio;
  }
  return { x: (w - fw) / 2, y: (h - fh) / 2, w: fw, h: fh };
}

/**
 * Composes a framed watercolour storybook postcard (M1, M4, E5) from a live canvas frame using 2D canvas.
 * Purely client-side, zero server dependency.
 */
export function composePostcard(
  source: HTMLCanvasElement,
  opts: PostcardOptions,
): ComposedPostcard {
  const targetRatio = aspectRatioValue(opts.aspect);
  const srcW = Math.max(1, source.width);
  const srcH = Math.max(1, source.height);

  // Crop exactly the box the photo-mode frame showed on screen (canvas pixels scale uniformly with CSS pixels).
  const frame = photoFrameRect(srcW, srcH, opts.aspect);
  const cropW = Math.max(1, Math.round(frame.w));
  const cropH = Math.max(1, Math.round(frame.h));
  const sx = Math.floor(frame.x);
  const sy = Math.floor(frame.y);

  const imgW = opts.aspect === 'portrait' ? 800 : opts.aspect === 'square' ? 920 : 1200;
  const imgH = Math.round(imgW / targetRatio);
  const pad = Math.round(imgW * 0.055);
  const footerH = Math.round(imgW * 0.145);

  const out = document.createElement('canvas');
  out.width = imgW + pad * 2;
  out.height = imgH + pad + footerH;
  const ctx = out.getContext('2d');
  const dateText = formatPostcardDate(opts.date);
  if (!ctx) return { dataUrl: '', thumbUrl: '', dateText };

  // Warm parchment paper backdrop
  const bg = ctx.createRadialGradient(out.width * 0.5, out.height * 0.45, 40, out.width * 0.5, out.height * 0.5, out.width * 0.78);
  bg.addColorStop(0, '#fbf5e6');
  bg.addColorStop(0.7, '#f4ebd7');
  bg.addColorStop(1, '#e7d8bc');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, out.width, out.height);

  // Draw cropped scene image (optionally with extra warm watercolour softness)
  ctx.save();
  if (opts.extraWatercolour) {
    ctx.filter = 'saturate(1.18) contrast(0.95) brightness(1.03) sepia(0.08)';
  }
  ctx.drawImage(source, sx, sy, cropW, cropH, pad, pad, imgW, imgH);
  ctx.restore();

  // Soft warm paper wash & delicate ink frame around the painting
  ctx.strokeStyle = 'rgba(104, 86, 62, 0.34)';
  ctx.lineWidth = 2;
  ctx.strokeRect(pad - 1, pad - 1, imgW + 2, imgH + 2);
  ctx.strokeStyle = 'rgba(104, 86, 62, 0.14)';
  ctx.lineWidth = 1;
  ctx.strokeRect(pad - 7, pad - 7, imgW + 14, imgH + 14);

  // Subtle corner wash
  const wash = ctx.createRadialGradient(pad + imgW / 2, pad + imgH / 2, imgH * 0.25, pad + imgW / 2, pad + imgH / 2, imgW * 0.65);
  wash.addColorStop(0, 'rgba(255, 248, 232, 0)');
  wash.addColorStop(1, 'rgba(244, 232, 208, 0.16)');
  ctx.fillStyle = wash;
  ctx.fillRect(pad, pad, imgW, imgH);

  // Handwritten-style inscription + world name & date stamp
  const baseLineY = pad + imgH + Math.round(footerH * 0.44);
  ctx.fillStyle = '#3f3222';
  ctx.font = `24px ${SERIF}`;
  ctx.textBaseline = 'middle';
  const note = (opts.note ?? '').trim();
  if (note.length > 0) {
    ctx.textAlign = 'left';
    ctx.fillText(note.slice(0, 36), pad + 4, baseLineY);
  } else {
    ctx.textAlign = 'left';
    ctx.fillText(opts.worldName, pad + 4, baseLineY);
  }

  ctx.fillStyle = '#7a6850';
  ctx.font = `17px ${SERIF}`;
  ctx.textAlign = 'right';
  const season = (opts.seasonText ?? '').trim();
  const where = note.length > 0 ? opts.worldName : '会走路的魔法城堡';
  const stamp = season.length > 0 ? `${season} · ${where} · ${dateText}` : `${where} · ${dateText}`;
  ctx.fillText(stamp, out.width - pad - 4, baseLineY + 2);

  // Create lightweight thumbnail for IndexedDB journal storage
  const thumb = document.createElement('canvas');
  const tw = 360;
  const th = Math.round((out.height / out.width) * tw);
  thumb.width = tw;
  thumb.height = th;
  const tctx = thumb.getContext('2d');
  if (tctx) tctx.drawImage(out, 0, 0, tw, th);

  return {
    dataUrl: out.toDataURL('image/png'),
    thumbUrl: thumb.toDataURL('image/jpeg', 0.82),
    dateText,
  };
}

export function triggerDownload(dataUrl: string, filename: string): void {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
}
