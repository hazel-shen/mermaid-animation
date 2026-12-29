import type { LabelTextBlock } from '../types';

export function drawTextBlock(ctx: CanvasRenderingContext2D, block: LabelTextBlock, x: number, y: number) {
  const top = y - (block.lines.length - 1) * block.lineHeight / 2;
  block.lines.forEach((line, index) => ctx.fillText(line, x, top + index * block.lineHeight));
}
