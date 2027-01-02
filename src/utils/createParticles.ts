import type { DiagramEdge } from '../types';
import { Particle } from './particle';

export const createParticles = (edges: DiagramEdge[]): Particle[] => {
  const particles: Particle[] = [];
  for (const edge of edges) {
    if (edge.type !== 'link') continue;
    const count = edge.sankeyFillPath
      ? Math.max(2, Math.min(Math.floor((edge.lineWidth ?? 4) / 20), 12))
      : Math.max(1, Math.floor(edge.pathD.length / 150)) + 1;
    for (let i = 0; i < count; i++) {
      particles.push(new Particle(edge.pathD));
    }
  }
  return particles;
};
