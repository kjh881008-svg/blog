/* 2089 Storyboard Studio — app wiring */
import { Stage, shotFromSpan } from './stage.js';
import { PlanView } from './plan.js';
import { buildPrompt, shotLine } from './prompt.js';
import {
  SHOT_PRESETS, SHOT_BY_CODE, LENSES, TYPE_LABELS, POSE_LABELS,
  defaultProject, defaultState, deepClone, uid, clamp,
} from './data.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const STORAGE_KEY = '2089-studio-v1';
const DEG = Math.PI / 180;

/* ------------------------------------------------------------------ project */
let project = null;
let selectedCutId = null;
let lastLoadedJSON = '';
const fullShots = new Map(); // cutId -> { url, width, height }  (PNG kept in memory)
let saveTimer = null;
let quotaWarned = false;

function loadProject() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw);
    if (!p || !Array.isArray(p.cuts)) return null;
    p.state = Object.assign(defaultState(), p.state || {});
    p.state.objects = p.state.objects || [];
    return p;
  } catch (e) {
    console.warn('저장된 프로젝트를 읽지 못했습니다', e);
    return null;
  }
}

const stored = loadProject();
project = stored || defaultProject();
if (stored) selectedCutId = project.cuts[0] ? project.cuts[0].id : null;
if (!stored && project.cuts.length) selectedCutId = project.cuts[0].id;
if (stored && project.cuts[0]) project.state = deepClone(project.cuts[0].state || project.state);
else if (!stored && project.cuts[0]) project.state = deepClone(project.cuts[0].state);

/* -------------------------------------------------------------------- stage */
const stage = new Stage({
  host: $('#stage'),
  viewport: $('#viewport'),
  canvas: $('#gl'),
  guidesCanvas: $('#guides'),
  onSelect: (id) => { renderInspector(); planView.draw(); },
  onChange: (kind, transient) => { handleStageChange(kind, transient); },
});

const planView = new PlanView($('#planCanvas'), {
  getState: () => project.state,
  getSelected: () => stage.selectedId,
  onSelect: (id) => { stage.select(id); },
  onMoveObject: (id, patch) => { stage.updateObject(id, patch); },
  onMoveCamera: (patch) => {
    Object.assign(project.state.camera, patch);
    stage.applyCamera();
    stage.applyLight();
    handleStageChange('camera');
  },
});

stage.setState(project.state);
scheduleSave(1200);

/* ------------------------------------------------------------- render mode */
/* 'real' (3D previz) or 'sketch' (pen conti). Style only — never touches the
 * camera, lens, object coordinates, pose or scale. */
function applyRenderMode(mode, { silent = false } = {}) {
  const next = mode === 'sketch' ? 'sketch' : 'real';
  project.renderMode = next;
  stage.setRenderMode(next);
  document.body.dataset.render = next;
  $$('#modeSeg [data-mode]').forEach((b) => b.classList.toggle('on', b.dataset.mode === next));
  const hint = $('#modeHint');
  if (hint) hint.textContent = next === 'sketch'
    ? '스케치 · 카메라·좌표 고정 · 캡처는 _sketch PNG'
    : '실사 · 카메라·좌표 고정, 렌더 스타일만 전환';
  $('#viewport').classList.toggle('sketch', next === 'sketch');
  renderHud();
  renderPromptView();
  if (!silent) {
    toast(next === 'sketch'
      ? '✏️ 스케치 모드 — 카메라·구도는 그대로, 렌더 스타일만 바뀝니다'
      : '3D 실사 모드로 돌아왔습니다');
  }
  scheduleSave(200);
}

/* ------------------------------------------------------------------ sidebar */
function renderLensRow() {
  const row = $('#lensRow');
  row.innerHTML = LENSES.map((l) => `<button data-lens="${l}" class="chip lens">${l}mm</button>`).join('');
  row.querySelectorAll('[data-lens]').forEach((b) => {
    b.addEventListener('click', () => {
      project.state.camera.lens = +b.dataset.lens;
      stage.applyCamera();
      handleStageChange('camera');
    });
  });
}

function renderShotChips() {
  const box = $('#shotChips');
  if (box.children.length !== SHOT_PRESETS.length) {
    box.innerHTML = SHOT_PRESETS.map(
      (s) => `<button data-shot="${s.code}" class="chip shot" title="${s.en} · ${s.ko}"><b>${s.code}</b><i>${s.ko}</i></button>`
    ).join('');
    box.querySelectorAll('[data-shot]').forEach((b) => {
      b.addEventListener('click', () => {
        stage.applyShotPreset(b.dataset.shot);
        syncControls();
        renderHud();
        renderShotChips();
      });
    });
  }
  const spec = stage.getShotSpec ? stage.getShotSpec() : null;
  if (spec) box.querySelectorAll('[data-shot]').forEach((b) => b.classList.toggle('on', b.dataset.shot === spec.shot));
}

/* -------------------------------------------------------------------- state */
function handleStageChange(kind, transient) {
  syncControls();
  renderHud();
  renderShotChips();
  renderPromptView();
  if (kind === 'objects') {
    renderInspector();
    if (planView) planView.draw();
  }
  if (!transient) scheduleSave();
  else scheduleSave();
}

