import { t } from '../i18n';
import type { Game } from '../game/game';
import type { Stage } from '../render/scene';

// Record only in-game frames while the monitor is on. Keep the end of the last
// fight available through pause/card screens. No key presses, URLs or uploads.
const columns = [
  'timeMs',
  'intervalMs',
  'cpuMs',
  'lastGpuSampleMs',
  'ticks',
  'room',
  'enemies',
  'projectiles',
  'damageDealt',
  'kills',
  'collecting',
  'xp',
  'level',
  'ceremony',
  'hp',
  'triangles',
  'drawCalls',
];
const capacity = 4096;
const round = (n: number) => Math.round(n * 100) / 100;

export class FrameLog {
  private data = new Float32Array(columns.length * capacity);
  private frames = 0;
  private since = 0;
  lastStall = '';

  clear() {
    this.frames = 0;
    this.lastStall = '';
  }

  record(g: Game, start: number, interval: number, cpu: number, gpu: number | null, ticks: number) {
    if (!this.frames) this.since = start;
    const a = this.data;
    let i = (this.frames++ % capacity) * columns.length;
    a[i++] = start - this.since;
    a[i++] = interval;
    a[i++] = cpu;
    a[i++] = gpu ?? -1;
    a[i++] = ticks;
    a[i++] = g.room;
    a[i++] = g.enemies.length;
    a[i++] = g.shots.count;
    a[i++] = g.stats2.damageDealt;
    a[i++] = g.stats2.kills;
    a[i++] = Number(g.roomCleared);
    a[i++] = g.xp;
    a[i++] = g.level;
    a[i++] = Number(g.rewards.celebrating);
    a[i++] = g.playerHp;
    a[i++] = g.stage.renderer.info.render.triangles;
    a[i++] = g.stage.renderer.info.render.calls;
    if (interval > 33) this.lastStall = t('debug.stall', { room: g.room, ms: Math.round(interval) });
  }

  save(stage: Stage, preset: string) {
    const rows = [];
    for (let i = Math.max(0, this.frames - capacity); i < this.frames; i++) {
      const offset = (i % capacity) * columns.length;
      rows.push(Array.from(this.data.subarray(offset, offset + columns.length), round));
    }
    const { width, height, samples } = stage.worldSize;
    const canvas = stage.renderer.domElement;
    const report = {
      preset,
      aa: stage.aaMode,
      samples,
      world: [width, height],
      output: [canvas.width, canvas.height],
      columns,
      rows,
    };
    const link = document.createElement('a');
    link.download = 'alterro-frames.json';
    link.href = URL.createObjectURL(new Blob([JSON.stringify(report)], { type: 'application/json' }));
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
}
