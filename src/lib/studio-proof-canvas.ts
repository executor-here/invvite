import { contrastRatio, relativeLuminance } from './contrast';
import type { DesignDirectives, OnImageText, ResolutionOption } from './studio-logic';

function pickPaletteRoles(directives: DesignDirectives) {
  const swatches = directives.palette.length
    ? directives.palette
    : [
        { hex: '#F3F1EB', name: 'Archival Paper', role: 'Ground' },
        { hex: '#16181A', name: 'Carbon Ink', role: 'Ink' },
        { hex: '#3B4E6B', name: 'Slate Indigo', role: 'Accent' },
      ];

  const sortedByLum = [...swatches].sort(
    (a, b) => relativeLuminance(b.hex) - relativeLuminance(a.hex),
  );
  const ground = sortedByLum[0]?.hex || '#F3F1EB';
  const ink = sortedByLum[sortedByLum.length - 1]?.hex || '#16181A';
  const accent = swatches.find((s) => s.hex !== ground && s.hex !== ink)?.hex || '#3B4E6B';
  const secondary =
    swatches.find((s) => s.hex !== ground && s.hex !== ink && s.hex !== accent)?.hex || '#9EA3A8';

  const groundLum = relativeLuminance(ground);
  const contrast = contrastRatio(ground, ink);

  return {
    ground,
    ink: contrast >= 4.5 ? ink : groundLum > 0.45 ? '#141618' : '#F4F2EC',
    accent,
    secondary,
    swatches,
  };
}

function drawPaperGrain(ctx: CanvasRenderingContext2D, width: number, height: number, seed: number) {
  let state = seed || 123456;
  const next = () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967295;
  };
  ctx.save();
  ctx.globalAlpha = 0.045;
  for (let i = 0; i < 2400; i += 1) {
    const x = next() * width;
    const y = next() * height;
    const size = 1 + next() * 1.6;
    ctx.fillStyle = next() > 0.5 ? '#000000' : '#ffffff';
    ctx.fillRect(x, y, size, size);
  }
  ctx.restore();
}

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = text.trim().split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

