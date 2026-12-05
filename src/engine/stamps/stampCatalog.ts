export type StampCategory = 'math' | 'circuits' | 'diagrams';

export type StampId =
  // Math & Graphs
  | 'axes-4'
  | 'axes-1'
  | 'number-line'
  | 'right-triangle'
  | 'cube'
  | 'cylinder'
  | 'cone'
  // Circuits & Logic
  | 'resistor'
  | 'capacitor'
  | 'inductor'
  | 'dc-source'
  | 'ac-source'
  | 'ground'
  | 'diode-led'
  | 'switch'
  | 'gate-and'
  | 'gate-or'
  | 'gate-not'
  | 'gate-xor'
  // Diagrams
  | 'diamond'
  | 'process'
  | 'database'
  | 'callout';

export interface StampDefinition {
  id: StampId;
  category: StampCategory;
  label: string;
  defaultWidth: number;
  defaultHeight: number;
}

export const STAMP_CATALOG: readonly StampDefinition[] = [
  // Math & Graphs
  { id: 'axes-4', category: 'math', label: '4-Quadrant Axes', defaultWidth: 160, defaultHeight: 160 },
  { id: 'axes-1', category: 'math', label: '1st-Quadrant Axes', defaultWidth: 150, defaultHeight: 150 },
  { id: 'number-line', category: 'math', label: 'Number Line', defaultWidth: 200, defaultHeight: 48 },
  { id: 'right-triangle', category: 'math', label: 'Right Triangle', defaultWidth: 130, defaultHeight: 110 },
  { id: 'cube', category: 'math', label: '3D Cube', defaultWidth: 120, defaultHeight: 120 },
  { id: 'cylinder', category: 'math', label: 'Cylinder', defaultWidth: 100, defaultHeight: 130 },
  { id: 'cone', category: 'math', label: 'Cone', defaultWidth: 110, defaultHeight: 130 },

  // Circuits & Logic
  { id: 'resistor', category: 'circuits', label: 'Resistor', defaultWidth: 130, defaultHeight: 52 },
  { id: 'capacitor', category: 'circuits', label: 'Capacitor', defaultWidth: 110, defaultHeight: 64 },
  { id: 'inductor', category: 'circuits', label: 'Inductor', defaultWidth: 130, defaultHeight: 52 },
  { id: 'dc-source', category: 'circuits', label: 'DC Voltage Source', defaultWidth: 110, defaultHeight: 72 },
  { id: 'ac-source', category: 'circuits', label: 'AC Source', defaultWidth: 110, defaultHeight: 80 },
  { id: 'ground', category: 'circuits', label: 'Ground', defaultWidth: 72, defaultHeight: 84 },
  { id: 'diode-led', category: 'circuits', label: 'Diode / LED', defaultWidth: 120, defaultHeight: 68 },
  { id: 'switch', category: 'circuits', label: 'Switch', defaultWidth: 120, defaultHeight: 56 },
  { id: 'gate-and', category: 'circuits', label: 'AND Gate', defaultWidth: 120, defaultHeight: 76 },
  { id: 'gate-or', category: 'circuits', label: 'OR Gate', defaultWidth: 120, defaultHeight: 76 },
  { id: 'gate-not', category: 'circuits', label: 'NOT Gate', defaultWidth: 120, defaultHeight: 72 },
  { id: 'gate-xor', category: 'circuits', label: 'XOR Gate', defaultWidth: 120, defaultHeight: 76 },

  // Diagrams
  { id: 'diamond', category: 'diagrams', label: 'Decision Diamond', defaultWidth: 140, defaultHeight: 100 },
  { id: 'process', category: 'diagrams', label: 'Process Box', defaultWidth: 150, defaultHeight: 84 },
  { id: 'database', category: 'diagrams', label: 'Database', defaultWidth: 104, defaultHeight: 124 },
  { id: 'callout', category: 'diagrams', label: 'Callout Bubble', defaultWidth: 150, defaultHeight: 110 },
];