function scheduleSave(delay = 500) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveProject, delay);
}

function saveProject() {
  try {
    project.state = project.state;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(project));
  } catch (e) {
    if (!quotaWarned) {
      quotaWarned = true;
      toast('브라우저 저장 공간이 부족합니다. JSON 내보내기로 백업하세요.');
    }
  }
}

function syncControls() {
  const c = project.state.camera;
  const l = project.state.light;
  const set = (id, val, text) => {
    const el = $('#' + id);
    if (el) el.value = val;
    const b = $('#v' + id.slice(1));
    if (b) b.textContent = text;
  };
  set('rHeight', c.height, `${(+c.height).toFixed(2)} m`);
  set('rTarget', c.targetY, `${(+c.targetY).toFixed(2)} m`);
  set('rDist', c.dist, `${(+c.dist).toFixed(2)} m`);
  set('rAz', c.az, `${Math.round(c.az)}°`);
  set('rRoll', c.roll, `${(+c.roll).toFixed(1)}°`);
  set('rKeyAngle', l.keyAngle, `${Math.round(l.keyAngle)}°`);
  set('rKeyHeight', l.keyHeight, `${Math.round(l.keyHeight)}°`);
  set('rKeyInt', l.keyIntensity, (+l.keyIntensity).toFixed(2));
  set('rRim', l.rim, (+l.rim).toFixed(2));
  set('rAmb', l.ambient, (+l.ambient).toFixed(2));
  $('#cKeyColor').value = l.keyColor || '#fff2df';
  $('#cBg').value = project.state.bg || '#000000';
  $('#cbGuides').checked = !!project.state.guides;
  $('#cbSafe').checked = project.state.showSafe !== false;
  $('#cbGrid').checked = !!project.state.showGrid;
  $('#cbGuideInclude').checked = !!project.state.guideInclude;
  $('#cbHideHelpers').checked = project.state.hideHelpers !== false;
  $('#rDist').max = 60;
  $$('#aspectChips [data-aspect]').forEach((b) => b.classList.toggle('on', b.dataset.aspect === project.state.aspect));
  $$('#lensRow [data-lens]').forEach((b) => b.classList.toggle('on', +b.dataset.lens === +c.lens));
}

function renderHud() {
  const spec = stage.getShotSpec ? stage.getShotSpec() : null;
  if (!spec) return;
  $('#hud').innerHTML = [
    `<span class="hud-shot">${spec.shot}</span>`,
    `<span>${spec.lens}mm</span>`,
    `<span>${spec.camHeight.toFixed(2)}m</span>`,
    `<span>${spec.tilt >= 0 ? '↓' : '↑'}${Math.abs(spec.tilt).toFixed(1)}°</span>`,
    `<span>roll ${spec.roll.toFixed(0)}°</span>`,
    `<span class="hud-ar">${spec.aspect}</span>`,
  ].join('');
  $('#camReadout').innerHTML =
    `<b>${spec.shot}</b> ${SHOT_BY_CODE[spec.shot] ? SHOT_BY_CODE[spec.shot].ko : ''} · ` +
    `수평화각 ${spec.hFov.toFixed(1)}° / 수직 ${spec.vFov.toFixed(1)}° · 프레임 세로 ${spec.span.toFixed(2)}m`;
  const sketch = project.renderMode === 'sketch';
  $('#vpBadge').textContent =
    `${spec.aspect} · ${spec.aspect === '9:16' ? '1080×1920' : '1920×1080'}${sketch ? ' · SKETCH' : ''}`;
  $$('#shotChips [data-shot]').forEach((b) => b.classList.toggle('on', b.dataset.shot === spec.shot));
  $('#vDist').value = project.state.camera.dist;
}

