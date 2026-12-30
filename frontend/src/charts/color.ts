/** Math on hex colors: parsing, WCAG contrast and mixing. */

/** `#rgb` or `#rrggbb` as `[r, g, b]` (0..255), or `null` for anything else. */
export function parseHex(color: string): [number, number, number] | null {
  const text = color.trim();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(text);
  if (short) return [short[1], short[2], short[3]].map((digit) => parseInt(digit + digit, 16)) as [number, number, number];
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(text);
  if (long) return [long[1], long[2], long[3]].map((pair) => parseInt(pair, 16)) as [number, number, number];
  return null;
}

/** `[r, g, b]` (whole numbers, 0..255) as `#rrggbb`. */
export function toHex(channels: readonly number[]): string {
  return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** WCAG relative luminance of a hex color; 0 for one that does not parse. */
export function luminance(color: string): number {
  const rgb = parseHex(color);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio between two hex colors (1..21). */
export function contrastRatio(a: string, b: string): number {
  const first = luminance(a);
  const second = luminance(b);
  const [light, dark] = first >= second ? [first, second] : [second, first];
  return (light + 0.05) / (dark + 0.05);
}

/** Whichever of `light` and `dark` has the higher contrast on `background`; `dark` on a tie. */
export function readableOn(background: string, light: string, dark: string): string {
  return contrastRatio(background, light) > contrastRatio(background, dark) ? light : dark;
}

/** `color` moved `amount` (0..1) of the way to `target`; unchanged when either is not hex. */
export function mix(color: string, target: string, amount: number): string {
  const from = parseHex(color);
  const to = parseHex(target);
  if (!from || !to) return color;
  const t = Math.min(Math.max(amount, 0), 1);
  return toHex(from.map((channel, index) => Math.round(channel + (to[index] - channel) * t)));
}
