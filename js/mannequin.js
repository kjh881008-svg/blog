/* 2089 Storyboard Studio — sculpted stand-in figure
 *
 * A slim fashion / beauty-conti mannequin (1.75 m, soles on y = 0) built only from
 * Three.js core geometry: parametric torso, head and hair surfaces, lathe limbs,
 * a high-heeled pump. No .glb, no textures, no network assets.
 *
 * Landmarks match js/prompt.js BODY_MARKS so the 10-point spec keeps working:
 *   head top 1.75 · eye 1.63 · chin 1.50 · shoulders 1.44 · chest 1.25
 *   · waist 1.02 · hips 0.90 · knees 0.50 · ankles 0.08 · soles 0.00
 */
import * as THREE from '../vendor/three.module.js';

const TAU = Math.PI * 2;

export const BODY = {
  height: 1.75,
  headTop: 1.75,
  eye: 1.633,
  chin: 1.5,
  lips: 1.548,
  shoulder: 1.432,
  waist: 1.02,
  hip: 0.9,
  knee: 0.497,
  ankle: 0.085,
};

/* ------------------------------------------------------------------ utils */
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
function smooth(edge0, edge1, x) {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}
const g = (x, c, w) => Math.exp(-Math.pow((x - c) / w, 2));
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}

/** smooth Catmull-Rom sampling of a numeric profile keyed by the first column */
function sampler(rows) {
  const n = rows.length;
  return (y) => {
    if (y <= rows[0][0]) return rows[0].slice(1);
    if (y >= rows[n - 1][0]) return rows[n - 1].slice(1);
    let i = 0;
    while (i < n - 2 && rows[i + 1][0] < y) i++;
    const a = rows[i];
    const b = rows[i + 1];
    const t = (y - a[0]) / (b[0] - a[0]);
    const at = (k) => rows[Math.min(n - 1, Math.max(0, k))];
    const out = [];
    for (let c = 1; c < a.length; c++) out.push(catmull(at(i - 1)[c], a[c], b[c], at(i + 2)[c], t));
    return out;
  };
}

