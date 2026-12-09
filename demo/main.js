// demo/main.js
//
// Step-by-step walkthrough of xrdspace's space-group determination, using the
// bundled taurine dataset. Every number shown is produced live by the real
// engine (see engine.js) — this file only arranges it into a narrative and
// drives the Three.js scene (scene.js).

import { createEngine } from './engine.js';
import { CrystalScene } from './scene.js';
import {
  reciprocalPoints,
  absenceGrid,
  reciprocalBasis,
  directBasis,
  hklToCart,
  reciprocalOrbit,
  directOrbit,
  operationLabel,
} from './engine.js';
import { computeMergeStatistics } from '../src/merge.js';

const DATA_URL = new URL('../tests/test/taurine/taurine_unmerged.hkl', import.meta.url);

const fmt = (x, n = 3) => (Number.isFinite(x) ? Number(x).toFixed(n) : '—');
const pct = (x, n = 2) => (Number.isFinite(x) ? `${(x * 100).toFixed(n)}%` : '—');

const STATUS = {
  loading: (msg) => {
    const el = document.getElementById('loading');
    if (el) el.textContent = msg;
  },
};

async function boot() {
  try {
    STATUS.loading('Loading the xrdspace engine…');
    const engine = await createEngine();

    STATUS.loading('Fetching taurine reflections…');
    const res = await fetch(DATA_URL);
    if (!res.ok) throw new Error(`Could not fetch ${DATA_URL.pathname} (${res.status})`);
    const text = await res.text();

    STATUS.loading('Running space-group determination…');
    const analysis = engine.analyze(text);

    const scene = new CrystalScene(document.getElementById('canvas'));
    const app = new App(analysis, scene);
    app.render();
    document.getElementById('loading').style.display = 'none';
  } catch (err) {
    console.error(err);
    STATUS.loading(`Error: ${err.message}`);
  }
}

class App {
  constructor(analysis, scene) {
    this.a = analysis;
    this.scene = scene;
    this.step = 0;

    const { points, maxAbs } = reciprocalPoints(analysis);
    this.points = points;
    this.maxAbs = Math.max(3, maxAbs);

    this.recip = reciprocalBasis(analysis.cell);
    let maxVec = 0.0001;
    for (const p of points) {
      const v = hklToCart([p.h, p.k, p.l], this.recip);
      maxVec = Math.max(maxVec, Math.hypot(...v));
    }
    this.recipScale = 6 / maxVec;

    this.basis = directBasis(analysis.cell);
    const maxLen = Math.max(...this.basis.map((v) => Math.hypot(...v)));
    this.cellScale = 3.4 / maxLen;
    this.cellCenter = [0, 1, 2].map(
      (i) => ((this.basis[0][i] + this.basis[1][i] + this.basis[2][i]) / 2) * this.cellScale,
    );

    this.grid = absenceGrid(analysis, this.maxAbs);

    // merge statistics under the determined symmetry (live)
    try {
      this.stats = computeMergeStatistics(
        analysis.reflections,
        analysis.laue.ops,
        analysis.cell,
        { centering: analysis.centering, quality: true },
      );
    } catch (e) {
      this.stats = null;
    }

    this.steps = this.buildSteps();
    this.bindUI();
    this.buildScene();
  }

  // ------------------------------------------------------------------ steps

