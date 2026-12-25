import type { CSSProperties } from 'react';
import { COLOURS, type Colour } from '../domain/constants';

export function dishStyle(colour: Colour) {
  const { bg, ink } = COLOURS[colour];
  // Light text means a dark dish, so browser-drawn parts like the date icon need their dark version.
  const scheme = parseInt(ink.slice(1, 3), 16) > 127 ? 'dark' : 'light';
  return { '--dish': bg, '--dish-ink': ink, '--dish-scheme': scheme } as CSSProperties;
}
