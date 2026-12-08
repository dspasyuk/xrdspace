// demo/engine.js
//
// Browser adapter that runs the *real* xrdspace engine (the pure ES modules in
// ../src) on the taurine dataset. Nothing here re-implements the science: we
// import analyze.js / laue.js / op-math.js / hkl-parser.js directly and call the
// same functions the CLI does. The only browser-specific pieces are (a) loading
// the space-group dictionary without node:fs and (b) a little crystallographic
// geometry used to place reflections and symmetry copies in the 3D scene.

import { parseHkl } from '../src/hkl-parser.js';
import {
  crystalSystemFromCell,
  selectLaueClass,
  detectCentering,
  analyzeSpaceGroup,
  estimateCentricity,
  scoreSpaceGroup,
  isCentrosymmetric,
  laueClassOfSg,
  isSohncke,
} from '../src/analyze.js';
import { buildLaueGroups } from '../src/laue.js';
import { dSpacing } from '../src/merge.js';
import { parseOperation, directToReciprocal, isInvariant, phase, det3, applyMat } from '../src/op-math.js';

// ---------------------------------------------------------------------------
// Space-group dictionary
// ---------------------------------------------------------------------------

let _sgData = null;

// space-groups.js is a plain browser script (`const SpaceGroupsData = [...]`)
// so we fetch it and evaluate it in an isolated function scope. This avoids
// node:fs/vm while still using the exact dictionary the CLI ships.
export async function loadSpaceGroups() {
  if (_sgData) return _sgData;
  const url = new URL('../src/space-groups.js', import.meta.url);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load space-groups.js (${res.status})`);
  const src = await res.text();
  // eslint-disable-next-line no-new-func
  const factory = new Function(`${src}\nreturn SpaceGroupsData;`);
  _sgData = factory();
  if (!Array.isArray(_sgData)) throw new Error('space-groups.js did not define SpaceGroupsData');
  return _sgData;
}

export async function createEngine() {
  const sgData = await loadSpaceGroups();
  const laueGroups = buildLaueGroups(sgData);
  return {
    sgData,
    laueGroups,
    analyze: (text, opts = {}) => analyze(sgData, laueGroups, text, opts),
  };
}

// ---------------------------------------------------------------------------
// Full determination, returning every intermediate the walkthrough needs
// ---------------------------------------------------------------------------

export function analyze(sgData, laueGroups, text, options = {}) {
  const parsed = parseHkl(text);
  const cell = parsed.cell;
  if (!cell) throw new Error('This HKL file carries no unit cell.');

  const allReflections = parsed.reflections;
  const reflections = allReflections.filter((r) => !r.rejected);
  if (!reflections.length) throw new Error('No reflections parsed.');

  const metric = crystalSystemFromCell(cell);
  const laue = selectLaueClass(reflections, laueGroups, metric.system);
  const { centering, results: centeringResults } = detectCentering(reflections, options.sigThreshold || 5);
  const result = analyzeSpaceGroup(sgData, reflections, cell, { laueGroups, chiral: options.chiral });
  const centricity = estimateCentricity(reflections, cell);

  const best = result.best;
  const chosenSG = best
    ? sgData.find((g) => g.id === best.id && g.hm === best.hm) ||
      sgData.find((g) => g.id === best.id) ||
      null
    : null;

  const conditions = chosenSG ? absenceConditions(chosenSG) : [];

  return {
    parsed,
    cell,
    wavelength: parsed.wavelength,
    title: parsed.title,
    allReflections,
    reflections,
    metric,
    laue,
    centering,
    centeringResults,
    result,
    centricity,
    chiral: result.chiral,
    best,
    chosenSG,
    conditions,
    sgData,
  };
}

// ---------------------------------------------------------------------------
// Systematic-absence conditions (screw axes / glide planes) of a space group
// ---------------------------------------------------------------------------

function isIdentity(R) {
  return R.every((row, i) => row.every((v, j) => Math.abs(v - (i === j ? 1 : 0)) < 1e-9));
}

// Every non-identity operation of the group, resolved into its reciprocal-space
// matrix M (the operation acts on hkl as h' = M h) and translation. A reflection
// that is invariant under M (M·h = h) is systematically absent when the phase
// h·t is not an integer.
export function absenceConditions(sg) {
  const out = [];
  const seen = new Set();
  for (const opString of sg.s || []) {
    const parsed = parseOperation(opString);
    if (!parsed || isIdentity(parsed.R)) continue;
    const M = directToReciprocal(parsed.R);
    const key = JSON.stringify(M) + '|' + JSON.stringify(parsed.t);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      opString,
      R: parsed.R,
      t: parsed.t,
      M,
      determinant: Math.round(det3(parsed.R)),
    });
  }
  return out;
}

// Which conditions forbid a given hkl? Returns the list of violated operations.
export function absenceViolations(hkl, conditions) {
  const bad = [];
  for (const c of conditions) {
    if (isInvariant(c.M, hkl) && Math.abs(phase(hkl, c.t)) > 0.05) bad.push(c);
  }
  return bad;
}

// Human label for an operation, e.g. "2₁ screw ∥ b" or "c-glide ⊥ b".
export function operationLabel(op) {
  const { R, t, determinant: det } = op;
  const diag = [R[0][0], R[1][1], R[2][2]];
  const trace = diag[0] + diag[1] + diag[2];
  const nonZeroT = t.some((v) => Math.abs(v) > 1e-9);
  if (det > 0) {
    // Proper rotation about a coordinate axis: axis = diagonal entry equal to +1.
    const axisIdx = diag.findIndex((v) => Math.abs(v - 1) < 1e-9);
    const axis = axisIdx >= 0 ? 'abc'[axisIdx] : '?';
    const order = trace <= -0.5 ? 2 : trace < 0.5 ? 3 : trace < 1.5 ? 4 : 6;
    const tAlongAxis = axisIdx >= 0 ? t[axisIdx] : 0;
    if (Math.abs(tAlongAxis) > 1e-9) {
      const sub = Math.abs(Math.round(tAlongAxis * order)) || '';
      return `${order}${subscript(sub)} screw ${'\u2225'} ${axis}`;
    }
    return `${order}-fold rotation ${'\u2225'} ${axis}`;
  }
  // Improper operation. The inversion (−1) has trace −3; otherwise the plane
  // normal is the diagonal entry equal to −1.
  if (trace === -3) return 'inversion centre (\u22121)';
  const normalIdx = diag.findIndex((v) => Math.abs(v + 1) < 1e-9);
  const normal = normalIdx >= 0 ? 'abc'[normalIdx] : '?';
  // A glide has a translation component within the plane (perpendicular to normal).
  const inPlane = t.some((v, i) => i !== normalIdx && Math.abs(v) > 1e-9);
  return inPlane ? `glide plane ${'\u22a5'} ${normal}` : `mirror plane ${'\u22a5'} ${normal}`;
}

function subscript(n) {
  const map = { 1: '\u2081', 2: '\u2082', 3: '\u2083', 4: '\u2084', 6: '\u2086' };
  return map[n] || String(n);
}

// ---------------------------------------------------------------------------
// Crystallographic geometry for the 3D scene
// ---------------------------------------------------------------------------

// Direct-space basis vectors (Cartesian Å) from the unit cell.
export function directBasis(cell) {
  const rad = (x) => (x * Math.PI) / 180;
  const { a, b, c, alpha, beta, gamma } = cell;
  const ca = Math.cos(rad(alpha));
  const cb = Math.cos(rad(beta));
  const cg = Math.cos(rad(gamma));
  const sg = Math.sin(rad(gamma)) || 1e-9;
  const av = [a, 0, 0];
  const bv = [b * cg, b * sg, 0];
  const cx = c * cb;
  const cy = (c * (ca - cb * cg)) / sg;
  const cz = Math.sqrt(Math.max(0, c * c - cx * cx - cy * cy));
  return [av, bv, [cx, cy, cz]];
}

// Reciprocal basis vectors (Å⁻¹) satisfying a*·a = 1, etc.
export function reciprocalBasis(cell) {
  const [av, bv, cv] = directBasis(cell);
  const cross = (u, v) => [
    u[1] * v[2] - u[2] * v[1],
    u[2] * v[0] - u[0] * v[2],
    u[0] * v[1] - u[1] * v[0],
  ];
  const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
  const V = dot(av, cross(bv, cv));
  return [
    cross(bv, cv).map((x) => x / V),
    cross(cv, av).map((x) => x / V),
    cross(av, bv).map((x) => x / V),
  ];
}

// Reciprocal-space Cartesian position of hkl (physical Å⁻¹).
export function hklToCart(hkl, recip) {
  const [h, k, l] = hkl;
  return [0, 1, 2].map((i) => h * recip[0][i] + k * recip[1][i] + l * recip[2][i]);
}

// Fractional -> Cartesian (Å) using the direct basis.
export function fracToCart(frac, basis) {
  const [x, y, z] = frac;
  return [0, 1, 2].map((i) => x * basis[0][i] + y * basis[1][i] + z * basis[2][i]);
}

// Apply a direct-space symmetry operation to a fractional coordinate.
export function applyOp(frac, op) {
  const rotated = applyMat(op.R, frac);
  return [0, 1, 2].map((i) => rotated[i] + op.t[i]);
}

// ---------------------------------------------------------------------------
// Aggregated data for the visualisations
// ---------------------------------------------------------------------------

// Unique reflections (one per hkl, keeping the strongest observation) with their
// absence status under the chosen space group.
export function reciprocalPoints(analysis) {
  const { reflections, conditions } = analysis;
  const map = new Map();
  for (const r of reflections) {
    const key = `${r.h},${r.k},${r.l}`;
    const cur = map.get(key);
    if (!cur || Math.abs(r.I) > Math.abs(cur.I)) map.set(key, r);
  }
  const points = [];
  let maxAbs = 0;
  for (const r of map.values()) {
    maxAbs = Math.max(maxAbs, Math.abs(r.h), Math.abs(r.k), Math.abs(r.l));
    const violations = conditions.length ? absenceViolations([r.h, r.k, r.l], conditions) : [];
    points.push({
      h: r.h,
      k: r.k,
      l: r.l,
      I: r.I,
      sig: r.sig,
      forbidden: violations.length > 0,
      violations,
    });
  }
  return { points, maxAbs };
}

// Enumerate the full hkl box [-n..n]³ and classify each with respect to the
// chosen space group and the measured data. Used to *show* the systematic
// absences (which reflections the symmetry forbids).
export function absenceGrid(analysis, n) {
  const { conditions } = analysis;
  const present = new Set(analysis.reflections.map((r) => `${r.h},${r.k},${r.l}`));
  const cells = [];
  for (let h = -n; h <= n; h++) {
    for (let k = -n; k <= n; k++) {
      for (let l = -n; l <= n; l++) {
        if (h === 0 && k === 0 && l === 0) continue;
        const violations = conditions.length ? absenceViolations([h, k, l], conditions) : [];
        cells.push({
          h,
          k,
          l,
          observed: present.has(`${h},${k},${l}`),
          forbidden: violations.length > 0,
        });
      }
    }
  }
  return cells;
}

// The symmetry orbit (in reciprocal space) of a probe reflection under the
// Laue-class operations — used for the R(sym) "merge" animation.
export function reciprocalOrbit(hkl, ops) {
  const seen = new Map();
  for (const { M } of ops) {
    const img = applyMat(M, hkl).map((v) => Math.round(v));
    seen.set(img.join(','), img);
  }
  return [...seen.values()];
}

// The symmetry orbit (in direct space) of a probe point under the full space
// group, folded into the unit cell. Used for the final symmetry visual.
export function directOrbit(frac, conditions) {
  const seen = new Map();
  for (const c of conditions) {
    const p = applyOp(frac, c);
    const folded = p.map((v) => ((v % 1) + 1) % 1);
    seen.set(folded.map((v) => v.toFixed(2)).join(','), folded);
  }
  // identity
  const ident = frac.map((v) => ((v % 1) + 1) % 1);
  seen.set(ident.map((v) => v.toFixed(2)).join(','), ident);
  return [...seen.values()];
}

export { dSpacing, isSohncke, isCentrosymmetric, laueClassOfSg, scoreSpaceGroup };