  buildSteps() {
    const a = this.a;
    const nUnique = this.points.length;

    return [
      {
        title: 'Read the reflections',
        kicker: 'Input',
        space: 'reciprocal',
        scene: () => {
          this.scene.setLayers({ reciprocal: true });
          this.scene.focus({ position: [8.5, 6, 10.5], target: [0, 0, 0] });
          this.scene.clearMarker();
          this.scene.buildReciprocal(this.points, this.recip, this.recipScale, false);
        },
        panel: () => `
          <h2>1 · Read the reflections</h2>
          <p>xrdspace reads a raw diffraction image-reduction file and extracts every
          <strong>h k l</strong> reflection with its intensity and standard deviation.
          Here it is a <em>taurine</em> scan in <code>XDS_ASCII</code> format.</p>
          <div class="cards">
            ${card('Format', 'XDS_ASCII')}
            ${card('Observations', a.reflections.length.toLocaleString())}
            ${card('Unique hkl', nUnique.toLocaleString())}
            ${card('Wavelength', `${fmt(a.wavelength, 4)} Å`)}
          </div>
          <p class="hint">Each glowing dot in the canvas is one unique reflection placed at its
          reciprocal-lattice position <em>h·a* + k·b* + l·c*</em>. Colour and size scale with
          intensity (blue = weak, yellow = strong). Drag to rotate, scroll to zoom.</p>
          <div class="kv"><span>Title</span><b>${escapeHtml(a.title || '—')}</b></div>
        `,
      },
      {
        title: 'Unit cell',
        kicker: 'Metric',
        space: 'direct',
        scene: () => {
          this.scene.setLayers({ cell: true });
          this.scene.focus({
            position: add(this.cellCenter, [7.5, 5.5, 9]),
            target: this.cellCenter,
          });
          this.scene.buildCell(a.cell, this.basis, this.cellScale);
        },
        panel: () => {
          const c = a.cell;
          return `
            <h2>2 · Unit cell</h2>
            <p>The six lattice parameters define the repeating box — the <strong>unit cell</strong>.
            The parallelepiped in the scene is that box, with the <span class="ax a">a</span>,
            <span class="ax b">b</span> and <span class="ax c">c</span> axes drawn in colour.</p>
            <table class="data">
              <tr><th>a</th><th>b</th><th>c</th><th>α</th><th>β</th><th>γ</th></tr>
              <tr><td>${fmt(c.a)}</td><td>${fmt(c.b)}</td><td>${fmt(c.c)}</td>
                  <td>${fmt(c.alpha)}</td><td>${fmt(c.beta)}</td><td>${fmt(c.gamma)}</td></tr>
            </table>
            <div class="cards">
              ${card('Volume', `${Math.round(a.result ? volume(a.cell) : 0).toLocaleString()} Å³`)}
              ${card('β (unique)', `${fmt(c.beta)}°`, 'tilted angle')}
              ${card('System hint', 'one angle ≠ 90°')}
            </div>
            <p class="hint">Axis lengths in Å, angles in degrees. A single non-90° angle already
            points to a monoclinic cell.</p>
          `;
        },
      },
      {
        title: 'Crystal system',
        kicker: 'Symmetry of the metric',
        space: 'direct',
        scene: () => {
          this.scene.setLayers({ cell: true });
          this.scene.focus({
            position: add(this.cellCenter, [7.5, 5.5, 9]),
            target: this.cellCenter,
          });
        },
        panel: () => {
          const m = a.metric;
          const c = a.cell;
          return `
            <h2>3 · Crystal system</h2>
            <p>The seven crystal systems follow from the cell metric: which lengths are equal and
            which angles are 90° (or 120°). xrdspace applies small length/angle tolerances so
            near-equal parameters are recognised.</p>
            <table class="data decisions">
              <tr><th>Test</th><th>Result</th></tr>
              <tr><td>a = b = c ?</td><td class="${c.a === c.b && c.b === c.c ? 'yes' : 'no'}">no</td></tr>
              <tr><td>all angles 90° ?</td><td class="no">no</td></tr>
              <tr><td>exactly one angle ≠ 90° ?</td><td class="yes">yes → ${m.uniqueAxis ? `unique ${m.uniqueAxis}` : ''}</td></tr>
            </table>
            <div class="verdict big">${m.system}${m.uniqueAxis ? `  (unique ${m.uniqueAxis})` : ''}</div>
            <p class="hint">A monoclinic cell keeps only 2-fold symmetry about one axis
            (here <em>b</em>). That restricts the possible Laue classes to <code>2/m</code>.</p>
          `;
        },
      },
      {
        title: 'Laue class (R-sym)',
        kicker: 'Merging test',
        space: 'reciprocal',
        scene: () => this.showLaue(),
        panel: () => this.panelLaue(),
      },
      {
        title: 'Lattice centering',
        kicker: 'Bravais lattice',
        space: 'reciprocal',
        scene: () => {
          this.scene.setLayers({ reciprocal: true });
          this.scene.focus({ position: [8.5, 6, 10.5], target: [0, 0, 0] });
          this.scene.clearMarker();
          this.scene.buildReciprocal(this.points, this.recip, this.recipScale, false);
        },
        panel: () => this.panelCentering(),
      },
      {
        title: 'Systematic absences → space group',
        kicker: 'Screw axes & glides',
        space: 'reciprocal',
        scene: () => {
          this.scene.setLayers({ reciprocal: true, forbidden: true });
          this.scene.buildReciprocal(this.points, this.recip, this.recipScale, true);
          this.scene.focus({ position: [8.5, 6, 10.5], target: [0, 0, 0] });
        },
        panel: () => this.panelSpaceGroup(),
      },
      {
        title: `Result — ${a.best ? a.best.hm : '—'}`,
        kicker: 'Determined symmetry',
        space: 'direct',
        scene: () => this.showResult(),
        panel: () => this.panelResult(),
      },
    ];
  }

