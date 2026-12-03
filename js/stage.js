/* 2089 Storyboard Studio — Three.js previz stage */
import * as THREE from '../vendor/three.module.js';
import { clamp, SHOT_PRESETS, SHOT_BY_CODE } from './data.js';
import { createMannequin, applyPose } from './mannequin.js';

const DEG = Math.PI / 180;
const SENSOR_LONG = 36; // 35mm full-frame long side (mm)
const PAPER = 0xf8f7f4; // conti paper tone used by sketch mode

const SHOT_ORDER = SHOT_PRESETS.map((s) => s.code);

/* --------------------------------------------------------------- sketch pass
 * The sketch mode is a render style only: the scene is rendered with exactly the
 * same camera, lens and object transforms into an off-screen target, then a single
 * full-screen pass rebuilds the frame as pen-on-paper line art — paper base tone,
 * 4-step value ladder, view-depth contour ink and cross-hatching in the shadows.
 * Nothing in the scene graph (camera, poses, coordinates, scale) is touched, so a
 * 3D ↔ sketch switch cannot move the frame by a single pixel.
 */
const SKETCH_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKETCH_FRAG = /* glsl */ `
  precision highp float;

  uniform sampler2D tDiffuse;
  uniform sampler2D tDepth;
  uniform vec2 uRes;
  uniform float uNear;
  uniform float uFar;
  uniform float uScale;
  uniform vec3 uPaper;
  uniform vec3 uInk;
  uniform float uLine;
  uniform float uHatch;

  varying vec2 vUv;

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  /* view-space depth of the sampled pixel; the far plane marks empty paper */
  float viewDepth(vec2 uv) {
    float d = texture2D(tDepth, uv).x;
    if (d >= 0.99999) return uFar * 4.0;
    float z = d * 2.0 - 1.0;
    return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear));
  }

  /* one family of hand-ruled pen lines, width in device pixels.
     Every line is nudged a little so the hatching never reads as a screen pattern. */
  float hatchLine(vec2 p, float ang, float period, float width) {
    float s = sin(ang);
    float c = cos(ang);
    float v = (p.x * s + p.y * c) / period;
    float id = floor(v);
    v += (hash12(vec2(id, ang * 37.0)) - 0.5) * 0.24;
    float f = fract(v);
    float dpx = min(f, 1.0 - f) * period;
    float line = 1.0 - smoothstep(width * 0.35, width, dpx);
    /* chop every rule into pencil strokes of varied length */
    float along = (p.x * c - p.y * s) / (period * 2.6);
    float seg = hash12(vec2(id * 1.7, floor(along) + ang * 11.0));
    line *= step(0.34, seg);
    return line;
  }

  /* contour mask at one radius, comparing the depth spread around the pixel.
     Far-away geometry (the ground plane running to the horizon) fades out so the
     frame keeps a clean conti floor line instead of a hard edge across the shot. */
  float contour(vec2 px, float radius) {
    vec2 o = px * radius;
    float dc = viewDepth(vUv);
    float d1 = viewDepth(vUv + vec2(o.x, 0.0));
    float d2 = viewDepth(vUv - vec2(o.x, 0.0));
    float d3 = viewDepth(vUv + vec2(0.0, o.y));
    float d4 = viewDepth(vUv - vec2(0.0, o.y));
    float spread = max(max(abs(d1 - dc), abs(d2 - dc)), max(abs(d3 - dc), abs(d4 - dc)));
    float nearD = min(min(dc, d1), min(d2, min(d3, d4)));
    float fade = 1.0 - smoothstep(14.0, 34.0, nearD);
    return smoothstep(0.035, 0.10, spread / max(min(dc, uFar * 2.0), 0.05)) * fade;
  }

  void main() {
    vec2 px = 1.0 / uRes;
    vec3 src = texture2D(tDiffuse, vUv).rgb;
    float lum = dot(src, vec3(0.2126, 0.7152, 0.0722));
    float v = pow(max(lum, 0.0), 1.0 / 2.2);

    float dc = viewDepth(vUv);
    float isBg = step(uFar * 2.0, dc);

    /* value ladder — four graphite steps on paper, with a whisper of dither so
       the steps do not band across a smooth face */
    v += (hash12(gl_FragCoord.xy * 0.71) - 0.5) * 0.035;
    float tone = 0.966;
    if (v < 0.20) tone = 0.72;
    else if (v < 0.40) tone = 0.81;
    else if (v < 0.60) tone = 0.88;
    else if (v < 0.80) tone = 0.93;

    vec3 col = mix(uPaper, vec3(tone), (1.0 - isBg) * 0.97);

    /* shadow hatching — one direction in the mid shadows, crossed in the darks.
       A coarse patch noise makes the strokes come and go like a hand holding a pen. */
    float dark = clamp((0.66 - v) / 0.46, 0.0, 1.0) * (1.0 - isBg);
    float patchN = 0.45 + 0.55 * hash12(floor(gl_FragCoord.xy / (24.0 * uScale)));
    float a1 = smoothstep(0.06, 0.62, dark) * 0.40 * patchN;
    float a2 = smoothstep(0.62, 1.00, dark) * 0.40 * patchN;
    float period = 11.0 * uScale;
    float h = max(
      hatchLine(gl_FragCoord.xy, 0.82, period, 0.9 * uScale) * a1,
      hatchLine(gl_FragCoord.xy, -0.62, period * 1.15, 0.9 * uScale) * a2
    );
    col = mix(col, uInk, h * 0.72 * uHatch);

    /* the darkest masses (black product, black glass) read as a flat ink fill,
       the way a conti fills a shadow shape solid instead of drawing a mesh.
       Kept a little under full ink so a tall dark shape (mirror glass) does not
       turn into an unreadable black slab on the sheet. */
    float solid = smoothstep(0.82, 0.99, dark) * (1.0 - isBg);
    col = mix(col, uInk, solid * 0.74);

    /* contour ink: silhouette and overlap lines from the depth spread */
    float e = max(contour(px, 1.05 * uScale), contour(px, 2.2 * uScale) * 0.55);
    col = mix(col, uInk, clamp(e, 0.0, 1.0) * 0.90 * uLine);

    /* paper grain */
    col += (hash12(gl_FragCoord.xy * 0.37) - 0.5) * 0.022;

    gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
  }
`;

function makeSketchMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: { value: null },
      tDepth: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) },
      uNear: { value: 0.03 },
      uFar: { value: 400 },
      uScale: { value: 1 },
      uPaper: { value: new THREE.Vector3(0.973, 0.965, 0.945) },
      uInk: { value: new THREE.Vector3(0.125, 0.12, 0.11) },
      uLine: { value: 1 },
      uHatch: { value: 1 },
    },
    vertexShader: SKETCH_VERT,
    fragmentShader: SKETCH_FRAG,
    depthTest: false,
    depthWrite: false,
  });
}

export function shotFromSpan(span) {
  if (span >= 11.7) return 'ELS';
  if (span >= 3.46) return 'LS';
  if (span >= 1.97) return 'MLS';
  if (span >= 1.19) return 'MS';
  if (span >= 0.69) return 'MCU';
  if (span >= 0.28) return 'CU';
  return 'ECU';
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

    /* render style — 'real' (3D previz) or 'sketch' (pen conti). Style only. */
    this.renderMode = 'real';
    this._buildSketchPass();

    this.camera = new THREE.PerspectiveCamera(40, 0.5625, 0.03, 400);
    this.camera.up.set(0, 1, 0);

    // ground
    this.groundRealMat = new THREE.MeshStandardMaterial({ color: 0x08080a, roughness: 0.62, metalness: 0.22 });
    this.groundSketchMat = new THREE.MeshLambertMaterial({ color: 0xf2efe7 });
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(160, 160), this.groundRealMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    this.grid = new THREE.GridHelper(40, 40, 0x2b2b33, 0x15151a);
    this.grid.position.y = 0.002;
    this.grid.userData.helper = true;
    this.scene.add(this.grid);

    this.gridSketch = new THREE.GridHelper(40, 40, 0xd8d3c7, 0xe4e0d6);
    this.gridSketch.position.y = 0.002;
    this.gridSketch.userData.helper = true;
    this.gridSketch.visible = false;
    this.scene.add(this.gridSketch);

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

  /* ---------------------------------------------------------- sketch pass */
  _buildSketchPass() {
    this.sketchMat = makeSketchMaterial();
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.sketchMat);
    quad.frustumCulled = false;
    this.sketchScene = new THREE.Scene();
    this.sketchScene.add(quad);
    this.sketchCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.rt = null;
    this._rtW = 0;
    this._rtH = 0;
    this._bufSize = new THREE.Vector2();
  }

  _ensureRenderTarget(w, h) {
    if (!this.rt) {
      this.rt = new THREE.WebGLRenderTarget(w, h, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        format: THREE.RGBAFormat,
        type: THREE.UnsignedByteType,
        depthBuffer: true,
        stencilBuffer: false,
        samples: 4,
      });
      this.rt.texture.colorSpace = THREE.NoColorSpace;
      this.rt.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
      this._rtW = w;
      this._rtH = h;
      return;
    }
    if (this._rtW === w && this._rtH === h) return;
    this.rt.setSize(w, h);
    if (this.rt.depthTexture) this.rt.depthTexture.dispose();
    this.rt.depthTexture = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
    this._rtW = w;
    this._rtH = h;
  }

  /** Everything that actually reaches the screen goes through here. */
  renderFrame() {
    if (this.renderMode !== 'sketch') {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    this.renderer.getDrawingBufferSize(this._bufSize);
    const w = Math.max(2, Math.round(this._bufSize.x));
    const h = Math.max(2, Math.round(this._bufSize.y));
    this._ensureRenderTarget(w, h);
    this.renderer.setRenderTarget(this.rt);
    this.renderer.clear();
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);

    const u = this.sketchMat.uniforms;
    u.tDiffuse.value = this.rt.texture;
    u.tDepth.value = this.rt.depthTexture;
    u.uRes.value.set(w, h);
    u.uNear.value = this.camera.near;
    u.uFar.value = this.camera.far;
    u.uScale.value = Math.max(0.6, h / 1100);
    this.renderer.render(this.sketchScene, this.sketchCam);
  }

  setRenderMode(mode) {
    const next = mode === 'sketch' ? 'sketch' : 'real';
    if (next === this.renderMode) return;
    this.renderMode = next;
    this.rebuildObjects(); // material choice per mode — transforms and pose untouched
    this.applyEnvironment();
    this.applyLight();
    this.drawGuides();
    this.markDirty();
    this.renderFrame();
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
    const sketch = this.renderMode === 'sketch';
    const bg = new THREE.Color(s.bg || '#000000');
    this.scene.background = sketch ? new THREE.Color(PAPER) : bg;
    if (sketch) {
      this.ground.material = this.groundSketchMat;
    } else {
      this.ground.material = this.groundRealMat;
      const gcol = bg.clone().offsetHSL(0, 0, 0.018);
      this.groundRealMat.color.copy(gcol);
    }
    this.scene.environmentIntensity = sketch ? 0.7 : s.bg && s.bg.toLowerCase() === '#000000' ? 0.55 : 0.95;
    this.grid.visible = !!s.showGrid && !sketch;
    this.gridSketch.visible = !!s.showGrid && sketch;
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
    const root = createMannequin();
    root.userData.isMannequin = true;
    this._pose(root, obj.pose || 'stand');
    return root;
  }

  _pose(root, pose) {
    applyPose(root, pose);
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
    const glow = new THREE.PointLight(0xffa838, 0.18, 0.5, 1); // decay 1: a close LED no longer burns the face white
    glow.position.copy(led.position);
    g.add(glow);
    g.userData.led = led;
    return g;
  }

  _mirror() {
    const g = new THREE.Group();
    /* on paper the glass is a mid tone with soft shading — a near-black metal
       slab would fill a whole panel with ink and hide the silhouette */
    const sk = this.renderMode === 'sketch';
    const frameMat = new THREE.MeshStandardMaterial({
      color: sk ? 0x8b877f : 0x1b1b20,
      roughness: sk ? 0.82 : 0.35,
      metalness: sk ? 0.05 : 0.9,
    });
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
      new THREE.MeshStandardMaterial({
        color: sk ? 0xc0bbb0 : 0x101116,
        roughness: sk ? 0.92 : 0.06,
        metalness: sk ? 0.0 : 1.0,
        envMapIntensity: sk ? 0.2 : 1.8,
      })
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
  capturePng({ width = 0, withGuides = null } = {}) {
    const a = this.aspectValue;
    const W = width || (a >= 1 ? 1920 : 1080);
    const H = Math.round(W / a);
    const guides = withGuides == null ? !!this.state.guideInclude : !!withGuides;
    const hidden = [];
    const hideNode = (o) => {
      if (o && o.visible) { o.visible = false; hidden.push(o); }
    };
    hideNode(this.grid);
    hideNode(this.gridSketch);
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
    this.renderFrame();
    let url = this.renderer.domElement.toDataURL('image/png');
    if (guides) {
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
    this.renderFrame();
    return { url, width: W, height: H, mode: this.renderMode };
  }


  /* --------------------------------------------------------------- guides */
  _drawGuidesTo(ctx, W, H, force = false) {
    const s = this.state;
    if (!s.guides && !force) return;
    const sketch = this.renderMode === 'sketch';
    const lw = Math.max(1, W * 0.0016);
    ctx.save();
    ctx.strokeStyle = sketch ? 'rgba(30,27,22,0.30)' : 'rgba(255,255,255,0.30)';
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(W / 3, 0); ctx.lineTo(W / 3, H);
    ctx.moveTo((2 * W) / 3, 0); ctx.lineTo((2 * W) / 3, H);
    ctx.moveTo(0, H / 3); ctx.lineTo(W, H / 3);
    ctx.moveTo(0, (2 * H) / 3); ctx.lineTo(W, (2 * H) / 3);
    ctx.stroke();

    // center marks
    ctx.strokeStyle = sketch ? 'rgba(176,96,20,0.80)' : 'rgba(232,163,61,0.75)';
    ctx.lineWidth = lw * 1.6;
    const cl = W * 0.035;
    ctx.beginPath();
    ctx.moveTo(W / 2 - cl, H / 2); ctx.lineTo(W / 2 + cl, H / 2);
    ctx.moveTo(W / 2, H / 2 - cl); ctx.lineTo(W / 2, H / 2 + cl);
    ctx.stroke();

    // title safe 90% — suppressed while the conti frame draws its own safe zone
    if (s.showSafe !== false && !this.suppressSafe) {
      ctx.strokeStyle = sketch ? 'rgba(30,27,22,0.22)' : 'rgba(255,255,255,0.22)';
      ctx.setLineDash([lw * 6, lw * 5]);
      ctx.lineWidth = lw;
      ctx.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9);
    }

    if (s.aspect === '9:16' && s.showSafe !== false && !this.suppressSafe) {
      const top = H * 0.1;
      const bot = H * 0.2;
      ctx.setLineDash([]);
      ctx.fillStyle = sketch ? 'rgba(255,255,255,0.42)' : 'rgba(0,0,0,0.34)';
      ctx.fillRect(0, 0, W, top);
      ctx.fillRect(0, H - bot, W, bot);
      ctx.strokeStyle = sketch ? 'rgba(150,40,40,0.55)' : 'rgba(255,80,80,0.45)';
      ctx.beginPath();
      ctx.moveTo(0, top); ctx.lineTo(W, top);
      ctx.moveTo(0, H - bot); ctx.lineTo(W, H - bot);
      ctx.stroke();
      ctx.fillStyle = sketch ? 'rgba(30,27,22,0.55)' : 'rgba(255,255,255,0.45)';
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
      this.renderFrame();
    }
  }

  render() {
    this.renderFrame();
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
