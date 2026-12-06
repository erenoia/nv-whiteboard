import type { TranslationDictionary } from '../i18n/en';

export type PresetColorKey = keyof TranslationDictionary['inkSettings']['colorNames'];
export type HighlighterColorKey =
  keyof TranslationDictionary['inkSettings']['highlighterColorNames'];

export interface PresetColor {
  key: PresetColorKey;
  hex: string;
}

export interface HighlighterPresetColor {
  key: HighlighterColorKey;
  hex: string;
}

export const MICROSOFT_PRESET_COLORS: readonly PresetColor[] = [
  { key: 'black', hex: '#000000' },
  { key: 'darkGray', hex: '#4B5563' },
  { key: 'blue', hex: '#2563EB' },
  { key: 'cyan', hex: '#06B6D4' },
  { key: 'green', hex: '#16A34A' },
  { key: 'yellow', hex: '#EAB308' },
  { key: 'orange', hex: '#F97316' },
  { key: 'red', hex: '#DC2626' },
  { key: 'magenta', hex: '#EC4899' },
  { key: 'purple', hex: '#9333EA' },
  { key: 'brown', hex: '#854D0E' },
  { key: 'white', hex: '#FFFFFF' },
] as const;

export const HIGHLIGHTER_PINNED_COLORS: readonly HighlighterPresetColor[] = [
  { key: 'fluorescentYellow', hex: '#FFF200' },
  { key: 'neonGreen', hex: '#7CFF6B' },
  { key: 'skyCyan', hex: '#5CE1E6' },
  { key: 'hotPink', hex: '#FF6EC7' },
  { key: 'brightOrange', hex: '#FFB347' },
  { key: 'lavender', hex: '#C77DFF' },
] as const;

export interface HsvColor {
  h: number; // 0..360
  s: number; // 0..1
  v: number; // 0..1
}

export function normalizeHex(input: string): string | null {
  const cleaned = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split('')
      .map((c) => c + c)
      .join('');
    return `#${expanded.toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toUpperCase()}`;
  }
  return null;
}

export function hexToRgb(hex: string): [number, number, number] {
  const normalized = normalizeHex(hex) ?? '#000000';
  const r = parseInt(normalized.slice(1, 3), 16);
  const g = parseInt(normalized.slice(3, 5), 16);
  const b = parseInt(normalized.slice(5, 7), 16);
  return [r, g, b];
}

export function isLightHexColor(hex: string): boolean {
  const [r, g, b] = hexToRgb(hex);
  // Relative luminance heuristic
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.65;
}

export function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (n: number) =>
    Math.min(255, Math.max(0, Math.round(n)))
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function hsvToRgb(h: number, s: number, v: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const c = v * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = v - c;

  let r1: number;
  let g1: number;
  let b1: number;

  if (hue < 60) [r1, g1, b1] = [c, x, 0];
  else if (hue < 120) [r1, g1, b1] = [x, c, 0];
  else if (hue < 180) [r1, g1, b1] = [0, c, x];
  else if (hue < 240) [r1, g1, b1] = [0, x, c];
  else if (hue < 300) [r1, g1, b1] = [x, 0, c];
  else [r1, g1, b1] = [c, 0, x];

  return [
    Math.round((r1 + m) * 255),
    Math.round((g1 + m) * 255),
    Math.round((b1 + m) * 255),
  ];
}

export function hsvToHex(h: number, s: number, v: number): string {
  const [r, g, b] = hsvToRgb(h, s, v);
  return rgbToHex(r, g, b);
}

export function hexToHsv(hex: string): HsvColor {
  const [rRaw, gRaw, bRaw] = hexToRgb(hex);
  const r = rRaw / 255;
  const g = gRaw / 255;
  const b = bRaw / 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;

  let h = 0;
  if (d !== 0) {
    if (max === r) h = 60 * (((g - b) / d) % 6);
    else if (max === g) h = 60 * ((b - r) / d + 2);
    else h = 60 * ((r - g) / d + 4);
  }
  if (h < 0) h += 360;

  const s = max === 0 ? 0 : d / max;
  const v = max;
  return { h, s, v };
}
