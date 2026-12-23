/** The page still starts, in the system font, when the font takes longer than this. */
export const FONT_TIMEOUT_MS = 1000;

type FontLoader = Pick<FontFaceSet, "load">;

/**
 * Resolves once the page font is ready, has failed, or has taken too long. Canvas text does
 * not repaint when a font arrives late, unlike the rest of the page. Never rejects.
 */
export async function loadPageFont(
  fonts: FontLoader | undefined = document.fonts,
  timeoutMs = FONT_TIMEOUT_MS,
): Promise<void> {
  if (!fonts) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<void>((resolve) => {
    timer = setTimeout(resolve, timeoutMs);
  });
  try {
    // One variable file holds every weight, so one request covers them all.
    await Promise.race([fonts.load('16px "Geist"'), timeout]);
  } catch {
    // The system fonts take over.
  } finally {
    clearTimeout(timer);
  }
}
