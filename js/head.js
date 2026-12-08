// The listener: a low-poly but anatomically shaped head and bust, built procedurally (no model files needed).
// Faces -Z (forward), +Y up, centred on the origin = between the ears.

import * as THREE from 'three';

const HEAD_SCALE = 0.2;

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

const gauss = (dx, dy, sx, sy) => Math.exp(-(dx * dx) / (2 * sx * sx) - (dy * dy) / (2 * sy * sy));

/** Piecewise-linear lookup in [[y, value], ...] sorted by descending y. */
function profile(points, y) {
  if (y >= points[0][0]) return points[0][1];
  for (let i = 1; i < points.length; i++) {
    const [y1, v1] = points[i];
    if (y >= y1) {
      const [y0, v0] = points[i - 1];
      return v0 + (v1 - v0) * (y - y0) / (y1 - y0);
    }
  }
  return points[points.length - 1][1];
}

// Nose height along the centre line. The mesh has vertex rows there at y = 0.2, 0, -0.2, -0.38,
// so the bridge, tip and the tuck under the nose each land on a row.
const NOSE = [[0.36, 0], [0.2, 0.05], [0, 0.12], [-0.2, 0.23], [-0.3, 0.08], [-0.38, 0]];

/**
 * Maps a point on the unit sphere to the head surface (head units, before HEAD_SCALE).
 * Face features use the sphere's x/y on the front hemisphere (front = -Z).
 */
function shape(x, y, z) {
  const back = Math.max(0, z);
  const below = smooth(0.0, -0.95, y); // 0 above the cheeks, 1 at the chin

  let sx = 0.78, sy = 0.98, sz = 0.94;
  sz += 0.1 * back * smooth(-0.4, 0.4, y);       // rounder cranium at the back
  sx *= 1 - 0.24 * below;                        // jaw tapers in
  sz *= 1 - 0.24 * below * back;                 // no skull behind the jaw
  sy *= 1 + 0.07 * below * (1 - back);           // chin sits a little lower
  sy *= 1 - 0.05 * smooth(0.6, 1, y);            // flatter crown
  sx *= 1 + 0.05 * smooth(0.1, 0.6, y);          // fuller temples

  const X = x * sx, Y = y * sy;
  let Z = z * sz;

  const face = smooth(-0.25, -0.7, z);
  if (face > 0) {
    let d = 0;
    d -= 0.05 * smooth(-0.2, 0.5, y) * (1 - Math.min(1, Math.abs(x) * 1.4));  // flatter face plane
    d += 0.08 * gauss(x, y - 0.32, 0.42, 0.09);                                 // brow ridge
    d -= 0.11 * (gauss(x - 0.33, y - 0.15, 0.13, 0.1) + gauss(x + 0.33, y - 0.15, 0.13, 0.1)); // eye sockets
    d += profile(NOSE, y) * gauss(x, 0, 0.09, 1);                               // nose
    d += 0.06 * gauss(x, y + 0.5, 0.2, 0.07);                                 // lips
    d += 0.09 * gauss(x, y + 0.78, 0.22, 0.1);                                 // chin
    Z -= d * face;
  }
  // cheekbones
  return new THREE.Vector3(
    X + Math.sign(x) * 0.05 * gauss(Math.abs(x) - 0.55, y + 0.05, 0.16, 0.14) * face,
    Y,
    Z,
  );
}

function headGeometry() {
  // A subdivided icosahedron gives even, triangle facets; with flat shading it reads as low-poly.
  // Detail 5 splits each edge in 6, so a row of vertices runs down the centre of the face
  // (the nose bridge) with a vertex right at the nose tip.
  const geo = new THREE.IcosahedronGeometry(1, 5);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const p = shape(v.x, v.y, v.z);
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  geo.scale(HEAD_SCALE, HEAD_SCALE, HEAD_SCALE);
  geo.computeVertexNormals();
  return geo;
}

/** A point on the head surface for a direction (unit-sphere coordinates). */
function surfacePoint(x, y, z) {
  const d = new THREE.Vector3(x, y, z).normalize();
  return shape(d.x, d.y, d.z).multiplyScalar(HEAD_SCALE);
}