function ring(mesh) {
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/* closed lat-long surface: rows = [[key, ...profile]], shared θ seam keeps normals smooth */
function surfaceGeometry(rows, radial, rowsN = 64, cols = 72, deform = null) {
  const y0 = rows[0][0];
  const y1 = rows[rows.length - 1][0];
  const sample = sampler(rows);
  const pos = [];
  for (let r = 0; r <= rowsN; r++) {
    const y = y0 + (y1 - y0) * (r / rowsN);
    const prof = sample(y);
    for (let c = 0; c < cols; c++) {
      const th = (c / cols) * TAU; // 0 = front (+z)
      const p = radial(th, y, prof);
      if (deform) deform(th, y, p);
      pos.push(p.x, y + (p.dy || 0), p.z);
    }
  }
  const idx = [];
  for (let r = 0; r < rowsN; r++) {
    for (let c = 0; c < cols; c++) {
      const c2 = (c + 1) % cols;
      const a = r * cols + c;
      const b = r * cols + c2;
      const d = (r + 1) * cols + c;
      const e = (r + 1) * cols + c2;
      idx.push(a, b, d, d, b, e);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/* ------------------------------------------------------------------ skins */
function porcelain(color = 0xc0bab0, roughness = 0.78) {
  return new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 });
}
function shoeLeather() {
  return new THREE.MeshStandardMaterial({ color: 0x4c4640, roughness: 0.44, metalness: 0.14 });
}

/* ------------------------------------------------------------- torso form */
/* [y, half-width (x), half-depth (z)] — slim runway proportions */
const TORSO = [
  [0.804, 0.022, 0.020],
  [0.814, 0.062, 0.052],
  [0.826, 0.098, 0.076],
  [0.842, 0.128, 0.092],
  [0.860, 0.152, 0.103],
  [0.872, 0.162, 0.108],
  [0.895, 0.164, 0.106],
  [0.928, 0.155, 0.100],
  [0.960, 0.137, 0.090],
  [0.992, 0.118, 0.080],
  [1.020, 0.107, 0.073],
  [1.052, 0.110, 0.076],
  [1.092, 0.122, 0.082],
  [1.140, 0.133, 0.087],
  [1.190, 0.141, 0.091],
  [1.238, 0.146, 0.092],
  [1.282, 0.145, 0.090],
  [1.322, 0.142, 0.087],
  [1.358, 0.143, 0.084],
  [1.392, 0.150, 0.081],
  [1.414, 0.151, 0.077],
  [1.428, 0.139, 0.070],
  [1.440, 0.116, 0.062],
  [1.452, 0.084, 0.055],
  [1.462, 0.058, 0.050],
  [1.470, 0.049, 0.047],
];

function torsoGeometry(rowsN = 160, cols = 96) {
  return surfaceGeometry(
    TORSO,
    (th, y, [rx, rz]) => {
      const ct = Math.cos(th);
      const st = Math.sin(th);
      let z = rz * ct;
      const bust = 0.030 * g(y, 1.240, 0.050);
      const glute = 0.024 * g(y, 0.872, 0.056);
      if (ct > 0) z += bust * g(Math.abs(st), 0.58, 0.36) * Math.pow(ct, 1.1);
      else z -= glute * g(Math.abs(st), 0.56, 0.34) * Math.pow(-ct, 1.1);
      return { x: rx * st, z };
    },
    rowsN,
    cols
  );
}

/* -------------------------------------------------------------- head form */
/* [y, half-width (x), centre z, z radius] — a real skull profile, not a ball */
const HEAD = [
  [1.5015, 0.0235, 0.0195, 0.0330],
  [1.510, 0.0348, 0.0188, 0.0412],
  [1.523, 0.0432, 0.0170, 0.0490],
  [1.538, 0.0492, 0.0138, 0.0568],
  [1.553, 0.0532, 0.0098, 0.0632],
  [1.568, 0.0586, 0.0058, 0.0698],
  [1.583, 0.0632, 0.0020, 0.0758],
  [1.598, 0.0670, -0.0014, 0.0804],
  [1.613, 0.0700, -0.0034, 0.0834],
  [1.628, 0.0722, -0.0050, 0.0858],
  [1.646, 0.0740, -0.0066, 0.0872],
  [1.664, 0.0746, -0.0080, 0.0876],
  [1.682, 0.0738, -0.0085, 0.0862],
  [1.701, 0.0706, -0.0081, 0.0828],
  [1.718, 0.0634, -0.0069, 0.0755],
  [1.732, 0.0516, -0.0055, 0.0632],
  [1.742, 0.0354, -0.0042, 0.0448],
  [1.749, 0.0148, -0.0030, 0.0205],
  [1.750, 0.0010, 0.0000, 0.0010],
];

const headSample = sampler(HEAD);

/* nose ridge along the face centre line, raised out of the surface */
const NOSE = sampler([
  [1.5680, 0.0000],
  [1.5745, 0.0072],
  [1.5800, 0.0135],
  [1.5860, 0.0180],
  [1.5910, 0.0205],
  [1.5970, 0.0208],
  [1.6050, 0.0184],
  [1.6160, 0.0140],
  [1.6290, 0.0092],
  [1.6430, 0.0048],
  [1.6530, 0.0018],
  [1.6610, 0.0000],
]);
const NOSE_W = sampler([
  [1.5680, 0.290],
  [1.5800, 0.255],
  [1.5910, 0.198],
  [1.6060, 0.152],
  [1.6210, 0.118],
  [1.6430, 0.090],
  [1.6610, 0.070],
]);

/* upper + lower lip volume across the mouth, as a vertical profile */
const LIP = sampler([
  [1.5275, 0.0000],
  [1.5310, 0.0042],
  [1.5345, 0.0088],
  [1.5385, 0.0122],
  [1.5420, 0.0110],
  [1.5448, 0.0052],
  [1.5464, 0.0000],
  [1.5482, 0.0042],
  [1.5510, 0.0092],
  [1.5545, 0.0080],
  [1.5572, 0.0036],
  [1.5595, 0.0000],
]);

function headGeometry(rowsN = 200, cols = 170) {
  return surfaceGeometry(
    HEAD,
    (th, y, [rx, zc, zr]) => {
      const ct = Math.cos(th);
      return { x: rx * Math.sin(th), z: zc + zr * ct };
    },
    rowsN,
    cols,
    (th, y, p) => {
      const ct = Math.cos(th);
      const st = Math.sin(th);
      const front = Math.max(0, ct);
      const side = Math.abs(st);
      const thF = Math.atan2(st, ct);
      const ax = Math.abs(p.x);
      const add = (v) => { p.z += v * front; };

      /* jaw: square the mandible corner */
      p.x += Math.sign(st) * g(y, 1.5665, 0.024) * g(side, 0.90, 0.16) * 0.0040;
      /* chin: a forward plane under the lips */
      add(g(y, 1.5125, 0.0165) * g(ax, 0, 0.038) * 0.0080);
      /* cheekbones */
      const cheek = g(y, 1.6175, 0.018) * g(side, 0.74, 0.20) * front;
      p.x += Math.sign(st) * cheek * 0.0042;
      add(cheek * 0.0036);
      /* brow ridge */
      add(g(y, 1.6585, 0.0130) * g(ax, 0.0300, 0.0290) * 0.0046);
      /* orbital plane: barely recessed so no dark socket rings */
      add(-g(y, 1.6320, 0.0185) * g(ax, 0.0325, 0.0300) * 0.0022);
      /* closed lid: one almond swell with a soft crease above */
      const eyeMask = Math.exp(-Math.pow((ax - 0.0298) / 0.0165, 4));
      add(g(y, 1.6330, 0.0070) * eyeMask * 0.0038);
      /* tear trough */
      add(-g(y, 1.6110, 0.0052) * g(ax, 0.0335, 0.0195) * 0.0018);
      /* nose ridge and wings */
      add(NOSE(y)[0] * Math.exp(-Math.pow(thF / NOSE_W(y)[0], 2)));
      add(g(y, 1.5790, 0.0068) * g(ax, 0.0168, 0.0094) * 0.0064);
      add(-g(y, 1.5738, 0.0026) * g(ax, 0.0110, 0.0135) * 0.0016);
      /* philtrum */
      add(-g(y, 1.5655, 0.0058) * g(ax, 0, 0.0050) * 0.0011);
      /* lips */
      const lipMask = Math.exp(-Math.pow(Math.abs(p.x) / 0.0205, 6)) * (1 - 0.26 * Math.pow(Math.min(1, Math.abs(p.x) / 0.0205), 2));
      /* mouth mound: the whole lip block sits a little proud of the chin plane */
      add(g(y, 1.5455, 0.0175) * g(p.x, 0, 0.0310) * 0.0038);
      add(LIP(y)[0] * 1.22 * lipMask);
      /* mouth corners tucked back */
      add(-g(y, 1.5462, 0.0060) * g(ax, 0.0246, 0.0052) * 0.0016);
      /* cupid's bow */
      add(-g(y, 1.5548, 0.0030) * g(ax, 0, 0.0042) * 0.0016);
      /* face plane: flatter than a sphere across the cheeks */
      add(-front * 0.0028 * smooth(1.70, 1.56, y) * smooth(1.49, 1.56, y));
      /* temples */
      p.x *= 1 - 0.045 * g(y, 1.672, 0.020) * Math.pow(side, 2.2);
    }
  );
}

/* -------------------------------------------------------------- primitives */
function latheMesh(points, mat, seg = 28) {
  const geo = new THREE.LatheGeometry(points.map(([y, r]) => new THREE.Vector2(Math.max(r, 0.0002), y)), seg);
  geo.computeVertexNormals();
  return ring(new THREE.Mesh(geo, mat));
}

function blob(mat, sx, sy, sz, x = 0, y = 0, z = 0) {
  const m = ring(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 18), mat));
  m.scale.set(sx, sy, sz);
  m.position.set(x, y, z);
  return m;
}

