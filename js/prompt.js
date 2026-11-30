/* 2089 Storyboard Studio — English AI prompt builder */
import { TYPE_LABELS, POSE_LABELS, SHOT_BY_CODE } from './data.js';

const DEG = Math.PI / 180;

const POSE_EN = {
  stand: 'standing still',
  walk: 'mid-stride walking',
  mirror: 'checking herself in the mirror, chin lifted',
  hold: 'holding the product up near the face',
};

const TYPE_EN = {
  mannequin: 'mannequin stand-in (subject)',
  device: 'SWITCH LIP device',
  mirror: 'standing mirror',
  pedestal: 'stone pedestal',
  pillar: 'reference column (guideline, not in final render)',
};

function fmt(n, d = 2) {
  const v = Number(n);
  const s = v.toFixed(d);
  return s.replace(/\.?0+$/, '') || '0';
}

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
  const depth = dx * vx + dz * vz;
  const lateral = dx * rx + dz * rz;
  return { depth, lateral, distance: Math.hypot(dx, dz) };
}

function sideWord(lateral, span) {
  const t = span * 0.06;
  if (Math.abs(lateral) < t) return 'dead center';
  const strong = Math.abs(lateral) > span * 0.22 ? 'far ' : '';
  return `${strong}frame-${lateral > 0 ? 'right' : 'left'}`;
}

function keyDir(state) {
  const a = ((state.light.keyAngle % 360) + 540) % 360 - 180; // -180..180, 0 = from the camera
  const abs = Math.abs(a);
  let where;
  if (abs <= 20) where = 'from the camera position (frontal)';
  else if (abs >= 150) where = 'from directly behind the subject (backlight)';
  else where = `from the ${a > 0 ? 'right' : 'left'} of camera, ${Math.round(abs)}° off axis`;
  return where;
}

function bgWord(state) {
  const hex = (state.bg || '#000000').toLowerCase();
  if (hex === '#000000') return 'pure black #000000 — cave-dark void, no walls, no horizon, only a faint floor sheen';
  const l = parseInt(hex.slice(1), 16);
  const r = (l >> 16) & 255;
  const g = (l >> 8) & 255;
  const b = l & 255;
  return `studio dark grey ${hex} (r${r} g${g} b${b}) — seamless sweep, no visible corners`;
}

export function shotLine(state, spec) {
  const orient = spec.aspect === '9:16' ? 'Vertical 9:16' : 'Horizontal 16:9';
  const tiltWord =
    Math.abs(spec.tilt) < 0.8 ? 'eye-level' : spec.tilt > 0 ? `${fmt(Math.abs(spec.tilt), 1)}° looking down` : `${fmt(Math.abs(spec.tilt), 1)}° looking up`;
  return `${orient} · ${spec.shot} ${spec.shotKo} · ${spec.lens}mm · camera ${fmt(spec.camHeight, 2)}m · ${tiltWord} · roll ${fmt(spec.roll, 1)}° · ${fmt(spec.dist, 2)}m from subject`;
}

export function buildPrompt(state, spec, opts = {}) {
  const { set = true, neg = true } = opts;
  const info = SHOT_BY_CODE[spec.shot] || {};
  const orient = spec.aspect === '9:16' ? 'Vertical 9:16' : 'Horizontal 16:9';
  const tiltDesc =
    Math.abs(spec.tilt) < 0.8
      ? 'eye-level camera'
      : spec.tilt > 0
      ? `camera looking down ${fmt(Math.abs(spec.tilt), 1)}°`
      : `camera looking up ${fmt(Math.abs(spec.tilt), 1)}°`;
  const lensWord =
    spec.lens <= 24 ? 'wide-angle, deep focus' :
    spec.lens <= 35 ? 'wide-normal, strong perspective' :
    spec.lens <= 50 ? 'normal perspective' :
    spec.lens <= 85 ? 'medium telephoto, shallow depth of field' : 'telephoto macro, very shallow depth of field';

  const lines = [];
  lines.push(
    `${orient} cinematic still — ${info.en || spec.shot} (${spec.shot}), ${spec.lens}mm ${lensWord}, camera ${fmt(spec.camHeight, 2)}m above the floor, ${tiltDesc}, ${fmt(spec.dist, 2)}m from the subject, roll ${fmt(spec.roll, 1)}°, horizontal FOV ${fmt(spec.hFov, 1)}°.`
  );
  lines.push('');

  const objects = (state.objects || []).filter((o) => o.visible !== false);
  const subjects = objects.filter((o) => o.type === 'mannequin');
  if (subjects.length) {
    lines.push(`SUBJECT: ${subjects.length === 1 ? 'one' : subjects.length}`);
    subjects.forEach((o, i) => {
      const b = bearing(state, o.x, o.z);
      const pose = POSE_EN[o.pose] || o.pose;
      lines.push(
        `- mannequin ${i + 1}: ${pose}, ${fmt(b.distance, 2)}m from the lens, ${sideWord(b.lateral, spec.span)}, rotated ${Math.round(o.rot || 0)}° from the neutral pose, matte porcelain-grey body.`
      );
    });
  } else {
    lines.push('SUBJECT: product only, no human in frame.');
  }

  const products = objects.filter((o) => o.type !== 'mannequin' && o.type !== 'pillar');
  if (products.length) {
    lines.push('SET & PRODUCT:');
    products.forEach((o) => {
      const b = bearing(state, o.x, o.z);
      const side = sideWord(b.lateral, spec.span);
      if (o.type === 'device') {
        lines.push(
          `- SWITCH LIP device: slim matte-black cylinder with a polished gold ring at the collar and a small amber LED, ${fmt(b.distance, 2)}m from the lens, ${side}, at ${fmt(o.y || 0, 2)}m above the floor, scale ×${fmt(o.scale || 1, 1)}.`
        );
      } else {
        lines.push(`- ${TYPE_EN[o.type] || o.type}: ${fmt(b.distance, 2)}m from the lens, ${side}, height ${fmt((o.scale || 1) * (o.type === 'mirror' ? 1.86 : 1), 2)}m.`);
      }
    });
  }

  const pillars = objects.filter((o) => o.type === 'pillar');
  if (set && pillars.length) {
    lines.push(
      `- distance reference column ${fmt(bearing(state, pillars[0].x, pillars[0].z).distance, 1)}m away (guideline only — hide it in the final render).`
    );
  }

  lines.push('');
  lines.push(
    `LIGHT: one hard key ${keyDir(state)}, elevation ${Math.round(state.light.keyHeight)}°, intensity ${fmt(state.light.keyIntensity, 2)}, colour ${state.light.keyColor}; cool blue rim light from behind the subject (${fmt(state.light.rim, 2)}); ambient fill ${fmt(state.light.ambient, 2)}. Specular highlights only on metal, glass and lipstick.`
  );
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
  return lines.join('\n');
}

export function shotTableRow(state, spec) {
  const tilt = Math.abs(spec.tilt) < 0.5 ? 'eye' : `${spec.tilt > 0 ? '↓' : '↑'}${Math.abs(spec.tilt).toFixed(0)}°`;
  return `${spec.shot} · ${spec.lens}mm · ${spec.camHeight.toFixed(2)}m · ${tilt} · r${spec.roll.toFixed(0)}°`;
}

export { TYPE_LABELS, POSE_LABELS };
