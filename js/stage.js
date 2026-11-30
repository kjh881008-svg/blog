/* 2089 Storyboard Studio — Three.js previz stage */
import * as THREE from '../vendor/three.module.js';
import { clamp, SHOT_PRESETS, SHOT_BY_CODE } from './data.js';

const DEG = Math.PI / 180;
const SENSOR_LONG = 36; // 35mm full-frame long side (mm)

const SHOT_ORDER = SHOT_PRESETS.map((s) => s.code);

export function shotFromSpan(span) {
  if (span >= 11.7) return 'ELS';
  if (span >= 3.46) return 'LS';
  if (span >= 1.97) return 'MLS';
  if (span >= 1.19) return 'MS';
  if (span >= 0.69) return 'MCU';
  if (span >= 0.28) return 'CU';
  return 'ECU';
}

function keyMaterial() {
  return new THREE.MeshStandardMaterial({ color: 0xc9c3b9, roughness: 0.68, metalness: 0.04 });
}

function makeEnvironment(renderer) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 512);
  g.addColorStop(0, '#1c1d22');
  g.addColorStop(0.42, '#0e0f12');
  g.addColorStop(0.55, '#08080a');
  g.addColorStop(1, '#020203');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1024, 512);
  // soft studio strip light
  const strip = ctx.createRadialGradient(300, 150, 4, 300, 150, 230);
  strip.addColorStop(0, 'rgba(255,248,235,0.95)');
  strip.addColorStop(0.35, 'rgba(255,240,220,0.25)');
  strip.addColorStop(1, 'rgba(255,240,220,0)');
  ctx.fillStyle = strip;
  ctx.fillRect(0, 0, 1024, 512);
  const warm = ctx.createRadialGradient(760, 250, 4, 760, 250, 180);
  warm.addColorStop(0, 'rgba(255,176,80,0.5)');
  warm.addColorStop(1, 'rgba(255,176,80,0)');
  ctx.fillStyle = warm;
  ctx.fillRect(0, 0, 1024, 512);
  const tex = new THREE.CanvasTexture(c);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Stage {
  constructor({ host, viewport, canvas, guidesCanvas, onSelect, onChange, onHud }) {
    this.host = host;
    this.viewport = viewport;
    this.canvas = canvas;
    this.guidesCanvas = guidesCanvas;
    this.onSelect = onSelect || (() => {});
    this.onChange = onChange || (() => {});
    this.onHud = onHud || (() => {});
    this.selectedId = null;
    this.ready = false;

    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      preserveDrawingBuffer: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene = new THREE.Scene();
    this.scene.environment = makeEnvironment(this.renderer);
    this.scene.environmentIntensity = 0.75;

    this.camera = new THREE.PerspectiveCamera(40, 0.5625, 0.03, 400);
    this.camera.up.set(0, 1, 0);

    // ground
    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(160, 160),
      new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.62, metalness: 0.22 })
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    this.grid = new THREE.GridHelper(40, 40, 0x2b2b33, 0x15151a);
    this.grid.position.y = 0.002;
    this.grid.userData.helper = true;
    this.scene.add(this.grid);

    // lights
    this.key = new THREE.DirectionalLight(0xfff2df, 3.0);
    this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048);
    const sc = this.key.shadow.camera;
    sc.left = -7; sc.right = 7; sc.top = 7; sc.bottom = -7; sc.near = 0.1; sc.far = 40;
    this.key.shadow.bias = -0.0009;
    this.scene.add(this.key);
    this.keyTarget = new THREE.Object3D();
    this.keyTarget.position.set(0, 1.1, 0);
    this.scene.add(this.keyTarget);
    this.key.target = this.keyTarget;

    this.rim = new THREE.DirectionalLight(0x9fb4ff, 1.15);
    this.scene.add(this.rim);

    this.ambient = new THREE.AmbientLight(0xffffff, 0.32);
    this.scene.add(this.ambient);

    this.hemi = new THREE.HemisphereLight(0x8899bb, 0x0a0a0c, 0.25);
    this.scene.add(this.hemi);

    // container for user objects
    this.world = new THREE.Group();
    this.scene.add(this.world);
    this.nodes = new Map();

    // selection helper
    this.selHelper = new THREE.BoxHelper(new THREE.Object3D(), 0xe8a33d);
    this.selHelper.visible = false;
    this.selHelper.userData.helper = true;
    this.scene.add(this.selHelper);

    this.raycaster = new THREE.Raycaster();
    this.pointer = new THREE.Vector2();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.pointers = new Map();
    this.drag = null;
    this.pinchDist = 0;

    this.dirty = true;
    this._bindPointer();
    this._bindResize();
    this._loop = this._loop.bind(this);
    this.rafId = requestAnimationFrame(this._loop);
  }

  /* ---------------------------------------------------------------- state */
  setState(state, { rebuild = true } = {}) {
    this.state = state;
    if (rebuild) this.rebuildObjects();
    this.applyEnvironment();
    this.applyCamera();
    this.applyLight();
    this.layout();
    this.ready = true;
    this.markDirty();
  }

  get aspectValue() {
    return (this.state && this.state.aspect) === '16:9' ? 16 / 9 : 9 / 16;
  }

  vFov(lens) {
    const a = this.aspectValue;
    const halfLong = Math.atan(SENSOR_LONG / 2 / lens);
    if (a >= 1) return (2 * Math.atan(Math.tan(halfLong) / a)) / DEG;
    return (2 * halfLong) / DEG;
  }

  hFov(lens) {
    const v = this.vFov(lens) * DEG;
    const a = this.aspectValue;
    return (2 * Math.atan(Math.tan(v / 2) * a)) / DEG;
  }

  applyEnvironment() {
    const s = this.state;
    const bg = new THREE.Color(s.bg || '#000000');
    this.scene.background = bg;
    const gcol = bg.clone().multiplyScalar(1.0).offsetHSL(0, 0, 0.018);
    this.ground.material.color.copy(gcol);
    this.scene.environmentIntensity = s.bg && s.bg.toLowerCase() === '#000000' ? 0.55 : 0.95;
    this.grid.visible = !!s.showGrid;
    this.renderer.shadowMap.enabled = true;
  }

  applyCamera() {
    const c = this.state.camera;
    const az = c.az * DEG;
    this.camera.position.set(Math.sin(az) * c.dist, c.height, Math.cos(az) * c.dist);
    this.camera.lookAt(0, c.targetY, 0);
    this.camera.rotateZ(c.roll * DEG);
    this.camera.fov = this.vFov(c.lens);
    this.camera.aspect = this.aspectValue;
    this.camera.updateProjectionMatrix();
    this.markDirty();
  }

  applyLight() {
    const l = this.state.light;
    const camAz = this.state.camera.az * DEG;
    // key light orbits the subject; 0deg = standing at the camera side
    const a = camAz + l.keyAngle * DEG;
    const h = l.keyHeight * DEG;
    const d = 9;
    this.key.position.set(Math.sin(a) * Math.cos(h) * d, 1.1 + Math.sin(h) * d, Math.cos(a) * Math.cos(h) * d);
    this.key.intensity = l.keyIntensity;
    this.key.color.set(l.keyColor || '#fff2df');
    this.keyTarget.position.set(0, Math.max(0.4, this.state.camera.targetY), 0);
    this.rim.position.set(Math.sin(a + Math.PI) * 6, 3.4, Math.cos(a + Math.PI) * 6);
    this.rim.intensity = l.rim;
    this.ambient.intensity = l.ambient;
    this.hemi.intensity = l.ambient * 0.7;
    this.markDirty();
  }

  /* ------------------------------------------------------------- objects */
  rebuildObjects() {
    for (const node of this.nodes.values()) {
      this.world.remove(node);
      node.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => m.dispose && m.dispose());
        }
      });
    }
    this.nodes.clear();
    for (const obj of this.state.objects) {
      const node = this._build(obj);
      node.userData.rootId = obj.id;
      node.traverse((o) => { o.userData.rootId = obj.id; });
      this.world.add(node);
      this.nodes.set(obj.id, node);
      this._applyTransform(obj, node);
    }
    this.select(this.selectedId);
    this.markDirty();
  }

  _applyTransform(obj, node) {
    node.position.set(obj.x, obj.y || 0, obj.z);
    node.rotation.y = (obj.rot || 0) * DEG;
    node.visible = obj.visible !== false;
    node.scale.setScalar(obj.scale || 1);
  }

  _build(obj) {
    switch (obj.type) {
      case 'mannequin': return this._mannequin(obj);
      case 'device': return this._device();
      case 'mirror': return this._mirror();
      case 'pedestal': return this._pedestal();
      case 'pillar': return this._pillar();
      default: return new THREE.Group();
    }
  }

  _mannequin(obj) {
    const root = new THREE.Group();
    const mat = keyMaterial();
    const dark = new THREE.MeshStandardMaterial({ color: 0x6f6a63, roughness: 0.55, metalness: 0.08 });
    const add = (geo, m, x, y, z) => {
      const mesh = new THREE.Mesh(geo, m || mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      return mesh;
    };

    const hips = add(new THREE.SphereGeometry(0.155, 24, 18), mat, 0, 0.98, 0);
    hips.scale.set(1, 0.82, 0.78);
    root.add(hips);
    const torso = add(new THREE.CapsuleGeometry(0.155, 0.34, 8, 20), mat, 0, 1.24, 0);
    torso.scale.set(1, 1, 0.74);
    root.add(torso);
    // neck + head
    const neck = add(new THREE.CylinderGeometry(0.045, 0.052, 0.1, 16), mat, 0, 1.53, 0);
    root.add(neck);
    const head = new THREE.Group();
    head.position.set(0, 1.63, 0);
    const skull = add(new THREE.SphereGeometry(0.108, 26, 20), mat, 0, 0, 0);
    skull.scale.set(0.9, 1.1, 0.95);
    head.add(skull);
    // face plane hint (nose ridge) so the facing direction is readable
    const nose = add(new THREE.ConeGeometry(0.018, 0.06, 10), mat, 0, -0.01, 0.098);
    nose.rotation.x = Math.PI / 2.1;
    head.add(nose);
    root.add(head);

    const arm = (side) => {
      const sh = new THREE.Group();
      sh.position.set(side * 0.185, 1.44, 0);
      const upper = add(new THREE.CapsuleGeometry(0.047, 0.24, 6, 14), mat, 0, -0.15, 0);
      sh.add(upper);
      const el = new THREE.Group();
      el.position.set(0, -0.3, 0);
      const elbow = add(new THREE.SphereGeometry(0.05, 14, 12), mat, 0, 0, 0);
      el.add(elbow);
      const fore = add(new THREE.CapsuleGeometry(0.04, 0.22, 6, 14), mat, 0, -0.14, 0);
      el.add(fore);
      const hand = add(new THREE.SphereGeometry(0.046, 14, 12), dark, 0, -0.29, 0);
      hand.scale.set(0.9, 1.2, 0.7);
      el.add(hand);
      sh.add(el);
      const shoulderCap = add(new THREE.SphereGeometry(0.058, 14, 12), mat, 0, 0, 0);
      sh.add(shoulderCap);
      root.add(sh);
      return { sh, el };
    };
    const armL = arm(-1);
    const armR = arm(1);

    const leg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.082, 0.94, 0);
      const thigh = add(new THREE.CapsuleGeometry(0.062, 0.34, 6, 14), mat, 0, -0.24, 0);
      hip.add(thigh);
      const knee = new THREE.Group();
      knee.position.set(0, -0.5, 0);
      const kneeBall = add(new THREE.SphereGeometry(0.062, 14, 12), mat, 0, 0, 0);
      knee.add(kneeBall);
      const shin = add(new THREE.CapsuleGeometry(0.05, 0.3, 6, 14), mat, 0, -0.2, 0);
      knee.add(shin);
      const foot = add(new THREE.BoxGeometry(0.085, 0.055, 0.21), dark, 0, -0.4, 0.045);
      knee.add(foot);
      hip.add(knee);
      root.add(hip);
      return { hip, knee };
    };
    const legL = leg(-1);
    const legR = leg(1);

    root.userData.joints = { head, torso, armL, armR, legL, legR };
    this._pose(root, obj.pose || 'stand');
    return root;
  }

  _pose(root, pose) {
    const j = root.userData.joints;
    const reset = () => {
      j.head.rotation.set(0, 0, 0);
      j.torso.rotation.set(0, 0, 0);
      [j.armL, j.armR].forEach((a) => {
        a.sh.rotation.set(0, 0, 0);
        a.el.rotation.set(0, 0, 0);
      });
      [j.legL, j.legR].forEach((l) => {
        l.hip.rotation.set(0, 0, 0);
        l.knee.rotation.set(0, 0, 0);
      });
      root.position.y = 0;
    };
    reset();
    if (pose === 'walk') {
      j.armL.sh.rotation.x = 0.34;
      j.armR.sh.rotation.x = -0.36;
      j.armL.el.rotation.x = -0.24;
      j.armR.el.rotation.x = -0.18;
      j.legL.hip.rotation.x = -0.4;
      j.legR.hip.rotation.x = 0.32;
      j.legL.knee.rotation.x = 0.16;
      j.legR.knee.rotation.x = -0.42;
      j.torso.rotation.x = 0.05;
      j.head.rotation.x = -0.05;
      root.position.y = -0.02;
    } else if (pose === 'mirror') {
      j.armR.sh.rotation.x = -1.6;
      j.armR.sh.rotation.z = -0.22;
      j.armR.el.rotation.x = -1.35;
      j.armL.sh.rotation.x = 0.1;
      j.armL.sh.rotation.z = 0.1;
      j.head.rotation.x = -0.16;
      j.head.rotation.y = 0.12;
      j.torso.rotation.y = 0.12;
      j.legR.hip.rotation.x = -0.06;
    } else if (pose === 'hold') {
      j.armR.sh.rotation.x = -1.18;
      j.armR.sh.rotation.z = -0.08;
      j.armR.el.rotation.x = -1.05;
      j.armL.sh.rotation.x = 0.12;
      j.armL.sh.rotation.z = 0.13;
      j.head.rotation.x = -0.06;
      j.torso.rotation.y = -0.12;
    } else {
      j.armL.sh.rotation.z = 0.1;
      j.armR.sh.rotation.z = -0.1;
      j.armL.el.rotation.x = -0.08;
      j.armR.el.rotation.x = -0.08;
    }
  }

  _device() {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0195, 0.0215, 0.108, 32),
      new THREE.MeshStandardMaterial({ color: 0x14141a, roughness: 0.32, metalness: 0.85 })
    );
    body.position.y = 0.054;
    body.castShadow = true;
    g.add(body);
    // gold ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.0205, 0.0034, 12, 40),
      new THREE.MeshStandardMaterial({ color: 0xc9a227, roughness: 0.18, metalness: 1.0, envMapIntensity: 1.6 })
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.104;
    g.add(ring);
    // slit / lipstick head
    const head = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0175, 0.0185, 0.014, 32),
      new THREE.MeshStandardMaterial({ color: 0x2a1220, roughness: 0.35, metalness: 0.4 })
    );
    head.position.y = 0.114;
    g.add(head);
    // amber LED
    const ledMat = new THREE.MeshStandardMaterial({
      color: 0xffb347, emissive: 0xffa32e, emissiveIntensity: 3.2, roughness: 0.3,
    });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.0035, 12, 10), ledMat);
    led.position.set(0.0, 0.075, 0.0212);
    g.add(led);
    const glow = new THREE.PointLight(0xffa838, 0.55, 0.9, 2);
    glow.position.copy(led.position);
    g.add(glow);
    g.userData.led = led;
    return g;
  }

  _mirror() {
    const g = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x1b1b20, roughness: 0.35, metalness: 0.9 });
    const W = 0.82, H = 1.86, t = 0.035, d = 0.05;
    const mk = (w, h, x, y) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), frameMat);
      m.position.set(x, y, 0);
      m.castShadow = true;
      g.add(m);
    };
    mk(t, H, -W / 2, H / 2);
    mk(t, H, W / 2, H / 2);
    mk(W + t, t, 0, H - t / 2);
    mk(W + t, t, 0, t / 2);
    const glass = new THREE.Mesh(
      new THREE.PlaneGeometry(W, H - t),
      new THREE.MeshStandardMaterial({ color: 0x101116, roughness: 0.06, metalness: 1.0, envMapIntensity: 1.8 })
    );
    glass.position.set(0, H / 2, 0.01);
    g.add(glass);
    const back = new THREE.Mesh(
      new THREE.BoxGeometry(W, H, 0.012),
      new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.9 })
    );
    back.position.set(0, H / 2, -0.02);
    g.add(back);
    return g;
  }

  _pedestal() {
    const g = new THREE.Group();
    const stone = new THREE.MeshStandardMaterial({ color: 0x2c2a28, roughness: 0.82, metalness: 0.12 });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.29, 0.9, 40), stone);
    body.position.y = 0.45;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.035, 40), stone.clone());
    top.material.color.set(0x3b3835);
    top.position.y = 0.917;
    top.castShadow = true;
    top.receiveShadow = true;
    g.add(top);
    return g;
  }

  _pillar() {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x3a3a44, roughness: 0.6, metalness: 0.2 });
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.8, 20), mat);
    col.position.y = 0.9;
    g.add(col);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), mat);
    cap.position.y = 1.83;
    g.add(cap);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.18, 0.04, 20), mat);
    base.position.y = 0.02;
    g.add(base);
    g.userData.helper = true;
    return g;
  }

  addObject(type) {
    const id = 'o' + Math.random().toString(36).slice(2, 8);
    const az = this.state.camera.az * DEG;
    const dist = Math.min(3, Math.max(1, this.state.camera.dist * 0.45));
    const x = Math.round(Math.sin(az) * dist * 10) / 10;
    const z = Math.round(Math.cos(az) * dist * 10) / 10;
    const base = { id, type, x, z, rot: 0, scale: 1, y: 0, visible: true };
    if (type === 'device') { base.y = 0.9; base.scale = 1.6; }
    if (type === 'mannequin') base.pose = 'stand';
    this.state.objects.push(base);
    this.rebuildObjects();
    this.select(id);
    this.onChange('objects');
    return base;
  }

  removeObject(id) {
    const i = this.state.objects.findIndex((o) => o.id === id);
    if (i < 0) return;
    this.state.objects.splice(i, 1);
    if (this.selectedId === id) this.selectedId = null;
    this.rebuildObjects();
    this.onChange('objects');
  }

  duplicateObject(id) {
    const src = this.state.objects.find((o) => o.id === id);
    if (!src) return;
    const copy = { ...src, id: 'o' + Math.random().toString(36).slice(2, 8), x: src.x + 0.4 };
    this.state.objects.push(copy);
    this.rebuildObjects();
    this.select(copy.id);
    this.onChange('objects');
  }

  updateObject(id, patch, { rebuild = false } = {}) {
    const obj = this.state.objects.find((o) => o.id === id);
    if (!obj) return;
    Object.assign(obj, patch);
    if (rebuild) {
      this.rebuildObjects();
    } else {
      const node = this.nodes.get(obj.id);
      if (node) {
        node.position.set(obj.x, obj.y || 0, obj.z);
        node.rotation.y = (obj.rot || 0) * DEG;
        node.scale.setScalar(obj.scale || 1);
        node.visible = obj.visible !== false;
        if (patch.pose && node.userData.joints) {
          this._pose(node, obj.pose);
        }
      }
      this._updateSelHelper();
      this.markDirty();
    }
    this.onChange('objects');
  }

  select(id) {
    this.selectedId = id || null;
    const node = id ? this.nodes.get(id) : null;
    if (node) {
      this.selHelper.setFromObject(node);
      this.selHelper.visible = true;
    } else {
      this.selHelper.visible = false;
    }
    this.markDirty();
    this.onSelect(this.selectedId);
  }

  _updateSelHelper() {
    const node = this.selectedId ? this.nodes.get(this.selectedId) : null;
    if (node) {
      this.selHelper.setFromObject(node);
      this.selHelper.visible = true;
    } else {
      this.selHelper.visible = false;
    }
  }

  /* ---------------------------------------------------------------- shot */
  getShotSpec() {
    const c = this.state.camera;
    const vf = this.vFov(c.lens);
    const hf = this.hFov(c.lens);
    const span = 2 * c.dist * Math.tan((vf * DEG) / 2);
    const shot = shotFromSpan(span);
    const tilt = Math.atan2(c.height - c.targetY, Math.max(0.001, c.dist)) / DEG;
    return {
      shot,
      shotKo: (SHOT_BY_CODE[shot] || {}).ko || shot,
      shotEn: (SHOT_BY_CODE[shot] || {}).en || shot,
      lens: c.lens,
      camHeight: c.height,
      targetY: c.targetY,
      tilt,
      roll: c.roll,
      dist: c.dist,
      az: c.az,
      aspect: this.state.aspect,
      hFov: hf,
      vFov: vf,
      span,
    };
  }

  applyShotPreset(code) {
    const p = SHOT_BY_CODE[code];
    if (!p) return;
    const a = this.aspectValue;
    const lens = p.lens;
    const vf = (() => {
      const halfLong = Math.atan(SENSOR_LONG / 2 / lens);
      return a >= 1 ? 2 * Math.atan(Math.tan(halfLong) / a) : 2 * halfLong;
    })();
    const dist = p.span / 2 / Math.tan(vf / 2);
    const c = this.state.camera;
    c.lens = lens;
    c.dist = Math.round(dist * 100) / 100;
    c.height = p.height;
    c.targetY = p.target != null ? p.target : p.height;
    this.applyCamera();
    this.applyLight();
    this.onChange('camera');
  }

  /* ------------------------------------------------------------- capture */
  capturePng({ width = 0, forceGuides = false } = {}) {
    const a = this.aspectValue;
    const W = width || (a >= 1 ? 1920 : 1080);
    const H = Math.round(W / a);
    const hidden = [];
    const hideNode = (o) => {
      if (o && o.visible) { o.visible = false; hidden.push(o); }
    };
    hideNode(this.grid);
    hideNode(this.selHelper);
    if (this.state.hideHelpers !== false) {
      for (const obj of this.state.objects) {
        if (obj.type === 'pillar') { const n = this.nodes.get(obj.id); hideNode(n); }
      }
    }
    const pr = this.renderer.getPixelRatio();
    const size = new THREE.Vector2();
    this.renderer.getSize(size);
    this.renderer.setPixelRatio(1);
    this.renderer.setSize(W, H, false);
    const oldAspect = this.camera.aspect;
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
    let url = this.renderer.domElement.toDataURL('image/png');
    if (this.state.guideInclude || forceGuides) {
      const c2 = document.createElement('canvas');
      c2.width = W;
      c2.height = H;
      const ctx = c2.getContext('2d');
      ctx.drawImage(this.renderer.domElement, 0, 0, W, H);
      this._drawGuidesTo(ctx, W, H, true);
      url = c2.toDataURL('image/png');
    }

    // restore
    this.camera.aspect = oldAspect;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(size.x, size.y, false);
    hidden.forEach((o) => { o.visible = true; });
    this.renderer.render(this.scene, this.camera);
    return { url, width: W, height: H };
  }


  /* --------------------------------------------------------------- guides */
  _drawGuidesTo(ctx, W, H, force = false) {
    const s = this.state;
    if (!s.guides && !force) return;
    const lw = Math.max(1, W * 0.0016);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.30)';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(W / 3, 0); ctx.lineTo(W / 3, H);
    ctx.moveTo((2 * W) / 3, 0); ctx.lineTo((2 * W) / 3, H);
    ctx.moveTo(0, H / 3); ctx.lineTo(W, H / 3);
    ctx.moveTo(0, (2 * H) / 3); ctx.lineTo(W, (2 * H) / 3);
    ctx.stroke();

    // center marks
    ctx.strokeStyle = 'rgba(232,163,61,0.75)';
    ctx.lineWidth = lw * 1.6;
    const cl = W * 0.035;
    ctx.beginPath();
    ctx.moveTo(W / 2 - cl, H / 2); ctx.lineTo(W / 2 + cl, H / 2);
    ctx.moveTo(W / 2, H / 2 - cl); ctx.lineTo(W / 2, H / 2 + cl);
    ctx.stroke();

    // title safe 90%
    if (s.showSafe !== false) {
      ctx.strokeStyle = 'rgba(255,255,255,0.22)';
      ctx.setLineDash([lw * 6, lw * 5]);
      ctx.lineWidth = lw;
      ctx.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9);
    }

    if (s.aspect === '9:16' && s.showSafe !== false) {
      const top = H * 0.1;
      const bot = H * 0.2;
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.fillRect(0, 0, W, top);
      ctx.fillRect(0, H - bot, W, bot);
      ctx.strokeStyle = 'rgba(255,80,80,0.45)';
      ctx.beginPath();
      ctx.moveTo(0, top); ctx.lineTo(W, top);
      ctx.moveTo(0, H - bot); ctx.lineTo(W, H - bot);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.45)';
      ctx.font = `${Math.round(W * 0.028)}px ui-monospace, monospace`;
      ctx.textAlign = 'center';
      ctx.fillText('UI SAFE', W / 2, top - W * 0.014);
      ctx.fillText('UI SAFE', W / 2, H - bot + W * 0.05);
    }
    ctx.restore();
  }

  drawGuides() {
    const c = this.guidesCanvas;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.viewport.clientWidth;
    const h = this.viewport.clientHeight;
    if (!w || !h) return;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
    }
    const ctx = c.getContext('2d');
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    if (!this.state || !this.state.guides) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this._drawGuidesTo(ctx, w, h);
  }

  /* ---------------------------------------------------------------- layout */
  layout() {
    if (!this.state) return;
    const a = this.aspectValue;
    const r = this.host.getBoundingClientRect();
    let w = r.width - 16;
    let h = r.height - 16;
    if (w <= 0 || h <= 0) return;
    if (w / h > a) w = h * a; else h = w / a;
    this.viewport.style.width = Math.round(w) + 'px';
    this.viewport.style.height = Math.round(h) + 'px';
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(Math.round(w), Math.round(h), false);
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
    this.drawGuides();
    this.markDirty();
  }

  _bindResize() {
    this._ro = new ResizeObserver(() => this.layout());
    this._ro.observe(this.host);
    window.addEventListener('resize', () => this.layout());
  }

  markDirty() {
    this.dirty = true;
  }

  _loop() {
    this.rafId = requestAnimationFrame(this._loop);
    if (this.dirty) {
      this.dirty = false;
      this.renderer.render(this.scene, this.camera);
    }
  }

  render() {
    this.renderer.render(this.scene, this.camera);
  }

  /* --------------------------------------------------------------- input */
  _pick(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.world.children, true);
    for (const h of hits) {
      let o = h.object;
      while (o && !o.userData.rootId) o = o.parent;
      if (o && o.userData.rootId) return { id: o.userData.rootId, point: h.point };
    }
    return null;
  }

  _groundPoint(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const out = new THREE.Vector3();
    const hit = this.raycaster.ray.intersectPlane(this.groundPlane, out);
    return hit ? out : null;
  }

  _bindPointer() {
    const el = this.canvas;
    el.style.touchAction = 'none';

    el.addEventListener('pointerdown', (e) => {
      if (!this.state) return;
      el.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (this.pointers.size === 2) {
        const [p1, p2] = [...this.pointers.values()];
        this.pinchDist = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        this.drag = null;
        return;
      }
      const hit = this._pick(e.clientX, e.clientY);
      if (hit) {
        const wasSelected = this.selectedId === hit.id;
        this.select(hit.id);
        const obj = this.state.objects.find((o) => o.id === hit.id);
        const gp = this._groundPoint(e.clientX, e.clientY);
        // first tap selects, dragging already-selected object moves it; otherwise orbit
        this.drag = wasSelected
          ? { mode: 'object', id: hit.id, offX: gp ? obj.x - gp.x : 0, offZ: gp ? obj.z - gp.z : 0, moved: false }
          : { mode: 'orbit', x: e.clientX, y: e.clientY, moved: false };
        this.selectKeep = hit.id;
      } else {
        this.drag = { mode: 'orbit', x: e.clientX, y: e.clientY, moved: false };
        this.select(null);
      }
    });

    el.addEventListener('pointermove', (e) => {
      if (!this.state) return;
      if (this.pointers.has(e.pointerId)) {
        this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (this.pointers.size === 2) {
        const [p1, p2] = [...this.pointers.values()];
        const d = Math.hypot(p1.x - p2.x, p1.y - p2.y);
        if (this.pinchDist > 0) {
          const c = this.state.camera;
          c.dist = clamp(c.dist * (this.pinchDist / d), 0.25, 60);
          this.applyCamera();
          this.onChange('camera', true);
        }
        this.pinchDist = d;
        return;
      }
      if (!this.drag) return;
      if (this.drag.mode === 'orbit') {
        const dx = e.clientX - this.drag.x;
        const dy = e.clientY - this.drag.y;
        if (Math.abs(dx) + Math.abs(dy) > 1) this.drag.moved = true;
        const c = this.state.camera;
        c.az = (c.az - dx * 0.32 + 360) % 360;
        c.height = clamp(c.height - dy * 0.01 * Math.max(0.6, c.dist * 0.45), 0.05, 12);
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
        this.applyCamera();
        this.onChange('camera', true);
      } else if (this.drag.mode === 'object') {
        const gp = this._groundPoint(e.clientX, e.clientY);
        if (!gp) return;
        const obj = this.state.objects.find((o) => o.id === this.drag.id);
        if (!obj) return;
        obj.x = Math.round((gp.x + this.drag.offX) * 100) / 100;
        obj.z = Math.round((gp.z + this.drag.offZ) * 100) / 100;
        this.drag.moved = true;
        const node = this.nodes.get(obj.id);
        if (node) node.position.set(obj.x, obj.y || 0, obj.z);
        this._updateSelHelper();
        this.markDirty();
        this.onChange('objects', true);
      }
    });

    const up = (e) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchDist = 0;
      if (this.drag && this.drag.moved) this.onChange(this.drag.mode === 'object' ? 'objects' : 'camera');
      this.drag = null;
      if (el.hasPointerCapture && el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);

    el.addEventListener(
      'wheel',
      (e) => {
        if (!this.state) return;
        e.preventDefault();
        const c = this.state.camera;
        c.dist = clamp(c.dist * Math.exp(e.deltaY * 0.0012), 0.25, 60);
        this.applyCamera();
        this.onChange('camera', true);
      },
      { passive: false }
    );

    el.addEventListener('dblclick', () => {
      if (this.state) {
        this.state.camera.targetY = 1.2;
        this.applyCamera();
        this.onChange('camera');
      }
    });
  }

  dispose() {
    cancelAnimationFrame(this.rafId);
    if (this._ro) this._ro.disconnect();
    this.renderer.dispose();
  }
}