function capsule(mat, r, len, x = 0, y = 0, z = 0) {
  const m = ring(new THREE.Mesh(new THREE.CapsuleGeometry(r, len, 6, 14), mat));
  m.position.set(x, y, z);
  return m;
}

/* ------------------------------------------------------------------- head */
const HEAD_PIVOT = 1.508;

function buildHead(mat) {
  const head = new THREE.Group(); // pivot at the top of the neck
  const headInner = new THREE.Group();
  headInner.position.y = -HEAD_PIVOT;
  head.add(headInner);

  headInner.add(ring(new THREE.Mesh(headGeometry(), mat)));

  /* ears */
  for (const s of [-1, 1]) {
    const ear = blob(mat, 0.0050, 0.0208, 0.0125, s * 0.0704, 1.6280, -0.0105);
    ear.rotation.y = -s * 0.34;
    ear.rotation.z = s * 0.07;
    headInner.add(ear);
    const lobe = blob(mat, 0.0042, 0.0070, 0.0078, s * 0.0700, 1.6135, -0.0085);
    headInner.add(lobe);
  }

  return head;
}

/* ------------------------------------------------------------------- neck */
function buildNeck(mat) {
  const geo = new THREE.LatheGeometry(
    [[1.428, 0.058], [1.442, 0.047], [1.458, 0.0416], [1.476, 0.0400], [1.498, 0.0416], [1.514, 0.0440]]
      .map(([y, r]) => new THREE.Vector2(r, y)),
    30
  );
  const m = ring(new THREE.Mesh(geo, mat));
  m.position.z = -0.007;
  return m;
}

