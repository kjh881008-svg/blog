/* 2089 Storyboard Studio — English AI prompt builder (10-point reference standard)
 *
 * Every number in the prompt is computed from the 3D previz (camera, lens, light,
 * object coordinates) so the generated text always matches what the stage shows.
 */
import { TYPE_LABELS, POSE_LABELS, SHOT_BY_CODE } from './data.js';

const DEG = Math.PI / 180;
const SENSOR_LONG = 36; // 35mm full-frame long side (mm)

/* fixed sentence block that must end every prompt */
export const FIXED_TAIL =
  'Use the supplied 3D reference as a strict composition guide, not a style reference. ' +
  'Preserve subject placement, scale, pose, camera angle and spatial relationships. ' +
  'Replace mannequin geometry with photorealistic subjects and materials. ' +
  'Do not reframe or add objects.';

/* tail used when the capture came out of sketch mode (지팀장 · 12/3 V1.2 spec) */
export const SKETCH_TAIL =
  'Use the supplied storyboard sketch strictly as a composition and staging reference. ' +
  'Preserve framing, perspective, subject proportions, pose, and spatial relationships. ' +
  'Translate all sketch elements into photorealistic subjects and materials. ' +
  'Do not reproduce pencil strokes, hatching, arrows, panel labels, or guide lines.';

export const SPEC_TITLE = 'REFERENCE SPEC — 10 POINTS (computed from the 3D previz)';

const POSE_EN = {
  stand: 'standing still, weight even, arms relaxed',
  walk: 'mid-stride walking, arms swinging',
  mirror: 'checking herself in the mirror, chin lifted, eyes up to the glass',
  hold: 'product raised near the face, gaze on the product',
};

const TYPE_EN = {
  mannequin: 'mannequin stand-in (subject)',
  device: 'SWITCH LIP device',
  mirror: 'standing mirror',
  pedestal: 'stone pedestal',
  pillar: 'reference column (guideline, not in final render)',
};

/* ------------------------------------------------------------------ numbers */

function fmt(n, d = 2) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '0';
  const s = v.toFixed(d);
  return s.replace(/\.?0+$/, '') || '0';
}

const meters = (n) => `${fmt(n, 2)}m`;

function norm180(a) {
  let v = ((Number(a) || 0) % 360 + 540) % 360 - 180;
  return v;
}

/* --------------------------------------------------------------- vector math */

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const cross = (a, b) => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});
const norm = (a) => {
  const l = Math.hypot(a.x, a.y, a.z) || 1;
  return { x: a.x / l, y: a.y / l, z: a.z / l };
};

function aspectValue(state) {
  return state && state.aspect === '16:9' ? 16 / 9 : 9 / 16;
}

function fovOf(state, lens) {
  const a = aspectValue(state);
  const L = Number(lens) || 50;
  const halfLong = Math.atan(SENSOR_LONG / 2 / L);
  const vfov = a >= 1 ? 2 * Math.atan(Math.tan(halfLong) / a) : 2 * halfLong;
  const hfov = 2 * Math.atan(Math.tan(vfov / 2) * a);
  return { vfov, hfov, aspect: a };
}

/* same rig the stage builds: orbit position -> lookAt(targetY) -> local Z roll */
function cameraRig(state) {
  const c = state.camera;
  const az = (c.az || 0) * DEG;
  const pos = { x: Math.sin(az) * c.dist, y: c.height, z: Math.cos(az) * c.dist };
  const target = { x: 0, y: c.targetY, z: 0 };
  const forward = norm(sub(target, pos));
  const back = { x: -forward.x, y: -forward.y, z: -forward.z };
  const worldUp = { x: 0, y: 1, z: 0 };
  let right = cross(worldUp, back);
  if (Math.hypot(right.x, right.y, right.z) < 1e-6) right = { x: 1, y: 0, z: 0 };
  right = norm(right);
  const up = cross(back, right);
  return { pos, target, forward, back, right, up };
}

