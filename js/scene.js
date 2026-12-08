// three.js view: the head, the floor grid and one draggable orb per sound.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from 'three/addons/renderers/CSS2DRenderer.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildHead } from './head.js';

export const FLOOR_Y = -1.1;
export const MAX_RADIUS = 9;
export const MAX_HEIGHT = 5;
const MIN_DIST = 0.35;
const TARGET = new THREE.Vector3(0, -0.15, 0);

const VIEWS = {
  perspective: [3.4, 2.4, 4.4],
  top: [0, 10, 0.01],
  behind: [0, 0.7, 5.4],
  side: [5.8, 0.4, 0],
};

/** Keeps a position inside the room and out of the head. Mutates and returns p. */
export function clampPosition(p) {
  const h = Math.hypot(p.x, p.z);
  if (h > MAX_RADIUS) { p.x *= MAX_RADIUS / h; p.z *= MAX_RADIUS / h; }
  p.y = Math.min(MAX_HEIGHT, Math.max(FLOOR_Y + 0.08, p.y));
  const d = p.length();
  if (d < MIN_DIST) {
    if (d < 1e-6) p.set(0, 0, -MIN_DIST);
    else p.multiplyScalar(MIN_DIST / d);
  }
  return p;
}

export class SceneView {
  constructor(container) {
    this.container = container;
    this.onSelect = () => {};
    this.onDragStart = () => {};
    this.onDrag = () => {};
    this.onDragEnd = () => {};
    this.heightMode = false;
    this.items = new Map();
    this.selectedId = null;
    this.drag = null;
    this.down = null;
    this.camTween = null;

    const renderer = (this.renderer = new THREE.WebGLRenderer({ antialias: true }));
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.domElement.className = 'gl';
    container.appendChild(renderer.domElement);

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.domElement.className = 'labels';
    container.appendChild(this.labelRenderer.domElement);

    const scene = (this.scene = new THREE.Scene());
    scene.background = new THREE.Color(0x0a0d16);
    scene.fog = new THREE.Fog(0x0a0d16, 14, 32);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.05, 100);
    this.camera.position.set(...VIEWS.perspective);

    // Our pointerdown listener is registered in the capture phase so it runs before OrbitControls'
    // and can disable the controls when the user grabs a sound.
    const el = renderer.domElement;
    el.addEventListener('pointerdown', (e) => this._down(e), { capture: true });
    el.addEventListener('pointermove', (e) => this._move(e));
    el.addEventListener('pointerup', (e) => this._up(e));
    el.addEventListener('pointercancel', (e) => this._up(e));

    const controls = (this.controls = new OrbitControls(this.camera, el));
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 1.2;
    controls.maxDistance = 22;
    controls.maxPolarAngle = Math.PI * 0.49;
    controls.target.copy(TARGET);

    // soft studio reflections so the head's materials read as 3D forms
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.35;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;

    scene.add(new THREE.HemisphereLight(0xbfd4ff, 0x1a1030, 1.0));
    const key = new THREE.DirectionalLight(0xffffff, 1.8);
    key.position.set(3, 6, 4);
    scene.add(key);
    const rim = new THREE.DirectionalLight(0x8f6cff, 1.2);
    rim.position.set(-4, 2, -5);
    scene.add(rim);

    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.haloTex = makeHaloTexture();

    this._buildFloor();
    this._buildHead();

