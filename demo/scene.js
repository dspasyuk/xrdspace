// demo/scene.js
//
// Three.js visualisation for the space-group walkthrough. It draws two spaces:
//   - direct space  : the unit-cell parallelepiped and the symmetry orbit of a
//                     probe point (the space group's general positions);
//   - reciprocal space: the measured reflections (the hkl points the analysis
//                     actually works on), with the systematically-absent
//                     reflections highlighted as hollow rings.
//
// All crystallographic geometry is supplied by engine.js — this module only
// turns vectors into meshes.

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const AXIS_COLORS = { a: 0xff6b6b, b: 0x63e6a0, c: 0x6ba8ff };

const POINT_VERT = /* glsl */ `
  attribute float aSize;
  attribute vec3 aColor;
  attribute float aType;   // 0 = observed, 1 = forbidden, 2 = missing
  varying vec3 vColor;
  varying float vType;
  void main() {
    vColor = aColor;
    vType = aType;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    // aSize is roughly the radius in pixels at ~16 world units from the camera.
    float z = max(0.75, -mv.z);
    gl_PointSize = clamp(aSize * (16.0 / z), 1.0, 22.0);
    gl_Position = projectionMatrix * mv;
  }
`;

const POINT_FRAG = /* glsl */ `
  varying vec3 vColor;
  varying float vType;
  void main() {
    vec2 d = gl_PointCoord - vec2(0.5);
    float r = length(d);
    if (r > 0.5) discard;
    if (vType > 1.5) {
      // missing (expected but not measured): faint soft dot
      float a = smoothstep(0.5, 0.0, r) * 0.35;
      gl_FragColor = vec4(vColor, a);
      return;
    }
    if (vType > 0.5) {
      // forbidden: hollow ring
      if (r < 0.26) discard;
      float a = smoothstep(0.5, 0.42, r) * (1.0 - smoothstep(0.26, 0.18, r));
      gl_FragColor = vec4(vColor, a);
      return;
    }
    float a = smoothstep(0.5, 0.32, r);
    gl_FragColor = vec4(vColor, a);
  }
`;

function intensityColor(t) {
  // blue -> cyan -> yellow, t in [0,1]
  const stops = [
    [0.05, 0.13, 0.28],
    [0.13, 0.55, 0.9],
    [0.45, 0.85, 0.85],
    [1.0, 0.86, 0.35],
  ];
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = stops[i];
  const b = stops[i + 1];
  return new THREE.Color(
    a[0] + (b[0] - a[0]) * f,
    a[1] + (b[1] - a[1]) * f,
    a[2] + (b[2] - a[2]) * f,
  );
}

// A small canvas-texture label sprite (used for the a/b/c and a*/b*/c* axes).
function makeTextSprite(text, color) {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 82px ui-sans-serif, system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color;
  ctx.fillText(text, 64, 70);
  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false }),
  );
  sprite.scale.set(0.75, 0.75, 1);
  return sprite;
}

