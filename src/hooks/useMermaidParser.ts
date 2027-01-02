import { useState, useEffect, useCallback, useRef } from 'react';
import type { DiagramNode, DiagramEdge, SeqLabel } from '../types';
import { getDiagramType } from '../services/diagramTypes';
import type { DiagramType } from '../services/diagramTypes';
import { getMermaid, renderMermaid } from '../services/mermaidRuntime';
import { createParticles } from '../utils/createParticles';
import type { Particle } from '../utils/particle';
import { classifyMermaidError } from '../utils/parserError';
import type { ParserError } from '../utils/parserError';

// Sequence
import { parseSequenceNodes, parseSequenceEdges, parseSequenceLoopFrames, parseSequenceMessageLabels, parseSequenceStepNumbers } from '../services/SequenceParser';
// Flowchart
import { parseFlowchartNodes, parseFlowchartEdges, parseFlowchartEdgeLabels } from '../services/FlowchartParser';
// Class
import { parseClassNodes, parseClassEdges, parseClassEdgeLabels } from '../services/ClassParser';
// State
import { parseStateNodes, parseStateEdges, parseStateEdgeLabels, snapStateEdgesToNodes } from '../services/StateParser';
// ER
import { parseErNodes, parseErEdges, parseErEdgeLabels } from '../services/ErParser';
// Gantt / Timeline
import { parseGanttNodes, parseGanttEdges, parseGanttLabels } from '../services/GanttParser';
// Pie
import { parsePieNodes, parsePieEdges, parsePieLabels } from '../services/PieParser';
// Mindmap
import { parseMindmapNodes, parseMindmapEdges, snapMindmapEdgesToNodes } from '../services/MindmapParser';
// Git Graph
import { parseGitGraphNodes, parseGitGraphEdges, parseGitGraphLabels, snapGitArrowsToNodes, expandGitBranchSpacing, regenGitArrowPaths } from '../services/GitGraphParser';
// C4
import { parseC4Nodes, parseC4Edges, parseC4EdgeLabels, parseC4NodeLabels } from '../services/C4Parser';
// Sankey
import { parseSankeyNodes, parseSankeyEdges, parseSankeyLabels, inferSankeyNodeColors } from '../services/SankeyParser';
// Generic fallback
import { parseGeneric } from '../services/GenericParser';

interface UseMermaidParserReturn {
  nodes: DiagramNode[];
  edges: DiagramEdge[];
  particles: Particle[];
  seqLabels: SeqLabel[];
  diagramType: DiagramType;
  isLoading: boolean;
  error: ParserError | null;
  mermaidReady: boolean;
  renderMermaidToData: () => Promise<void>;
  viewBox: { x: number; y: number; width: number; height: number } | null;
}

