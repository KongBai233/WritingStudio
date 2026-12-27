// Interactive zero-dependency SVG force-directed character relationship graph.

export const RELATION_STYLE_MAP = Object.freeze({
  '师徒': { color: '#38e8ff', bg: 'rgba(56, 232, 255, 0.16)', dash: '' },
  '敌对': { color: '#ff5c8a', bg: 'rgba(255, 92, 138, 0.18)', dash: '6 4' },
  '合作/同盟': { color: '#40ffb2', bg: 'rgba(64, 255, 178, 0.16)', dash: '' },
  '亲属': { color: '#ffcf66', bg: 'rgba(255, 207, 102, 0.16)', dash: '' },
  '竞争/切磋': { color: '#b48cff', bg: 'rgba(180, 140, 255, 0.16)', dash: '4 3' },
  '关注/旁观': { color: '#7db8ff', bg: 'rgba(125, 184, 255, 0.16)', dash: '2 3' },
  '关联': { color: '#8eaec0', bg: 'rgba(142, 174, 192, 0.14)', dash: '' }
});

export function relationStyleFor(relation = '') {
  const key = String(relation || '关联').trim();
  return RELATION_STYLE_MAP[key] || RELATION_STYLE_MAP['关联'];
}

export function filterRelationshipGraph(graph = {}, relationFilter = '') {
  const nodes = Array.isArray(graph?.nodes) ? graph.nodes : [];
  const allEdges = Array.isArray(graph?.edges) ? graph.edges : [];
  const activeFilter = String(relationFilter || '').trim();
  if (!activeFilter) {
    return { nodes, edges: allEdges };
  }
  const edges = allEdges.filter(edge => String(edge?.relation || '').trim() === activeFilter);
  const connected = new Set();
  for (const edge of edges) {
    if (edge?.source) connected.add(edge.source);
    if (edge?.target) connected.add(edge.target);
  }
  const filteredNodes = nodes.filter(node => connected.has(node.id));
  return { nodes: filteredNodes.length ? filteredNodes : nodes, edges };
}

export function computeRelationshipGraphLayout(nodes = [], edges = [], options = {}) {
  const width = Number(options.width) || 760;
  const height = Number(options.height) || 460;
  const cx = width / 2;
  const cy = height / 2;
  const count = nodes.length;
  if (!count) return { width, height, nodes: [], edges: [] };

  const positioned = nodes.map((node, index) => {
    const degree = Math.max(0, Number(node.degree || 0));
    const radius = Math.min(34, Math.max(20, 20 + degree * 2.4 + (node.isProtagonist ? 5 : 0)));
    let x = cx;
    let y = cy;
    if (count === 1) {
      x = cx;
      y = cy;
    } else if (node.isProtagonist && index === 0) {
      x = cx;
      y = cy;
    } else {
      const orbitCount = nodes[0]?.isProtagonist ? Math.max(1, count - 1) : count;
      const orbitIndex = nodes[0]?.isProtagonist ? Math.max(0, index - 1) : index;
      const angle = (orbitIndex / orbitCount) * Math.PI * 2 - Math.PI / 2;
      const orbitRx = Math.min(width * 0.34, 155 + orbitCount * 10);
      const orbitRy = Math.min(height * 0.34, 132 + orbitCount * 7);
      x = cx + Math.cos(angle) * orbitRx;
      y = cy + Math.sin(angle) * orbitRy;
    }
    return { ...node, x, y, vx: 0, vy: 0, radius };
  });

  const byId = new Map(positioned.map(node => [node.id, node]));
  const iterations = Math.min(140, Math.max(40, count * 14));
  const idealLength = Math.min(220, Math.max(128, 175 - count * 2));
  const repulsion = 18500;
  const padX = 56;
  const padY = 52;

  for (let step = 0; step < iterations; step++) {
    const cooling = 1 - step / (iterations + 10);
    for (let i = 0; i < positioned.length; i++) {
      for (let j = i + 1; j < positioned.length; j++) {
        const a = positioned[i];
        const b = positioned[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let distSq = dx * dx + dy * dy;
        if (distSq < 1) {
          dx = (i + 1) * 0.7;
          dy = (j + 1) * 0.5;
          distSq = dx * dx + dy * dy;
        }
        const dist = Math.sqrt(distSq);
        const minDist = a.radius + b.radius + 54;
        const force = (repulsion / distSq) + (dist < minDist ? (minDist - dist) * 0.45 : 0);
        const fx = (dx / dist) * force;
        const fy = (dy / dist) * force;
        a.vx -= fx;
        a.vy -= fy;
        b.vx += fx;
        b.vy += fy;
      }
    }

    for (const edge of edges) {
      const a = byId.get(edge.source);
      const b = byId.get(edge.target);
      if (!a || !b || a === b) continue;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.max(1, Math.sqrt(dx * dx + dy * dy));
      const spring = (dist - idealLength) * 0.042;
      const fx = (dx / dist) * spring;
      const fy = (dy / dist) * spring;
      a.vx += fx;
      a.vy += fy;
      b.vx -= fx;
      b.vy -= fy;
    }

    for (const node of positioned) {
      const gravity = node.isProtagonist ? 0.055 : 0.018;
      node.vx += (cx - node.x) * gravity;
      node.vy += (cy - node.y) * gravity;
      node.vx *= 0.68;
      node.vy *= 0.68;
      const maxStep = 14 * cooling + 1.5;
      const speed = Math.sqrt(node.vx * node.vx + node.vy * node.vy);
      if (speed > maxStep) {
        node.vx = (node.vx / speed) * maxStep;
        node.vy = (node.vy / speed) * maxStep;
      }
      node.x = Math.max(padX, Math.min(width - padX, node.x + node.vx));
      node.y = Math.max(padY, Math.min(height - padY, node.y + node.vy));
    }
  }

  return {
    width,
    height,
    nodes: positioned.map(({ vx, vy, ...rest }) => ({
      ...rest,
      x: Math.round(rest.x * 10) / 10,
      y: Math.round(rest.y * 10) / 10
    })),
    edges
  };
}

const SVG_NS = 'http://www.w3.org/2000/svg';

function svgEl(doc, tag, attrs = {}) {
  const el = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== undefined && v !== null && v !== '') el.setAttribute(k, String(v));
  }
  return el;
}