/* ------------------------------------------------------------------ inspector */
function renderInspector() {
  const el = $('#objInspector');
  const id = stage.selectedId;
  const obj = project.state.objects.find((o) => o.id === id);
  if (!obj) {
    el.dataset.objId = '';
    el.innerHTML = '<div class="empty">스테이지에서 오브젝트를 탭하세요</div>';
    return;
  }
  if (el.dataset.objId === obj.id) { updateInspectorValues(); return; }
  el.dataset.objId = obj.id;
  const poseRow = obj.type === 'mannequin'
    ? `<div class="pose-row">${Object.entries(POSE_LABELS).map(([k, v]) =>
        `<button class="chip sm ${obj.pose === k ? 'on' : ''}" data-pose="${k}">${v}</button>`).join('')}</div>`
    : '';
  el.innerHTML = `
    <div class="insp-head">
      <b>${TYPE_LABELS[obj.type] || obj.type}</b>
      <span class="mono">${obj.id}</span>
    </div>
    ${poseRow}
    <div class="slider">
      <label>X <b data-v="x">${obj.x.toFixed(2)}</b></label>
      <input type="range" data-k="x" min="-12" max="12" step="0.01" value="${obj.x}">
    </div>
    <div class="slider">
      <label>Z <b data-v="z">${obj.z.toFixed(2)}</b></label>
      <input type="range" data-k="z" min="-12" max="12" step="0.01" value="${obj.z}">
    </div>
    <div class="slider">
      <label>높이 <b data-v="y">${(obj.y || 0).toFixed(2)}</b></label>
      <input type="range" data-k="y" min="0" max="3" step="0.01" value="${obj.y || 0}">
    </div>
    <div class="slider">
      <label>회전 <b data-v="rot">${Math.round(obj.rot || 0)}°</b></label>
      <input type="range" data-k="rot" min="-180" max="180" step="1" value="${obj.rot || 0}">
    </div>
    <div class="slider">
      <label>${obj.type === 'mannequin' ? '키' : '크기'} <b data-v="scale">${scaleText(obj, obj.scale || 1)}</b></label>
      <input type="range" data-k="scale" min="0.4" max="4" step="0.01" value="${obj.scale || 1}">
    </div>
    <div class="insp-actions">
      <button class="btn ghost xs" data-act="dup">복제</button>
      <button class="btn ghost xs danger" data-act="del">삭제</button>
    </div>`;
  el.querySelectorAll('input[data-k]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const k = inp.dataset.k;
      const patch = { [k]: parseFloat(inp.value) };
      stage.updateObject(obj.id, patch);
      const b = el.querySelector(`[data-v="${k}"]`);
      if (b) b.textContent = k === 'rot' ? `${Math.round(patch[k])}°` : k === 'scale' ? scaleText(obj, patch[k]) : patch[k].toFixed(2);
    });
  });
  el.querySelectorAll('[data-pose]').forEach((b) => {
    b.addEventListener('click', () => {
      stage.updateObject(obj.id, { pose: b.dataset.pose });
      el.querySelectorAll('[data-pose]').forEach((x) => x.classList.toggle('on', x === b));
    });
  });
  const dup = el.querySelector('[data-act="dup"]');
  if (dup) dup.addEventListener('click', () => { stage.duplicateObject(obj.id); });
  const del = el.querySelector('[data-act="del"]');
  if (del) del.addEventListener('click', () => { stage.removeObject(obj.id); });
}

function updateInspectorValues() {
  const el = $('#objInspector');
  const obj = project.state.objects.find((o) => o.id === stage.selectedId);
  if (!obj) return;
  el.querySelectorAll('input[data-k]').forEach((inp) => {
    const k = inp.dataset.k;
    const v = k === 'y' ? obj.y || 0 : obj[k];
    inp.value = v;
    const b = el.querySelector(`[data-v="${k}"]`);
    if (b) b.textContent = k === 'rot' ? `${Math.round(v)}°` : k === 'scale' ? scaleText(obj, +v) : (+v).toFixed(2);
  });
}

function scaleText(obj, v) {
  return obj && obj.type === 'mannequin' ? `${(v * 1.75).toFixed(2)}m` : `${v.toFixed(2)}×`;
}

/* ----------------------------------------------------------------- cut list */
function getSelectedCut() {
  return project.cuts.find((c) => c.id === selectedCutId) || null;
}

function specFor(state) {
  if (!state) return null;
  const c = state.camera;
  const a = state.aspect === '16:9' ? 16 / 9 : 9 / 16;
  const halfLong = Math.atan(18 / c.lens);
  const vf = a >= 1 ? 2 * Math.atan(Math.tan(halfLong) / a) : 2 * halfLong;
  const hf = 2 * Math.atan(Math.tan(vf / 2) * a);
  const span = 2 * c.dist * Math.tan(vf / 2);
  const shot = shotFromSpan(span);
  return {
    shot,
    shotKo: (SHOT_BY_CODE[shot] || {}).ko || shot,
    lens: c.lens,
    camHeight: c.height,
    targetY: c.targetY,
    tilt: Math.atan2(c.height - c.targetY, Math.max(0.001, c.dist)) / DEG,
    roll: c.roll,
    dist: c.dist,
    az: c.az,
    aspect: state.aspect,
    hFov: hf / DEG,
    vFov: vf / DEG,
    span,
  };
}

function renderCutList() {
  const list = $('#cutList');
  $('#cutCount').textContent = project.cuts.length;
  $('#mCutCount').textContent = project.cuts.length;
  renderSampleBadges();
  if (!project.cuts.length) {
    list.innerHTML = '<div class="empty">컷이 없습니다. 위의 <b>+ 컷</b> 또는 <b>이 구도 저장</b>으로 시작하세요.</div>';
    return;
  }
  list.innerHTML = project.cuts.map((cut, i) => {
    const spec = cut.spec || specFor(cut.state);
    const img = cut.image
      ? `<img src="${cut.image}" alt="${esc(cut.label)}" loading="lazy">`
      : `<div class="noimg">${cut.label}</div>`;
    return `<button class="cut-card ${cut.id === selectedCutId ? 'on' : ''}" data-id="${cut.id}">
      <div class="thumb">${img}</div>
      <div class="cut-meta">
        <div class="cut-top"><span class="clabel">${esc(cut.label)}</span>${cut.sample ? '<span class="badge-sample xs">예시</span>' : ''}<span class="cdur">${(+cut.seconds || 0).toFixed(1)}s</span></div>
        <div class="ctitle">${esc(cut.title || '')}</div>
        <div class="cspec">${spec ? `${spec.shot} · ${spec.lens}mm · ${spec.camHeight.toFixed(2)}m` : ''}</div>
      </div>
    </button>`;
  }).join('');
  list.querySelectorAll('[data-id]').forEach((b) => {
    b.addEventListener('click', () => selectCut(b.dataset.id));
  });
}