/* screen position in % of the frame (0,0 = top-left) plus depth from the lens */
function projectPoint(state, p, rig, fov) {
  const d = sub(p, rig.pos);
  let cx = dot(d, rig.right);
  let cy = dot(d, rig.up);
  const depth = -dot(d, rig.back);
  if (depth <= 0.002) return null;
  const roll = (state.camera.roll || 0) * DEG;
  if (roll) {
    const cs = Math.cos(roll);
    const sn = Math.sin(roll);
    const rx = cx * cs + cy * sn;
    const ry = -cx * sn + cy * cs;
    cx = rx;
    cy = ry;
  }
  const ndcX = cx / (depth * Math.tan(fov.hfov / 2));
  const ndcY = cy / (depth * Math.tan(fov.vfov / 2));
  return {
    x: (ndcX * 0.5 + 0.5) * 100,
    y: (0.5 - ndcY * 0.5) * 100,
    depth,
  };
}

/* camera-space offset of an object from an origin (camera right / view depth) */
function bearing(state, x, z) {
  const az = state.camera.az * DEG;
  const camX = Math.sin(az) * state.camera.dist;
  const camZ = Math.cos(az) * state.camera.dist;
  const vx = -Math.sin(az);
  const vz = -Math.cos(az);
  const rx = Math.cos(az);
  const rz = -Math.sin(az);
  const dx = x - camX;
  const dz = z - camZ;
  return {
    depth: dx * vx + dz * vz,
    lateral: dx * rx + dz * rz,
    distance: Math.hypot(dx, dz),
  };
}

function sideWord(lateral, span) {
  const t = span * 0.06;
  if (Math.abs(lateral) < t) return 'dead center';
  const strong = Math.abs(lateral) > span * 0.22 ? 'far ' : '';
  return `${strong}frame-${lateral > 0 ? 'right' : 'left'}`;
}

function bgWord(state) {
  const hex = (state.bg || '#000000').toLowerCase();
  if (hex === '#000000') return 'pure black #000000 — cave-dark void, no walls, no horizon, only a faint floor sheen';
  const l = parseInt(hex.slice(1), 16) || 0;
  const r = (l >> 16) & 255;
  const g = (l >> 8) & 255;
  const b = l & 255;
  return `studio dark grey ${hex} (r${r} g${g} b${b}) — seamless sweep, no visible corners`;
}

/* ----------------------------------------------------------------- analysis */

const BODY_MARKS = [
  ['head top', 1.75],
  ['eye line', 1.63],
  ['chin', 1.5],
  ['shoulders', 1.44],
  ['chest', 1.25],
  ['waist', 1.02],
  ['hips', 0.9],
  ['knees', 0.5],
  ['ankles', 0.08],
  ['soles', 0.0],
];

const OBJECT_HEIGHT = { mirror: 1.86, pedestal: 0.9, device: 0.12, pillar: 1.8 };

/**
 * Everything the prompt needs, computed from the live scene.
 * `spec` is optional; camera numbers are read from state.camera.
 */
