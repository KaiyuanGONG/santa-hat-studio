'use client';

import { useEffect } from 'react';
import { displayFontRegistered } from '@/lib/displayFont';

/**
 * Loads the display face's stylesheet (two thirds of the site's CSS) after the page is up instead of in the
 * render-blocking stylesheet, so a slow connection paints the page first. Until it arrives (or if it never does),
 * headings and buttons use the system fallback in --display; the font files still load only for the characters used.
 */
export default function DisplayFont() {
  useEffect(() => { void displayFontRegistered(); }, []);
  return null;
}