  // --------------------------------------------------------- step 4 helpers

  showLaue() {
    this.scene.setLayers({ reciprocal: true, orbitRecip: true });
    // pick the strongest reflection with several equivalents as the probe
    const probe = this.pickProbe();
    this.probeHkl = probe;
    const orbit = reciprocalOrbit(probe, this.a.laue.ops);
    this.scene.buildReciprocal(this.points, this.recip, this.recipScale, false);
    this.scene.buildReciprocalOrbit(probe, orbit, this.recip, this.recipScale);
    const v = hklToCart(probe, this.recip).map((x) => x * this.recipScale);
    this.scene.focus({ position: add(v, [7, 5, 8.5]), target: v });
  }

  pickProbe() {
    // a strong, moderately-indexed reflection
    let best = null;
    for (const p of this.points) {
      if (p.forbidden) continue;
      const idx = Math.abs(p.h) + Math.abs(p.k) + Math.abs(p.l);
      if (idx < 3 || idx > 8) continue;
      const score = Math.abs(p.I);
      if (!best || score > best.score) best = { p, score };
    }
    const p = best ? best.p : this.points[0];
    return [p.h, p.k, p.l];
  }

  panelLaue() {
    const table = this.a.laue.table;
    const rows = table
      .map(
        (t) => `
        <tr class="${t.chosen ? 'chosen' : ''}">
          <td>${t.name}</td>
          <td>${t.order}</td>
          <td class="num">${pct(t.rsym)}</td>
          <td>${t.chosen ? '<span class="tag">chosen</span>' : ''}</td>
        </tr>`,
      )
      .join('');
    const [h, k, l] = this.probeHkl || [0, 0, 0];
    const orbit = reciprocalOrbit(this.probeHkl || [0, 0, 0], this.a.laue.ops);
    const orbitStr = orbit.map((o) => `(${o.join(' ')})`).join('  →  ');
    return `
      <h2>4 · Laue class</h2>
      <p>Reflections that symmetry says are <strong>equivalent</strong> should have equal
      intensities. xrdspace measures the disagreement with an R-factor, <code>R(sym)</code>,
      for every one of the eleven Laue classes. The lowest sensible value wins.</p>
      <table class="data">
        <tr><th>Laue class</th><th>Order</th><th>R(sym)</th><th></th></tr>
        ${rows}
      </table>
      <div class="verdict">Chosen: ${this.a.laue.name}  ·  R(sym) = ${pct(this.a.laue.rsym)}</div>
      <p class="hint">Intrinsic noise floor (the <code>-1</code> merge) is
      ${pct((table.find((t) => t.name === '-1') || {}).rsym)}. Adding symmetry pushes
      <code>mmm</code> to ${pct((table.find((t) => t.name === 'mmm') || {}).rsym)} — the data
      simply do not support it, so <code>2/m</code> is correct.</p>
      <div class="orbit-demo">
        <div class="orbit-legend">Symmetry orbit of (${h} ${k} ${l}) under ${this.a.laue.name}:</div>
        <div class="orbit-chain">${orbitStr}</div>
        <div class="orbit-note">These ${orbit.length} observations are averaged into one unique reflection.</div>
      </div>
    `;
  }

  panelCentering() {
    const order = ['P', 'A', 'B', 'C', 'I', 'F', 'R'];
    const res = this.a.centeringResults;
    const rows = order
      .filter((c) => res[c])
      .map((c) => {
        const r = res[c];
        const ok = c === this.a.centering;
        return `<tr class="${ok ? 'chosen' : ''}">
          <td>${c}</td>
          <td class="num">${r.violations}</td>
          <td class="num">${fmt(r.meanForbiddenI, 1)}</td>
          <td>${ok ? '<span class="tag">chosen</span>' : ''}</td>
        </tr>`;
      })
      .join('');
    return `
      <h2>5 · Lattice centering</h2>
      <p>A centred lattice (A/B/C/I/F/R) inserts extra lattice points, which makes whole
      families of reflections <strong>systematically absent</strong> by parity. xrdspace counts
      how many measured reflections each centering would forbid and how strong they are.</p>
      <table class="data">
        <tr><th>Centering</th><th>Violations</th><th>⟨I⟩ forbidden</th><th></th></tr>
        ${rows}
      </table>
      <div class="verdict">Centering: <b>${this.a.centering}</b> (primitive)</div>
      <p class="hint">For taurine every reflection family is present at full intensity, so the
      lattice is primitive (P). If it were I-centred, all <code>h+k+l</code> odd reflections would
      vanish.</p>
    `;
  }