export function analyzeShot(state, spec = null) {
  const cam = state.camera;
  const rig = cameraRig(state);
  const fov = fovOf(state, cam.lens);
  const project = (p) => projectPoint(state, p, rig, fov);
  const objects = (state.objects || []).filter((o) => o.visible !== false);
  const mannequins = objects.filter((o) => o.type === 'mannequin');
  const subject = mannequins[0] || null;

  /* ---- main subject: mannequin, else the product ---- */
  let main = null;
  if (subject) {
    const s = subject.scale || 1;
    const base = subject.y || 0;
    const marks = BODY_MARKS.map(([name, h]) => ({
      name,
      h,
      p: project({ x: subject.x, y: base + h * s, z: subject.z }),
    })).filter((m) => m.p);
    const widthPts = [];
    [-0.21, 0.21].forEach((dx) => {
      [1.42, 0.95].forEach((h) => {
        const p = project({ x: subject.x + dx * s, y: base + h * s, z: subject.z });
        if (p) widthPts.push(p);
      });
    });
    const all = marks.map((m) => m.p).concat(widthPts);
    const box = all.length
      ? {
          left: Math.min(...all.map((p) => p.x)),
          right: Math.max(...all.map((p) => p.x)),
          top: Math.min(...all.map((p) => p.y)),
          bottom: Math.max(...all.map((p) => p.y)),
        }
      : { left: 50, right: 50, top: 50, bottom: 50 };
    const head = marks[0];
    const soles = marks[marks.length - 1];
    const occupancy = soles && head ? Math.max(0, soles.p.y - head.p.y) : 0;
    let crop;
    if (head && soles && head.p.y >= 0 && soles.p.y <= 100) {
      crop =
        `full body visible, no cropping (${Math.round(head.p.y)}% headroom above the head, ` +
        `${Math.round(100 - soles.p.y)}% of frame below the feet)`;
    } else {
      const parts = [];
      const firstIn = marks.find((m) => m.p.y >= 0);
      if (head && head.p.y < 0 && firstIn) parts.push(`top edge cuts near the ${firstIn.name}`);
      const lastIn = [...marks].reverse().find((m) => m.p.y <= 100);
      if (soles && soles.p.y > 100 && lastIn) parts.push(`bottom edge cuts near the ${lastIn.name}`);
      crop = parts.length
        ? `subject is cropped — ${parts.join(', ')}`
        : 'subject is partly outside the frame';
    }
    main = {
      kind: 'person',
      object: subject,
      box,
      head: head && head.p,
      feet: soles && soles.p,
      occupancy,
      crop,
      inTitleSafe: box.left >= 5 && box.right <= 95 && box.top >= 5 && box.bottom <= 95,
      height: 1.75 * s,
      base,
      marks,
    };
  } else {
    const device = objects.find((o) => o.type === 'device');
    const target = device || objects.find((o) => o.type === 'mirror') || objects[0] || null;
    if (target) {
      const s = target.scale || 1;
      const h = (OBJECT_HEIGHT[target.type] || 1) * s;
      const base = target.y || 0;
      const top = project({ x: target.x, y: base + h, z: target.z });
      const bottom = project({ x: target.x, y: base, z: target.z });
      const box = top && bottom
        ? { left: Math.min(top.x, bottom.x) - 4, right: Math.max(top.x, bottom.x) + 4, top: Math.min(top.y, bottom.y), bottom: Math.max(top.y, bottom.y) }
        : { left: 50, right: 50, top: 50, bottom: 50 };
      main = {
        kind: 'product',
        object: target,
        box,
        head: top,
        feet: bottom,
        occupancy: top && bottom ? Math.max(0, bottom.y - top.y) : 0,
        crop: top && bottom && top.y >= 0 && bottom.y <= 100
          ? `entire ${TYPE_EN[target.type] || target.type} inside the frame, no cropping`
          : `the ${TYPE_EN[target.type] || target.type} is cropped by the frame edge`,
        inTitleSafe: box.left >= 5 && box.right <= 95 && box.top >= 5 && box.bottom <= 95,
        height: h,
        base,
        marks: [],
      };
    }
  }

  /* ---- subject orientation & gaze ---- */
  let facing = null;
  if (subject) {
    const delta = norm180((subject.rot || 0) - (cam.az || 0));
    const abs = Math.abs(delta);
    const body =
      abs <= 12
        ? 'facing the camera, eyes straight into the lens'
        : abs >= 168
        ? 'facing away from the camera, back to the lens'
        : `body turned ${Math.round(abs)}° to camera-${delta > 0 ? 'right' : 'left'} of the lens axis`;
    const pose = POSE_EN[subject.pose] || subject.pose || 'standing';
    facing = { delta, abs, body, pose, text: `${body}; ${pose}` };
  }

  /* ---- key / rim light ---- */
  const keyAngle = norm180(state.light.keyAngle);
  const light = {
    side: Math.abs(keyAngle) < 8 ? 'camera-frontal' : keyAngle > 0 ? 'camera-right' : 'camera-left',
    off: Math.round(Math.abs(keyAngle)),
    elevation: Math.round(state.light.keyHeight || 0),
    intensity: state.light.keyIntensity,
    color: state.light.keyColor || '#fff2df',
    rim: state.light.rim,
    ambient: state.light.ambient,
  };

  /* ---- spatial relationships (camera space, relative to the main subject) ---- */
  const origin = main && main.object ? main.object : { x: 0, z: 0, y: 0 };
  const originB = bearing(state, origin.x, origin.z);
  const props = [];
  const pedestals = objects.filter((o) => o.type === 'pedestal');
  const usedPedestal = new Set();
  const deviceOn = new Map();
  objects.filter((o) => o.type === 'device').forEach((d) => {
    const on = pedestals.find((p) => Math.hypot(p.x - d.x, p.z - d.z) < 0.15);
    if (on) {
      deviceOn.set(d.id, on);
      usedPedestal.add(on.id);
    }
  });
  objects.forEach((o) => {
    if (o.type === 'mannequin' || o.type === 'pillar') return;
    if (o.type === 'device') {
      const on = deviceOn.get(o.id);
      props.push({
        object: o,
        label: on ? 'SWITCH LIP device standing on the stone pedestal' : 'SWITCH LIP device',
        detail:
          'slim matte-black cylinder with a polished gold ring at the collar and a small amber LED',
        top: (o.y || 0) + 0.12 * (o.scale || 1),
      });
      return;
    }
    if (o.type === 'pedestal' && usedPedestal.has(o.id)) return;
    const h = (OBJECT_HEIGHT[o.type] || 1) * (o.scale || 1);
    props.push({
      object: o,
      label: TYPE_EN[o.type] || o.type,
      detail: o.type === 'mirror' ? 'tall standing mirror in a thin dark metal frame' : '',
      top: (o.y || 0) + h,
    });
  });
  props.forEach((p) => {
    const b = bearing(state, p.object.x, p.object.z);
    p.lateral = b.lateral - originB.lateral;
    p.depth = b.depth - originB.depth;
    p.distance = b.distance;
    p.isHero = !!(main && main.object && p.object.id === main.object.id);
  });

  /* ---- framing numbers ---- */
  const tilt = Math.atan2(cam.height - cam.targetY, Math.max(0.001, cam.dist)) / DEG;
  const occupancy = main ? main.occupancy : 0;

  return {
    spec,
    orientation: state.aspect === '9:16' ? 'Vertical 9:16' : 'Horizontal 16:9',
    lens: cam.lens,
    fov,
    rig,
    main,
    subject,
    facing,
    light,
    props,
    origin: originB,
    centerX: main ? (main.box.left + main.box.right) / 2 : 50,
    centerY: main ? (main.box.top + main.box.bottom) / 2 : 50,
    occupancy,
    tilt,
    dist: cam.dist,
    height: cam.height,
    targetY: cam.targetY,
    az: cam.az,
    roll: cam.roll || 0,
  };
}

