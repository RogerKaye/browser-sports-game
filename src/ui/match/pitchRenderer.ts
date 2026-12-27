import type { Kit } from '../../engine';
import type { Point, Scene } from './choreography';

export interface PitchDot {
  kit: Kit;
  number: number;
  name: string;
}

export interface PitchOptions {
  /** Portrait runs up the screen, landscape across it. */
  portrait: boolean;
  /** Turns the pitch around so that the viewer's team always attacks up (or right). */
  flipped: boolean;
  dots: Readonly<Record<string, PitchDot>>;
}

const TURF = ['#14532d', '#166534'] as const;
const CHALK = 'rgba(236, 253, 245, 0.75)';
const ACCENT = '#34d399';
/** Real pitch markings in percent of length and width. */
const BOX = { depth: 15.7, from: 20.4, to: 79.6 };
const SIX = { depth: 5.2, from: 36.5, to: 63.5 };
const GOAL = { from: 44.6, to: 55.4 };

/** Draws scenes onto a canvas. Everything about orientation, size and pixel density lives here. */
export class PitchRenderer {
  private readonly ctx: CanvasRenderingContext2D;
  private background: HTMLCanvasElement | null = null;
  private width = 0;
  private height = 0;
  private ratio = 1;
  private options: PitchOptions;

