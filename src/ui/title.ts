// Draws the title on the start screen with the same stencil letters that hang over the mine.
import { textPolygons } from '../world/lettering.ts';

/** Five hues for the five letters of COLOR: rust, sodium, acid, turquoise, violet. */
const HUES = ['#e8506e', '#ff9a3c', '#c9d64a', '#3fc3b0', '#8f7be8'];

export function drawTitle(el: HTMLElement, title: string): void {
  const { shapes, width } = textPolygons(title);
  let top = -Infinity;
  let bottom = Infinity;
  for (const s of shapes) for (const [, y] of s.outer) {
    top = Math.max(top, y);
    bottom = Math.min(bottom, y);
  }
  const first = title.toUpperCase().indexOf('COLOR');
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${width} ${top - bottom}`);
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', title);
  for (const s of shapes) {
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', `M${s.outer.map(([x, y]) => `${x.toFixed(3)} ${(top - y).toFixed(3)}`).join('L')}Z`);
    p.setAttribute('fill', first >= 0 && s.char >= first && s.char < first + 5 ? HUES[s.char - first] : '#cbb89c');
    svg.append(p);
  }
  el.replaceChildren(svg);
}
