// portal/public/js/tools/checkcif.js — checkCIF/PLATON validation tool.
//
// CIF files are read with the File API and validated in a Web Worker using
// the checkCIF suite from the installed xrdspace package. Nothing is uploaded.

import { el, dropzone, makeWorker, readText, download, levelBadges } from '../ui.js';

export function renderCheckcif(view) {
    view.append(
        el('h2', {}, 'checkCIF / PLATON validation'),
        el('p', { class: 'sub' },
            'Validate crystal-structure CIF files against the checkCIF/PLATON test suite ',
            '(545 test definitions, 175 implemented checks). Reports mirror a genuine IUCr ',
            'checkCIF output: summary page, ALERTS grouped by level, click-to-expand explanations.'),
        el('div', { class: 'privacy' },
            el('strong', {}, 'Client-side: '),
            'your CIFs are read by the browser and validated in a Web Worker — they are never uploaded to the server.'),
    );

    const status = el('div', { class: 'status' });
    const results = el('div');
    let worker = null;

    const dz = dropzone({
        accept: '.cif',
        hint: 'One or more .cif files',
        onFiles: (files) => {
            btn.disabled = files.length === 0;
            status.textContent = files.length ? `${files.length} file(s) selected — ready.` : '';
            status.className = 'status';
        },
    });

    const btn = el('button', { class: 'primary', disabled: 'hidden' }, 'Validate');
    btn.disabled = true;

    const run = async () => {
        const files = dz.files;
        if (!files.length) return;
        btn.disabled = true;
        results.innerHTML = '';
        worker = makeWorker('/js/workers/checkcif.worker.js');

        let done = 0;
        for (const file of files) {
            status.textContent = `Validating ${file.name} (${done + 1}/${files.length})…`;
            try {
                const cif = await readText(file);
                const res = await worker.post({ cif, fileName: file.name });
                results.append(res.ok ? resultCard(file.name, res) : errorCard(file.name, res.error));
            } catch (err) {
                results.append(errorCard(file.name, String(err.message || err)));
            }
            done++;
        }

        worker.terminate();
        worker = null;
        status.textContent = `Done — ${done} file(s) validated.`;
        status.className = 'status done';
        btn.disabled = false;
        dz.clear();
    };

    btn.addEventListener('click', run);
    view.append(dz.node, el('div', { class: 'toolbar' }, btn, status), results);
}

function resultCard(fileName, res) {
    const card = el('div', { class: 'card file-card' });

    const head = el('div', { class: 'file-head' },
        el('span', { class: 'fname' }, fileName),
        levelBadges(res.counts),
        el('span', { class: 'fmeta' }, `${res.nAlerts} alerts · ${res.ms} ms · ${res.nImpl}/${res.nDefs} checks`),
    );
    card.append(head);

    // --- actions ---
    const txtDetails = el('details', {},
        el('summary', {}, 'Text report'),
        el('pre', { class: 'report' }, res.text),
    );
    const htmlBox = el('div', { hidden: 'hidden' });
    const previewBtn = el('button', { class: 'small' }, 'HTML preview');
    previewBtn.addEventListener('click', () => {
        if (htmlBox.hidden) {
            if (!htmlBox.firstChild) {
                // The report is self-contained HTML with native <details>;
                // sandbox="" keeps it fully inert.
                htmlBox.append(el('iframe', { class: 'html-preview', sandbox: '', srcdoc: res.html }));
            }
            htmlBox.hidden = false;
            previewBtn.textContent = 'Hide HTML preview';
        } else {
            htmlBox.hidden = true;
            previewBtn.textContent = 'HTML preview';
        }
    });

    card.append(
        el('div', { class: 'file-actions' },
            previewBtn,
            el('button', { class: 'small', onclick: () => download(`${fileName}.checkcif.txt`, res.text) }, '⬇ .txt'),
            el('button', { class: 'small', onclick: () => download(`${fileName}.checkcif.html`, res.html, 'text/html') }, '⬇ .html'),
        ),
        txtDetails,
        htmlBox,
    );
    return card;
}

function errorCard(fileName, error) {
    return el('div', { class: 'card file-card' },
        el('div', { class: 'file-head' },
            el('span', { class: 'fname' }, fileName),
            el('span', { class: 'status error' }, `Failed: ${error}`),
        ),
    );
}