export class CrystalScene {
  constructor(container) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight, false);
    this.renderer.domElement.style.display = 'block';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x05070d, 0.012);

    this.camera = new THREE.PerspectiveCamera(45, this._aspect(), 0.05, 2000);
    this.camera.position.set(8, 6, 10);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.rotateSpeed = 0.7;
    this.controls.minDistance = 2;
    this.controls.maxDistance = 60;

    this.scene.add(new THREE.AmbientLight(0xbcd4ff, 1.1));
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(6, 10, 8);
    this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x6ba8ff, 0.7);
    rim.position.set(-8, -4, -6);
    this.scene.add(rim);

    // Root groups per visual layer.
    this.recipGroup = new THREE.Group();
    this.forbiddenGroup = new THREE.Group();
    this.orbitRecipGroup = new THREE.Group();
    this.cellGroup = new THREE.Group();
    this.orbitDirectGroup = new THREE.Group();
    this.scene.add(
      this.recipGroup,
      this.forbiddenGroup,
      this.orbitRecipGroup,
      this.cellGroup,
      this.orbitDirectGroup,
    );

    this._camAnim = null;
    this._t = 0;
    this._clock = new THREE.Clock();
    this._disposables = [];

    this._ro = new ResizeObserver(() => this._onResize());
    this._ro.observe(container);
    this._loop = this._loop.bind(this);
    this._raf = requestAnimationFrame(this._loop);
  }

  _aspect() {
    const w = this.container.clientWidth || 1;
    const h = this.container.clientHeight || 1;
    return w / h;
  }

  _onResize() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  // -- lifecycle -----------------------------------------------------------

  _clear(group) {
    const kids = [...group.children];
    for (const c of kids) {
      group.remove(c);
      c.traverse?.((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          mats.forEach((m) => m.dispose());
        }
      });
    }
  }

  _loop() {
    this._raf = requestAnimationFrame(this._loop);
    const dt = this._clock.getDelta();
    this._t += dt;
    if (this._camAnim) this._stepCamera(dt);
    this._animateOrbit(this._t);
    this.controls.update();
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    cancelAnimationFrame(this._raf);
    this._ro.disconnect();
    this._disposables.forEach((d) => d.dispose?.());
    this.renderer.dispose();
  }

  // -- camera --------------------------------------------------------------

  focus({ position, target, immediate = false }) {
    if (immediate) {
      if (position) this.camera.position.set(...position);
      if (target) this.controls.target.set(...target);
      this.camera.lookAt(this.controls.target);
      this._camAnim = null;
      return;
    }
    this._camAnim = {
      from: this.camera.position.clone(),
      to: position ? new THREE.Vector3(...position) : this.camera.position.clone(),
      tFrom: this.controls.target.clone(),
      tTo: target ? new THREE.Vector3(...target) : this.controls.target.clone(),
      p: 0,
      dur: 0.7,
    };
  }

  _stepCamera(dt) {
    const a = this._camAnim;
    a.p = Math.min(1, a.p + dt / a.dur);
    const e = 1 - Math.pow(1 - a.p, 3);
    this.camera.position.lerpVectors(a.from, a.to, e);
    this.controls.target.lerpVectors(a.tFrom, a.tTo, e);
    if (a.p >= 1) this._camAnim = null;
  }

  // -- reciprocal space ----------------------------------------------------

  // points: [{h,k,l,I,forbidden}], recip: 3x3 basis (Å⁻¹), scale: number
  // showForbidden: when false the forbidden reflections are drawn as ordinary
  // points (used before the space group is introduced).
  buildReciprocal(points, recip, scale, showForbidden = false) {
    this._clear(this.recipGroup);
    this._recipScale = scale;
    this._recip = recip;

    const n = points.length;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const type = new Float32Array(n);

    let maxLog = 0.0001;
    let minLog = Infinity;
    const logs = points.map((p) => {
      const v = Math.log10(Math.abs(p.I) + 1);
      if (v > maxLog) maxLog = v;
      if (v < minLog) minLog = v;
      return v;
    });
    if (!Number.isFinite(minLog)) minLog = 0;

    points.forEach((p, i) => {
      const v = hklToCartLocal([p.h, p.k, p.l], recip, scale);
      pos[i * 3] = v[0];
      pos[i * 3 + 1] = v[1];
      pos[i * 3 + 2] = v[2];
      const t = (logs[i] - minLog) / Math.max(0.001, maxLog - minLog);
      const forb = showForbidden && p.forbidden;
      const c = forb ? new THREE.Color(0xff6b7d) : intensityColor(t);
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
      size[i] = forb ? 7 : 2.5 + 6 * t;
      type[i] = forb ? 1 : 0;
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aType', new THREE.BufferAttribute(type, 1));

    const mat = new THREE.ShaderMaterial({
      vertexShader: POINT_VERT,
      fragmentShader: POINT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.reflectionPoints = new THREE.Points(geo, mat);
    this.recipGroup.add(this.reflectionPoints);

    // reciprocal axes
    this._addRecipAxes(recip, scale);
    return this;
  }

  // Forbidden reflections from the full grid (drawn as dim rings even when the
  // reflection was never measured).
  buildForbiddenGrid(cells, recip, scale) {
    this._clear(this.forbiddenGroup);
    const forbidden = cells.filter((c) => c.forbidden);
    if (!forbidden.length) return this;
    const pos = new Float32Array(forbidden.length * 3);
    const col = new Float32Array(forbidden.length * 3);
    const size = new Float32Array(forbidden.length);
    const type = new Float32Array(forbidden.length);
    const c = new THREE.Color(0xff6b7d);
    forbidden.forEach((cell, i) => {
      const v = hklToCartLocal([cell.h, cell.k, cell.l], recip, scale);
      pos[i * 3] = v[0];
      pos[i * 3 + 1] = v[1];
      pos[i * 3 + 2] = v[2];
      col[i * 3] = c.r;
      col[i * 3 + 1] = c.g;
      col[i * 3 + 2] = c.b;
      size[i] = 7;
      type[i] = 1;
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    geo.setAttribute('aType', new THREE.BufferAttribute(type, 1));
    const mat = new THREE.ShaderMaterial({
      vertexShader: POINT_VERT,
      fragmentShader: POINT_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.forbiddenGroup.add(new THREE.Points(geo, mat));
    return this;
  }

  _addRecipAxes(recip, scale) {
    // One reciprocal-lattice unit is recip[i]; the longest axis is drawn ~5 world
    // units so the a*/b*/c* directions (and their non-90° angles) are visible.
    const lens = recip.map((v) => Math.hypot(...v) * scale);
    const longest = Math.max(...lens, 1e-6);
    const factor = 5 / longest;
    recip.forEach((v, i) => {
      const dir = new THREE.Vector3(...v);
      const len = lens[i] * factor;
      const color = [AXIS_COLORS.a, AXIS_COLORS.b, AXIS_COLORS.c][i];
      const arrow = new THREE.ArrowHelper(
        dir.clone().normalize(),
        new THREE.Vector3(0, 0, 0),
        len,
        color,
        len * 0.12,
        len * 0.06,
      );
      arrow.line.material.transparent = true;
      arrow.line.material.opacity = 0.6;
      this.recipGroup.add(arrow);
      const label = makeTextSprite(`${'abc'[i]}*`, `#${new THREE.Color(color).getHexString()}`);
      label.position.copy(dir.clone().normalize().multiplyScalar(len * 1.08));
      this.recipGroup.add(label);
    });
    return this;
  }

  // -- reciprocal orbit (R-sym merge illustration) -------------------------

  buildReciprocalOrbit(hkl, orbit, recip, scale) {
    this._clear(this.orbitRecipGroup);
    const basePos = hklToCartLocal(hkl, recip, scale);
    const base = new THREE.Vector3(...basePos);

    const pts = [];
    const group = new THREE.Group();
    orbit.forEach((img) => {
      const v = hklToCartLocal(img, recip, scale);
      const vec = new THREE.Vector3(...v);
      pts.push(vec);
      const isBase = img[0] === hkl[0] && img[1] === hkl[1] && img[2] === hkl[2];
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(isBase ? 0.16 : 0.11, 18, 18),
        new THREE.MeshStandardMaterial({
          color: isBase ? 0xffffff : 0xffd166,
          emissive: isBase ? 0x8899aa : 0xffb703,
          emissiveIntensity: 0.9,
          roughness: 0.4,
        }),
      );
      sphere.position.copy(vec);
      group.add(sphere);
      if (!isBase) {
        const line = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([base, vec]),
          new THREE.LineBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.4 }),
        );
        group.add(line);
      }
    });
    this.orbitRecipGroup.add(group);
    this._recipOrbit = { base, pts, t: 0 };
    return this;
  }

  // -- direct space --------------------------------------------------------

  buildCell(cell, basis, scale) {
    this._clear(this.cellGroup);
    const V = (x, y, z) => new THREE.Vector3(x * scale, y * scale, z * scale);
    const [va, vb, vc] = basis;
    const o = new THREE.Vector3(0, 0, 0);
    const A = V(...va);
    const B = V(...vb);
    const C = V(...vc);
    const AB = A.clone().add(B);
    const AC = A.clone().add(C);
    const BC = B.clone().add(C);
    const ABC = AB.clone().add(C);

    const corners = [o, A, B, C, AB, AC, BC, ABC];
    const edgesIdx = [
      [0, 1], [0, 2], [0, 3],
      [1, 4], [1, 5],
      [2, 4], [2, 6],
      [3, 5], [3, 6],
      [4, 7], [5, 7], [6, 7],
    ];
    const verts = [];
    edgesIdx.forEach(([i, j]) => {
      verts.push(corners[i], corners[j]);
    });
    const lineGeo = new THREE.BufferGeometry().setFromPoints(verts);
    const lines = new THREE.LineSegments(
      lineGeo,
      new THREE.LineBasicMaterial({ color: 0x8fb6e8, transparent: true, opacity: 0.65 }),
    );
    this.cellGroup.add(lines);

    // semi-transparent cell faces
    const faceGeo = new THREE.BufferGeometry();
    const faceVerts = [];
    const faces = [
      [0, 1, 4, 2], [3, 5, 7, 6], [0, 1, 5, 3], [2, 4, 7, 6], [0, 2, 6, 3], [1, 4, 7, 5],
    ];
    faces.forEach((f) => {
      const [p, q, r, s] = f.map((i) => corners[i]);
      faceVerts.push(p, q, r, p, r, s);
    });
    faceGeo.setFromPoints(faceVerts);
    faceGeo.computeVertexNormals();
    const facesMesh = new THREE.Mesh(
      faceGeo,
      new THREE.MeshStandardMaterial({
        color: 0x6ba8ff,
        transparent: true,
        opacity: 0.06,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.cellGroup.add(facesMesh);

    // axis arrows + labels
    const axes = [
      { v: A, color: AXIS_COLORS.a, name: 'a' },
      { v: B, color: AXIS_COLORS.b, name: 'b' },
      { v: C, color: AXIS_COLORS.c, name: 'c' },
    ];
    for (const ax of axes) {
      const arrow = new THREE.ArrowHelper(
        ax.v.clone().normalize(),
        o,
        ax.v.length(),
        ax.color,
        ax.v.length() * 0.14,
        ax.v.length() * 0.07,
      );
      this.cellGroup.add(arrow);
      const label = makeTextSprite(ax.name, `#${new THREE.Color(ax.color).getHexString()}`);
      label.position.copy(ax.v.clone().multiplyScalar(1.1));
      this.cellGroup.add(label);
    }
    this._cellScale = scale;
    return this;
  }

  // Direct-space symmetry orbit: spheres at the general positions of the group,
  // plus a probe that travels between them. Positions are fractional and are
  // mapped through the real cell basis so they sit inside the parallelepiped.
  buildDirectOrbit(fracPositions, basis, scale) {
    this._clear(this.orbitDirectGroup);
    const group = new THREE.Group();
    const points = fracPositions.map(
      (f) => new THREE.Vector3(...fracToCartLocal(f, basis, scale)),
    );
    this._directOrbit = { points, t: 0 };
    points.forEach((p, i) => {
      const sphere = new THREE.Mesh(
        new THREE.SphereGeometry(0.14, 20, 20),
        new THREE.MeshStandardMaterial({
          color: i === 0 ? 0xffffff : 0xffd166,
          emissive: i === 0 ? 0x99aabb : 0xffb703,
          emissiveIntensity: 1.0,
          roughness: 0.35,
        }),
      );
      sphere.position.copy(p);
      group.add(sphere);
    });
    // connect orbit points in a closed loop for clarity
    if (points.length > 1) {
      const loop = points.map((p) => p.clone());
      loop.push(points[0].clone());
      const line = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(loop),
        new THREE.LineDashedMaterial({ color: 0xffb703, dashSize: 0.12, gapSize: 0.08, transparent: true, opacity: 0.5 }),
      );
      line.computeLineDistances();
      group.add(line);
    }
    const probe = new THREE.Mesh(
      new THREE.SphereGeometry(0.1, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0x66f0ff }),
    );
    group.add(probe);
    this._directProbe = probe;

    this.orbitDirectGroup.add(group);
    return this;
  }

  // -- animation -----------------------------------------------------------

  _animateOrbit(t) {
    if (this._directOrbit && this._directProbe) {
      const { points } = this._directOrbit;
      if (points.length > 1) {
        const period = 4.0;
        const phase = (t % period) / period;
        const seg = phase * points.length;
        const i = Math.floor(seg) % points.length;
        const j = (i + 1) % points.length;
        const f = seg - Math.floor(seg);
        const e = f * f * (3 - 2 * f);
        this._directProbe.position.lerpVectors(points[i], points[j], e);
      }
    }
  }

  // -- layer visibility ----------------------------------------------------

  setLayers({ reciprocal = false, forbidden = false, cell = false, orbitRecip = false, orbitDirect = false } = {}) {
    this.recipGroup.visible = reciprocal;
    this.forbiddenGroup.visible = forbidden;
    this.cellGroup.visible = cell;
    this.orbitRecipGroup.visible = orbitRecip;
    this.orbitDirectGroup.visible = orbitDirect;
  }

  // highlight a single reflection with a bright marker
  highlightReflection(hkl, recip, scale) {
    if (this._marker) {
      this.scene.remove(this._marker);
      this._marker.geometry.dispose();
      this._marker.material.dispose();
    }
    const v = hklToCartLocal(hkl, recip, scale);
    const marker = new THREE.Mesh(
      new THREE.SphereGeometry(0.18, 20, 20),
      new THREE.MeshBasicMaterial({ color: 0x66f0ff }),
    );
    marker.position.set(...v);
    this.scene.add(marker);
    this._marker = marker;
  }

  clearMarker() {
    if (this._marker) {
      this.scene.remove(this._marker);
      this._marker.geometry.dispose();
      this._marker.material.dispose();
      this._marker = null;
    }
  }
}

// local copy to avoid importing engine.js into the render module
function hklToCartLocal([h, k, l], recip, scale) {
  return [0, 1, 2].map((i) => (h * recip[0][i] + k * recip[1][i] + l * recip[2][i]) * scale);
}

function fracToCartLocal([x, y, z], basis, scale) {
  return [0, 1, 2].map((i) => (x * basis[0][i] + y * basis[1][i] + z * basis[2][i]) * scale);
}