/* ---------------------------------------------------------------- text bits */

function relWords(lat, depth, ref) {
  const latPart =
    Math.abs(lat) >= 0.08
      ? `${meters(Math.abs(lat))} to the ${lat > 0 ? 'frame-right' : 'frame-left'} of ${ref}`
      : `centered on ${ref}'s vertical axis`;
  const depthPart =
    Math.abs(depth) >= 0.08
      ? `${meters(Math.abs(depth))} ${depth > 0 ? 'behind' : 'in front of'} ${ref}`
      : `at the same camera distance as ${ref}`;
  return `${latPart}, ${depthPart}`;
}

function lensWord(lens) {
  if (lens <= 24) return 'wide-angle, deep focus';
  if (lens <= 35) return 'wide-normal, strong perspective';
  if (lens <= 50) return 'normal perspective';
  if (lens <= 85) return 'medium telephoto, shallow depth of field';
  return 'telephoto macro, very shallow depth of field';
}

function tiltWords(tilt) {
  const a = Math.abs(tilt);
  if (a < 0.8) return { short: 'eye-level', long: 'eye-level camera' };
  return {
    short: `${fmt(a, 1)}° looking ${tilt > 0 ? 'down' : 'up'}`,
    long: `camera looking ${tilt > 0 ? 'down' : 'up'} ${fmt(a, 1)}°`,
  };
}

