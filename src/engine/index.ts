import { checklistElementHandler } from './elements/checklistElement';
import { eraserElementHandler } from './elements/eraserElement';
import { formulaElementHandler } from './elements/formulaElement';
import { frameElementHandler } from './elements/frameElement';
import { graphElementHandler } from './elements/graphElement';
import { highlighterElementHandler } from './elements/highlighterElement';
import { imageElementHandler } from './elements/imageElement';
import { shapeElementHandler } from './elements/shapeElement';
import { stampElementHandler } from './elements/stampElement';
import { stickyNoteElementHandler } from './elements/stickyNoteElement';
import { strokeElementHandler } from './elements/strokeElement';
import { textElementHandler } from './elements/textElement';
import { elementRegistry } from './registry';

// Register all built-in element handlers
elementRegistry.register(strokeElementHandler);
elementRegistry.register(highlighterElementHandler);
elementRegistry.register(eraserElementHandler);
elementRegistry.register(stickyNoteElementHandler);
elementRegistry.register(textElementHandler);
elementRegistry.register(shapeElementHandler);
elementRegistry.register(stampElementHandler);
elementRegistry.register(formulaElementHandler);
elementRegistry.register(graphElementHandler);
elementRegistry.register(frameElementHandler);
elementRegistry.register(imageElementHandler);
elementRegistry.register(checklistElementHandler);

export * from './types';
export * from './math';
export * from './cache';
export * from './registry';
export * from './textLayout';
export * from './backgroundRenderer';
export * from './exportRenderer';
export * from './svgExporter';
export * from './handwritingAlign';
export * from './mathEvaluator';
export * from './protractorMath';
export * from './rulerMath';
export * from './shapeRecognizer';
export * from './serializer';
export * from './connectors';
export * from './zOrder';
export * from './stamps/stampCatalog';
export {
  buildHighlighterPassPaths,
  computeHighlighterBounds,
  drawHighlighterNibSegment,
  getHighlighterNibDimensions,
} from './elements/highlighterElement';
export { computeStrokeBounds } from './elements/strokeElement';
export {
  computeEraserBounds,
  drawEraserSegment,
  isPointCoveredByEraser,
} from './elements/eraserElement';
export {
  computeStickyBounds,
  DEFAULT_STICKY_SIZE,
  getStickyNoteFontSize,
  STICKY_NOTE_COLORS,
  STICKY_PADDING,
} from './elements/stickyNoteElement';
export {
  computeTextBounds,
  DEFAULT_INSERT_FONT_SIZE,
  DEFAULT_TEXT_WIDTH,
  resolveBoardInsertFontSize,
  TEXT_COLOR_OPTIONS,
  TEXT_SIZE_PRESETS,
} from './elements/textElement';
export {
  computeShapeBounds,
  getTriangleVertices,
  SHAPE_COLOR_OPTIONS,
  SHAPE_WIDTH_OPTIONS,
} from './elements/shapeElement';
export { computeStampBounds } from './elements/stampElement';
export {
  computeFormulaBounds,
  measureFormulaBox,
  registerFormulaReadyCallback,
} from './elements/formulaElement';
export {
  computeGraphBounds,
  GRAPH_CURVE_COLORS,
  renderGraphPlot,
} from './elements/graphElement';
export {
  A4_LANDSCAPE_HEIGHT,
  A4_LANDSCAPE_WIDTH,
  A4_PORTRAIT_HEIGHT,
  A4_PORTRAIT_WIDTH,
  computeFrameBounds,
  getA4Dimensions,
} from './elements/frameElement';
export { computeImageBounds, registerImageReadyCallback } from './elements/imageElement';
export {
  computeChecklistBounds,
  computeChecklistHeight,
  DEFAULT_CHECKLIST_WIDTH,
  hitTestChecklistCheckbox,
} from './elements/checklistElement';
export { toolRegistry } from './tools/registry';
export { EraserTool } from './tools/eraserTool';
export type { ToolContext, ToolHandler, ToolInputPoint } from './tools/types';
