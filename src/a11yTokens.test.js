import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const css = fs.readFileSync(path.resolve(process.cwd(), 'src/index.css'), 'utf8');
const token = (name) => {
  const match = css.match(new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!match) throw new Error(`Missing colour token --${name}`);
  return match[1];
};
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('Colour tokens keep text readable (WCAG AA, 4.5:1)', () => {
  const white = '#ffffff';
  const surfaces = ['surface', 'paper', 'line-soft'].map((name) => [name, token(name)]);

  it.each(surfaces)('faint text on %s', (_, bg) => {
    expect(contrast(token('ink-faint'), bg)).toBeGreaterThanOrEqual(4.5);
  });
  it.each(surfaces)('soft text on %s', (_, bg) => {
    expect(contrast(token('ink-soft'), bg)).toBeGreaterThanOrEqual(4.5);
  });
  it.each([['teal', 'teal-soft'], ['clay', 'clay-soft'], ['danger', 'danger-soft'], ['warning', 'warning-soft'], ['success', 'success-soft']])(
    'accent %s on its tint and on white',
    (accent, tint) => {
      expect(contrast(token(accent), token(tint))).toBeGreaterThanOrEqual(4.5);
      expect(contrast(token(accent), white)).toBeGreaterThanOrEqual(4.5);
    },
  );
  it.each(['teal', 'clay', 'danger', 'warning', 'ink-faint'])('white text on %s backgrounds', (accent) => {
    expect(contrast(white, token(accent))).toBeGreaterThanOrEqual(4.5);
  });
  it('the primary button gradient keeps white text readable at both ends', () => {
    const match = css.match(/\.btn-primary \{ background: linear-gradient\(180deg, (#[0-9a-f]{6}), (#[0-9a-f]{6})\)/i);
    expect(match).toBeTruthy();
    expect(contrast(white, match[1])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(white, match[2])).toBeGreaterThanOrEqual(4.5);
  });
  it('styles the booking price breakdown', () => {
    ['.price-breakdown {', '.price-breakdown-row {', '.price-breakdown-row.total'].forEach((rule) => expect(css).toContain(rule));
  });
});