/* ---------------------------------------------------------------- shoulders */
function buildArm(side, mat) {
  const sh = new THREE.Group();
  sh.position.set(side * 0.123, 1.396, 0);

  /* deltoid cap — moves with the arm so a raised arm leaves no hole */
  sh.add(blob(mat, 0.0440, 0.0480, 0.0438, side * 0.014, 0.006, 0));

  /* upper arm: shoulder → elbow, 0.290 */
  const upper = latheMesh(
    [
      [-0.292, 0.004], [-0.288, 0.019], [-0.282, 0.0265], [-0.268, 0.0305],
      [-0.230, 0.0335], [-0.180, 0.0355], [-0.120, 0.0385], [-0.060, 0.0412],
      [-0.010, 0.0428], [0.020, 0.0385], [0.030, 0.023],
    ],
    mat, 26
  );
  upper.scale.z = 0.94;
  sh.add(upper);

  const el = new THREE.Group();
  el.position.set(0, -0.290, 0);
  sh.add(el);
  el.add(blob(mat, 0.0312, 0.0335, 0.0312, 0, 0, 0.0015));

  /* forearm: elbow → wrist, 0.246 */
  const fore = latheMesh(
    [
      [-0.248, 0.004], [-0.244, 0.016], [-0.238, 0.0205], [-0.226, 0.0228],
      [-0.190, 0.0262], [-0.140, 0.0296], [-0.095, 0.0312], [-0.050, 0.0308],
      [-0.012, 0.0300], [0.012, 0.0268], [0.020, 0.014],
    ],
    mat, 24
  );
  fore.scale.z = 0.90;
  el.add(fore);

  const wr = new THREE.Group();
  wr.position.set(0, -0.246, 0);
  el.add(wr);
  wr.add(buildHand(side, mat));

  return { sh, el, wr };
}

