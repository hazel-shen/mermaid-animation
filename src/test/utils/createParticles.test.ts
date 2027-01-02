import { describe, it, expect } from 'vitest';
import { createParticles } from '../../utils/createParticles';
import type { DiagramEdge } from '../../types';

const linkEdge = (overrides: Partial<DiagramEdge> = {}): DiagramEdge => ({
  id: 'e1',
  pathD: 'M 0 0 L 100 100',
  stroke: '#333',
  type: 'link',
  ...overrides,
});

describe('createParticles – link filtering', () => {
  it('skips structural edges', () => {
    const edges = [linkEdge({ type: 'structural' })];
    expect(createParticles(edges)).toHaveLength(0);
  });

  it('creates at least 2 particles per link edge', () => {
    const edges = [linkEdge()];
    expect(createParticles(edges).length).toBeGreaterThanOrEqual(2);
  });
});

// ── particle count ────────────────────────────────────────────────────────────

describe('createParticles – particle count', () => {
  it('creates more particles for longer pathD', () => {
    // short: 11 chars → floor(11/150)=0 → max(1,0)+1=2
    const shortEdges = [linkEdge({ pathD: 'M 0 0 L 1 0' })];
    // long: 326 chars → floor(326/150)=2 → max(1,2)+1=3
    const longEdges = [linkEdge({ pathD: 'M 0 0 ' + 'L 100 0 '.repeat(40) })];
    expect(createParticles(longEdges).length).toBeGreaterThan(createParticles(shortEdges).length);
  });

  it('accumulates particles across multiple link edges', () => {
    const single = [linkEdge()];
    const double = [linkEdge({ id: 'e1' }), linkEdge({ id: 'e2' })];
    expect(createParticles(double).length).toBeGreaterThan(createParticles(single).length);
  });

  it('ignores structural edges when mixed with link edges', () => {
    const linkOnly = [linkEdge({ id: 'e1' })];
    const mixed = [linkEdge({ id: 'e1' }), linkEdge({ id: 'e2', type: 'structural' })];
    expect(createParticles(mixed)).toHaveLength(createParticles(linkOnly).length);
  });
});

// ── sankey edges ──────────────────────────────────────────────────────────────

describe('createParticles – Sankey particle count', () => {
  it('uses lineWidth formula for sankey edges', () => {
    // lineWidth=100: floor(100/20)=5, min(5,12)=5, max(2,5)=5
    const edges = [linkEdge({ sankeyFillPath: 'M 0 0 L 100 0', lineWidth: 100 })];
    expect(createParticles(edges).length).toBe(5);
  });

  it('caps sankey particles at 12', () => {
    // lineWidth=400: floor(400/20)=20, min(20,12)=12, max(2,12)=12
    const edges = [linkEdge({ sankeyFillPath: 'M 0 0 L 100 0', lineWidth: 400 })];
    expect(createParticles(edges).length).toBe(12);
  });

  it('sankey with small lineWidth produces minimum 2 particles', () => {
    // lineWidth=4: floor(4/20)=0, min(0,12)=0, max(2,0)=2
    const edges = [linkEdge({ sankeyFillPath: 'M 0 0 L 100 0', lineWidth: 4 })];
    expect(createParticles(edges).length).toBe(2);
  });
});

describe('createParticles – replacement', () => {
  it('creates a fresh particle array for each accepted edge set', () => {
    const edges = [linkEdge()];
    const previous = createParticles(edges);
    expect(createParticles(edges)[0]).not.toBe(previous[0]);
    expect(createParticles([])).toEqual([]);
    expect(previous.length).toBeGreaterThan(0);
  });
});