/* ------------------------------------------------------------- sample badge */
const SAMPLE_NAME = 'SWITCH LIP — 27s';

function renderSampleBadges() {
  const on = project.sample === true;
  const top = $('#sampleBadge');
  if (top) top.hidden = !on;
  const head = $('#sampleHead');
  if (head) {
    head.hidden = !on;
    if (on) head.textContent = `예시 · ${project.name || SAMPLE_NAME} · 확정 정본이 아닌 샘플 구도`;
  }
  document.title = on
    ? `[예시] ${project.name || SAMPLE_NAME} — 2089 Storyboard Studio`
    : `${project.name || '2089 Storyboard Studio'} — 2089 Storyboard Studio`;
}

/* renaming the built-in demo turns it into the user's own project (badge off) */
function releaseSample() {
  if (project.sample !== true) return;
  project.sample = false;
  (project.cuts || []).forEach((c) => { c.sample = false; });
  renderSampleBadges();
  renderCutList();
  renderFilmstrip();
  renderEditor();
}

function renderFilmstrip() {
  const strip = $('#filmstrip');
  strip.innerHTML = project.cuts.map((cut, i) => {
    const spec = cut.spec || specFor(cut.state);
    return `<button class="film ${cut.id === selectedCutId ? 'on' : ''}" data-id="${cut.id}" title="${esc(cut.title || '')}">
      ${cut.image ? `<img src="${cut.image}" alt="">` : '<span class="noimg">—</span>'}
      <span class="film-n">${esc(cut.label)}</span>
      <span class="film-s">${spec ? spec.shot : ''} ${(+cut.seconds || 0).toFixed(1)}s</span>
    </button>`;
  }).join('') + `<button class="film add" id="filmAdd">+ 컷 추가</button>`;
  strip.querySelectorAll('[data-id]').forEach((b) => b.addEventListener('click', () => selectCut(b.dataset.id)));
  const add = $('#filmAdd');
  if (add) add.addEventListener('click', () => addCut());
}

function renderEditor() {
  const el = $('#cutEditor');
  const cut = getSelectedCut();
  if (!cut) {
    el.innerHTML = '<div class="empty">컷을 선택하거나 <b>+ 컷</b>으로 추가하세요.</div>';
    return;
  }
  const spec = cut.spec || specFor(cut.state);
  const idx = project.cuts.indexOf(cut);
  el.innerHTML = `
    <div class="ed-head">
      <span class="ed-label">${esc(cut.label)}</span>${cut.sample ? '<span class="badge-sample xs">예시</span>' : ''}
      <div class="ed-tools">
        <button class="ico" data-act="up" title="위로" ${idx === 0 ? 'disabled' : ''}>↑</button>
        <button class="ico" data-act="down" title="아래로" ${idx === project.cuts.length - 1 ? 'disabled' : ''}>↓</button>
        <button class="ico" data-act="dup" title="복제">⧉</button>
        <button class="ico danger" data-act="del" title="삭제">✕</button>
      </div>
    </div>
    <label class="field">장면 설명
      <textarea id="edTitle" rows="2">${esc(cut.title || '')}</textarea>
    </label>
    <div class="field-row">
      <label class="field">길이(초)
        <input id="edSec" type="number" step="0.1" min="0" value="${(+cut.seconds || 0).toFixed(1)}">
      </label>
      <label class="field">샷 스펙
        <input id="edSpec" type="text" readonly value="${spec ? `${spec.shot} · ${spec.lens}mm · ${spec.camHeight.toFixed(2)}m` : ''}">
      </label>
    </div>
    <label class="field">대사 / SFX
      <textarea id="edDialogue" rows="2">${esc(cut.dialogue || '')}</textarea>
    </label>
    <div class="ed-actions">
      <button class="btn accent sm" id="edSave">현재 구도로 저장</button>
      <button class="btn ghost sm" id="edPng">PNG</button>
      <button class="btn ghost sm" id="edPrompt">프롬프트 복사</button>
    </div>
    ${spec ? `<div class="ed-spec">${shotLine(cut.state, spec)}</div>` : ''}`;

  $('#edTitle').addEventListener('input', (e) => {
    cut.title = e.target.value;
    renderCutList(); renderFilmstrip(); scheduleSave();
  });
  $('#edSec').addEventListener('input', (e) => {
    cut.seconds = Math.max(0, parseFloat(e.target.value) || 0);
    renderCutList(); renderFilmstrip(); scheduleSave();
  });
  $('#edDialogue').addEventListener('input', (e) => {
    cut.dialogue = e.target.value;
    scheduleSave();
  });
  $('#edSave').addEventListener('click', () => saveCurrentView(cut.id));
  $('#edPng').addEventListener('click', () => downloadCutPng(cut));
  $('#edPrompt').addEventListener('click', () => {
    const s = cut.spec || specFor(cut.state);
    copyText(buildPrompt(cut.state, s, promptOpts()));
    toast('이 컷의 프롬프트를 복사했습니다');
  });
  el.querySelectorAll('[data-act]').forEach((b) => {
    b.addEventListener('click', () => {
      const act = b.dataset.act;
      if (act === 'up' && idx > 0) moveCut(idx, idx - 1);
      if (act === 'down' && idx < project.cuts.length - 1) moveCut(idx, idx + 1);
      if (act === 'dup') duplicateCut(cut);
      if (act === 'del') deleteCut(cut);
    });
  });
}