/* hand in a canonical frame: fingers -y, palm faces +z, thumb on the +x (right) side */
function buildHand(side, mat) {
  const hand = new THREE.Group();
  hand.add(blob(mat, 0.0305, 0.0435, 0.0136, 0, -0.032, 0));
  hand.add(blob(mat, 0.0242, 0.0150, 0.0138, 0, 0.000, 0.001));
  hand.add(blob(mat, 0.0218, 0.0145, 0.0128, 0, 0.006, 0));

  /* four fingers, curled toward the palm (+z) */
  const xs = [-0.0165, -0.0055, 0.0055, 0.0163].map((v) => v * side);
  const lens = [0.043, 0.050, 0.047, 0.040];
  const fingers = [];
  xs.forEach((x, i) => {
    const f = new THREE.Group();
    f.position.set(x, -0.068, 0);
    f.rotation.z = side * (x > 0 ? 0.04 : -0.04);
    f.add(capsule(mat, 0.0082 - i * 0.0003, lens[i] * 0.58, 0, -lens[i] * 0.30, 0));
    const mid = new THREE.Group();
    mid.position.set(0, -lens[i] * 0.60, 0);
    mid.rotation.x = -0.28;
    mid.add(capsule(mat, 0.0072 - i * 0.0003, lens[i] * 0.42, 0, -lens[i] * 0.22, 0));
    f.add(mid);
    hand.add(f);
    fingers.push({ root: f, mid, base: -0.30 - i * 0.02 });
  });

  /* thumb: on the +x side for the right hand (mirrored for the left) */
  const th = new THREE.Group();
  th.position.set(side * 0.0215, -0.026, 0.002);
  th.rotation.z = side * 0.66;
  th.rotation.x = -0.26;
  th.add(capsule(mat, 0.0092, 0.030, 0, -0.022, 0));
  const thTip = new THREE.Group();
  thTip.position.set(0, -0.044, 0);
  thTip.rotation.x = -0.5;
  thTip.add(capsule(mat, 0.0080, 0.020, 0, -0.014, 0));
  th.add(thTip);
  hand.add(th);
  hand.userData.fingers = fingers;
  hand.userData.thumb = th;

  return hand;
}

/* -------------------------------------------------------------------- legs */
function buildLeg(side, mat, shoeMat) {
  const hip = new THREE.Group();
  hip.position.set(side * 0.076, 0.892, 0);

  /* thigh: hip → knee, 0.395 */
  const thigh = latheMesh(
    [
      [-0.401, 0.004], [-0.396, 0.024], [-0.388, 0.038], [-0.376, 0.0455],
      [-0.350, 0.0515], [-0.300, 0.0585], [-0.240, 0.0665], [-0.170, 0.0745],
      [-0.100, 0.0795], [-0.040, 0.0815], [0.008, 0.0812], [0.044, 0.0762],
      [0.056, 0.056],
    ],
    mat, 30
  );
  thigh.scale.z = 0.97;
  hip.add(thigh);

  const knee = new THREE.Group();
  knee.position.set(0, -0.395, 0);
  hip.add(knee);
  knee.add(blob(mat, 0.0472, 0.0555, 0.0455, 0, -0.002, 0.0040));

  /* shin: knee → ankle, 0.412 */
  const shin = latheMesh(
    [
      [-0.418, 0.003], [-0.414, 0.016], [-0.408, 0.0215], [-0.398, 0.0255],
      [-0.374, 0.0288], [-0.332, 0.0338], [-0.282, 0.0418], [-0.222, 0.0486],
      [-0.162, 0.0510], [-0.112, 0.0488], [-0.056, 0.0450], [-0.012, 0.0428],
      [0.012, 0.0420], [0.024, 0.028],
    ],
    mat, 26
  );
  shin.scale.z = 0.94;
  knee.add(shin);

  const ankle = new THREE.Group();
  ankle.position.set(0, -0.412, 0);
  knee.add(ankle);
  ankle.add(buildShoe(side, shoeMat));

  return { hip, knee, ankle };
}

/* high-heeled pump: tapered toe box, arched sole, thin stiletto */
function buildShoe(side, mat) {
  const g2 = new THREE.Group();
  const shape = new THREE.Shape();
  /* y is measured from the ankle joint (world 0.085); the sole sits at -0.085 */
  const pts = [
    [0.184, -0.073], // toe tip (a hair above the floor)
    [0.176, -0.055],
    [0.156, -0.041],
    [0.126, -0.030],
    [0.096, -0.020],
    [0.066, -0.010],
    [0.036, 0.001],
    [0.010, 0.010],
    [-0.014, 0.014],
    [-0.036, 0.008],
    [-0.050, -0.008],
    [-0.055, -0.028],
    [-0.046, -0.046],
    [-0.030, -0.056],
    [0.006, -0.070],
    [0.060, -0.081],
    [0.120, -0.085],
    [0.160, -0.084],
  ];
  shape.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i][0], pts[i][1]);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.050, bevelEnabled: true, bevelSize: 0.0045, bevelThickness: 0.004, bevelSegments: 3, curveSegments: 8,
  });
  geo.translate(0, 0.0045, -0.025);
  geo.rotateY(-Math.PI / 2);
  g2.add(ring(new THREE.Mesh(geo, mat)));

  /* stiletto: tapered post under the heel seat */
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.0068, 0.0040, 0.052, 14), mat);
  post.position.set(0, -0.059, -0.043);
  ring(post);
  g2.add(post);
  const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0042, 0.0050, 0.006, 12), mat);
  tip.position.set(0, -0.082, -0.043);
  ring(tip);
  g2.add(tip);

  g2.rotation.y = side * 0.05;
  return g2;
}

