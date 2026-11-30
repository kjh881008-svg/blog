/* 2089 Storyboard Studio — top-down plan view */
import { TYPE_LABELS } from './data.js';

const DEG = Math.PI / 180;

const COLORS = {
  mannequin: '#e8a33d',
  device: '#ffd479',
  mirror: '#8ab4ff',
  pedestal: '#b9b4ad',
  pillar: '#6f7480',
};

export class PlanView {
  constructor(canvas, { getState, getSelected, onSelect, onMoveObject, onMoveCamera }) {
    this.canvas = canvas;
    this.getState = getState;
    this.getSelected = getSelected;
    this.onSelect = onSelect || (() => {});
    this.onMoveObject = onMoveObject || (() => {});
    this.onMoveCamera = onMoveCamera || (() => {});
    this.drag = null;
    this.ctx = canvas.getContext('2d');
    this._bind();
  }

  worldBox() {
    const st = this.getState();
    const az = st.camera.az * DEG;
    const cam = { x: Math.sin(az) * st.camera.dist, z: Math.cos(az) * st.camera.dist };
    let ext = 3.2;
    for (const o of st.objects) ext = Math.max(ext, Math.abs(o.x) + 1, Math.abs(o.z) + 1);
    ext = Math.max(ext, Math.abs(cam.x) + 1.2, Math.abs(cam.z) + 1.2);
    return ext;
  }

  transform() {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const ext = this.worldBox();
    const s = Math.min(w, h) / (ext * 2);
    return { w, h, s, cx: w / 2, cy: h / 2, ext };
  }

  toScreen(x, z, t) {
    return { x: t.cx + x * t.s, y: t.cy + z * t.s };
  }

  toWorld(px, py, t) {
    return { x: (px - t.cx) / t.s, z: (py - t.cy) / t.s };
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.draw();
  }

  draw() {
    const ctx = this.ctx;
    const st = this.getState();
    if (!st) return;
    const t = this.transform();
    const w = t.w;
    const h = t.h;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#0b0b0e';
    ctx.fillRect(0, 0, w, h);

    // grid
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = -Math.ceil(t.ext); x <= t.ext; x += 1) {
      const p = this.toScreen(x, 0, t);
      ctx.moveTo(p.x, 0);
      ctx.lineTo(p.x, h);
    }
    for (let z = -Math.ceil(t.ext); z <= t.ext; z += 1) {
      const p = this.toScreen(0, z, t);
      ctx.moveTo(0, p.y);
      ctx.lineTo(w, p.y);
    }
    ctx.stroke();

    // axes
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    ctx.beginPath();
    const o0 = this.toScreen(0, 0, t);
    ctx.moveTo(o0.x, 0); ctx.lineTo(o0.x, h);
    ctx.moveTo(0, o0.y); ctx.lineTo(w, o0.y);
    ctx.stroke();

    // scale bar (2m)
    const a = this.toScreen(-2, 0, t);
    const b = this.toScreen(0, 0, t);
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(a.x, h - 18); ctx.lineTo(b.x, h - 18);
    ctx.moveTo(a.x, h - 22); ctx.lineTo(a.x, h - 14);
    ctx.moveTo(b.x, h - 22); ctx.lineTo(b.x, h - 14);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText('2m', b.x + 6, h - 14);