function selectCut(id) {
  const cut = project.cuts.find((c) => c.id === id);
  if (!cut) return;
  if (selectedCutId && selectedCutId !== id && stage.state && lastLoadedJSON && JSON.stringify(project.state) !== lastLoadedJSON) {
    if (!confirm('스테이지의 현재 구도가 저장되지 않았습니다.\n저장하지 않고 이동할까요?\n\n(저장하려면 [취소] 후 "이 구도 저장")')) return;
  }
  selectedCutId = id;
  if (cut.state) {
    project.state = deepClone(cut.state);
    project.state.guides = project.state.guides !== false;
    stage.setState(project.state);
    lastLoadedJSON = JSON.stringify(project.state);
  }
  renderAll();
  scheduleSave();
}

function moveCut(from, to) {
  const [c] = project.cuts.splice(from, 1);
  project.cuts.splice(to, 0, c);
  renumber();
  renderAll(); scheduleSave();
}

function renumber() {
  project.cuts.forEach((c, i) => { c.label = 'C' + (i + 1); });
}

function addCut() {
  const n = project.cuts.length + 1;
  const spec = stage.getShotSpec();
  const cut = {
    id: uid('cut'),
    label: 'C' + n,
    title: '',
    seconds: 3.0,
    dialogue: '',
    image: null,
    spec,
    state: deepClone(project.state),
  };
  project.cuts.push(cut);
  selectedCutId = cut.id;
  lastLoadedJSON = JSON.stringify(project.state);
  renderAll(); scheduleSave();
  $('#edTitle') && $('#edTitle').focus();
  toast(`${cut.label} 추가됨 — "이 구도 저장"으로 썸네일을 잡으세요`);
}

function duplicateCut(cut) {
  const copy = deepClone(cut);
  copy.id = uid('cut');
  copy.title = (cut.title || '') + ' (복제)';
  project.cuts.splice(project.cuts.indexOf(cut) + 1, 0, copy);
  renumber();
  renderAll(); scheduleSave();
}

function deleteCut(cut) {
  if (!confirm(`${cut.label} 컷을 삭제할까요?`)) return;
  project.cuts = project.cuts.filter((c) => c.id !== cut.id);
  fullShots.delete(cut.id);
  if (selectedCutId === cut.id) selectedCutId = project.cuts[0] ? project.cuts[0].id : null;
  renumber();
  renderAll(); scheduleSave();
}

/* --------------------------------------------------------------- capture */
function shrink(url, maxW, q) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, maxW / img.width);
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.width * s));
      c.height = Math.max(1, Math.round(img.height * s));
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, c.width, c.height);
      try { resolve(c.toDataURL('image/jpeg', q)); } catch (e) { resolve(url); }
    };
    img.onerror = () => resolve(url);
    img.src = url;
  });
}

async function saveCurrentView(cutId) {
  let cut = project.cuts.find((c) => c.id === cutId) || getSelectedCut();
  if (!cut) {
    cut = {
      id: uid('cut'), label: 'C' + (project.cuts.length + 1), title: '', seconds: 3.0,
      dialogue: '', image: null, spec: null, state: null,
    };
    project.cuts.push(cut);
  }
  toast(stage.renderMode === 'sketch' ? '스케치로 캡처하는 중…' : '구도를 캡처하는 중…');
  const shot = stage.capturePng();
  const thumb = await shrink(shot.url, 900, 0.86);
  cut.state = deepClone(project.state);
  cut.spec = stage.getShotSpec();
  cut.image = thumb;
  cut.imageMode = shot.mode || stage.renderMode;
  fullShots.set(cut.id, { ...shot, mode: cut.imageMode });
  selectedCutId = cut.id;
  lastLoadedJSON = JSON.stringify(project.state);
  renderAll(); scheduleSave(200);
  toast(`${cut.label} 저장 완료 · ${shot.width}×${shot.height} ${cut.imageMode === 'sketch' ? '스케치 ' : ''}PNG`);
}

function cutFileName(cut) {
  const full = fullShots.get(cut.id);
  const mode = (full && full.mode) || cut.imageMode || 'real';
  return `2089_${cut.label}${mode === 'sketch' ? '_sketch' : ''}.png`;
}

