import type { LabelLayout } from '../types';
import { getCumulativeMatrix } from './svgUtils';

function getWrappedHtmlLines(label: Element): string[] {
  const lines: string[] = [];
  const range = document.createRange();
  const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
  let line = '';
  let lineCenter: number | undefined;

  // Browser line breaks include CJK and mixed-script wrapping inside foreignObject.
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent ?? '';
    let offset = 0;
    for (const character of text) {
      range.setStart(node, offset);
      offset += character.length;
      range.setEnd(node, offset);
      const rect = range.getBoundingClientRect();
      if (rect.height === 0 || rect.width === 0) continue;
      const center = rect.top + rect.height / 2;
      if (lineCenter !== undefined && Math.abs(center - lineCenter) > rect.height / 2) {
        lines.push(line.trim());
        line = '';
      }
      lineCenter = center;
      line += character;
    }
  }
  if (line.trim()) lines.push(line.trim());
  return lines;
}

export function readSvgTextLayout(
  box: SVGGraphicsElement | null,
  textElement: Element | null,
  text: string,
  svg: SVGSVGElement,
): LabelLayout | undefined {
  if (!box || !textElement || !text.trim()) return;
  const style = window.getComputedStyle(textElement);
  const fontSize = parseFloat(style.fontSize);
  if (!(fontSize > 0)) return;
  const lineHeight = parseFloat(style.lineHeight) || fontSize * 1.2;

  try {
    const bbox = box.getBBox();
    if (bbox.width <= 0 || bbox.height <= 0) return;
    const { tx, ty, sx, sy } = getCumulativeMatrix(box, svg);
    let lines = text.trim().split('\n');
    if (box.localName === 'foreignObject' && bbox.height > lineHeight * 1.5) {
      const wrapped = getWrappedHtmlLines(textElement);
      if (wrapped.length > 0) lines = wrapped;
    } else if (box.localName === 'text') {
      const rows = box.querySelectorAll(':scope > tspan');
      if (rows.length > 0) lines = Array.from(rows, row => row.textContent ?? '');
    }
    return {
      x: tx + sx * (bbox.x + bbox.width / 2),
      y: ty + sy * (bbox.y + bbox.height / 2),
      lines,
      fontSize: fontSize * Math.abs(sy),
      lineHeight: lineHeight * Math.abs(sy),
      fontFamily: style.fontFamily || 'sans-serif',
      bold: style.fontWeight === 'bold' || parseFloat(style.fontWeight) >= 600,
    };
  } catch {
    // Detached or hidden labels can lack usable geometry.
  }
}