    new ResizeObserver(() => this._resize()).observe(container);
    this._resize();
  }

  // ---------- environment ----------

  _buildFloor() {
    const g = new THREE.Group();
    g.position.y = FLOOR_Y;
    this.scene.add(g);

    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(MAX_RADIUS + 0.8, 96),
      new THREE.MeshStandardMaterial({ color: 0x0e1324, roughness: 1 }),
    );
    disc.rotation.x = -Math.PI / 2;
    g.add(disc);

    const polar = new THREE.PolarGridHelper(MAX_RADIUS, 16, MAX_RADIUS, 96, 0x2b3658, 0x1a2238);
    polar.position.y = 0.002;
    g.add(polar);

    const label = (text, x, z, cls = 'floor-label') => {
      const d = document.createElement('div');
      d.className = cls;
      d.textContent = text;
      const o = new CSS2DObject(d);
      o.position.set(x, 0.01, z);
      g.add(o);
    };
    const r = MAX_RADIUS + 0.4;
    label('FRONT', 0, -r);
    label('BACK', 0, r);
    label('LEFT', -r, 0);
    label('RIGHT', r, 0);
    for (const m of [1, 2, 4, 8]) {
      label(`${m} m`, m * 0.7071, -m * 0.7071, 'floor-label dist');
    }
  }

  _buildHead() {
    this.head = buildHead(FLOOR_Y);
    this.scene.add(this.head);
  }

  setHeadYaw(deg) {
    this.head.rotation.y = (-deg * Math.PI) / 180;
  }

  // ---------- sound orbs ----------

  addSource(s) {
    const color = new THREE.Color(s.color);
    const group = new THREE.Group();

    const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.55, roughness: 0.35 });
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.11, 32, 20), mat);
    group.add(ball);

    // larger invisible sphere = easier to grab, especially on touch screens
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.24, 12, 8), new THREE.MeshBasicMaterial({ visible: false }));
    hit.userData.id = s.id;
    group.add(hit);

    const halo = new THREE.Sprite(new THREE.SpriteMaterial({
      map: this.haloTex, color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.75,
    }));
    halo.scale.setScalar(0.6);
    group.add(halo);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.17, 0.192, 48),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.9, side: THREE.DoubleSide, depthTest: false }),
    );
    ring.visible = false;
    ring.renderOrder = 10;
    group.add(ring);

    const labelEl = document.createElement('div');
    labelEl.className = 'src-label';
    labelEl.textContent = s.name;
    const label = new CSS2DObject(labelEl);
    label.position.set(0, 0.2, 0);
    group.add(label);

    const stem = makeLine(new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.45 }));
    const ray = makeLine(new THREE.LineDashedMaterial({ color, transparent: true, opacity: 0.3, dashSize: 0.07, gapSize: 0.06 }));

    const shadow = new THREE.Mesh(
      new THREE.CircleGeometry(0.12, 32),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.35, depthWrite: false }),
    );
    shadow.rotation.x = -Math.PI / 2;

    this.scene.add(group, stem, ray, shadow);
    this.items.set(s.id, { group, ball, mat, hit, halo, ring, label, labelEl, stem, ray, shadow });
    this.updateSource(s, 0);
  }

  removeSource(id) {
    const it = this.items.get(id);
    if (!it) return;
    this.scene.remove(it.group, it.stem, it.ray, it.shadow);
    it.labelEl.remove();
    for (const obj of [it.ball, it.hit, it.ring, it.stem, it.ray, it.shadow]) {
      obj.geometry.dispose();
      obj.material.dispose();
    }
    it.halo.material.dispose();
    this.items.delete(id);
  }

  restyleSource(s) {
    const it = this.items.get(s.id);
    if (!it) return;
    const c = new THREE.Color(s.color);
    it.mat.color.copy(c);
    it.mat.emissive.copy(c);
    for (const o of [it.halo, it.stem, it.ray, it.shadow]) o.material.color.copy(c);
    it.labelEl.textContent = s.name;
  }

  setSelected(id) {
    this.selectedId = id;
    for (const [sid, it] of this.items) {
      const sel = sid === id;
      it.ring.visible = sel;
      it.ray.material.opacity = sel ? 0.75 : 0.25;
      it.labelEl.classList.toggle('sel', sel);
    }
  }

  updateSource(s, level) {
    const it = this.items.get(s.id);
    if (!it) return;
    const p = s.pos;
    it.group.position.copy(p);

    setLine(it.stem, p.x, p.y, p.z, p.x, FLOOR_Y, p.z);
    setLine(it.ray, p.x, p.y, p.z, 0, 0, 0);
    it.ray.computeLineDistances();
    it.shadow.position.set(p.x, FLOOR_Y + 0.003, p.z);

    const lv = Math.min(1, level * 4);
    it.ball.scale.setScalar(1 + lv * 0.5);
    it.halo.scale.setScalar(0.5 + lv * 1.3);
    it.halo.material.opacity = 0.45 + lv * 0.5;
    it.mat.emissiveIntensity = 0.45 + lv * 0.9;
    it.labelEl.style.opacity = s.silent ? 0.45 : 1;
    if (it.ring.visible) it.ring.quaternion.copy(this.camera.quaternion);
  }

  // ---------- camera ----------

  setView(name) {
    const to = VIEWS[name];
    if (!to) return;
    this.camTween = {
      from: this.camera.position.clone(),
      to: new THREE.Vector3(...to),
      fromT: this.controls.target.clone(),
      t: 0,
    };
  }

  render(dt) {
    if (this.camTween) {
      const tw = this.camTween;
      tw.t = Math.min(1, tw.t + dt / 0.7);
      const e = tw.t < 0.5 ? 4 * tw.t ** 3 : 1 - (-2 * tw.t + 2) ** 3 / 2;
      this.camera.position.lerpVectors(tw.from, tw.to, e);
      this.controls.target.lerpVectors(tw.fromT, TARGET, e);
      if (tw.t >= 1) this.camTween = null;
    }
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
    this.labelRenderer.render(this.scene, this.camera);
  }

  _resize() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    this.renderer.setSize(w, h, false);
    this.labelRenderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // ---------- pointer interaction ----------

  _castFrom(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
  }

  _pick() {
    const targets = [...this.items.values()].map((it) => it.hit);
    const hits = this.raycaster.intersectObjects(targets, false);
    return hits.length ? hits[0].object.userData.id : null;
  }

  _down(e) {
    if (e.button !== 0) return;
    this._castFrom(e);
    const id = this._pick();
    if (id == null) {
      this.down = { x: e.clientX, y: e.clientY };
      return;
    }
    this.controls.enabled = false;
    this.camTween = null;

    const pos = this.items.get(id).group.position.clone();
    const vertical = e.shiftKey || this.heightMode;
    const plane = new THREE.Plane();
    if (vertical) {
      const n = new THREE.Vector3();
      this.camera.getWorldDirection(n);
      n.y = 0;
      if (n.lengthSq() < 1e-6) n.set(0, 0, 1);
      plane.setFromNormalAndCoplanarPoint(n.normalize(), pos);
    } else {
      plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), pos);
    }
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(plane, hit)) hit.copy(pos);

    this.drag = { id, plane, vertical, offset: pos.sub(hit) };
    this.renderer.domElement.setPointerCapture(e.pointerId);
    this.container.classList.add('dragging');
    this.onSelect(id);
    this.onDragStart(id);
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  _move(e) {
    this._castFrom(e);
    if (!this.drag) {
      if (e.buttons === 0) this.renderer.domElement.style.cursor = this._pick() != null ? 'grab' : '';
      return;
    }
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.drag.plane, hit)) return;
    hit.add(this.drag.offset);
    const cur = this.items.get(this.drag.id).group.position;
    const p = this.drag.vertical
      ? new THREE.Vector3(cur.x, hit.y, cur.z)
      : new THREE.Vector3(hit.x, cur.y, hit.z);
    this.onDrag(this.drag.id, clampPosition(p));
  }

  _up(e) {
    if (this.drag) {
      const id = this.drag.id;
      this.drag = null;
      this.controls.enabled = true;
      this.container.classList.remove('dragging');
      if (this.renderer.domElement.hasPointerCapture(e.pointerId)) {
        this.renderer.domElement.releasePointerCapture(e.pointerId);
      }
      this.onDragEnd(id);
    } else if (this.down) {
      const moved = Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y);
      this.down = null;
      if (moved < 5 && e.type === 'pointerup') {
        this._castFrom(e);
        if (this._pick() == null) this.onSelect(null);
      }
    }
  }
}

function makeLine(material) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6), 3));
  const line = new THREE.Line(geo, material);
  line.frustumCulled = false;
  return line;
}

function setLine(line, ax, ay, az, bx, by, bz) {
  const a = line.geometry.attributes.position;
  a.setXYZ(0, ax, ay, az);
  a.setXYZ(1, bx, by, bz);
  a.needsUpdate = true;
}

function makeHaloTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,0.9)');
  grad.addColorStop(0.25, 'rgba(255,255,255,0.35)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