function downloadCutPng(cut) {
  const full = fullShots.get(cut.id);
  if (full) {
    downloadUrl(full.url, cutFileName(cut));
    return;
  }
  if (cut.image) {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = img.width; c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      downloadUrl(c.toDataURL('image/png'), cutFileName(cut));
    };
    img.src = cut.image;
    return;
  }
  toast('이 컷에는 저장된 이미지가 없습니다');
}

function downloadUrl(url, name) {
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/* ----------------------------------------------------------------- prompt */
function promptOpts() {
  return {
    set: $('#cbPromptSet').checked,
    neg: $('#cbPromptNeg').checked,
    mode: project.renderMode === 'sketch' ? 'sketch' : 'real',
  };
}

let promptRaf = null;
function renderPromptView() {
  if (promptRaf) return;
  promptRaf = requestAnimationFrame(() => {
    promptRaf = null;
    const spec = stage.getShotSpec ? stage.getShotSpec() : null;
    if (!spec) return;
    $('#promptBody').textContent = buildPrompt(project.state, spec, promptOpts());
  });
}

function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    navigator.clipboard.writeText(text).catch(() => fallbackCopy(text));
  } else fallbackCopy(text);
}

function fallbackCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand('copy'); } catch (e) { /* noop */ }
  ta.remove();
}

/* -------------------------------------------------------------------- print */
function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}

function tc(sec) {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${String(m).padStart(2, '0')}:${r.toFixed(1).padStart(4, '0')}`;
}

function buildPrintHtml() {
  const cuts = project.cuts;
  const total = cuts.reduce((s, c) => s + (+c.seconds || 0), 0);
  let acc = 0;
  const rows = cuts.map((c, i) => {
    const spec = c.spec || specFor(c.state);
    const start = acc;
    acc += +c.seconds || 0;
    const tilt = spec ? (Math.abs(spec.tilt) < 0.5 ? 'eye' : `${spec.tilt > 0 ? '↓' : '↑'}${Math.abs(spec.tilt).toFixed(0)}°`) : '';
    return `<tr>
      <td class="c-no"><b>${esc(c.label)}</b>${c.sample ? '<em class="ps-sample-chip">예시</em>' : ''}<span>${i + 1}</span></td>
      <td class="c-img">${c.image ? `<img src="${c.image}" alt="">` : '<div class="ph">NO FRAME</div>'}</td>
      <td class="c-spec">
        ${spec ? `<b>${spec.shot}</b> ${spec.shotKo}<br>${spec.lens}mm · ${spec.camHeight.toFixed(2)}m<br>tilt ${tilt} · roll ${spec.roll.toFixed(0)}°<br>dist ${spec.dist.toFixed(2)}m` : ''}
      </td>
      <td class="c-desc"><div class="t">${esc(c.title || '')}</div></td>
      <td class="c-dlg">${esc(c.dialogue || '').replace(/\n/g, '<br>')}</td>
      <td class="c-tc">${tc(start)}<br><b>${(+c.seconds || 0).toFixed(1)}s</b></td>
    </tr>`;
  }).join('');
  return `<div class="ps-page">
    <header class="ps-head">
      <div class="ps-left">
        <div class="ps-brand">${esc(project.brand || 'THERE IS NO. 2089')}</div>
        <h1>${esc(project.name || 'STORYBOARD')}</h1>
      </div>
      <div class="ps-right">
        ${project.sample ? '<div class="ps-sample">예시 · 기본 탑재 샘플 (확정 정본 아님)</div>' : ''}
        <div>${cuts.length} CUTS · ${total.toFixed(1)}s · ${project.state.aspect}</div>
        <div>${new Date().toLocaleDateString('ko-KR')} · 2089 STORYBOARD STUDIO</div>
      </div>
    </header>
    <table>
      <colgroup><col style="width:7.5%"><col style="width:17%"><col style="width:14%"><col><col><col style="width:8%"></colgroup>
      <thead><tr><th>#</th><th>FRAME</th><th>SHOT</th><th>SCENE / ACTION</th><th>DIALOGUE · SFX</th><th>TC</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="6" class="ph">컷이 없습니다</td></tr>'}</tbody>
    </table>
    <footer class="ps-foot"><span>2089 STORYBOARD STUDIO</span><span>${esc(project.name || '')} · ${total.toFixed(1)}s</span></footer>
  </div>`;
}

function openPrint() {
  const html = buildPrintHtml();
  $('#printSheet').innerHTML = html;
  $('#printPreview').innerHTML = html;
  const total = project.cuts.reduce((s, c) => s + (+c.seconds || 0), 0);
  $('#printMeta').textContent = `${project.sample ? '예시 프로젝트 · ' : ''}${project.cuts.length}컷 · ${total.toFixed(1)}s`;
  $('#printModal').hidden = false;
  document.body.classList.add('modal-open');
}

function closePrint() {
  $('#printModal').hidden = true;
  document.body.classList.remove('modal-open');
}

/* --------------------------------------------------------------------- io */
function exportJson() {
  const data = JSON.stringify(project, null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `2089_storyboard_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  toast('JSON을 내보냈습니다');
}