/* ------------------------------------------------------------------- build */
export function createMannequin() {
  const root = new THREE.Group();
  const body = new THREE.Group(); // holds the ground offset
  root.add(body);
  root.userData.body = body;

  const mat = porcelain();
  const shoeMat = shoeLeather();

  const torsoGroup = new THREE.Group();
  torsoGroup.position.set(0, BODY.waist, 0);
  body.add(torsoGroup);

  const torsoGeo = torsoGeometry();
  torsoGeo.translate(0, -BODY.waist, 0);
  torsoGroup.add(ring(new THREE.Mesh(torsoGeo, mat)));

  /* clavicle ridges */
  for (const s of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(s * 0.016, 1.4045 - BODY.waist, 0.052),
      new THREE.Vector3(s * 0.056, 1.4095 - BODY.waist, 0.050),
      new THREE.Vector3(s * 0.098, 1.4160 - BODY.waist, 0.038),
      new THREE.Vector3(s * 0.126, 1.4235 - BODY.waist, 0.019),
    ]);
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.0050, 8, false), mat);
    tube.castShadow = true;
    torsoGroup.add(tube);
  }

  const neck = buildNeck(mat);
  neck.position.y -= BODY.waist;
  torsoGroup.add(neck);

  const head = buildHead(mat);
  head.position.y = HEAD_PIVOT - BODY.waist;
  torsoGroup.add(head);

  const armL = buildArm(-1, mat);
  const armR = buildArm(1, mat);
  for (const a of [armL, armR]) {
    a.sh.position.y -= BODY.waist;
    torsoGroup.add(a.sh);
  }

  const legL = buildLeg(-1, mat, shoeMat);
  const legR = buildLeg(1, mat, shoeMat);
  body.add(legL.hip, legR.hip);

  root.userData.joints = { head, torso: torsoGroup, armL, armR, legL, legR };
  return root;
}

/* -------------------------------------------------------------------- pose */
const POSE_SPECS = {
  stand: {
    torso: [0, 0, 0],
    head: [0.015, 0, 0],
    legs: {
      L: { hip: [0.015, 0.06, 0.035], knee: [-0.02, 0, 0], ankle: [-0.01, 0, 0] },
      R: { hip: [-0.01, 0.06, -0.045], knee: [-0.02, 0, 0], ankle: [0.01, 0, 0] },
    },
    arms: {
      L: { sh: [0.05, 0.0, -0.11], el: [-0.22, 0, 0], wr: [0.10, 0, 0], palm: 1, curl: 0.18 },
      R: { sh: [0.03, 0.0, 0.10], el: [-0.26, 0, 0], wr: [0.08, 0, 0], palm: 1, curl: 0.18 },
    },
  },
  walk: {
    torso: [0.06, 0.05, 0],
    head: [-0.04, 0, 0],
    legs: {
      L: { hip: [-0.42, 0.05, 0.02], knee: [0.12, 0, 0], ankle: [0.30, 0, 0] },
      R: { hip: [0.26, 0.05, -0.02], knee: [0.46, 0, 0], ankle: [-0.68, 0, 0] },
    },
    arms: {
      L: { sh: [0.34, 0.0, -0.12], el: [-0.35, 0, 0], wr: [0.05, 0, 0], palm: 1, curl: 0.25 },
      R: { sh: [-0.40, 0.0, 0.12], el: [-0.30, 0, 0], wr: [0.05, 0, 0], palm: 1, curl: 0.25 },
    },
  },
  mirror: {
    torso: [0.16, 0.16, 0],
    head: [-0.20, 0.10, 0],
    legs: {
      L: { hip: [0.02, 0.05, 0.05], knee: [-0.03, 0, 0], ankle: [0.01, 0, 0] },
      R: { hip: [-0.10, 0.05, -0.02], knee: [0.06, 0, 0], ankle: [-0.10, 0, 0] },
    },
    arms: {
      L: { sh: [0.08, 0.0, -0.12], el: [-0.30, 0, 0], wr: [0.1, 0, 0], palm: 1, curl: 0.2 },
      R: { sh: [-1.02, -0.18, 0.26], el: [-1.58, 0, 0], wr: [-0.20, 0, 0], palm: 2, curl: 0.45 },
    },
  },
  hold: {
    torso: [0.03, -0.14, 0],
    head: [-0.05, -0.10, 0],
    legs: {
      L: { hip: [0.02, 0.05, 0.04], knee: [-0.02, 0, 0], ankle: [0.0, 0, 0] },
      R: { hip: [-0.08, 0.05, -0.03], knee: [0.04, 0, 0], ankle: [-0.04, 0, 0] },
    },
    arms: {
      L: { sh: [0.10, 0.0, -0.13], el: [-0.34, 0, 0], wr: [0.1, 0, 0], palm: 1, curl: 0.2 },
      R: { sh: [-1.36, -0.08, 0.20], el: [-0.44, 0, -0.10], wr: [-0.34, 0, 0.10], palm: 3, curl: 0.55 },
    },
  },
};