export function renderLocalMoodboardProof(params: {
  title: string;
  onImageText: OnImageText;
  designDirectives: DesignDirectives;
  seed: number;
}): string {
  const width = 1024;
  const height = 768;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const { ground, ink, accent, secondary, swatches } = pickPaletteRoles(params.designDirectives);

  ctx.fillStyle = '#E9E7E1';
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.fillStyle = 'rgba(17, 18, 20, 0.06)';
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(width * 0.36, 0);
  ctx.lineTo(0, height * 0.62);
  ctx.closePath();
  ctx.fill();
  ctx.restore();

  const sheetX = 56;
  const sheetY = 48;
  const sheetW = width - 112;
  const sheetH = height - 96;
  ctx.save();
  ctx.shadowColor = 'rgba(17, 18, 20, 0.14)';
  ctx.shadowBlur = 24;
  ctx.shadowOffsetY = 10;
  ctx.fillStyle = ground;
  ctx.fillRect(sheetX, sheetY, sheetW, sheetH);
  ctx.restore();

  drawPaperGrain(ctx, width, height, params.seed);

  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.72;
  ctx.font = '500 13px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`INVVITE STUDIO MOODBOARD  /  SEED ${params.seed}`, sheetX + 42, sheetY + 46);
  ctx.globalAlpha = 1;

  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.18;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(sheetX + 42, sheetY + 62);
  ctx.lineTo(sheetX + sheetW - 42, sheetY + 62);
  ctx.stroke();
  ctx.globalAlpha = 1;

  const swatchStartX = sheetX + 42;
  let swatchY = sheetY + 92;
  swatches.slice(0, 4).forEach((sw) => {
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(swatchStartX, swatchY, 224, 118);
    ctx.strokeStyle = 'rgba(20,18,16,0.12)';
    ctx.strokeRect(swatchStartX, swatchY, 224, 118);

    ctx.fillStyle = sw.hex;
    ctx.fillRect(swatchStartX + 10, swatchY + 10, 204, 68);

    ctx.fillStyle = '#141210';
    ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(sw.name.slice(0, 22), swatchStartX + 12, swatchY + 97);

    ctx.fillStyle = '#4E4A45';
    ctx.font = '500 11px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(sw.hex.toUpperCase(), swatchStartX + 148, swatchY + 97);
    swatchY += 132;
  });

  const rightX = sheetX + 304;
  const rightW = sheetW - 346;

  ctx.fillStyle = ink;
  ctx.fillRect(rightX, sheetY + 92, rightW, 220);

  ctx.save();
  ctx.beginPath();
  ctx.rect(rightX, sheetY + 92, rightW, 220);
  ctx.clip();
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(rightX + rightW * 0.42, sheetY + 92);
  ctx.lineTo(rightX + rightW, sheetY + 92);
  ctx.lineTo(rightX + rightW, sheetY + 312);
  ctx.lineTo(rightX + rightW * 0.22, sheetY + 312);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = secondary;
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.arc(rightX + rightW * 0.72, sheetY + 202, 86, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  const typeY = sheetY + 344;
  ctx.fillStyle = ink;
  ctx.font = '600 44px "Fraunces", Georgia, serif';
  const headlineLines = wrapCanvasText(ctx, params.onImageText.headline || params.title, rightW, 2);
  headlineLines.forEach((line, i) => {
    ctx.fillText(line, rightX, typeY + 46 + i * 52);
  });

  const metaY = typeY + 46 + headlineLines.length * 52 + 18;
  ctx.font = '500 14px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = ink;
  ctx.globalAlpha = 0.85;
  ctx.fillText(params.onImageText.dateLine.toUpperCase(), rightX, metaY);
  ctx.fillText(params.onImageText.venueLine.toUpperCase(), rightX, metaY + 24);
  ctx.globalAlpha = 1;

  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.16;
  ctx.beginPath();
  ctx.moveTo(rightX, sheetY + sheetH - 116);
  ctx.lineTo(rightX + rightW, sheetY + sheetH - 116);
  ctx.stroke();
  ctx.globalAlpha = 0.72;
  ctx.fillStyle = ink;
  ctx.font = '400 13px "Plus Jakarta Sans", sans-serif';
  const compLines = wrapCanvasText(ctx, params.designDirectives.composition, rightW, 3);
  compLines.forEach((line, idx) => {
    ctx.fillText(line, rightX, sheetY + sheetH - 90 + idx * 20);
  });
  ctx.globalAlpha = 1;

  return canvas.toDataURL('image/png');
}

export function renderLocalResolutionProof(params: {
  spec: ResolutionOption;
  onImageText: OnImageText;
  designDirectives: DesignDirectives;
  seed: number;
}): string {
  const { width, height, aspectRatio } = params.spec;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const { ground, ink, accent, secondary } = pickPaletteRoles(params.designDirectives);

  ctx.fillStyle = ground;
  ctx.fillRect(0, 0, width, height);
  drawPaperGrain(ctx, width, height, params.seed);

  const margin = Math.round(Math.min(width, height) * 0.085);
  const innerW = width - margin * 2;
  const innerH = height - margin * 2;

  ctx.strokeStyle = ink;
  ctx.globalAlpha = 0.16;
  ctx.lineWidth = Math.max(1, Math.round(width / 540));
  ctx.strokeRect(margin * 0.65, margin * 0.65, width - margin * 1.3, height - margin * 1.3);
  ctx.globalAlpha = 1;

  if (aspectRatio === '16:9') {
    const plateW = Math.round(innerW * 0.44);
    const plateX = width - margin - plateW;
    const plateY = margin;
    const plateH = innerH;

    ctx.fillStyle = ink;
    ctx.fillRect(plateX, plateY, plateW, plateH);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(plateX + plateW * 0.25, plateY);
    ctx.lineTo(plateX + plateW, plateY);
    ctx.lineTo(plateX + plateW, plateY + plateH);
    ctx.lineTo(plateX + plateW * 0.55, plateY + plateH);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = secondary;
    ctx.globalAlpha = 0.4;
    ctx.beginPath();
    ctx.arc(plateX + plateW * 0.45, plateY + plateH * 0.52, plateW * 0.28, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;

    const textW = innerW - plateW - margin * 0.6;
    ctx.fillStyle = ink;
    ctx.font = `600 ${Math.round(height * 0.095)}px "Fraunces", Georgia, serif`;
    const lines = wrapCanvasText(ctx, params.onImageText.headline, textW, 3);
    lines.forEach((line, idx) => {
      ctx.fillText(line, margin, margin + height * 0.24 + idx * (height * 0.105));
    });

    ctx.font = `500 ${Math.round(height * 0.03)}px "Plus Jakarta Sans", sans-serif`;
    ctx.globalAlpha = 0.8;
    ctx.fillText(params.onImageText.dateLine.toUpperCase(), margin, height - margin - height * 0.065);
    ctx.fillText(params.onImageText.venueLine.toUpperCase(), margin, height - margin - height * 0.015);
    ctx.globalAlpha = 1;
  } else {
    const headerH = Math.round(innerH * (aspectRatio === '9:16' ? 0.24 : 0.26));
    const plateY = margin + headerH;
    const plateH = Math.round(innerH * (aspectRatio === '9:16' ? 0.52 : 0.48));

    const headlineSize = Math.round(width * (aspectRatio === '9:16' ? 0.088 : 0.076));
    ctx.fillStyle = ink;
    ctx.font = `600 ${headlineSize}px "Fraunces", Georgia, serif`;
    const lines = wrapCanvasText(ctx, params.onImageText.headline, innerW, 2);
    lines.forEach((line, idx) => {
      ctx.fillText(line, margin, margin + headlineSize + idx * (headlineSize * 1.12));
    });

    ctx.fillStyle = ink;
    ctx.fillRect(margin, plateY, innerW, plateH);

    ctx.save();
    ctx.beginPath();
    ctx.rect(margin, plateY, innerW, plateH);
    ctx.clip();

    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.moveTo(margin + innerW * 0.15, plateY + plateH);
    ctx.lineTo(margin + innerW * 0.68, plateY);
    ctx.lineTo(margin + innerW, plateY);
    ctx.lineTo(margin + innerW, plateY + plateH);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = ground;
    ctx.globalAlpha = 0.22;
    ctx.beginPath();
    ctx.moveTo(margin + innerW * 0.32, plateY);
    ctx.lineTo(margin + innerW * 0.48, plateY);
    ctx.lineTo(margin + innerW * 0.12, plateY + plateH);
    ctx.lineTo(margin, plateY + plateH);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = secondary;
    ctx.globalAlpha = 0.35;
    ctx.beginPath();
    ctx.arc(margin + innerW * 0.68, plateY + plateH * 0.56, innerW * 0.24, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const footerY = plateY + plateH + Math.round(innerH * 0.08);
    ctx.strokeStyle = ink;
    ctx.globalAlpha = 0.2;
    ctx.beginPath();
    ctx.moveTo(margin, footerY - Math.round(innerH * 0.035));
    ctx.lineTo(margin + innerW, footerY - Math.round(innerH * 0.035));
    ctx.stroke();

    const metaSize = Math.round(width * 0.028);
    ctx.globalAlpha = 0.9;
    ctx.fillStyle = ink;
    ctx.font = `500 ${metaSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(params.onImageText.dateLine.toUpperCase(), margin, footerY + metaSize);
    ctx.globalAlpha = 0.72;
    ctx.fillText(
      params.onImageText.venueLine.toUpperCase(),
      margin,
      footerY + metaSize * 2.45,
    );
    ctx.globalAlpha = 1;
  }

  return canvas.toDataURL('image/png');
}

export async function downloadAssetAsPng(imageUrl: string, filename: string): Promise<void> {
  if (imageUrl.startsWith('data:image/png;base64,')) {
    const link = document.createElement('a');
    link.href = imageUrl;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    return;
  }

  const img = new Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not load image for PNG export.'));
    img.src = imageUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || 1080;
  canvas.height = img.naturalHeight || 1080;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');
  ctx.drawImage(img, 0, 0);

  const pngUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  link.href = pngUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
}
