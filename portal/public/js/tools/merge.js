// portal/public/js/tools/merge.js — merging-statistics tool.
//
// Upload one or more HKL/MTZ files; the xrdspace engine merges equivalent
// reflections under the determined Laue class and computes the standard
// merging statistics — all in a Web Worker, nothing is uploaded.

import { el, dropzone, makeWorker, readText, readBuffer, fmt, pct } from '../ui.js';

export function renderMerge(view) {
    view.append(
        el('h2', {}, 'Merging statistics'),
        el('p', { class: 'sub' },
            'Merge equivalent reflections under the determined Laue class and compute ',
            'R<sub>merge</sub> / R<sub>meas</sub> / R<sub>pim</sub>, completeness, redundancy and ',
            'resolution limits — the same statistics xrdspace reports on the CLI.'),
        el('div', { class: 'privacy' },
            el('strong', {}, 'Client-side: '),
            'your reflection files are parsed and merged in a Web Worker — they never leave your browser.'),
    );

    const status = el('div', { class: 'status' });
    const results = el('div');
    let worker = null;

    const dz = dropzone({
        accept: '.hkl,.hklp,.mts,.mtz,.sfb',
        hint: 'One or more XDS_ASCII / SHELX / MTZ reflection files',
        onFiles: (files) => {
            btn.disabled = files.length === 0;
            status.textContent = files.length ? `${files.length} file(s) selected — press Merge.` : '';
            status.className = 'status';
        },
    });

    const btn = el('button', { class: 'primary', disabled: 'hidden' }, 'Merge');
    btn.disabled = true;

    btn.addEventListener('click', async () => {
        const files = dz.files;
        if (!files.length) return;
        btn.disabled = true;
        results.innerHTML = '';
        if (worker) worker.terminate();
        worker = makeWorker('/js/workers/engine.worker.js');

        let done = 0;
        for (const file of files) {
            status.textContent = `Merging ${file.name} (${done + 1}/${files.length})…`;
            try {
                const isMtz = /\.(mtz|mts)$/i.test(file.name);
                const payload = isMtz
                    ? { kind: 'mtz', buffer: await readBuffer(file), fileName: file.name }
                    : { kind: 'hkl', text: await readText(file), fileName: file.name };
                const res = await worker.post(payload);
                results.append(res.ok ? resultCard(file.name, res) : errorCard(file.name, res.error));
            } catch (err) {
                results.append(errorCard(file.name, String(err.message || err)));
            }
            done++;
        }

        worker.terminate();
        worker = null;
        status.textContent = `Done — ${done} file(s) merged.`;
        status.className = 'status done';
        btn.disabled = false;
        dz.clear();
    });

    view.append(dz.node, el('div', { class: 'toolbar' }, btn, status), results);
}

function resultCard(name, res) {
    const out = res.out;
    const card = el('div', { class: 'card file-card' });

    const sg = out.summary.bestSpaceGroup ? `${out.summary.bestSpaceGroup} (Laue ${out.summary.laueClass})` : '—';
    card.append(el('div', { class: 'file-head' },
        el('span', { class: 'fname' }, name),
        el('span', { class: 'fmeta' }, `merged under ${sg} · ${res.ms} ms`),
    ));

    const m = out.merge;
    if (!m || !m.statistics) {
        card.append(el('p', { class: 'status error' }, 'No merging statistics — the Laue class could not be determined from this data.'));
        return card;
    }
    const st = m.statistics;

    const rows = [
        ['Rmerge', fmt(st.rMerge, 4)],
        ['Rmeas', fmt(st.rMeas, 4)],
        ['Rpim', fmt(st.rPim, 4)],
        ['Completeness (all)', pct(st.completeness)],
        ['Redundancy', fmt(st.meanMultiplicity, 2)],
        ['dmin / dmax (Å)', `${fmt(st.dmin, 3)} / ${fmt(st.dmax, 3)}`],
        ['<I/σ>', fmt(st.meanIsig, 2)],
        ['Observations', String(st.nObs)],
        ['Unique reflections', String(st.nUnique)],
    ];
    if (st.dIsig1 != null) {
        rows.push(['I/σ ≥ 1 limit', `${fmt(st.dIsig1, 3)} Å (${pct(st.completenessIsig1)} complete)`]);
    }
    if (st.dCC30 != null) {
        rows.push(['CC½ ≥ 0.30 limit', `${fmt(st.dCC30, 3)} Å (${pct(st.completenessCC30)} complete)`]);
    }

    const t = el('table', { class: 'data' });
    for (const [k, v] of rows) {
        t.append(el('tr', {}, el('th', {}, k), el('td', { class: 'num' }, v)));
    }
    card.append(t);

    if (m.report) {
        card.append(el('details', {},
            el('summary', {}, 'Full merging report'),
            el('pre', { class: 'report' }, m.report),
        ));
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