export function shotLine(state, spec) {
  const orient = spec.aspect === '9:16' ? 'Vertical 9:16' : 'Horizontal 16:9';
  const tw = tiltWords(spec.tilt);
  return `${orient} · ${spec.shot} ${spec.shotKo} · ${spec.lens}mm · camera ${meters(spec.camHeight)} · ${tw.short} · roll ${fmt(spec.roll, 1)}° · ${meters(spec.dist)} from subject`;
}

/* --------------------------------------------------------------- the prompt */

export function buildPrompt(state, spec, opts = {}) {
  const { set = true, neg = true, mode = 'real' } = opts;
  const tail = mode === 'sketch' ? SKETCH_TAIL : FIXED_TAIL;
  const a = analyzeShot(state, spec);
  const info = SHOT_BY_CODE[spec.shot] || {};
  const tw = tiltWords(spec.tilt);
  const main = a.main;
  const ref = main && main.kind === 'product' ? 'the product' : 'the subject';
  const refName = main && main.kind === 'product' ? 'product' : 'subject';

  const lines = [];
  lines.push(
    `${a.orientation} cinematic still — ${info.en || spec.shot} (${spec.shot})${info.ko ? ` ${info.ko}` : ''}, ` +
      `${spec.lens}mm ${lensWord(spec.lens)}, camera ${meters(spec.camHeight)} above the floor, ${tw.long}, ` +
      `${meters(spec.dist)} from ${ref}, roll ${fmt(spec.roll, 1)}°, horizontal FOV ${fmt(a.fov.hfov / DEG, 1)}°.`
  );
  lines.push('');
  lines.push(SPEC_TITLE);

  /* 1 — occupancy */
  if (main) {
    const kindLabel = main.kind === 'product' ? `the ${TYPE_EN[main.object.type] || 'product'}` : 'the subject';
    lines.push(
      `1. ${main.kind === 'product' ? 'Product' : 'Subject'} occupancy: ${kindLabel} occupies ~${Math.round(a.occupancy)}% ` +
        `of frame height (${meters(main.height)} tall at ${meters(spec.dist)} from the lens).`
    );
    /* 2 — screen position */
    lines.push(
      `2. Screen position: center X ${Math.round(a.centerX)}%, Y ${Math.round(a.centerY)}%` +
        (main.head && main.feet
          ? ` (top at ${Math.round(main.head.y)}%, bottom at ${Math.round(main.feet.y)}% of frame height).`
          : '.')
    );
  } else {
    lines.push('1. Subject occupancy: empty frame — no subject or product is visible; keep the set only.');
    lines.push('2. Screen position: frame center X 50%, Y 50%.');
  }

  /* 3 — lens */
  lines.push(
    `3. Lens: ${spec.lens}mm full-frame equivalent (vertical FOV ${fmt(a.fov.vfov / DEG, 1)}°, ` +
      `horizontal FOV ${fmt(a.fov.hfov / DEG, 1)}°, ${spec.aspect} frame).`
  );

  /* 4 — distance / height */
  lines.push(
    `4. Camera distance & height: ${meters(spec.dist)} from ${ref}, ${meters(spec.camHeight)} above the floor, ` +
      `aimed at ${meters(spec.targetY)} (tilt ${fmt(Math.abs(spec.tilt), 1)}° ${spec.tilt >= 0 ? 'down' : 'up'}).`
  );

  /* 5 — azimuth / roll */
  lines.push(
    `5. Camera azimuth & roll: azimuth ${Math.round(spec.az)}° around ${ref} ` +
      `(${spec.az === 0 ? `straight on the ${refName} axis` : `orbited ${Math.round(((spec.az + 540) % 360) - 180)}° off the ${refName} axis`}), ` +
      `roll ${fmt(spec.roll, 1)}°.`
  );

  /* 6 — orientation / gaze */
  if (a.facing) {
    lines.push(`6. Subject orientation & gaze: ${a.facing.text}; body rotated ${Math.round(a.subject.rot || 0)}° from the neutral pose.`);
  } else if (main && main.kind === 'product') {
    lines.push(
      `6. Product orientation: ${TYPE_EN[main.object.type] || 'product'} rotated ${Math.round(main.object.rot || 0)}° from the neutral orientation, ` +
        `its lit face angled to the lens.`
    );
  } else {
    lines.push('6. Orientation & gaze: no figure in frame — keep the set orientation exactly as built.');
  }

  /* 7 — key light */
  const l = a.light;
  lines.push(
    `7. Key light: ${l.side}${l.off ? ` ${l.off}° off the lens axis` : ' (frontal)'}, elevation ${l.elevation}°, ` +
      `warm ${l.color} at intensity ${fmt(l.intensity, 2)}; cool blue rim ${fmt(l.rim, 2)} from behind ${ref}; ` +
      `ambient fill ${fmt(l.ambient, 2)}; specular highlights only on metal, glass and lipstick.`
  );

  /* 8 — spatial relationships */
  const rel = [];
  a.props.forEach((p) => {
    const vertical = p.object.type === 'device' && p.top
      ? `, product head at ${meters(p.top)} above the floor`
      : p.object.type === 'mirror' || p.object.type === 'pedestal'
      ? `, ${meters(p.top)} tall`
      : '';
    const where = p.isHero ? 'the hero object of the shot, centered in frame' : relWords(p.lateral, p.depth, ref);
    rel.push(`- ${p.label}: ${where}${vertical}.`);
  });
  if (set) {
    (state.objects || [])
      .filter((o) => o.type === 'pillar' && o.visible !== false)
      .slice(0, 1)
      .forEach((o) => {
        const b = bearing(state, o.x, o.z);
        rel.push(`- distance reference column ${meters(b.distance)} away (guideline only — hide it in the final render).`);
      });
  }
  lines.push(`8. Spatial relationships:${rel.length ? '' : ' nothing else in the set except the subject on an empty floor.'}`);
  rel.forEach((r) => lines.push(`   ${r}`));

  /* 9 — framing / crop */
  lines.push(
    `9. Framing / cropping: ${main ? main.crop : 'empty frame'}${main && main.inTitleSafe ? `; ${refName} fully inside the 90% title-safe area` : ''}.`
  );

  /* 10 — composition lock */
  lines.push('10. Composition lock: preserve reference composition, no reframing.');

  /* set / product inventory */
  if (set) {
    lines.push('');
    lines.push('SET & PRODUCT:');
    if (a.subject) {
      lines.push(
        `- mannequin stand-in: ${POSE_EN[a.subject.pose] || a.subject.pose}, matte porcelain-grey body, ` +
          `replaced by a photoreal person in the final render.`
      );
    }
    if (a.props.length) {
      a.props.forEach((p) => {
        const b = bearing(state, p.object.x, p.object.z);
        lines.push(
          `- ${p.label}: ${p.detail ? p.detail + ', ' : ''}${meters(b.distance)} from the lens, ` +
            `${sideWord(b.lateral, spec.span)}, scale ×${fmt(p.object.scale || 1, 2)}.`
        );
      });
    } else if (!a.subject) {
      lines.push('- empty set: floor and background only.');
    }
  }

  lines.push('');
  lines.push(`BACKGROUND: ${bgWord(state)}.`);
  lines.push(
    'LOOK: chiaroscuro editorial beauty, 2089 brand — near-black negative space, high contrast sculpted shadow, hard specular edge on the gold ring, fine 35mm film grain, no colour cast in the blacks.'
  );
  if (neg) {
    lines.push(
      'NEGATIVE: no text, no watermark, no logos added, no extra fingers or hands, no warped product shape, keep the gold ring and the amber LED exactly as designed, do not change the lipstick shade.'
    );
  }
  lines.push(`--ar ${spec.aspect === '9:16' ? '9:16' : '16:9'}`);
  lines.push('');
  lines.push(tail);
  return lines.join('\n');
}

export function shotTableRow(state, spec) {
  const tilt = Math.abs(spec.tilt) < 0.5 ? 'eye' : `${spec.tilt > 0 ? '↓' : '↑'}${Math.abs(spec.tilt).toFixed(0)}°`;
  return `${spec.shot} · ${spec.lens}mm · ${spec.camHeight.toFixed(2)}m · ${tilt} · r${spec.roll.toFixed(0)}°`;
}

export { TYPE_LABELS, POSE_LABELS };