export function mountRelationshipGraphSvg(container, graph = {}, callbacks = {}) {
  if (!container) return null;
  const doc = container.ownerDocument || globalThis.document;
  const relationFilter = String(callbacks.relationFilter || '').trim();
  const { nodes: visibleNodes, edges: visibleEdges } = filterRelationshipGraph(graph, relationFilter);
  const layout = computeRelationshipGraphLayout(visibleNodes, visibleEdges, {
    width: callbacks.width || 760,
    height: callbacks.height || 460
  });

  container.textContent = '';
  if (!layout.nodes.length) {
    const empty = doc.createElement('div');
    empty.className = 'bridgePlaceholder';
    empty.textContent = graph?.error || '暂无可视化人物关系网络，请先读取小说项目并刷新图谱。';
    container.appendChild(empty);
    return null;
  }

  const state = {
    nodes: layout.nodes.map(n => ({ ...n })),
    edges: layout.edges.map(e => ({ ...e })),
    zoom: 1,
    panX: 0,
    panY: 0,
    selectedNodeId: callbacks.selectedNodeId || '',
    selectedEdgeId: callbacks.selectedEdgeId || '',
    hoveredNodeId: ''
  };
  const nodeMap = new Map(state.nodes.map(n => [n.id, n]));

  const svg = svgEl(doc, 'svg', {
    class: 'relGraphSvg',
    viewBox: `0 0 ${layout.width} ${layout.height}`,
    role: 'img',
    'aria-label': `${graph.projectName || '当前项目'} 人物关系网络图`
  });

  const defs = svgEl(doc, 'defs');
  const glow = svgEl(doc, 'filter', { id: 'relNodeGlow', x: '-40%', y: '-40%', width: '180%', height: '180%' });
  glow.appendChild(svgEl(doc, 'feGaussianBlur', { stdDeviation: '4', result: 'blur' }));
  const merge = svgEl(doc, 'feMerge');
  merge.appendChild(svgEl(doc, 'feMergeNode', { in: 'blur' }));
  merge.appendChild(svgEl(doc, 'feMergeNode', { in: 'SourceGraphic' }));
  glow.appendChild(merge);
  defs.appendChild(glow);
  svg.appendChild(defs);

  const viewport = svgEl(doc, 'g', { class: 'relGraphViewport' });
  const edgeLayer = svgEl(doc, 'g', { class: 'relGraphEdges' });
  const nodeLayer = svgEl(doc, 'g', { class: 'relGraphNodes' });
  viewport.appendChild(edgeLayer);
  viewport.appendChild(nodeLayer);
  svg.appendChild(viewport);
  container.appendChild(svg);

  // Pair offsets for multiple edges between same two nodes
  const pairGroups = new Map();
  for (const edge of state.edges) {
    const key = [edge.source, edge.target].sort().join('::');
    if (!pairGroups.has(key)) pairGroups.set(key, []);
    pairGroups.get(key).push(edge);
  }

  const edgeRefs = [];
  for (const edge of state.edges) {
    const style = relationStyleFor(edge.relation);
    const key = [edge.source, edge.target].sort().join('::');
    const siblings = pairGroups.get(key) || [edge];
    const siblingIndex = siblings.indexOf(edge);
    const curveOffset = siblings.length > 1 ? (siblingIndex - (siblings.length - 1) / 2) * 34 : 0;

    const group = svgEl(doc, 'g', { class: 'relEdgeGroup', 'data-edge-id': edge.id });
    const hitPath = svgEl(doc, 'path', {
      class: 'relEdgeHit',
      fill: 'none',
      stroke: 'transparent',
      'stroke-width': '18'
    });
    const path = svgEl(doc, 'path', {
      class: 'relEdgeLine',
      fill: 'none',
      stroke: style.color,
      'stroke-width': String(Math.min(4, 1.8 + (edge.weight || 1) * 0.45)),
      'stroke-dasharray': style.dash || undefined,
      'stroke-linecap': 'round'
    });
    const badgeBg = svgEl(doc, 'rect', {
      class: 'relEdgeLabelBg',
      rx: '8',
      ry: '8',
      fill: 'rgba(4, 11, 24, 0.88)',
      stroke: style.color,
      'stroke-opacity': '0.55',
      'stroke-width': '1'
    });
    const labelText = svgEl(doc, 'text', {
      class: 'relEdgeLabel',
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      fill: style.color
    });
    labelText.textContent = edge.relation || '关联';

    group.appendChild(hitPath);
    group.appendChild(path);
    group.appendChild(badgeBg);
    group.appendChild(labelText);
    group.addEventListener('click', event => {
      event.stopPropagation();
      state.selectedEdgeId = edge.id;
      state.selectedNodeId = '';
      applyVisualState();
      if (typeof callbacks.onSelectEdge === 'function') callbacks.onSelectEdge(edge);
    });
    edgeLayer.appendChild(group);
    edgeRefs.push({ edge, group, hitPath, path, badgeBg, labelText, curveOffset });
  }

  const nodeRefs = [];
  let dragging = null;
  let panning = null;

  function clientToSvg(clientX, clientY) {
    const rect = svg.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: 0, y: 0 };
    const sx = ((clientX - rect.left) / rect.width) * layout.width;
    const sy = ((clientY - rect.top) / rect.height) * layout.height;
    return {
      x: (sx - state.panX) / state.zoom,
      y: (sy - state.panY) / state.zoom
    };
  }

  for (const node of state.nodes) {
    const group = svgEl(doc, 'g', {
      class: `relNodeGroup${node.isProtagonist ? ' is-protagonist' : ''}`,
      'data-node-id': node.id
    });
    if (node.isProtagonist) {
      group.appendChild(svgEl(doc, 'circle', {
        class: 'relNodeHalo',
        r: String(node.radius + 7),
        fill: 'none',
        stroke: '#00f5ff',
        'stroke-opacity': '0.42',
        'stroke-width': '1.6',
        'stroke-dasharray': '5 4'
      }));
    }
    const circle = svgEl(doc, 'circle', {
      class: 'relNodeCircle',
      r: String(node.radius),
      fill: node.isProtagonist ? 'rgba(0, 245, 255, 0.22)' : 'rgba(13, 30, 56, 0.92)',
      stroke: node.isProtagonist ? '#38e8ff' : '#74c5f8',
      'stroke-width': node.isProtagonist ? '2.4' : '1.8',
      filter: node.isProtagonist ? 'url(#relNodeGlow)' : undefined
    });
    const label = svgEl(doc, 'text', {
      class: 'relNodeLabel',
      y: node.firstAppearanceChapter ? '-2' : '1',
      'text-anchor': 'middle',
      'dominant-baseline': 'central',
      fill: '#f1feff'
    });
    label.textContent = node.label;
    group.appendChild(circle);
    group.appendChild(label);
    if (node.firstAppearanceChapter) {
      const sub = svgEl(doc, 'text', {
        class: 'relNodeSub',
        y: '12',
        'text-anchor': 'middle',
        'dominant-baseline': 'central',
        fill: '#89b7cc'
      });
      sub.textContent = `第${node.firstAppearanceChapter}章`;
      group.appendChild(sub);
    }

    group.addEventListener('mouseenter', () => {
      state.hoveredNodeId = node.id;
      applyVisualState();
    });
    group.addEventListener('mouseleave', () => {
      if (state.hoveredNodeId === node.id) {
        state.hoveredNodeId = '';
        applyVisualState();
      }
    });
    group.addEventListener('pointerdown', event => {
      event.stopPropagation();
      const pt = clientToSvg(event.clientX, event.clientY);
      dragging = {
        node,
        offsetX: node.x - pt.x,
        offsetY: node.y - pt.y,
        moved: false,
        startX: event.clientX,
        startY: event.clientY
      };
      try { svg.setPointerCapture(event.pointerId); } catch {}
    });
    group.addEventListener('click', event => {
      event.stopPropagation();
      if (dragging?.moved) return;
      state.selectedNodeId = node.id;
      state.selectedEdgeId = '';
      applyVisualState();
      if (typeof callbacks.onSelectNode === 'function') callbacks.onSelectNode(node);
    });
    nodeLayer.appendChild(group);
    nodeRefs.push({ node, group, circle });
  }

  function updateTransform() {
    viewport.setAttribute('transform', `translate(${state.panX.toFixed(1)}, ${state.panY.toFixed(1)}) scale(${state.zoom.toFixed(3)})`);
  }

  function updatePositions() {
    for (const ref of nodeRefs) {
      ref.group.setAttribute('transform', `translate(${ref.node.x.toFixed(1)}, ${ref.node.y.toFixed(1)})`);
    }
    for (const ref of edgeRefs) {
      const a = nodeMap.get(ref.edge.source);
      const b = nodeMap.get(ref.edge.target);
      if (!a || !b) continue;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      let d = '';
      let lx = mx;
      let ly = my;
      if (ref.curveOffset) {
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.max(1, Math.sqrt(dx * dx + dy * dy));
        const nx = -dy / len;
        const ny = dx / len;
        const cx = mx + nx * ref.curveOffset;
        const cy = my + ny * ref.curveOffset;
        d = `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
        lx = 0.25 * a.x + 0.5 * cx + 0.25 * b.x;
        ly = 0.25 * a.y + 0.5 * cy + 0.25 * b.y;
      } else {
        d = `M ${a.x.toFixed(1)} ${a.y.toFixed(1)} L ${b.x.toFixed(1)} ${b.y.toFixed(1)}`;
      }
      ref.hitPath.setAttribute('d', d);
      ref.path.setAttribute('d', d);
      const textWidth = Math.max(38, String(ref.edge.relation || '关联').length * 11 + 14);
      ref.badgeBg.setAttribute('x', (lx - textWidth / 2).toFixed(1));
      ref.badgeBg.setAttribute('y', (ly - 10).toFixed(1));
      ref.badgeBg.setAttribute('width', String(textWidth));
      ref.badgeBg.setAttribute('height', '20');
      ref.labelText.setAttribute('x', lx.toFixed(1));
      ref.labelText.setAttribute('y', ly.toFixed(1));
    }
  }

  function applyVisualState() {
    const focusNodeId = state.hoveredNodeId || state.selectedNodeId;
    const neighborIds = new Set();
    if (focusNodeId) {
      neighborIds.add(focusNodeId);
      for (const edge of state.edges) {
        if (edge.source === focusNodeId) neighborIds.add(edge.target);
        if (edge.target === focusNodeId) neighborIds.add(edge.source);
      }
    }
    for (const ref of nodeRefs) {
      const isSelected = ref.node.id === state.selectedNodeId;
      const dimmed = focusNodeId ? !neighborIds.has(ref.node.id) : Boolean(state.selectedEdgeId && !state.edges.some(e => e.id === state.selectedEdgeId && (e.source === ref.node.id || e.target === ref.node.id)));
      ref.group.classList.toggle('is-selected', isSelected);
      ref.group.classList.toggle('is-dimmed', dimmed);
    }
    for (const ref of edgeRefs) {
      const isSelected = ref.edge.id === state.selectedEdgeId;
      const connected = focusNodeId
        ? (ref.edge.source === focusNodeId || ref.edge.target === focusNodeId)
        : (!state.selectedEdgeId || isSelected);
      ref.group.classList.toggle('is-selected', isSelected);
      ref.group.classList.toggle('is-dimmed', !connected);
    }
  }

  svg.addEventListener('pointerdown', event => {
    if (dragging) return;
    panning = {
      startX: event.clientX,
      startY: event.clientY,
      originX: state.panX,
      originY: state.panY
    };
    try { svg.setPointerCapture(event.pointerId); } catch {}
  });

  svg.addEventListener('pointermove', event => {
    if (dragging) {
      if (Math.hypot(event.clientX - dragging.startX, event.clientY - dragging.startY) > 3) {
        dragging.moved = true;
      }
      const pt = clientToSvg(event.clientX, event.clientY);
      dragging.node.x = Math.max(28, Math.min(layout.width - 28, pt.x + dragging.offsetX));
      dragging.node.y = Math.max(28, Math.min(layout.height - 28, pt.y + dragging.offsetY));
      updatePositions();
      return;
    }
    if (panning) {
      const rect = svg.getBoundingClientRect();
      const scaleX = rect.width ? layout.width / rect.width : 1;
      const scaleY = rect.height ? layout.height / rect.height : 1;
      state.panX = panning.originX + (event.clientX - panning.startX) * scaleX;
      state.panY = panning.originY + (event.clientY - panning.startY) * scaleY;
      updateTransform();
    }
  });

  const endInteraction = event => {
    if (dragging) {
      const wasMoved = dragging.moved;
      dragging = null;
      if (wasMoved) {
        try { svg.releasePointerCapture(event.pointerId); } catch {}
      }
    }
    if (panning) {
      panning = null;
      try { svg.releasePointerCapture(event.pointerId); } catch {}
    }
  };
  svg.addEventListener('pointerup', endInteraction);
  svg.addEventListener('pointercancel', endInteraction);

  svg.addEventListener('wheel', event => {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.12 : 0.89;
    const nextZoom = Math.max(0.45, Math.min(2.6, state.zoom * factor));
    const rect = svg.getBoundingClientRect();
    const sx = ((event.clientX - rect.left) / Math.max(1, rect.width)) * layout.width;
    const sy = ((event.clientY - rect.top) / Math.max(1, rect.height)) * layout.height;
    state.panX = sx - ((sx - state.panX) / state.zoom) * nextZoom;
    state.panY = sy - ((sy - state.panY) / state.zoom) * nextZoom;
    state.zoom = nextZoom;
    updateTransform();
  }, { passive: false });

  svg.addEventListener('click', () => {
    if (!state.selectedNodeId && !state.selectedEdgeId) return;
    state.selectedNodeId = '';
    state.selectedEdgeId = '';
    applyVisualState();
    if (typeof callbacks.onClearSelection === 'function') callbacks.onClearSelection();
  });

  updatePositions();
  updateTransform();
  applyVisualState();

  return {
    zoomBy(factor = 1.15) {
      const nextZoom = Math.max(0.45, Math.min(2.6, state.zoom * factor));
      const cx = layout.width / 2;
      const cy = layout.height / 2;
      state.panX = cx - ((cx - state.panX) / state.zoom) * nextZoom;
      state.panY = cy - ((cy - state.panY) / state.zoom) * nextZoom;
      state.zoom = nextZoom;
      updateTransform();
    },
    resetView() {
      state.zoom = 1;
      state.panX = 0;
      state.panY = 0;
      updateTransform();
    },
    selectNode(nodeId = '') {
      state.selectedNodeId = nodeId;
      state.selectedEdgeId = '';
      applyVisualState();
    }
  };
}