function lathe(points, segments) {
  return new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);
}

function contactShadowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(0,0,0,0.7)');
  grad.addColorStop(0.5, 'rgba(0,0,0,0.3)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export function buildHead(floorY) {
  const root = new THREE.Group();
  root.name = 'listener';

  const skin = new THREE.MeshStandardMaterial({ color: 0xdfe4f0, roughness: 0.75, flatShading: true });
  const cloth = new THREE.MeshStandardMaterial({ color: 0x3a4468, roughness: 0.85, flatShading: true });
  const dark = new THREE.MeshStandardMaterial({ color: 0x161c30, roughness: 0.35, flatShading: true });

  root.add(new THREE.Mesh(headGeometry(), skin));

  // eyes: small dark faceted eyes set into the sockets
  for (const sx of [-1, 1]) {
    const p = surfacePoint(0.33 * sx, 0.15, -0.93);
    const eye = new THREE.Mesh(new THREE.IcosahedronGeometry(0.019, 0), dark);
    eye.scale.set(1.1, 0.7, 0.6);
    eye.position.set(p.x, p.y, p.z - 0.004);
    root.add(eye);
  }

  // ears: flat hexagonal plates with a coloured marker (blue = left, red = right)
  for (const [side, accent] of [[-1, 0x4cc9f0], [1, 0xff5d73]]) {
    const p = surfacePoint(side, -0.02, 0.06);
    const ear = new THREE.Group();
    // a flattened, faceted ear shell: wider at the top, lobe at the bottom
    const shell = new THREE.Mesh(new THREE.IcosahedronGeometry(0.03, 1), skin);
    shell.scale.set(0.38, 1.45, 0.95);
    shell.position.set(side * 0.004, 0.004, 0.008);
    ear.add(shell);
    const lobe = new THREE.Mesh(new THREE.IcosahedronGeometry(0.013, 0), skin);
    lobe.scale.set(0.6, 1, 1);
    lobe.position.set(side * 0.003, -0.038, 0.006);
    ear.add(lobe);
    const marker = new THREE.Mesh(
      new THREE.IcosahedronGeometry(0.009, 0),
      new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.2, flatShading: true }),
    );
    marker.position.set(side * 0.012, -0.004, 0.002);
    ear.add(marker);
    ear.rotation.x = 0.15; // lean back slightly
    ear.position.set(p.x, p.y, p.z);
    root.add(ear);
  }

  // neck and bust, lathed with few segments so they stay faceted
  const neck = new THREE.Mesh(lathe([[0.0, -0.06], [0.07, -0.08], [0.075, -0.27], [0.0, -0.27]], 8), skin);
  neck.scale.z = 0.85;
  neck.position.z = 0.025;
  root.add(neck);

  const torso = new THREE.Mesh(lathe([
    [0.0, -0.235], [0.14, -0.24], [0.24, -0.29], [0.33, -0.37], [0.33, -0.5], [0.28, -0.75], [0.26, -1.0], [0.0, -1.02],
  ], 10), cloth);
  torso.scale.z = 0.56;
  torso.position.z = 0.03;
  root.add(torso);

  // soft contact shadow so the bust sits on the floor
  const shadow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.0, 0.7),
    new THREE.MeshBasicMaterial({ map: contactShadowTexture(), transparent: true, depthWrite: false }),
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = floorY + 0.004;
  root.add(shadow);

  // forward arrow on the floor
  const tri = new THREE.Shape();
  tri.moveTo(0, 0.85);
  tri.lineTo(0.13, 0.55);
  tri.lineTo(-0.13, 0.55);
  tri.closePath();
  const arrow = new THREE.Mesh(
    new THREE.ShapeGeometry(tri),
    new THREE.MeshBasicMaterial({ color: 0x7f5cff, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
  );
  arrow.rotation.x = -Math.PI / 2; // shape +Y becomes world -Z (forward)
  arrow.position.y = floorY + 0.006;
  root.add(arrow);

  return root;
}
