import { Matrix4, Vector4 } from 'three';
import type { Game } from '../game/game';

const colors = {
  ranged: '#adf668',
  turret: '#ffac50',
  artillery: '#ff6247',
  incendiary: '#ffd137',
  shocker: '#78d9ff',
};
type Ping = {
  node: HTMLDivElement;
  along: number;
  angle: number;
  transform: string;
  type: string;
  armed: boolean;
};

const byPosition = (a: Ping, b: Ping) => a.along - b.along;

// Reuse one small HUD sprite per off-screen shooter. The parent stays
// stationary and each contact moves only via its compositor transform.
export class Radar {
  private root = document.createElement('div');
  private pool: Ping[] = [];
  private live = 0;
  private edges: Ping[][] = [[], [], [], []]; // left, right, top, bottom
  private clip = new Matrix4();
  private point = new Vector4();

  constructor(hud: HTMLElement) {
    this.root.id = 'radar';
    this.root.setAttribute('aria-hidden', 'true');
    hud.append(this.root);
    for (let i = 0; i < 12; i++) this.add();
  }

  private add() {
    const node = document.createElement('div');
    node.hidden = true;
    node.innerHTML = `<svg viewBox="0 0 32 32">
      <path d="M16 2 29 22 16 17 3 22Z" fill="currentColor" stroke="#0a0c10" stroke-width="2.5" stroke-linejoin="round"/>
      <path d="M11 15 16 7 21 15 16 13Z" fill="#fff5ce"/>
      <path class="lock" d="M7 25 16 21 25 25 25 29 16 25 7 29Z" stroke="#110e0d" stroke-width="1.5" fill="currentColor"/>
    </svg>`;
    this.root.append(node);
    const ping = { node, along: 0, angle: 0, transform: '', type: '', armed: false };
    this.pool.push(ping);
    return ping;
  }

  clear() {
    while (this.live) this.pool[--this.live].node.hidden = true;
  }

  update(g: Game) {
    if (g.over || !g.enemies.length) return this.clear();
    const camera = g.stage.camera;
    this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const w = innerWidth,
      h = innerHeight;
    const size = Math.max(19, Math.min(54, h * 0.036, w * 0.056));
    const pad = size * 0.72;
    const top = Math.min(h * 0.21, Math.max(60, Math.min(h * 0.118, w * 0.13)));
    const bottom = h - pad;
    const p = this.point.set(g.playerPos.x, 0.85, g.playerPos.z, 1).applyMatrix4(this.clip);
    // In the close views, indicate threats relative to the direction of gaze.
    const x = g.stage.playerCamera ? w / 2 : Math.max(pad, Math.min(w - pad, w * (0.5 + (0.5 * p.x) / p.w)));
    const y = g.stage.playerCamera ? h / 2 : Math.max(top, Math.min(bottom, h * (0.5 - (0.5 * p.y) / p.w)));
    for (const edge of this.edges) edge.length = 0;
    let used = 0;
    for (const e of g.enemies) {
      const type = e.boss?.phase2 ? 'artillery' : e.def.fireSeconds ? 'incendiary' : e.def.behavior;
      if (!(type in colors) || e.hp <= 0 || e.state === 'spawn' || e.state === 'doomed') continue;
      const pos = e.mesh.root.position;
      p.set(pos.x, 0.8 * e.def.scale, pos.z, 1).applyMatrix4(this.clip);
      if (Math.abs(p.x) <= p.w && Math.abs(p.y) <= p.w) continue;
      // Homogeneous coordinates preserve the bearing even behind the camera.
      const dx = (p.x + p.w) * w * 0.5 - x * p.w;
      const dy = (p.w - p.y) * h * 0.5 - y * p.w;
      const tx = dx ? ((dx < 0 ? pad : w - pad) - x) / dx : Infinity;
      const ty = dy ? ((dy < 0 ? top : bottom) - y) / dy : Infinity;
      const edge = tx < ty ? (dx < 0 ? 0 : 1) : dy < 0 ? 2 : 3;
      const ping = this.pool[used] ?? this.add();
      if (used++ >= this.live) ping.node.hidden = false;
      ping.along = tx < ty ? y + dy * tx : x + dx * ty;
      ping.angle = Math.round((Math.atan2(dx, -dy) * 180) / Math.PI);
      if (ping.type !== type) {
        ping.node.dataset.type = ping.type = type;
        ping.node.style.color = colors[type as keyof typeof colors];
      }
      const armed = e.boss ? g.hazards.strikes[0]?.source === e : e.state === 'windup' && !e.frenzied;
      if (armed !== ping.armed) {
        ping.armed = armed;
        ping.node.classList.toggle('armed', armed);
      }
      this.edges[edge].push(ping);
    }
    while (this.live > used) this.pool[--this.live].node.hidden = true;
    this.live = used;

    // Keep distinct bearings legible even for a cluster in one firing lane.
    for (let side = 0; side < 4; side++) {
      const edge = this.edges[side];
      if (!edge.length) continue;
      const corner = Math.min(w * 0.25, size * 4.4);
      const touch = g.input.lastInput === 'touch';
      const inset = touch ? Math.max(corner, 86) : corner;
      const low = side === 3 && !touch ? inset : (side < 2 ? top : pad) + size * 0.52;
      const high =
        side === (touch ? 1 : 0)
          ? h - inset
          : side === 3 && touch
            ? w - inset
            : (side < 2 ? bottom : w - pad) - size * 0.52;
      const gap = Math.min(size, (high - low) / Math.max(1, edge.length - 1));
      edge.sort(byPosition);
      let start = low;
      for (let i = 0; i < edge.length; i++) {
        const ping = edge[i];
        const at = Math.max(start, Math.min(ping.along, high - (edge.length - i - 1) * gap));
        start = at + gap;
        const left = side < 2 ? (side === 0 ? pad : w - pad) : at;
        const up = side < 2 ? at : side === 2 ? top : bottom;
        const transform = `translate3d(${Math.round(left)}px,${Math.round(up)}px,0) rotate(${ping.angle}deg)`;
        if (ping.transform !== transform) ping.node.style.transform = ping.transform = transform;
      }
    }
  }
}
