/* 2089 Storyboard Studio — data model, presets, example project */

export const LENSES = [24, 35, 50, 85, 100];

export const ASPECTS = { '9:16': 9 / 16, '16:9': 16 / 9 };

export const TYPE_LABELS = {
  mannequin: '인물',
  device: '제품',
  mirror: '거울',
  pedestal: '받침',
  pillar: '기둥',
};

export const POSE_LABELS = {
  stand: '서기',
  walk: '워킹',
  mirror: '거울 보기',
  hold: '제품 들기',
};

/* span = vertical frame height (m) at the subject distance; used to pick the shot size */
export const SHOT_PRESETS = [
  { code: 'ELS', ko: '익스트림 롱', en: 'Extreme Long Shot', span: 30, height: 7.0, target: 1.6, lens: 24 },
  { code: 'LS', ko: '풀 샷', en: 'Long Shot', span: 4.6, height: 1.85, target: 1.0, lens: 35 },
  { code: 'MLS', ko: '미디엄 롱', en: 'Medium Long Shot', span: 2.6, height: 1.5, target: 1.15, lens: 35 },
  { code: 'MS', ko: '미디엄', en: 'Medium Shot', span: 1.5, height: 1.4, target: 1.25, lens: 50 },
  { code: 'MCU', ko: '미디엄 클로즈업', en: 'Medium Close-Up', span: 0.95, height: 1.5, target: 1.45, lens: 85 },
  { code: 'CU', ko: '클로즈업', en: 'Close-Up', span: 0.5, height: 1.55, target: 1.5, lens: 85 },
  { code: 'ECU', ko: '익스트림 클로즈업', en: 'Extreme Close-Up', span: 0.16, height: 1.6, target: 1.57, lens: 100 },
];

export const SHOT_BY_CODE = Object.fromEntries(SHOT_PRESETS.map((s) => [s.code, s]));

export function uid(prefix = 'o') {
  return prefix + '_' + Math.random().toString(36).slice(2, 8);
}

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

export function deepClone(v) {
  return typeof structuredClone === 'function' ? structuredClone(v) : JSON.parse(JSON.stringify(v));
}

export function defaultCamera() {
  return { lens: 50, az: 18, dist: 3.3, height: 1.45, targetY: 1.3, roll: 0 };
}

export function defaultLight() {
  return {
    keyAngle: -35, // degrees around the subject, 0 = camera side
    keyHeight: 42, // degrees above horizon
    keyIntensity: 3.0,
    keyColor: '#fff2df',
    rim: 1.15,
    ambient: 0.32,
  };
}

export function defaultObjects() {
  return [
    { id: 'm1', type: 'mannequin', x: 0, z: 0, rot: 0, scale: 1, pose: 'stand', y: 0, visible: true },
    { id: 'p1', type: 'pedestal', x: 0.55, z: 1.15, rot: 0, scale: 1, y: 0, visible: true },
    { id: 'd1', type: 'device', x: 0.55, z: 1.15, rot: 0, scale: 1.6, y: 0.9, visible: true },
    { id: 'r1', type: 'mirror', x: 0.12, z: -1.5, rot: 0, scale: 1, y: 0, visible: true },
    { id: 'k1', type: 'pillar', x: -2.5, z: -0.3, rot: 0, scale: 1, y: 0, visible: true },
  ];
}

export function defaultState() {
  return {
    aspect: '9:16',
    bg: '#000000',
    guides: true,
    showSafe: true,
    guideInclude: false,
    showGrid: true,
    hideHelpers: true,
    arrows: [], // 2D motion/camera arrows — annotation only, never touches the 3D scene
    camera: defaultCamera(),
    light: defaultLight(),
    objects: defaultObjects(),
  };
}

/* ------------------------------------------------------------ example project */

function scene(objects, camera, arrows = []) {
  const s = defaultState();
  s.objects = objects;
  s.camera = Object.assign(defaultCamera(), camera);
  s.arrows = arrows;
  return s;
}

const MIRROR_DARK = { type: 'mirror', x: 0.1, z: -1.45, rot: 0, scale: 1, y: 0, visible: true };
const PILLAR_FAR = { type: 'pillar', x: -2.6, z: -0.4, rot: 0, scale: 1, y: 0, visible: true };

