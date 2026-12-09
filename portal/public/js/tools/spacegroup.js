// portal/public/js/tools/spacegroup.js — space-group determination tool.
//
// Upload an HKL/MTZ file (or load the bundled taurine sample); the xrdspace
// engine runs entirely in a Web Worker: Laue class, centering, centricity
// and the ranked space-group candidates. Nothing is uploaded.

import { el, dropzone, makeWorker, readText, readBuffer, fact, fmt, kvTable } from '../ui.js';

export function renderSpacegroup(view, health) {
    view.append(
        el('h2', {}, 'Space-group determination'),
        el('p', { class: 'sub' },
            'Determine the space group from diffraction data: metric crystal system, ',
            'Laue class from R(sym), systematic absences, centering and centricity — the full ',
            'XPREP/Pointless-style analysis, ranked over all 530 space groups.'),
        el('div', { class: 'privacy' },
            el('strong', {}, 'Client-side: '),
            'your reflection file is parsed and analyzed in a Web Worker — it never leaves your browser.'),
    );

    const status = el('div', { class: 'status' });
    const results = el('div');
    let worker = null;

    const runOn = async (name, payload) => {
        if (worker) worker.terminate();
        worker = makeWorker('/js/workers/engine.worker.js');
        status.textContent = `Analyzing ${name}…`;
        status.className = 'status';
        results.innerHTML = '';
        try {
            const res = await worker.post(payload);
            results.append(res.ok ? resultCard(name, res) : errorCard(name, res.error));
            status.textContent = res.ok ? `Done — ${name}.` : `Failed — ${name}.`;
            status.className = res.ok ? 'status done' : 'status error';
        } catch (err) {
            results.append(errorCard(name, String(err.message || err)));
            status.textContent = `Failed — ${name}.`;
            status.className = 'status error';
        }
    };

    const dz = dropzone({
        accept: '.hkl,.hklp,.mts,.mtz,.sfb',
        hint: 'XDS_ASCII / SHELX / MTZ reflection files',
        onFiles: (files) => {
            btn.disabled = files.length === 0;
            sampleBtn.disabled = false;
            status.textContent = files.length ? `${files.length} file(s) selected — press Analyze.` : '';
            status.className = 'status';
        },
    });

    const btn = el('button', { class: 'primary', disabled: 'hidden' }, 'Analyze');
    btn.disabled = true;
    btn.addEventListener('click', async () => {
        for (const file of dz.files) {
            const isMtz = /\.(mtz|mts)$/i.test(file.name);
            const payload = isMtz
                ? { kind: 'mtz', buffer: await readBuffer(file), fileName: file.name }
                : { kind: 'hkl', text: await readText(file), fileName: file.name };
            await runOn(file.name, payload);
        }
        dz.clear();
        btn.disabled = true;
    });

    const sampleBtn = el('button', {}, 'Load taurine sample');
    sampleBtn.addEventListener('click', async () => {
        try {
            const res = await fetch('/samples/taurine_unmerged.hkl');
            if (!res.ok) throw new Error(`sample fetch failed (${res.status})`);
            const text = await res.text();
            await runOn('taurine_unmerged.hkl (sample)', { kind: 'hkl', text, fileName: 'taurine_unmerged.hkl' });
        } catch (err) {
            status.textContent = `Sample unavailable: ${err.message}`;
            status.className = 'status error';
        }
    });

    view.append(dz.node, el('div', { class: 'toolbar' }, btn, sampleBtn, status), results);

    if (health && health.demo) {
        view.append(el('p', { class: 'sub' },
            'Want the interactive walkthrough? ',
            el('a', { href: '/demo/', style: 'color:var(--accent)' }, 'Open the 3D demo →')));
    }
}

function resultCard(name, res) {
    const out = res.out;
    const s = out.summary;
    const card = el('div', { class: 'card file-card' });

    card.append(el('div', { class: 'file-head' },
        el('span', { class: 'fname' }, name),
        el('span', { class: 'fmeta' }, `${s.nReflections} reflections · ${res.ms} ms`),
    ));

    // --- verdict ---
    card.append(el('div', { class: 'verdict' },
        el('span', { class: 'sg' }, s.bestSpaceGroup || '?'),
        el('span', { class: 'sgno' }, s.bestSpaceGroupNumber ? `No. ${s.bestSpaceGroupNumber}` : ''),
    ));

    // --- facts ---
    card.append(el('div', { class: 'factgrid' },
        fact('Crystal system', s.crystalSystem),
        fact('Laue class', s.laueClass),
        fact('Centering', s.centering || 'primitive'),
        fact('Centricity', s.centricity),
        fact('Chiral?', s.chiral ? 'yes (Sohncke)' : 'no'),
        fact('R(sym) Laue', s.laueRSym != null ? fmt(s.laueRSym, 4) : null),
    ));

    // --- cell + data ---
    const c = out.cell;
    card.append(el('div', { class: 'factgrid' },
        fact('a (Å)', fmt(c.a)), fact('b (Å)', fmt(c.b)), fact('c (Å)', fmt(c.c)),
        fact('α (°)', fmt(c.alpha, 2)), fact('β (°)', fmt(c.beta, 2)), fact('γ (°)', fmt(c.gamma, 2)),
    ));
    card.append(el('p', { class: 'sub' },
        `format: ${s.format || '?'} · wavelength: ${s.wavelength ? fmt(s.wavelength, 5) : '—'}${s.title ? ` · title: ${s.title}` : ''}`));

    // --- candidates ---
    if (Array.isArray(out.candidates) && out.candidates.length) {
        const t = el('table', { class: 'data' });
        t.append(el('tr', {},
            el('th', {}, '#'), el('th', {}, 'HM'), el('th', {}, 'Laue'),
            el('th', {}, 'centric'), el('th', {}, 'violations'),
            el('th', {}, 'confirmed ops/absences')));
        for (const cd of out.candidates.slice(0, 10)) {
            t.append(el('tr', {},
                el('td', { class: 'num' }, cd.id),
                el('td', {}, cd.hm),
                el('td', {}, cd.laue || '—'),
                el('td', {}, cd.centric == null ? '—' : (cd.centric ? 'yes' : 'no')),
                el('td', { class: 'num' }, cd.violations ?? '—'),
                el('td', { class: 'num' }, `${cd.confirmedOps ?? '—'} / ${cd.confirmedAbsences ?? '—'}`),
            ));
        }
        card.append(el('details', {}, el('summary', {}, `Ranked candidates (top ${Math.min(10, out.candidates.length)} of ${out.candidates.length})`), t));
    }

    // --- laue table ---
    if (Array.isArray(out.laueTable) && out.laueTable.length) {
        const t = el('table', { class: 'data' });
        t.append(el('tr', {}, el('th', {}, 'Laue class'), el('th', {}, 'R(sym)')));
        for (const row of out.laueTable) {
            t.append(el('tr', {},
                el('td', {}, row.name ?? row.laue ?? '—'),
                el('td', { class: 'num' }, row.rsym != null ? fmt(row.rsym, 4) : '—'),
            ));
        }
        card.append(el('details', {}, el('summary', {}, 'Laue-class discrimination table'), t));
    }

    return card;
}

function errorCard(name, error) {
    return el('div', { class: 'card file-card' },
        el('div', { class: 'file-head' },
            el('span', { class: 'fname' }, name),
            el('span', { class: 'status error' }, `Failed: ${error}`),
        ),
    );
}