function importJson(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const p = JSON.parse(String(reader.result));
      if (!p || !Array.isArray(p.cuts)) throw new Error('형식 오류');
      project = p;
      project.state = Object.assign(defaultState(), project.state || {});
      renumber();
      selectedCutId = project.cuts[0] ? project.cuts[0].id : null;
      if (project.cuts[0] && project.cuts[0].state) {
        project.state = deepClone(project.cuts[0].state);
      }
      stage.setState(project.state);
      applyRenderMode(p.renderMode || 'real', { silent: true });
      $('#projectName').value = project.name || '';
      renderAll();
      saveProject();
      toast(`불러왔습니다 · ${project.cuts.length}컷`);
    } catch (e) {
      toast('불러오기 실패: JSON 형식이 아닙니다');
    }
  };
  reader.readAsText(file);
}

/* ------------------------------------------------------------------- toast */
let toastTimer = null;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ------------------------------------------------------------------ render */
function renderAll() {
  renderSampleBadges();
  renderCutList();
  renderFilmstrip();
  renderEditor();
  syncControls();
  renderHud();
  renderShotChips();
  renderInspector();
  renderPromptView();
  if (planView) planView.draw();
}

/* -------------------------------------------------------------------- tabs */
function setView(name) {
  $$('.viewtabs [data-view]').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === 'view' + name.charAt(0).toUpperCase() + name.slice(1)));
  if (name === 'plan') requestAnimationFrame(() => planView.resize());
  if (name === '3d') requestAnimationFrame(() => stage.layout());
}

function setTab(name) {
  $('#app').dataset.tab = name;
  $$('#mobileNav [data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  if (name === '3d' || name === 'plan' || name === 'prompt') setView(name);
  else {
    // desktop: switching to cuts/tools should still keep a sensible main view
    if (name === 'cuts') renderCutList();
  }
  requestAnimationFrame(() => {
    if (name === 'plan') planView.resize();
    if (name === '3d') stage.layout();
  });
}

/* -------------------------------------------------------------------- init */
function bindSliders() {
  const bind = (id, fn) => {
    const el = $('#' + id);
    el.addEventListener('input', () => {
      fn(parseFloat(el.value));
      stage.applyCamera();
      stage.applyLight();
      handleStageChange('camera');
    });
  };
  bind('rHeight', (v) => { project.state.camera.height = v; });
  bind('rTarget', (v) => { project.state.camera.targetY = v; });
  bind('rDist', (v) => { project.state.camera.dist = v; });
  bind('rAz', (v) => { project.state.camera.az = v; });
  bind('rRoll', (v) => { project.state.camera.roll = v; });
  bind('rKeyAngle', (v) => { project.state.light.keyAngle = v; });
  bind('rKeyHeight', (v) => { project.state.light.keyHeight = v; });
  bind('rKeyInt', (v) => { project.state.light.keyIntensity = v; });
  bind('rRim', (v) => { project.state.light.rim = v; });
  bind('rAmb', (v) => { project.state.light.ambient = v; });
  $('#cKeyColor').addEventListener('input', (e) => {
    project.state.light.keyColor = e.target.value;
    stage.applyLight();
  });
  $('#cBg').addEventListener('input', (e) => {
    project.state.bg = e.target.value;
    stage.applyEnvironment();
    stage.applyLight();
    handleStageChange('bg');
  });
  $('#bgSwatches').querySelectorAll('[data-bg]').forEach((b) => {
    b.addEventListener('click', () => {
      project.state.bg = b.dataset.bg;
      stage.applyEnvironment();
      allowedBackgroundSync();
      handleStageChange('bg');
    });
  });
}

function allowedBackgroundSync() {
  $('#cBg').value = project.state.bg;
}

function bindToggles() {
  $('#cbGuides').addEventListener('change', (e) => {
    project.state.guides = e.target.checked;
    stage.drawGuides();
    scheduleSave();
  });
  $('#cbSafe').addEventListener('change', (e) => {
    project.state.showSafe = e.target.checked;
    stage.drawGuides();
    scheduleSave();
  });
  $('#cbGrid').addEventListener('change', (e) => {
    project.state.showGrid = e.target.checked;
    stage.applyEnvironment();
    scheduleSave();
  });
  $('#cbGuideInclude').addEventListener('change', (e) => {
    project.state.guideInclude = e.target.checked;
    scheduleSave();
  });
  $('#cbHideHelpers').addEventListener('change', (e) => {
    project.state.hideHelpers = e.target.checked;
    scheduleSave();
  });
  $('#cbPromptSet').addEventListener('change', renderPromptView);
  $('#cbPromptNeg').addEventListener('change', renderPromptView);
  $$('#aspectChips [data-aspect]').forEach((b) => {
    b.addEventListener('click', () => {
      project.state.aspect = b.dataset.aspect;
      stage.layout();
      stage.applyCamera();
      handleStageChange('aspect');
      syncControls();
    });
  });
}

function newProject() {
  if (!confirm('새 프로젝트를 시작할까요? 현재 작업은 이 브라우저 저장에서 지워집니다.\n(먼저 JSON으로 내보내 두는 것을 권합니다.)')) return;
  project = {
    version: 1,
    name: '새 프로젝트',
    brand: 'THERE IS NO. 2089',
    createdAt: new Date().toISOString(),
    cuts: [],
    renderMode: stage.renderMode,
    state: defaultState(),
  };
  selectedCutId = null;
  lastLoadedJSON = JSON.stringify(project.state);
  stage.state = project.state;
  stage.selectedId = null;
  stage.setState(project.state);
  $('#projectName').value = project.name;
  renderAll();
  saveProject();
  toast('새 프로젝트를 시작했습니다');
}

function bindMain() {  $$('.viewtabs [data-view]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.view)));
  $$('#modeSeg [data-mode]').forEach((b) => b.addEventListener('click', () => applyRenderMode(b.dataset.mode)));
  $$('#mobileNav [data-tab]').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab)));
  $$('[data-add]').forEach((b) => b.addEventListener('click', () => stage.addObject(b.dataset.add)));
  $('#btnSaveCut').addEventListener('click', () => saveCurrentView(selectedCutId));
  $('#btnAddCut').addEventListener('click', () => addCut());
  $('#btnPrint').addEventListener('click', openPrint);
  $('#btnHelp').addEventListener('click', () => {
    $('#helpModal').hidden = false;
    document.body.classList.add('modal-open');
  });
  $('#btnCloseHelp').addEventListener('click', () => {
    $('#helpModal').hidden = true;
    document.body.classList.remove('modal-open');
  });
  $('#helpModal').addEventListener('click', (e) => {
    if (e.target.id === 'helpModal') {
      $('#helpModal').hidden = true;
      document.body.classList.remove('modal-open');
    }
  });
  $('#btnClosePrint').addEventListener('click', closePrint);
  $('#btnDoPrint').addEventListener('click', () => window.print());
  $('#btnExport').addEventListener('click', exportJson);
  $('#btnImport').addEventListener('click', () => $('#fileInput').click());
  if ($('#mExport')) $('#mExport').addEventListener('click', exportJson);
  if ($('#mImport')) $('#mImport').addEventListener('click', () => $('#fileInput').click());
  if ($('#mNew')) $('#mNew').addEventListener('click', newProject);
  $('#fileInput').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (f) importJson(f);
    e.target.value = '';
  });
  $('#btnCopyPrompt').addEventListener('click', () => {
    copyText($('#promptBody').textContent || '');
    toast('프롬프트를 복사했습니다');
  });
  $('#btnNew').addEventListener('click', newProject);
  $('#projectName').addEventListener('input', (e) => {
    project.name = e.target.value;
    if (project.sample === true && project.name.trim() && project.name !== SAMPLE_NAME) releaseSample();
    renderSampleBadges();
    scheduleSave();
  });
  $('#printModal').addEventListener('click', (e) => {
    if (e.target.id === 'printModal') closePrint();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('#printModal').hidden) closePrint();
    if (e.key === 'Escape' && !$('#helpModal').hidden) {
      $('#helpModal').hidden = true;
      document.body.classList.remove('modal-open');
    }
  });
}

