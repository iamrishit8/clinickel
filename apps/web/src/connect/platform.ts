export const platforms = ['android', 'ios', 'windows', 'other'] as const;
export type Platform = (typeof platforms)[number];

export const isPlatform = (value: string): value is Platform =>
  (platforms as readonly string[]).includes(value);

/** A first guess only: the person can choose another. */
export function platformOf(userAgent: string, touchPoints: number): Platform {
  if (/Android/.test(userAgent)) return 'android';
  // An iPad introduces itself as a Mac, but a Mac has no touch screen.
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) {
    return 'ios';
  }
  return /Windows/.test(userAgent) ? 'windows' : 'other';
}