export function exampleCuts() {
  return [
    {
      id: 'c1',
      label: 'C1',
      sample: true,
      title: '제품 히어로 — 스톤 받침대, 링 점등',
      seconds: 5.0,
      dialogue: 'SFX: 금속 링 마찰, 낮은 동굴 앰비언트 / VO 없음',
      image: null,
      state: scene(
        [
          { id: 'p1', type: 'pedestal', x: 0, z: 0, rot: 0, scale: 1, y: 0, visible: true },
          { id: 'd1', type: 'device', x: 0, z: 0, rot: 0, scale: 2.2, y: 0.9, visible: true },
          { id: 'r2', type: 'mirror', x: 0.0, z: -2.4, rot: 0, scale: 1.4, y: 0, visible: true },
          { id: 'k1', type: 'pillar', x: -1.9, z: -1.3, rot: 0, scale: 1, y: 0, visible: true },
        ],
        { lens: 85, az: 24, dist: 1.18, height: 1.02, targetY: 0.97, roll: 0 },
        [{ id: 'ex1', kind: 'zoom-in', x: 0.5, y: 0.5, rot: 0, len: 0.7 }]
      ),
    },
    {
      id: 'c2',
      label: 'C2',
      sample: true,
      title: '워킹 인 — 완전 암전에서 진입',
      seconds: 4.5,
      dialogue: 'SFX: 발뒤꿈치 스텝 3회, 저역 드론',
      image: null,
      state: scene(
        [
          { id: 'm1', type: 'mannequin', x: 0, z: 0, rot: -8, scale: 1, pose: 'walk', y: 0, visible: true },
          { id: 'p2', type: 'pedestal', x: -1.35, z: -1.5, rot: 0, scale: 1, y: 0, visible: true },
          { id: 'd2', type: 'device', x: -1.35, z: -1.5, rot: 0, scale: 1.6, y: 0.9, visible: true },
          { id: 'k1', type: 'pillar', x: 1.9, z: -1.1, rot: 0, scale: 1, y: 0, visible: true },
        ],
        { lens: 35, az: 0, dist: 4.47, height: 1.05, targetY: 1.0, roll: 0 },
        [{ id: 'ex2', kind: 'move', x: 0.12, y: 0.78, rot: -4, len: 0.4 }]
      ),
    },
    {
      id: 'c3',
      label: 'C3',
      sample: true,
      title: '거울 앞 — 턱을 드는 순간',
      seconds: 4.0,
      dialogue: 'SFX: 옷자락, 짧은 숨 / 대사 없음',
      image: null,
      state: scene(
        [
          { id: 'm1', type: 'mannequin', x: 0, z: 0, rot: 162, scale: 1, pose: 'mirror', y: 0, visible: true },
          { id: 'r1', type: 'mirror', x: 0.05, z: -0.95, rot: 0, scale: 1, y: 0, visible: true },
          { id: 'p1', type: 'pedestal', x: 1.15, z: 0.1, rot: 0, scale: 1, y: 0, visible: true },
          { id: 'd1', type: 'device', x: 1.15, z: 0.1, rot: 0, scale: 1.6, y: 0.9, visible: true },
          { id: 'k1', type: 'pillar', x: -1.6, z: -0.5, rot: 0, scale: 1, y: 0, visible: true },
        ],
        { lens: 35, az: 34, dist: 2.53, height: 1.5, targetY: 1.4, roll: 0 },
        [
          { id: 'ex3', kind: 'move-curve', x: 0.2, y: 0.66, rot: -22, len: 0.3, bend: 1 },
          { id: 'ex4', kind: 'pan-r', x: 0.24, y: 0.2, rot: 0, len: 0.34 },
        ]
      ),
    },
    {
      id: 'c4',
      label: 'C4',
      sample: true,
      title: '제품 인서트 — 손끝에서 슬릿 회전',
      seconds: 3.0,
      dialogue: 'SFX: 슬릿 딸깍 1회',
      image: null,
      state: scene(
        [
          { id: 'm1', type: 'mannequin', x: 0, z: 0, rot: 18, scale: 1, pose: 'hold', y: 0, visible: true },
          { id: 'd1', type: 'device', x: 0.19, z: 0.48, rot: -10, scale: 1.8, y: 1.42, visible: true },
          MIRROR_DARK,
        ],
        { lens: 85, az: 40, dist: 1.18, height: 1.42, targetY: 1.4, roll: 0 }
      ),
    },
    {
      id: 'c5',
      label: 'C5',
      sample: true,
      title: '입 근처 — 앰버 LED가 입술을 훑음',
      seconds: 5.0,
      dialogue: 'SFX: 숨 1회 / VO: "ONE DEVICE."',
      image: null,
      state: scene(
        [
          { id: 'm1', type: 'mannequin', x: 0, z: 0, rot: 4, scale: 1, pose: 'hold', y: 0, visible: true },
          { id: 'd1', type: 'device', x: 0.19, z: 0.5, rot: -6, scale: 1.5, y: 1.5, visible: true },
          MIRROR_DARK,
        ],
        { lens: 85, az: 12, dist: 2.24, height: 1.5, targetY: 1.45, roll: 0 }
      ),
    },
    {
      id: 'c6',
      label: 'C6',
      sample: true,
      title: '매크로 — 슬릿이 딥 바이올렛으로 스위치',
      seconds: 5.5,
      dialogue: 'VO: "ALL SHADES." / SFX: 딥 베이스 히트',
      image: null,
      state: scene(
        [
          { id: 'p1', type: 'pedestal', x: 0, z: 0, rot: 0, scale: 1, y: 0, visible: true },
          { id: 'd1', type: 'device', x: 0, z: 0, rot: -8, scale: 0.95, y: 0.9, visible: true },
          { id: 'r2', type: 'mirror', x: 0.0, z: -1.7, rot: 0, scale: 1.2, y: 0, visible: true },
        ],
        { lens: 100, az: -12, dist: 0.44, height: 1.02, targetY: 1.0, roll: 2 },
        [{ id: 'ex5', kind: 'zoom-in', x: 0.5, y: 0.52, rot: 0, len: 0.74 }]
      ),
    },
  ];
}

export function defaultProject() {
  return {
    version: 1,
    name: 'SWITCH LIP — 27s',
    brand: 'THERE IS NO. 2089',
    scCode: '001', // SC number printed in every conti frame header
    ui: { panel: true, arrows: true },
    sample: true, // built-in demo project — badged as '예시' so it never reads as the locked C1~C8 board
    createdAt: new Date().toISOString(),
    cuts: exampleCuts(),
    state: defaultState(),
  };
}