export const STAMP_MAP: ReadonlyMap<StampId, StampDefinition> = new Map(
  STAMP_CATALOG.map((s) => [s.id, s])
);

function drawArrowHead(
  ctx: CanvasRenderingContext2D,
  tipX: number,
  tipY: number,
  angleRad: number,
  size: number
): void {
  const wing = Math.PI / 6;
  ctx.beginPath();
  ctx.moveTo(tipX - size * Math.cos(angleRad - wing), tipY - size * Math.sin(angleRad - wing));
  ctx.lineTo(tipX, tipY);
  ctx.lineTo(tipX - size * Math.cos(angleRad + wing), tipY - size * Math.sin(angleRad + wing));
  ctx.stroke();
}

/**
 * Renders crisp parametric vector geometry inside local [0..w] x [0..h]
 * without distorting strokeWidth when stretched.
 */
export function renderStampGeometry(
  ctx: CanvasRenderingContext2D,
  stampId: StampId,
  w: number,
  h: number,
  strokeWidth: number
): void {
  const x = (nx: number) => (nx / 100) * w;
  const y = (ny: number) => (ny / 100) * h;
  const head = Math.max(5, Math.min(w, h) * 0.085, strokeWidth * 2.2);

  switch (stampId) {
    case 'axes-4': {
      ctx.beginPath();
      ctx.moveTo(x(8), y(50));
      ctx.lineTo(x(92), y(50));
      ctx.moveTo(x(50), y(92));
      ctx.lineTo(x(50), y(8));
      // Ticks
      for (const t of [20, 35, 65, 80]) {
        ctx.moveTo(x(t), y(47));
        ctx.lineTo(x(t), y(53));
        ctx.moveTo(x(47), y(t));
        ctx.lineTo(x(53), y(t));
      }
      ctx.stroke();
      drawArrowHead(ctx, x(92), y(50), 0, head);
      drawArrowHead(ctx, x(8), y(50), Math.PI, head);
      drawArrowHead(ctx, x(50), y(8), -Math.PI / 2, head);
      drawArrowHead(ctx, x(50), y(92), Math.PI / 2, head);
      break;
    }

    case 'axes-1': {
      ctx.beginPath();
      ctx.moveTo(x(14), y(10));
      ctx.lineTo(x(14), y(86));
      ctx.lineTo(x(92), y(86));
      for (const t of [32, 50, 68]) {
        ctx.moveTo(x(t), y(83));
        ctx.lineTo(x(t), y(89));
      }
      for (const t of [28, 48, 68]) {
        ctx.moveTo(x(11), y(t));
        ctx.lineTo(x(17), y(t));
      }
      ctx.stroke();
      drawArrowHead(ctx, x(14), y(10), -Math.PI / 2, head);
      drawArrowHead(ctx, x(92), y(86), 0, head);
      break;
    }

    case 'number-line': {
      ctx.beginPath();
      ctx.moveTo(x(6), y(50));
      ctx.lineTo(x(94), y(50));
      for (let i = 1; i <= 7; i++) {
        const tx = 14 + i * 10;
        const tickHalf = i === 4 ? 18 : 11;
        ctx.moveTo(x(tx), y(50 - tickHalf));
        ctx.lineTo(x(tx), y(50 + tickHalf));
      }
      ctx.stroke();
      drawArrowHead(ctx, x(94), y(50), 0, head);
      drawArrowHead(ctx, x(6), y(50), Math.PI, head);
      break;
    }

    case 'right-triangle': {
      ctx.beginPath();
      ctx.moveTo(x(14), y(14));
      ctx.lineTo(x(14), y(86));
      ctx.lineTo(x(88), y(86));
      ctx.closePath();
      // Right-angle marker
      ctx.moveTo(x(14), y(72));
      ctx.lineTo(x(26), y(72));
      ctx.lineTo(x(26), y(86));
      ctx.stroke();
      break;
    }

    case 'cube': {
      // Front face
      ctx.beginPath();
      ctx.rect(x(14), y(32), x(54), y(54));
      // Back top & right edges
      ctx.moveTo(x(14), y(32));
      ctx.lineTo(x(34), y(14));
      ctx.lineTo(x(88), y(14));
      ctx.lineTo(x(88), y(68));
      ctx.lineTo(x(68), y(86));
      ctx.moveTo(x(68), y(32));
      ctx.lineTo(x(88), y(14));
      ctx.stroke();
      break;
    }

    case 'cylinder': {
      const rx = w * 0.36;
      const ry = h * 0.12;
      const cx = w * 0.5;
      ctx.beginPath();
      ctx.ellipse(cx, y(20), rx, ry, 0, 0, Math.PI * 2);
      ctx.moveTo(cx - rx, y(20));
      ctx.lineTo(cx - rx, y(80));
      ctx.ellipse(cx, y(80), rx, ry, 0, Math.PI, 0, true);
      ctx.lineTo(cx + rx, y(20));
      ctx.stroke();
      break;
    }

    case 'cone': {
      const rx = w * 0.38;
      const ry = h * 0.12;
      const cx = w * 0.5;
      ctx.beginPath();
      ctx.moveTo(cx, y(12));
      ctx.lineTo(cx - rx, y(82));
      ctx.ellipse(cx, y(82), rx, ry, 0, Math.PI, 0, true);
      ctx.lineTo(cx, y(12));
      ctx.stroke();
      break;
    }

    case 'resistor': {
      ctx.beginPath();
      ctx.moveTo(x(5), y(50));
      ctx.lineTo(x(22), y(50));
      ctx.lineTo(x(27), y(24));
      ctx.lineTo(x(36), y(76));
      ctx.lineTo(x(45), y(24));
      ctx.lineTo(x(54), y(76));
      ctx.lineTo(x(63), y(24));
      ctx.lineTo(x(72), y(76));
      ctx.lineTo(x(78), y(50));
      ctx.lineTo(x(95), y(50));
      ctx.stroke();
      break;
    }

    case 'capacitor': {
      ctx.beginPath();
      ctx.moveTo(x(6), y(50));
      ctx.lineTo(x(43), y(50));
      ctx.moveTo(x(43), y(18));
      ctx.lineTo(x(43), y(82));
      ctx.moveTo(x(57), y(18));
      ctx.lineTo(x(57), y(82));
      ctx.moveTo(x(57), y(50));
      ctx.lineTo(x(94), y(50));
      ctx.stroke();
      break;
    }

    case 'inductor': {
      ctx.beginPath();
      ctx.moveTo(x(5), y(60));
      ctx.lineTo(x(20), y(60));
      const rx = w * 0.075;
      const ry = h * 0.28;
      for (let i = 0; i < 4; i++) {
        const cx = x(27.5 + i * 15);
        ctx.arc(cx, y(60), Math.min(rx, ry), Math.PI, 0, false);
      }
      ctx.lineTo(x(95), y(60));
      ctx.stroke();
      break;
    }

    case 'dc-source': {
      ctx.beginPath();
      ctx.moveTo(x(6), y(50));
      ctx.lineTo(x(42), y(50));
      // Long plate (+)
      ctx.moveTo(x(42), y(16));
      ctx.lineTo(x(42), y(84));
      // Short thick plate (-)
      ctx.moveTo(x(58), y(32));
      ctx.lineTo(x(58), y(68));
      ctx.moveTo(x(58), y(50));
      ctx.lineTo(x(94), y(50));
      // + mark
      ctx.moveTo(x(24), y(26));
      ctx.lineTo(x(32), y(26));
      ctx.moveTo(x(28), y(20));
      ctx.lineTo(x(28), y(32));
      ctx.stroke();
      break;
    }

    case 'ac-source': {
      const r = Math.min(w, h) * 0.3;
      const cx = w * 0.5;
      const cy = h * 0.5;
      ctx.beginPath();
      ctx.moveTo(x(6), cy);
      ctx.lineTo(cx - r, cy);
      ctx.moveTo(cx + r, cy);
      ctx.lineTo(x(94), cy);
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(cx - r * 0.55, cy);
      ctx.bezierCurveTo(
        cx - r * 0.25,
        cy - r * 0.65,
        cx,
        cy - r * 0.65,
        cx,
        cy
      );
      ctx.bezierCurveTo(
        cx,
        cy + r * 0.65,
        cx + r * 0.25,
        cy + r * 0.65,
        cx + r * 0.55,
        cy
      );
      ctx.stroke();
      break;
    }

    case 'ground': {
      ctx.beginPath();
      ctx.moveTo(x(50), y(10));
      ctx.lineTo(x(50), y(48));
      ctx.moveTo(x(16), y(48));
      ctx.lineTo(x(84), y(48));
      ctx.moveTo(x(28), y(66));
      ctx.lineTo(x(72), y(66));
      ctx.moveTo(x(40), y(84));
      ctx.lineTo(x(60), y(84));
      ctx.stroke();
      break;
    }

    case 'diode-led': {
      ctx.beginPath();
      ctx.moveTo(x(8), y(56));
      ctx.lineTo(x(34), y(56));
      ctx.moveTo(x(34), y(32));
      ctx.lineTo(x(34), y(80));
      ctx.lineTo(x(64), y(56));
      ctx.closePath();
      ctx.moveTo(x(64), y(32));
      ctx.lineTo(x(64), y(80));
      ctx.moveTo(x(64), y(56));
      ctx.lineTo(x(92), y(56));
      ctx.stroke();
      // LED emission arrows
      ctx.beginPath();
      ctx.moveTo(x(54), y(28));
      ctx.lineTo(x(66), y(12));
      ctx.moveTo(x(66), y(28));
      ctx.lineTo(x(78), y(12));
      ctx.stroke();
      drawArrowHead(ctx, x(66), y(12), -Math.PI / 3, head * 0.75);
      drawArrowHead(ctx, x(78), y(12), -Math.PI / 3, head * 0.75);
      break;
    }

    case 'switch': {
      const r = Math.max(2.5, Math.min(w, h) * 0.065);
      ctx.beginPath();
      ctx.moveTo(x(6), y(68));
      ctx.lineTo(x(28) - r, y(68));
      ctx.moveTo(x(72) + r, y(68));
      ctx.lineTo(x(94), y(68));
      ctx.moveTo(x(28) + r * 0.6, y(68) - r * 0.6);
      ctx.lineTo(x(70), y(30));
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x(28), y(68), r, 0, Math.PI * 2);
      ctx.moveTo(x(72) + r, y(68));
      ctx.arc(x(72), y(68), r, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'gate-and': {
      ctx.beginPath();
      // Inputs
      ctx.moveTo(x(6), y(34));
      ctx.lineTo(x(28), y(34));
      ctx.moveTo(x(6), y(66));
      ctx.lineTo(x(28), y(66));
      // Output
      ctx.moveTo(x(76), y(50));
      ctx.lineTo(x(94), y(50));
      // Body
      ctx.moveTo(x(28), y(18));
      ctx.lineTo(x(52), y(18));
      ctx.bezierCurveTo(x(84), y(18), x(84), y(82), x(52), y(82));
      ctx.lineTo(x(28), y(82));
      ctx.closePath();
      ctx.stroke();
      break;
    }

    case 'gate-or': {
      ctx.beginPath();
      ctx.moveTo(x(6), y(34));
      ctx.lineTo(x(28), y(34));
      ctx.moveTo(x(6), y(66));
      ctx.lineTo(x(28), y(66));
      ctx.moveTo(x(78), y(50));
      ctx.lineTo(x(94), y(50));

      ctx.moveTo(x(22), y(18));
      ctx.quadraticCurveTo(x(58), y(18), x(78), y(50));
      ctx.quadraticCurveTo(x(58), y(82), x(22), y(82));
      ctx.quadraticCurveTo(x(36), y(50), x(22), y(18));
      ctx.stroke();
      break;
    }

    case 'gate-not': {
      const r = Math.max(3, Math.min(w, h) * 0.07);
      ctx.beginPath();
      ctx.moveTo(x(6), y(50));
      ctx.lineTo(x(24), y(50));
      ctx.moveTo(x(24), y(18));
      ctx.lineTo(x(24), y(82));
      ctx.lineTo(x(72), y(50));
      ctx.closePath();
      ctx.moveTo(x(72) + r * 2, y(50));
      ctx.lineTo(x(94), y(50));
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(x(72) + r, y(50), r, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }

    case 'gate-xor': {
      ctx.beginPath();
      ctx.moveTo(x(6), y(34));
      ctx.lineTo(x(22), y(34));
      ctx.moveTo(x(6), y(66));
      ctx.lineTo(x(22), y(66));
      ctx.moveTo(x(80), y(50));
      ctx.lineTo(x(94), y(50));
      // Extra XOR input arc
      ctx.moveTo(x(18), y(18));
      ctx.quadraticCurveTo(x(32), y(50), x(18), y(82));
      // OR body
      ctx.moveTo(x(28), y(18));
      ctx.quadraticCurveTo(x(60), y(18), x(80), y(50));
      ctx.quadraticCurveTo(x(60), y(82), x(28), y(82));
      ctx.quadraticCurveTo(x(42), y(50), x(28), y(18));
      ctx.stroke();
      break;
    }

    case 'diamond': {
      ctx.beginPath();
      ctx.moveTo(x(50), y(8));
      ctx.lineTo(x(92), y(50));
      ctx.lineTo(x(50), y(92));
      ctx.lineTo(x(8), y(50));
      ctx.closePath();
      ctx.stroke();
      break;
    }

    case 'process': {
      ctx.beginPath();
      ctx.roundRect(x(8), y(12), x(84), y(76), 6);
      ctx.stroke();
      break;
    }

    case 'database': {
      const rx = w * 0.36;
      const ry = h * 0.11;
      const cx = w * 0.5;
      ctx.beginPath();
      ctx.ellipse(cx, y(18), rx, ry, 0, 0, Math.PI * 2);
      ctx.moveTo(cx - rx, y(18));
      ctx.lineTo(cx - rx, y(82));
      ctx.ellipse(cx, y(82), rx, ry, 0, Math.PI, 0, true);
      ctx.lineTo(cx + rx, y(18));
      // Middle band
      ctx.moveTo(cx - rx, y(48));
      ctx.ellipse(cx, y(48), rx, ry, 0, Math.PI, 0, true);
      ctx.stroke();
      break;
    }

    case 'callout': {
      ctx.beginPath();
      ctx.moveTo(x(16), y(12));
      ctx.lineTo(x(84), y(12));
      ctx.quadraticCurveTo(x(92), y(12), x(92), y(22));
      ctx.lineTo(x(92), y(66));
      ctx.quadraticCurveTo(x(92), y(76), x(84), y(76));
      ctx.lineTo(x(42), y(76));
      ctx.lineTo(x(24), y(92));
      ctx.lineTo(x(28), y(76));
      ctx.lineTo(x(16), y(76));
      ctx.quadraticCurveTo(x(8), y(76), x(8), y(66));
      ctx.lineTo(x(8), y(22));
      ctx.quadraticCurveTo(x(8), y(12), x(16), y(12));
      ctx.closePath();
      ctx.stroke();
      break;
    }
  }
}
