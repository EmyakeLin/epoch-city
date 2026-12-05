/**
 * Epoch City 角色建模台 — 统一 SVG 图标模块。
 * 所有图标严格遵循同目录 `epoch-city-SVG-STYLE.md` 定义的 20x20 逻辑网格与 1.6 线性描边规范。
 */

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const ICON_VIEWBOX = '0 0 20 20';
const ICON_STROKE_WIDTH = '1.6';

const ICON_DEFINITIONS = {
  play: [
    { tag: 'polygon', attrs: { points: '6,4 16,10 6,16', fill: 'currentColor', stroke: 'none' } },
  ],
  pause: [
    { tag: 'rect', attrs: { x: '5', y: '4', width: '3.5', height: '12', fill: 'currentColor', stroke: 'none' } },
    { tag: 'rect', attrs: { x: '11.5', y: '4', width: '3.5', height: '12', fill: 'currentColor', stroke: 'none' } },
  ],
  reset: [
    { tag: 'path', attrs: { d: 'M15.5 10a5.5 5.5 0 1 1-1.6-3.9' } },
    { tag: 'polyline', attrs: { points: '15.5,3.5 15.5,7 12,7' } },
  ],
  panelCollapse: [
    { tag: 'rect', attrs: { x: '3', y: '3.5', width: '14', height: '13' } },
    { tag: 'line', attrs: { x1: '12', y1: '3.5', x2: '12', y2: '16.5' } },
    { tag: 'polyline', attrs: { points: '7.5,7.5 10,10 7.5,12.5' } },
  ],
  panelExpand: [
    { tag: 'rect', attrs: { x: '3', y: '3.5', width: '14', height: '13' } },
    { tag: 'line', attrs: { x1: '12', y1: '3.5', x2: '12', y2: '16.5' } },
    { tag: 'polyline', attrs: { points: '9.5,7.5 7,10 9.5,12.5' } },
  ],
  copy: [
    { tag: 'rect', attrs: { x: '7.5', y: '7', width: '9', height: '9.5' } },
    { tag: 'polyline', attrs: { points: '5.5,13 3.5,13 3.5,3.5 12.5,3.5 12.5,5.2' } },
  ],
  check: [
    { tag: 'polyline', attrs: { points: '4.5,10.5 8.5,14.5 15.5,6' } },
  ],
  camera: [
    { tag: 'polyline', attrs: { points: '3.5,7 3.5,3.5 7,3.5' } },
    { tag: 'polyline', attrs: { points: '13,3.5 16.5,3.5 16.5,7' } },
    { tag: 'polyline', attrs: { points: '16.5,13 16.5,16.5 13,16.5' } },
    { tag: 'polyline', attrs: { points: '7,16.5 3.5,16.5 3.5,13' } },
    { tag: 'circle', attrs: { cx: '10', cy: '10', r: '1.6', fill: 'currentColor', stroke: 'none' } },
  ],
};

/**
 * 依据图标标识创建规范的内联 SVG 节点。
 */
export function createStudioIcon(iconKey) {
  const svgElement = document.createElementNS(SVG_NAMESPACE, 'svg');
  svgElement.setAttribute('viewBox', ICON_VIEWBOX);
  svgElement.setAttribute('fill', 'none');
  svgElement.setAttribute('stroke', 'currentColor');
  svgElement.setAttribute('stroke-width', ICON_STROKE_WIDTH);
  svgElement.setAttribute('stroke-linecap', 'square');
  svgElement.setAttribute('stroke-linejoin', 'miter');
  svgElement.setAttribute('aria-hidden', 'true');
  svgElement.setAttribute('focusable', 'false');
  svgElement.classList.add('studio-icon');

  const primitives = ICON_DEFINITIONS[iconKey];
  const hasPrimitives = Array.isArray(primitives);
  if (!hasPrimitives) {
    return svgElement;
  }

  for (const primitive of primitives) {
    const shapeElement = document.createElementNS(SVG_NAMESPACE, primitive.tag);
    const attributeEntries = Object.entries(primitive.attrs);
    for (const [attrName, attrValue] of attributeEntries) {
      shapeElement.setAttribute(attrName, attrValue);
    }
    svgElement.appendChild(shapeElement);
  }

  return svgElement;
}
