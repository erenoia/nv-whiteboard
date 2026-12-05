import type { ToolId } from '../types';
import { AiSnipTool } from './aiSnipTool';
import { EraserTool } from './eraserTool';
import { InkTool } from './inkTool';
import { LaserTool } from './laserTool';
import { PanTool } from './panTool';
import { SelectTool } from './selectTool';
import { ShapeTool } from './shapeTool';
import { StampTool } from './stampTool';
import { StickyNoteTool } from './stickyNoteTool';
import { TextTool } from './textTool';
import type { ToolHandler } from './types';

class ToolRegistry {
  private readonly tools = new Map<string, ToolHandler>();

  register(tool: ToolHandler): void {
    this.tools.set(tool.id, tool);
  }

  get(id: ToolId | string): ToolHandler | undefined {
    return this.tools.get(id);
  }
}

export const toolRegistry = new ToolRegistry();

toolRegistry.register(new SelectTool());
toolRegistry.register(new InkTool('pen-1'));
toolRegistry.register(new InkTool('pen-2'));
toolRegistry.register(new InkTool('pen-3'));
toolRegistry.register(new InkTool('highlighter'));
toolRegistry.register(new EraserTool());
toolRegistry.register(new StickyNoteTool());
toolRegistry.register(new TextTool());
toolRegistry.register(new ShapeTool());
toolRegistry.register(new StampTool());
toolRegistry.register(new LaserTool());
toolRegistry.register(new AiSnipTool());
toolRegistry.register(new PanTool());