    // camera cone
    const az = st.camera.az * DEG;
    const cam = { x: Math.sin(az) * st.camera.dist, z: Math.cos(az) * st.camera.dist };
    const vf = (2 * Math.atan(18 / st.camera.lens)) / DEG;
    const hf = (2 * Math.atan(Math.tan((vf * DEG) / 2) * (st.aspect === '16:9' ? 16 / 9 : 9 / 16))) / DEG;
    const cp = this.toScreen(cam.x, cam.z, t);
    const dirTo = Math.atan2(-cam.x, -cam.z);
    const reach = Math.max(2.5, st.camera.dist + 2.2);
    ctx.beginPath();
    ctx.moveTo(cp.x, cp.y);
    for (const sgn of [-1, 1]) {
      const ang = dirTo + (sgn * hf * DEG) / 2;
      const p = this.toScreen(cam.x + Math.sin(ang) * reach, cam.z + Math.cos(ang) * reach, t);
      ctx.lineTo(p.x, p.y);
    }
    ctx.closePath();
    const grd = ctx.createRadialGradient(cp.x, cp.y, 2, cp.x, cp.y, reach * t.s);
    grd.addColorStop(0, 'rgba(232,163,61,0.28)');
    grd.addColorStop(1, 'rgba(232,163,61,0)');
    ctx.fillStyle = grd;
    ctx.fill();
    ctx.strokeStyle = 'rgba(232,163,61,0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // objects
    const selected = this.getSelected();
    for (const obj of st.objects) {
      if (obj.visible === false) continue;
      const p = this.toScreen(obj.x, obj.z, t);
      const r = obj.type === 'mannequin' ? 11 : obj.type === 'pedestal' ? 10 : obj.type === 'mirror' ? 8 : 7;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.fillStyle = COLORS[obj.type] || '#999';
      ctx.globalAlpha = 0.85;
      ctx.fill();
      ctx.globalAlpha = 1;
      if (obj.id === selected) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, r + 5, 0, Math.PI * 2);
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      // facing tick
      const fr = (obj.rot || 0) * DEG;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + Math.sin(fr) * (r + 10), p.y + Math.cos(fr) * (r + 10));
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.62)';
      ctx.font = '10px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.fillText(TYPE_LABELS[obj.type] || obj.type, p.x + r + 6, p.y + 3);
    }

    // camera icon
    ctx.save();
    ctx.translate(cp.x, cp.y);
    ctx.rotate(-dirTo);
    ctx.beginPath();
    ctx.moveTo(0, -12);
    ctx.lineTo(9, 9);
    ctx.lineTo(0, 4);
    ctx.lineTo(-9, 9);
    ctx.closePath();
    ctx.fillStyle = '#e8a33d';
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#e8a33d';
    ctx.font = '600 10px ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`CAM ${st.camera.dist.toFixed(1)}m`, cp.x + 12, cp.y - 8);

    // hint
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.font = '11px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('드래그: 인물·소품 이동 / 카메라 이동', w - 12, h - 14);
  }

  _bind() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    c.addEventListener('pointerdown', (e) => {
      const st = this.getState();
      if (!st) return;
      const rect = c.getBoundingClientRect();
      const t = this.transform();
      const p = this.toWorld(e.clientX - rect.left, e.clientY - rect.top, t);
      const az = st.camera.az * DEG;
      const cam = { x: Math.sin(az) * st.camera.dist, z: Math.cos(az) * st.camera.dist };
      if (Math.hypot(p.x - cam.x, p.z - cam.z) < 0.55) {
        this.drag = { mode: 'camera' };
        c.setPointerCapture(e.pointerId);
        return;
      }
      let best = null;
      let bestD = 0.55;
      for (const o of st.objects) {
        if (o.visible === false) continue;
        const d = Math.hypot(p.x - o.x, p.z - o.z);
        if (d < bestD) { bestD = d; best = o; }
      }
      if (best) {
        this.onSelect(best.id);
        this.drag = { mode: 'object', id: best.id, offX: best.x - p.x, offZ: best.z - p.z };
      } else {
        this.drag = null;
        this.onSelect(null);
      }
      if (this.drag) c.setPointerCapture(e.pointerId);
    });

    c.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const rect = c.getBoundingClientRect();
      const t = this.transform();
      const p = this.toWorld(e.clientX - rect.left, e.clientY - rect.top, t);
      if (this.drag.mode === 'camera') {
        const dist = Math.min(60, Math.max(0.25, Math.hypot(p.x, p.z)));
        let az = Math.atan2(p.x, p.z) / DEG;
        if (az < 0) az += 360;
        this.onMoveCamera({ az: Math.round(az * 10) / 10, dist: Math.round(dist * 100) / 100 });
      } else {
        this.onMoveObject(this.drag.id, {
          x: Math.round((p.x + this.drag.offX) * 100) / 100,
          z: Math.round((p.z + this.drag.offZ) * 100) / 100,
        });
      }
      this.draw();
    });

    const up = () => { this.drag = null; };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', up);
    c.addEventListener('lostpointercapture', up);
  }
}