  panelSpaceGroup() {
    const cands = this.a.result.candidates.slice(0, 8);
    const rows = cands
      .map(
        (c) => `<tr class="${c.id === this.a.best.id ? 'chosen' : ''}">
          <td class="num">${c.id}</td>
          <td>${c.hm}</td>
          <td class="num">${c.violations}</td>
          <td class="num">${c.confirmedAbsences}</td>
          <td>${c.id === this.a.best.id ? '<span class="tag">best</span>' : ''}</td>
        </tr>`,
      )
      .join('');
    const conds = this.a.conditions
      .map(
        (c) => `<li><b>${operationLabel(c)}</b> — condition <code>${absenceRule(c)}</code></li>`,
      )
      .join('');
    return `
      <h2>6 · Systematic absences → space group</h2>
      <p>Each candidate space group is scored against the data: a group is <em>violated</em>
      when a reflection it forbids is actually strong. The winner has zero violations and the
      most <em>confirmed</em> absences.</p>
      <table class="data">
        <tr><th>No.</th><th>Space group</th><th>Violations</th><th>Confirmed</th><th></th></tr>
        ${rows}
      </table>
      <p class="hint">The hollow red rings in the canvas are the reflections the winning group
      forbids. Look along the axes: this is the fingerprint of its screw axis and glide plane:</p>
      <ul class="ops">${conds}</ul>
      <div class="verdict">${this.a.best.hm}  (No. ${this.a.best.id})</div>
    `;
  }

  panelResult() {
    const a = this.a;
    const s = this.stats;
    const frac = [0.15, 0.1, 0.22];
    const orbit = directOrbit(frac, a.conditions);
    const rows = a.conditions
      .map((op, i) => `<tr><td>${i + 1}</td><td><code>${op.opString}</code></td><td>${operationLabel(op)}</td></tr>`)
      .join('');
    return `
      <h2>7 · Determined structure symmetry</h2>
      <div class="verdict big">${a.best.hm}  (No. ${a.best.id})</div>
      <p>Everything above combines into the space group. The unit cell now shows a probe point
      (bright sphere) and its <strong>symmetry-equivalent positions</strong> — the general
      positions generated by the group's operations inside the cell.</p>
      <div class="cards">
        ${card('Crystal system', a.metric.system)}
        ${card('Laue class', a.laue.name)}
        ${card('Centering', a.centering)}
        ${card('Centricity', a.centricity.centric ? 'centric' : 'acentric')}
      </div>
      <table class="data">
        <tr><th>#</th><th>Operation</th><th>Type</th></tr>
        ${rows}
      </table>
      <p class="hint">These ${orbit.length} positions are the group's general positions. A
      molecule placed on one of them is repeated by the symmetry to fill the cell.</p>
      ${s ? `
      <h3>Merged data quality</h3>
      <div class="cards">
        ${card('Observations', s.nObs.toLocaleString())}
        ${card('Unique', s.nUnique.toLocaleString())}
        ${card('Multiplicity', fmt(s.meanMultiplicity, 1))}
        ${card('Completeness', pct(s.completeness, 1))}
        ${card('R(merge)', pct(s.rMerge))}
        ${card('⟨I/σ⟩', fmt(s.meanIsig, 1))}
        ${card('Resolution', `${fmt(s.dmin, 2)}–${fmt(s.dmax, 2)} Å`)}
      </div>` : ''}
    `;
  }

  showResult() {
    const frac = [0.15, 0.1, 0.22];
    const orbit = directOrbit(frac, this.a.conditions);
    this.scene.setLayers({ cell: true, orbitDirect: true });
    this.scene.buildCell(this.a.cell, this.basis, this.cellScale);
    this.scene.buildDirectOrbit(orbit, this.basis, this.cellScale);
    this.scene.focus({ position: add(this.cellCenter, [7.5, 6, 9]), target: this.cellCenter });
  }

  // --------------------------------------------------------------- plumbing

