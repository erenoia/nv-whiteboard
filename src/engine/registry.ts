import type { BaseElement, Bounds, Point2D, TransformSpec } from './types';

export interface RenderContext {
  zoom: number;
  darkMode: boolean;
  /** True when rendering an active in-progress preview element (skips immutable Path2D cache) */
  isPreview?: boolean;
  /** Optional export-scoped decoded image map bypassing the viewport bitmap LRU cache */
  imageBitmaps?: ReadonlyMap<string, ImageBitmap>;
}

export interface ElementHandler<T extends BaseElement = BaseElement> {
  readonly type: T['type'];
  render(ctx: CanvasRenderingContext2D, element: T, context: RenderContext): void;
  getBounds(element: T): Bounds;
  hitTest(element: T, worldPoint: Point2D, threshold: number): boolean;
  transform?(element: T, spec: TransformSpec): T;
  serialize(element: T): Record<string, unknown>;
  deserialize(raw: Record<string, unknown>): T;
}

/**
 * Central Element Registry decoupling core rendering, hit-testing, transform,
 * and serialization from concrete element implementations.
 */
class ElementRegistry {
  private readonly handlers = new Map<string, ElementHandler<BaseElement>>();

  register<T extends BaseElement>(handler: ElementHandler<T>): void {
    this.handlers.set(handler.type, handler as unknown as ElementHandler<BaseElement>);
  }

  get(type: string): ElementHandler<BaseElement> | undefined {
    return this.handlers.get(type);
  }

  render(ctx: CanvasRenderingContext2D, element: BaseElement, context: RenderContext): void {
    const handler = this.handlers.get(element.type);
    if (!handler) return;
    handler.render(ctx, element, context);
  }

  getBounds(element: BaseElement): Bounds {
    const handler = this.handlers.get(element.type);
    return handler ? handler.getBounds(element) : element.bounds;
  }

  hitTest(element: BaseElement, worldPoint: Point2D, threshold: number): boolean {
    const handler = this.handlers.get(element.type);
    if (!handler) return false;
    return handler.hitTest(element, worldPoint, threshold);
  }

  transform<T extends BaseElement>(element: T, spec: TransformSpec): T {
    const handler = this.handlers.get(element.type);
    if (!handler || !handler.transform) return element;
    return handler.transform(element, spec) as T;
  }

  serialize(element: BaseElement): Record<string, unknown> | null {
    const handler = this.handlers.get(element.type);
    return handler ? handler.serialize(element) : null;
  }

  deserialize(raw: Record<string, unknown>): BaseElement | null {
    const type = typeof raw.type === 'string' ? raw.type : '';
    const handler = this.handlers.get(type);
    return handler ? handler.deserialize(raw) : null;
  }
}

export const elementRegistry = new ElementRegistry();