renderLensRow();
bindSliders();
bindToggles();
bindMain();
$('#projectName').value = project.name || '';
if (project.cuts[0] && project.cuts[0].state) {
  lastLoadedJSON = JSON.stringify(project.state);
}
renderAll();
setView('3d');
applyRenderMode(project.renderMode === 'sketch' ? 'sketch' : 'real', { silent: true });
requestAnimationFrame(() => { stage.layout(); planView.resize(); });

/* expose for debugging in the console */
window.__studio = { get project() { return project; }, stage, planView };

/* first visit: render a thumbnail for every example cut so the sheet is not empty */
async function seedExampleThumbs() {
  if (stored) return;
  const boot = $('#boot');
  const total = project.cuts.length;
  boot.hidden = false;
  const keepState = project.state;
  const keepCut = selectedCutId;
  const t0 = performance.now();
  let n = 0;
  try {
    for (const cut of project.cuts) {
      if (!cut.state) continue;
      if (performance.now() - t0 > 20000) break;
      n += 1;
      $('#bootTxt').textContent = `예시 컷 준비 중 ${n} / ${total}`;
      $('#bootBar').style.width = `${Math.round((n / total) * 100)}%`;
      stage.state = deepClone(cut.state);
      stage.rebuildObjects();
      stage.applyEnvironment();
      stage.applyCamera();
      stage.applyLight();
      stage.layout();
      await new Promise((r) => setTimeout(r, 16));
      try {
        const shot = stage.capturePng({ width: 720 });
        cut.image = await shrink(shot.url, 640, 0.82);
        cut.spec = stage.getShotSpec();
      } catch (e) { /* capture is a nicety */ }
    }
  } catch (e) {
    /* a failed seed must never leave the boot overlay up */
  } finally {
    project.state = keepState;
    stage.setState(project.state);
    selectedCutId = keepCut;
    renderAll();
    saveProject();
    boot.hidden = true;
  }
}

if (!stored) setTimeout(seedExampleThumbs, 500);
