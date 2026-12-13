// The display face's stylesheet (ZCOOL KuaiLe: 93 subset @font-face rules), loaded after the page is up instead of in
// the render-blocking stylesheet. One promise for the whole page: DisplayFont starts it after hydration, and the canvas
// renderers that draw in the face (the share card) wait on it before asking document.fonts for the face.

let registered: Promise<void> | null = null;

/** Resolves once the face's @font-face rules are registered, or once loading them failed (the page keeps the system font). */
export function displayFontRegistered(): Promise<void> {
  registered ??= import('@fontsource/zcool-kuaile/index.css').then(() => undefined, () => undefined);
  return registered;
}