export const useMermaidParser = (
  code: string,
  isPremium: boolean,
  hiddenContainerRef: React.RefObject<HTMLDivElement>
): UseMermaidParserReturn => {
  const [nodes, setNodes] = useState<DiagramNode[]>([]);
  const [{ edges, particles }, setEdgeAnimation] = useState<{
    edges: DiagramEdge[];
    particles: Particle[];
  }>({ edges: [], particles: [] });
  const [seqLabels, setSeqLabels] = useState<SeqLabel[]>([]);
  const [diagramType, setDiagramType] = useState<DiagramType>('flowchart');
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<ParserError | null>(null);
  const [mermaidReady, setMermaidReady] = useState(false);
  const [viewBox, setViewBox] = useState<{ x: number; y: number; width: number; height: number } | null>(null);

  const isPremiumRef = useRef(isPremium);
  const renderRequest = useRef(0);
  useEffect(() => { isPremiumRef.current = isPremium; }, [isPremium]);

  // 1. Load Mermaid script
  useEffect(() => {
    if (getMermaid()) {
      onMermaidLoaded();
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/mermaid@11.13.0/dist/mermaid.min.js';
    script.onload = onMermaidLoaded;
    script.onerror = onMermaidLoadError;
    document.body.appendChild(script);
    return () => script.remove();

    function onMermaidLoaded() {
      if (!getMermaid()) {
        onMermaidLoadError();
        return;
      }
      setMermaidReady(true);
      setIsLoading(false);
    }

    function onMermaidLoadError() {
      setError({ kind: 'load-failed' });
      setIsLoading(false);
    }
  }, []);

  const extractDataFromSVG = useCallback((svgElement: SVGSVGElement, type: DiagramType, useRoutedStateEdges: boolean) => {
    const vb = svgElement.viewBox.baseVal;

    let extractedNodes: DiagramNode[];
    let extractedEdges: DiagramEdge[];
    let extractedLabels: SeqLabel[] = [];
    const premium = isPremiumRef.current;

    switch (type) {
      case 'sequence': {
        extractedNodes = parseSequenceNodes(svgElement);
        extractedEdges = parseSequenceEdges(svgElement, premium);
        const { nodes: loopNodes, labels: loopLabels, dividerEdges } = parseSequenceLoopFrames(svgElement);
        extractedNodes.push(...loopNodes);
        extractedLabels.push(...loopLabels);
        extractedLabels.push(...parseSequenceMessageLabels(svgElement));
        extractedEdges.push(...dividerEdges);
        // Step number circles
        const stepNodes = parseSequenceStepNumbers(svgElement);
        extractedNodes.push(...stepNodes);
        break;
      }

      case 'flowchart': {
        extractedNodes = parseFlowchartNodes(svgElement, premium);
        extractedEdges = parseFlowchartEdges(svgElement, premium);
        extractedLabels = parseFlowchartEdgeLabels(svgElement);
        break;
      }

      case 'class': {
        extractedNodes = parseClassNodes(svgElement, premium);
        extractedEdges = parseClassEdges(svgElement, premium);
        extractedLabels = parseClassEdgeLabels(svgElement, premium);
        // Fallback: if we got no edges, use generic
        if (extractedEdges.length === 0) {
          const gen = parseGeneric(svgElement, premium);
          if (extractedNodes.length === 0) extractedNodes = gen.nodes;
          extractedEdges = gen.edges;
        }
        break;
      }

      case 'state': {
        extractedNodes = parseStateNodes(svgElement, premium);
        extractedEdges = parseStateEdges(svgElement, premium);
        extractedLabels = parseStateEdgeLabels(svgElement);
        if (extractedEdges.length === 0) {
          const gen = parseGeneric(svgElement, premium);
          if (extractedNodes.length === 0) extractedNodes = gen.nodes;
          extractedEdges = gen.edges;
        }
        // ELK has already positioned each route on its assigned node port.
        extractedEdges = useRoutedStateEdges
          ? extractedEdges.map(edge => ({ ...edge, noSnap: true }))
          : snapStateEdgesToNodes(extractedEdges, extractedNodes);
        break;
      }

      case 'er': {
        extractedNodes = parseErNodes(svgElement, premium);
        extractedEdges = parseErEdges(svgElement, premium, extractedNodes);
        extractedLabels = parseErEdgeLabels(svgElement);
        if (extractedEdges.length === 0) {
          const gen = parseGeneric(svgElement, premium);
          if (extractedNodes.length === 0) extractedNodes = gen.nodes;
          extractedEdges = gen.edges;
        }
        break;
      }

      case 'gantt':
      case 'timeline': {
        extractedNodes = parseGanttNodes(svgElement);
        extractedEdges = parseGanttEdges(svgElement, premium);
        extractedLabels = parseGanttLabels(svgElement);
        break;
      }

      case 'pie': {
        extractedNodes = parsePieNodes(svgElement);
        extractedEdges = parsePieEdges(svgElement);
        extractedLabels = parsePieLabels(svgElement);
        break;
      }

      case 'mindmap': {
        extractedNodes = parseMindmapNodes(svgElement, premium);
        extractedEdges = parseMindmapEdges(svgElement, premium);
        if (extractedNodes.length === 0 && extractedEdges.length === 0) {
          const gen = parseGeneric(svgElement, premium);
          extractedNodes = gen.nodes;
          extractedEdges = gen.edges;
        }
        extractedEdges = snapMindmapEdgesToNodes(extractedEdges, extractedNodes);
        break;
      }

      case 'gitgraph': {
        extractedNodes = parseGitGraphNodes(svgElement, premium);
        extractedEdges = parseGitGraphEdges(svgElement, premium);
        if (extractedEdges.length === 0) {
          const gen = parseGeneric(svgElement, premium);
          if (extractedNodes.length === 0) extractedNodes = gen.nodes;
          extractedEdges = gen.edges;
        }
        // 1. Expand node positions (lifeline paths remapped, arrow paths deferred)
        ({ nodes: extractedNodes, edges: extractedEdges, labels: extractedLabels } =
          expandGitBranchSpacing(extractedNodes, extractedEdges, []));
        // 2. Snap arrows to expanded node borders
        extractedEdges = snapGitArrowsToNodes(extractedEdges, extractedNodes);
        // 3. Rebuild arrow paths from node positions (clean orthogonal lines)
        extractedEdges = regenGitArrowPaths(extractedEdges, extractedNodes);
        // 4. Place labels at fixed offsets from expanded node centres
        extractedLabels = parseGitGraphLabels(svgElement, extractedNodes);
        break;
      }

      case 'c4': {
        extractedNodes = parseC4Nodes(svgElement, premium);
        extractedEdges = parseC4Edges(svgElement, premium);
        extractedLabels = [
          ...parseC4NodeLabels(svgElement),
          ...parseC4EdgeLabels(svgElement),
        ];
        // Fallback to generic if parsing yielded nothing
        if (extractedNodes.length === 0 && extractedEdges.length === 0) {
          const gen = parseGeneric(svgElement, premium);
          extractedNodes = gen.nodes;
          extractedEdges = gen.edges;
        }
        break;
      }

      case 'sankey': {
        extractedNodes = parseSankeyNodes(svgElement);
        extractedEdges = parseSankeyEdges(svgElement);
        extractedLabels = parseSankeyLabels(svgElement);
        // Infer colors for any node bars whose fill couldn't be resolved from CSS
        extractedNodes = inferSankeyNodeColors(extractedNodes, extractedEdges);
        break;
      }

      default: {
        // Generic DFS fallback for unknown diagram types.
        const gen = parseGeneric(svgElement, premium);
        extractedNodes = gen.nodes;
        extractedEdges = gen.edges;
        break;
      }
    }

    setSeqLabels(extractedLabels);
    setNodes(extractedNodes);

    // Filter out mostly-horizontal structural edges (lifelines noise reduction)
    // but keep explicitly added divider lines
    const cleanedEdges = extractedEdges.filter(edge => {
      if (edge.type !== 'structural') return true;
      if (edge.id.startsWith('divider-')) return true;
      // Git lifelines are intentionally horizontal — never filter them out
      if (edge.id.startsWith('git-lifeline')) return true;
      const m = edge.pathD.match(/M\s*([\d.e+-]+)\s+([\d.e+-]+)\s+L\s*([\d.e+-]+)\s+([\d.e+-]+)/i);
      if (m) {
        const dx = Math.abs(parseFloat(m[3]) - parseFloat(m[1]));
        const dy = Math.abs(parseFloat(m[4]) - parseFloat(m[2]));
        return dy > dx * 0.8;
      }
      return true;
    });
    setEdgeAnimation({ edges: cleanedEdges, particles: createParticles(cleanedEdges) });

    // Compute the effective viewBox for initial fit.
    // For gitgraph, expandGitBranchSpacing moves nodes far beyond the original SVG viewBox,
    // so we compute the bounding box from the actual expanded node positions.
    // For other diagram types the SVG viewBox is accurate.
    if (type === 'gitgraph' && extractedNodes.length > 0) {
      const xs = extractedNodes.flatMap(n => [n.x - n.width / 2, n.x + n.width / 2]);
      const ys = extractedNodes.flatMap(n => [n.y - n.height / 2, n.y + n.height / 2]);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const PAD = 80;
      setViewBox({ x: minX - PAD, y: minY - PAD, width: maxX - minX + PAD * 2, height: maxY - minY + PAD * 2 });
    } else if (type === 'sankey') {
      // Add vertical breathing room at top and bottom only.
      const VPAD = 80;
      setViewBox({ x: vb.x, y: vb.y - VPAD, width: vb.width, height: vb.height + VPAD * 2 });
    } else {
      setViewBox({ x: vb.x, y: vb.y, width: vb.width, height: vb.height });
    }
  }, []);

  const renderMermaidToData = useCallback(async () => {
    const mermaid = getMermaid();
    if (!mermaidReady || !mermaid || !hiddenContainerRef.current) return;
    const request = ++renderRequest.current;
    if (!code || !code.trim()) {
      setError({ kind: 'empty-code' });
      setIsLoading(false);
      return;
    }

    setIsLoading(true);
    setError(null);

    const type = getDiagramType(code);
    setDiagramType(type);

    // classDiagram: classDef color definitions are not supported by this renderer.
    if (type === 'class' && /^\s*classDef\s+/m.test(code)) {
      setError({ kind: 'classdef-unsupported' });
      setIsLoading(false);
      return;
    }

    try {
      const id = `mermaid-hidden-${type}-${Math.round(Math.random() * 10000)}`;
      const { svg, useRoutedStateEdges } = await renderMermaid(mermaid, id, code, type);
      if (request !== renderRequest.current) return;

      if (hiddenContainerRef.current) {
        hiddenContainerRef.current.innerHTML = svg;
        const svgEl = hiddenContainerRef.current.querySelector('svg');
        if (svgEl) {
          extractDataFromSVG(svgEl, type, useRoutedStateEdges);
        } else {
          setError({ kind: 'svg-failed' });
        }
      }
    } catch (err) {
      if (request !== renderRequest.current) return;
      const message = err instanceof Error ? err.message : String(err);
      console.warn("Mermaid Render Warning:", message);
      setError(classifyMermaidError(message));
    } finally {
      if (request === renderRequest.current) setIsLoading(false);
    }
  }, [code, mermaidReady, hiddenContainerRef, extractDataFromSVG]);

  // Auto re-render on code change
  useEffect(() => {
    if (mermaidReady) {
      const timer = setTimeout(renderMermaidToData, 800);
      return () => clearTimeout(timer);
    }
  }, [code, mermaidReady, renderMermaidToData]);

  return { nodes, edges, particles, seqLabels, diagramType, isLoading, error, mermaidReady, renderMermaidToData, viewBox };
};
