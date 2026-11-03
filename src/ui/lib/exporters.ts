import fontUrl from '@fontsource-variable/atkinson-hyperlegible-next/files/atkinson-hyperlegible-next-latin-wght-normal.woff2?url';
import { DARK_TO_LIGHT, theme } from '../theme';

let fontDataUri: Promise<string> | null = null;

/** The UI font as a data URI, so exported SVG and PNG render with the same type. */
function embeddedFont(): Promise<string> {
  if (!fontDataUri && fontUrl.startsWith('data:')) fontDataUri = Promise.resolve(fontUrl);
  if (!fontDataUri) {
    fontDataUri = fetch(fontUrl)
      .then((r) => r.blob())
      .then(
        (blob) =>
          new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          }),
      )
      .catch(() => '');
  }
  return fontDataUri;
}

async function fontStyle(): Promise<string> {
  const uri = await embeddedFont();
  if (!uri) return '';
  return `<style>@font-face{font-family:'Atkinson Hyperlegible Next Variable';font-weight:200 800;src:url(${uri}) format('woff2');}</style>`;
}

function escapeXml(s: string): string {
  return s.replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[c]!);
}

/**
 * Copy a chart for export. Emphasis from a selected finding and hover states
 * are interface state, not part of the chart, so they are removed.
 */
function exportClone(svg: SVGSVGElement): SVGSVGElement {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  clone.querySelectorAll('[data-emphasis]').forEach((el) => {
    el.removeAttribute('opacity');
    el.removeAttribute('data-emphasis');
  });
  clone.querySelectorAll('[pointer-events="none"]').forEach((el) => el.remove());
  // Exports always use the light palette, whatever the screen shows.
  for (const el of [clone, ...clone.querySelectorAll('*')]) {
    for (const attr of ['fill', 'stroke']) {
      const v = el.getAttribute(attr);
      const light = v ? DARK_TO_LIGHT.get(v.toLowerCase()) : undefined;
      if (light) el.setAttribute(attr, light);
    }
  }
  return clone;
}

/** Serialize an on-screen chart SVG into a standalone SVG document. */
export async function svgDocument(svg: SVGSVGElement, caption?: string): Promise<string> {
  const clone = exportClone(svg);
  clone.removeAttribute('tabindex');
  clone.removeAttribute('style');
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  const w = Number(svg.getAttribute('width'));
  const h = Number(svg.getAttribute('height'));
  let body = new XMLSerializer().serializeToString(clone);
  const style = await fontStyle();
  body = body.replace(/^<svg([^>]*)>/, `<svg$1>${style}`);
  if (!caption) return `<?xml version="1.0" encoding="UTF-8"?>\n${body}`;
  const capH = 28;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h + capH}" viewBox="0 0 ${w} ${h + capH}" font-family="${escapeXml(theme.font)}">${style}
<rect width="100%" height="100%" fill="${theme.surface}"/>
${body.replace(/^<svg/, '<svg x="0" y="0"')}
<text x="12" y="${h + 18}" font-size="11" fill="${theme.slate}">${escapeXml(caption)}</text>
</svg>`;
}

export interface PanelExport {
  svg: SVGSVGElement;
  title: string;
  subtitle: string;
}

/** Two charts side by side with titles and a caption, as one SVG document. */
export async function comparisonDocument(panels: PanelExport[], caption: string): Promise<string> {
  const gap = 24;
  const pad = 20;
  const headH = 46;
  const style = await fontStyle();
  let x = pad;
  let maxH = 0;
  const parts: string[] = [];
  for (const p of panels) {
    const w = Number(p.svg.getAttribute('width'));
    const h = Number(p.svg.getAttribute('height'));
    const clone = exportClone(p.svg);
    clone.removeAttribute('tabindex');
    clone.removeAttribute('style');
    clone.setAttribute('x', String(x));
    clone.setAttribute('y', String(pad + headH));
    parts.push(
      `<text x="${x}" y="${pad + 16}" font-size="15" font-weight="650" fill="${theme.ink}">${escapeXml(p.title)}</text>`,
      `<text x="${x}" y="${pad + 34}" font-size="12" fill="${theme.slate}">${escapeXml(p.subtitle)}</text>`,
      new XMLSerializer().serializeToString(clone),
    );
    x += w + gap;
    maxH = Math.max(maxH, h);
  }
  const width = x - gap + pad;
  const height = pad + headH + maxH + 36;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${escapeXml(theme.font)}">${style}
<rect width="100%" height="100%" fill="${theme.surface}"/>
${parts.join('\n')}
<text x="${pad}" y="${height - 14}" font-size="11" fill="${theme.slate}">${escapeXml(caption)}</text>
</svg>`;
}

/** Rasterize an SVG document at a given pixel ratio. */
export async function svgToPng(svgText: string, scale = 2): Promise<Blob> {
  const match = /<svg[^>]*\swidth="(\d+(?:\.\d+)?)"[^>]*\sheight="(\d+(?:\.\d+)?)"/.exec(svgText);
  const w = match ? Number(match[1]) : 800;
  const h = match ? Number(match[2]) : 500;
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('The chart could not be rendered as an image.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = theme.surface;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, w, h);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed.'))), 'image/png'),
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

interface HostDownloads {
  save(req: { filename: string; data: Blob | string }): Promise<{ status: string }>;
}

/**
 * When PlotProof runs as a hosted preview inside claude.ai, the frame cannot
 * start downloads itself; the host offers a save capability instead. Anywhere
 * else this returns null and a normal browser download is used.
 */
async function hostDownloads(): Promise<HostDownloads | null> {
  const host = (window as unknown as { claude?: { use?: (name: string) => Promise<unknown> } }).claude;
  if (!host || typeof host.use !== 'function') return null;
  try {
    return (await host.use('downloads')) as HostDownloads | null;
  } catch {
    return null;
  }
}

export async function download(content: Blob | string, filename: string, type = 'text/plain'): Promise<void> {
  const blob = typeof content === 'string' ? new Blob([content], { type: `${type};charset=utf-8` }) : content;
  const host = await hostDownloads();
  if (host) {
    try {
      await host.save({ filename, data: blob });
      return;
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'declined') throw new Error('the download was cancelled', { cause: err });
      if (code !== 'unavailable' && code !== 'not_granted' && code !== 'capability_disabled') {
        throw new Error((err as { message?: string }).message ?? 'the download was refused', { cause: err });
      }
      // Fall through to a plain browser download.
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function slug(s: string): string {
  return s
    .toLowerCase()
    .replace(/\.[a-z]+$/, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48) || 'chart';
}