const setRot = (obj, r) => obj.rotation.set((r[0] || 0), (r[1] || 0), (r[2] || 0));

/* palm: 1 = relaxed toward the thigh, 2 = turned up to the face, 3 = gripping forward */
const PALM_Y = { 1: 0, 2: 0.55, 3: 1.15 };

export function applyPose(root, pose = 'stand') {
  const j = root.userData.joints;
  if (!j) return;
  const spec = POSE_SPECS[pose] || POSE_SPECS.stand;

  setRot(j.torso, spec.torso || [0, 0, 0]);
  setRot(j.head, spec.head || [0, 0, 0]);

  for (const [key, arm] of [['L', j.armL], ['R', j.armR]]) {
    const a = (spec.arms && spec.arms[key]) || {};
    const side = key === 'L' ? -1 : 1;
    setRot(arm.sh, a.sh || [0, 0, 0]);
    setRot(arm.el, a.el || [0, 0, 0]);
    setRot(arm.wr, a.wr || [0, 0, 0]);
    arm.wr.rotation.y += -side * (Math.PI / 2) + side * (PALM_Y[a.palm || 1] || 0);
    const curl = a.curl || 0;
    arm.wr.traverse((o) => {
      if (o.userData && o.userData.fingers) {
        o.userData.fingers.forEach((f, i) => {
          f.root.rotation.x = f.base - curl * (0.55 + i * 0.03);
          f.mid.rotation.x = -0.28 - curl * 0.75;
        });
        if (o.userData.thumb) {
          o.userData.thumb.rotation.x = -0.26 - curl * 0.35;
        }
      }
    });
  }

  for (const [key, leg] of [['L', j.legL], ['R', j.legR]]) {
    const l = (spec.legs && spec.legs[key]) || {};
    setRot(leg.hip, l.hip || [0, 0, 0]);
    setRot(leg.knee, l.knee || [0, 0, 0]);
    setRot(leg.ankle, l.ankle || [0, 0, 0]);
  }

  /* plant the lowest sole exactly on y = 0 so the previz never floats or sinks.
     Measured on real vertices — a geometry bounding box over-reports once the
     foot is rotated and would leave the figure hovering. */
  const body = root.userData.body;
  if (body) {
    body.position.y = 0;
    root.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    let minY = Infinity;
    for (const leg of [j.legL, j.legR]) {
      leg.ankle.traverse((o) => {
        const attr = o.isMesh && o.geometry && o.geometry.attributes.position;
        if (!attr) return;
        for (let i = 0; i < attr.count; i++) {
          v.fromBufferAttribute(attr, i).applyMatrix4(o.matrixWorld);
          if (v.y < minY) minY = v.y;
        }
      });
    }
    if (isFinite(minY)) body.position.y = -minY;
    root.updateMatrixWorld(true);
  }
}