  constructor(private readonly canvas: HTMLCanvasElement, options: PitchOptions) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This browser cannot draw the pitch');
    this.ctx = ctx;
    this.options = options;
  }

  configure(options: PitchOptions): void {
    this.options = options;
    this.background = null;
  }

  resize(width: number, height: number, ratio: number): void {
    if (width === this.width && height === this.height && ratio === this.ratio) return;
    Object.assign(this, { width, height, ratio, background: null });
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
  }

  draw(scene: Scene): void {
    const { ctx, width, height, ratio } = this;
    if (width === 0 || height === 0) return;
    this.background ??= this.paintPitch();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.background, 0, 0);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);

    const r = this.dotRadius();
    const at = new Map(scene.players.map((p) => [p.id, this.place(p)]));
    if (scene.pulse) this.drawPulse(at.get(scene.pulse.id), scene, r);
    for (const { id } of scene.players) if (id !== scene.carrierId) this.drawDot(id, at.get(id)!, r);
    // The player on the ball goes on top, with a ring and their name.
    const carrier = scene.carrierId === null ? undefined : at.get(scene.carrierId);
    if (carrier) {
      this.drawDot(scene.carrierId!, carrier, r);
      this.drawCarrier(scene.carrierId!, carrier, r);
    }
    this.drawBall(scene, r);
  }

  // ---------------------------------------------------------------- geometry

  private dotRadius(): number {
    return Math.max(8, Math.min(13, Math.min(this.width, this.height) / 42));
  }

  /** Pitch coordinates (0..100, home attacking towards x = 100) to CSS pixels. */
  private place({ x, y }: Point): Point {
    const margin = 14;
    const along = (this.options.flipped ? 100 - x : x) / 100;
    const across = (this.options.flipped ? 100 - y : y) / 100;
    const [w, h] = [this.width - 2 * margin, this.height - 2 * margin];
    return this.options.portrait ? { x: margin + across * w, y: margin + (1 - along) * h } : { x: margin + along * w, y: margin + across * h };
  }

  // ---------------------------------------------------------------- layers

  private paintPitch(): HTMLCanvasElement {
    const layer = document.createElement('canvas');
    layer.width = this.canvas.width;
    layer.height = this.canvas.height;
    const ctx = layer.getContext('2d')!;
    ctx.scale(this.ratio, this.ratio);
    ctx.fillStyle = TURF[0];
    ctx.fillRect(0, 0, this.width, this.height);
    const rect = (x0: number, y0: number, x1: number, y1: number): [number, number, number, number] => {
      const a = this.place({ x: x0, y: y0 });
      const b = this.place({ x: x1, y: y1 });
      return [Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(a.x - b.x), Math.abs(a.y - b.y)];
    };
    ctx.fillStyle = TURF[1];
    for (let band = 0; band < 10; band += 2) ctx.fillRect(...rect(band * 10, 0, band * 10 + 10, 100));

    ctx.strokeStyle = CHALK;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(...rect(0, 0, 100, 100));
    ctx.beginPath();
    const [top, bottom] = [this.place({ x: 50, y: 0 }), this.place({ x: 50, y: 100 })];
    ctx.moveTo(top.x, top.y);
    ctx.lineTo(bottom.x, bottom.y);
    ctx.stroke();
    const [cx, cy, cw, ch] = rect(50 - 8.7, 50 - 13.5, 50 + 8.7, 50 + 13.5);
    ctx.beginPath();
    ctx.ellipse(cx + cw / 2, cy + ch / 2, cw / 2, ch / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = CHALK;
    for (const x of [50, 10.5, 89.5]) {
      const spot = this.place({ x, y: 50 });
      ctx.beginPath();
      ctx.arc(spot.x, spot.y, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    for (const home of [true, false]) {
      const end = home ? 0 : 100;
      const inside = (depth: number): number => (home ? depth : 100 - depth);
      ctx.strokeRect(...rect(end, BOX.from, inside(BOX.depth), BOX.to));
      ctx.strokeRect(...rect(end, SIX.from, inside(SIX.depth), SIX.to));
      // The goal sits just outside the pitch.
      const [gx, gy, gw, gh] = rect(end, GOAL.from, end, GOAL.to);
      const outwards = home === this.options.flipped ? 1 : -1;
      ctx.fillStyle = 'rgba(236, 253, 245, 0.3)';
      if (this.options.portrait) ctx.fillRect(gx, outwards === 1 ? gy - 9 : gy, gw, 9);
      else ctx.fillRect(outwards === 1 ? gx : gx - 9, gy, 9, gh);
    }
    return layer;
  }

  private drawDot(id: string, { x, y }: Point, r: number): void {
    const dot = this.options.dots[id];
    if (!dot) return;
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = dot.kit.color;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = 'rgba(11, 17, 32, 0.8)';
    ctx.stroke();
    ctx.fillStyle = dot.kit.textColor;
    ctx.font = `700 ${Math.round(r * 1.1)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(dot.number), x, y + 0.5);
  }

  private drawCarrier(id: string, { x, y }: Point, r: number): void {
    const { ctx } = this;
    ctx.beginPath();
    ctx.arc(x, y, r + 3, 0, Math.PI * 2);
    ctx.strokeStyle = '#f8fafc';
    ctx.lineWidth = 2;
    ctx.stroke();
    const name = this.options.dots[id]?.name;
    if (!name) return;
    ctx.font = '600 11px system-ui, sans-serif';
    const half = ctx.measureText(name).width / 2 + 4;
    const left = Math.max(half, Math.min(this.width - half, x));
    const below = y + r + 22 < this.height;
    const top = below ? y + r + 6 : y - r - 22;
    ctx.fillStyle = 'rgba(11, 17, 32, 0.8)';
    ctx.fillRect(left - half, top, half * 2, 16);
    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, left, top + 8.5);
  }

  private drawPulse(player: Point | undefined, scene: Scene, r: number): void {
    const { ctx } = this;
    const progress = scene.pulse!.progress;
    const goal = scene.banner?.tone === 'good';
    const ring = (p: Point, size: number, phase: number): void => {
      const u = (progress * 2 + phase) % 1;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + u * size, 0, Math.PI * 2);
      ctx.globalAlpha = 1 - u;
      ctx.lineWidth = 3;
      ctx.strokeStyle = scene.banner?.tone === 'bad' ? '#fb7185' : ACCENT;
      ctx.stroke();
      ctx.globalAlpha = 1;
    };
    if (player) for (const phase of [0, 0.5]) ring(player, r * 2.5, phase);
    if (goal) ring(this.place(scene.ball), r * 1.5, 0.25); // the net ripples too
  }

  private drawBall(scene: Scene, r: number): void {
    const { ctx } = this;
    const ground = this.place(scene.ball);
    const { lift } = scene.ball;
    const size = r * 0.42 * (1 + lift * 0.5);
    ctx.beginPath();
    ctx.ellipse(ground.x + lift * 5, ground.y + 1.5 + lift * 4, size, size * 0.7, 0, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(0, 0, 0, ${0.5 - lift * 0.2})`;
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ground.x, ground.y - lift * 20, size, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = '#0b1120';
    ctx.stroke();
  }
}