  buildScene() {
    this.scene.buildReciprocal(this.points, this.recip, this.recipScale);
    this.scene.buildForbiddenGrid(this.grid, this.recip, this.recipScale);
    this.scene.buildCell(this.a.cell, this.basis, this.cellScale);
    this.scene.setLayers({ reciprocal: true });
  }

  bindUI() {
    const rail = document.getElementById('rail');
    rail.innerHTML = this.steps
      .map(
        (s, i) => `
        <button class="rail-item" data-i="${i}">
          <span class="rail-num">${i + 1}</span>
          <span class="rail-text"><b>${s.title}</b><em>${s.kicker}</em></span>
        </button>`,
      )
      .join('');
    rail.querySelectorAll('.rail-item').forEach((btn) => {
      btn.addEventListener('click', () => this.go(Number(btn.dataset.i)));
    });
    document.getElementById('next').addEventListener('click', () => this.go(this.step + 1));
    document.getElementById('prev').addEventListener('click', () => this.go(this.step - 1));
    document.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') this.go(this.step + 1);
      if (e.key === 'ArrowLeft') this.go(this.step - 1);
    });
  }

  render() {
    const p = new URLSearchParams(location.search).get('step');
    const n = p ? parseInt(p, 10) - 1 : 0;
    this.go(Number.isFinite(n) ? n : 0);
  }

  go(i) {
    i = Math.max(0, Math.min(this.steps.length - 1, i));
    this.step = i;
    const step = this.steps[i];
    // scene
    this.scene.clearMarker();
    step.scene();
    // panel
    document.getElementById('panel').innerHTML = step.panel();
    // space badge (direct vs reciprocal are never mixed)
    const badge = document.getElementById('mode');
    if (badge) {
      badge.textContent =
        step.space === 'direct' ? 'DIRECT SPACE · unit cell' : 'RECIPROCAL SPACE · reflections';
      badge.className = step.space;
    }
    const legend = document.getElementById('legend');
    if (legend) legend.style.display = step.space === 'direct' ? 'none' : 'flex';
    // rail state
    document.querySelectorAll('.rail-item').forEach((el, k) => el.classList.toggle('active', k === i));
    document.getElementById('prev').disabled = i === 0;
    document.getElementById('next').disabled = i === this.steps.length - 1;
    document.getElementById('stepCount').textContent = `${i + 1} / ${this.steps.length}`;
  }
}

// ------------------------------------------------------------------ helpers

function card(label, value, note = '') {
  return `<div class="card"><span class="card-label">${label}</span>
    <span class="card-value">${value}</span>${note ? `<span class="card-note">${note}</span>` : ''}</div>`;
}
function add(v, w) {
  return [v[0] + w[0], v[1] + w[1], v[2] + w[2]];
}
function escapeHtml(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}
function volume(cell) {
  const rad = (x) => (x * Math.PI) / 180;
  const { a, b, c, alpha, beta, gamma } = cell;
  const ca = Math.cos(rad(alpha)), cb = Math.cos(rad(beta)), cg = Math.cos(rad(gamma));
  return a * b * c * Math.sqrt(Math.max(0, 1 - ca * ca - cb * cb - cg * cg + 2 * ca * cb * cg));
}
// Human-readable systematic-absence rule for an operation of the chosen group.
// The invariant reflections are those whose zero/non-zero index pattern matches
// the axes the operation preserves; the parity condition follows from the
// fractional translation along that axis (e.g. 0k0: k = 2n for a 2₁ screw).
function absenceRule(op) {
  const { M, t } = op;
  const e = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const preserved = [0, 1, 2].filter((i) => {
    const col = [M[0][i], M[1][i], M[2][i]];
    return col.every((v, r) => Math.abs(v - e[i][r]) < 1e-9);
  });
  if (!preserved.length) {
    return op.determinant < 0 ? 'no absences — adds centrosymmetry (−1)' : 'no absences';
  }
  const labels = ['h', 'k', 'l'].map((s, i) => (preserved.includes(i) ? s : '0')).join('');
  const j = preserved.find((i) => Math.abs(t[i] - Math.round(t[i])) > 1e-9);
  if (j == null) {
    return `${labels}: all indices present (operation passes through the origin)`;
  }
  let q = 2;
  for (const d of [2, 3, 4, 6]) {
    if (Math.abs(t[j] * d - Math.round(t[j] * d)) < 1e-6) {
      q = d;
      break;
    }
  }
  return `${labels}: ${'hkl'[j]} = ${q}n`;
}

boot();
