// The page's font stacks for canvas drawing (the CSS has the same stacks as --display and --body in globals.css).
/** The display face, self-hosted through @fontsource/zcool-kuaile (registered after hydration: lib/displayFont.ts). */
export const DISPLAY_FACE = '"ZCOOL KuaiLe"';
const CJK_FALLBACK = '"PingFang SC","Hiragino Sans GB","Microsoft YaHei",sans-serif';
/** Headings and big lettering. */
export const DISPLAY_STACK = `${DISPLAY_FACE},${CJK_FALLBACK}`;
/** Headings when the display face did not load in time: the system font, for a whole drawing session. */
export const DISPLAY_FALLBACK_STACK = CJK_FALLBACK;
/** Everything else. */
export const BODY_STACK = `-apple-system,BlinkMacSystemFont,${CJK_FALLBACK}`;
