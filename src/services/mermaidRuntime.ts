import type { DiagramType } from './diagramTypes';

const MERMAID_CONFIG = {
  startOnLoad: false,
  theme: 'base',
  securityLevel: 'loose',
  flowchart: {
    htmlLabels: true,
    curve: 'basis',
    padding: 10,
    nodeSpacing: 34,
    rankSpacing: 36,
    wrappingWidth: 248,
    subGraphTitleMargin: { top: 2, bottom: 18 },
  },
  themeCSS: `
    &[id^="mermaid-hidden-flowchart-"] {
      :is(g.node .nodeLabel, g.edgeLabel .edgeLabel, g.node text, g.edgeLabel text, g.cluster .nodeLabel, g.cluster text) {
        font-size: 22px;
        line-height: 1.2;
      }
      g.cluster > .cluster-label :is(.nodeLabel, text) {
        font-weight: 600;
      }
    }
    &[id^="mermaid-hidden-class-"] {
      :is(g.node .nodeLabel, g.node text) {
        font-size: 18px;
        line-height: 1.15;
      }
      g.node g.label-group :is(.nodeLabel, text) {
        font-size: 20px;
        font-weight: 700;
      }
      :is(g.edgeLabel .edgeLabel, g.edgeLabel text) {
        font-size: 16px;
        line-height: 1.2;
      }
      g.edgeTerminals :is(.edgeLabel, text) {
        font-size: 14px;
        line-height: 1.2;
      }
    }
  `,
  sequence: { useMaxWidth: false },
};

const ELK_MODULE = 'https://cdn.jsdelivr.net/npm/@mermaid-js/layout-elk@0.2.0/dist/mermaid-layout-elk.esm.min.mjs';
const CLASS_CONFIG = {
  ...MERMAID_CONFIG,
  // Mermaid's class renderer reads the rank gap from the flowchart config.
  flowchart: { ...MERMAID_CONFIG.flowchart, rankSpacing: 64 },
};

interface LayoutLoader {
  name: string;
  loader: () => Promise<unknown>;
}

interface MermaidRuntime {
  initialize: (config: typeof MERMAID_CONFIG & {
    layout?: 'elk';
    elk?: { cycleBreakingStrategy: 'DEPTH_FIRST'; nodePlacementStrategy: 'NETWORK_SIMPLEX' };
  }) => void;
  registerLayoutLoaders: (loaders: LayoutLoader[]) => void;
  render: (id: string, code: string) => Promise<{ svg: string; diagramType: string }>;
  mermaidAPI: { getConfig: () => { layout?: string } };
}

export const getMermaid = () => (window as Window & { mermaid?: MermaidRuntime }).mermaid;

let elkReady: Promise<boolean> | undefined;
let renderQueue = Promise.resolve();

async function loadElk(mermaid: MermaidRuntime): Promise<boolean> {
  try {
    const { default: loaders } = await import(/* @vite-ignore */ ELK_MODULE) as { default: LayoutLoader[] };
    const layered = loaders.find(loader => loader.name === 'elk');
    if (!layered) return false;
    await layered.loader();
    mermaid.registerLayoutLoaders(loaders);
    return true;
  } catch (error) {
    console.warn('Mermaid ELK layout unavailable. Using the default layout.', error);
    return false;
  }
}

export function renderMermaid(mermaid: MermaidRuntime, id: string, code: string, type: DiagramType) {
  // Mermaid's configuration is shared. Keep initialization and rendering together.
  const render = renderQueue.then(async () => {
    const config = type === 'class' ? CLASS_CONFIG : MERMAID_CONFIG;
    const useElk = type === 'state' && await (elkReady ??= loadElk(mermaid));
    mermaid.initialize(useElk ? {
      ...config,
      layout: 'elk',
      elk: { cycleBreakingStrategy: 'DEPTH_FIRST', nodePlacementStrategy: 'NETWORK_SIMPLEX' },
    } : config);

    const result = await mermaid.render(id, code).catch(error => {
      if (!useElk || mermaid.mermaidAPI.getConfig().layout !== 'elk') throw error;
      // Retry with the standard defaults if ELK cannot lay out this state graph.
      mermaid.initialize(MERMAID_CONFIG);
      return mermaid.render(id, code);
    });
    const layout = mermaid.mermaidAPI.getConfig().layout;
    return { svg: result.svg, useRoutedStateEdges: result.diagramType === 'stateDiagram' && layout === 'elk' };
  });
  renderQueue = render.then(() => undefined, () => undefined);
  return render;
}
