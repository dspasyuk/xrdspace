// portal/public/js/tools/checkcif.js — checkCIF/PLATON validation tool.
//
// CIF files are read with the File API and validated in a Web Worker using
// the checkCIF suite from the installed xrdspace package. Nothing is uploaded.
//
// After validation the HTML report is shown immediately in a full-page viewer
// (like the genuine IUCr checkCIF page). Each result can be exported as PDF
// (via the browser's Save-as-PDF engine), HTML or plain text, or opened as a
// standalone full page in a new tab.

import { el, dropzone, makeWorker, readText, download, levelBadges } from '../ui.js';

export function renderCheckcif(view) {
    view.append(
        el('h2', {}, 'checkCIF / PLATON validation'),
        el('p', { class: 'sub' },
            'Validate crystal-structure CIF files against the checkCIF/PLATON test suite ',
            '(545 test definitions, 175 implemented checks). The report is displayed full-page, ',
            'like the genuine IUCr checkCIF output, and can be saved as PDF, HTML or text.'),
        el('div', { class: 'privacy' },
            el('strong', {}, 'Client-side: '),
            'your CIFs are read by the browser and validated in a Web Worker — they are never uploaded to the server.'),
    );

    const status = el('div', { class: 'status' });
    const reportArea = el('div', { class: 'report-area' });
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
        reportArea.innerHTML = '';
        worker = makeWorker('/js/workers/checkcif.worker.js');

        const results = [];
        let done = 0;
        for (const file of files) {
            status.textContent = `Validating ${file.name} (${done + 1}/${files.length})…`;
            try {
                const cif = await readText(file);
                const res = await worker.post({ cif, fileName: file.name });
                results.push(res.ok
                    ? { name: file.name, counts: res.counts, nAlerts: res.nAlerts, ms: res.ms, nImpl: res.nImpl, nDefs: res.nDefs, text: res.text, html: res.html }
                    : { name: file.name, error: res.error });
            } catch (err) {
                results.push({ name: file.name, error: String(err.message || err) });
            }
            done++;
        }

        worker.terminate();
        worker = null;
        const okCount = results.filter((r) => !r.error).length;
        status.textContent = `Done — ${okCount} of ${results.length} file(s) validated.`;
        status.className = results.some((r) => r.error) ? 'status error' : 'status done';
        btn.disabled = false;
        dz.clear();
        renderReportViewer(reportArea, results);
    };

    btn.addEventListener('click', run);
    view.append(dz.node, el('div', { class: 'toolbar' }, btn, status), reportArea);
}

// --- report viewer -------------------------------------------------------

function renderReportViewer(container, results) {
    container.innerHTML = '';

    // Failed files are reported as compact error cards above the viewer.
    for (const r of results) {
        if (r.error) {
            container.append(el('div', { class: 'card file-card' },
                el('div', { class: 'file-head' },
                    el('span', { class: 'fname' }, r.name),
                    el('span', { class: 'status error' }, `Failed: ${r.error}`),
                ),
            ));
        }
    }

    const ok = results.filter((r) => !r.error);
    if (!ok.length) return;

    // NOTE: srcdoc is deliberately NOT set here. Setting it twice (attribute at
    // creation + property in show()) leaves a sandboxed srcdoc frame blank in
    // Chromium; show() below is the single place that assigns it, after the
    // frame is already in the document.
    const frame = el('iframe', {
        class: 'report-frame', sandbox: '', title: 'checkCIF report',
    });
    const badgeWrap = el('span', { class: 'badges' });
    const meta = el('span', { class: 'fmeta' });

    let current = 0;
    let select = null;

    const show = (i) => {
        current = i;
        const r = ok[i];
        frame.srcdoc = r.html;
        badgeWrap.innerHTML = '';
        badgeWrap.append(levelBadges(r.counts));
        meta.textContent = `${r.nAlerts} alerts · ${r.ms} ms · ${r.nImpl}/${r.nDefs} checks`;
        if (select) select.value = String(i);
    };

    // Full-page mode: expand the report frame to cover the whole viewport (like
    // the genuine checkCIF page). Done in-page rather than via window.open,
    // which popup blockers (and some embedded browsers) reject.
    const fsClose = el('button', {
        class: 'fs-close', title: 'Exit full page (Esc)', onclick: () => setFullscreen(false),
    }, '✕ close');
    fsClose.hidden = true;

    let fsOn = false;
    const onKey = (e) => { if (e.key === 'Escape') setFullscreen(false); };
    function setFullscreen(on) {
        if (fsOn === on) return;
        fsOn = on;
        frame.classList.toggle('fs-report', on);
        fsClose.hidden = !on;
        document.body.classList.toggle('fs-active', on);
        if (on) document.addEventListener('keydown', onKey);
        else document.removeEventListener('keydown', onKey);
    }

    const controls = [];
    if (ok.length > 1) {
        select = el('select', {
            class: 'file-select', title: 'Choose a file',
            onchange: (e) => show(Number(e.target.value)),
        }, ...ok.map((r, i) => el('option', { value: String(i) }, r.name)));
        controls.push(select);
    }
    controls.push(
        badgeWrap, meta,
        el('span', { class: 'spacer' }),
        el('button', {
            class: 'small primary', title: 'Save as PDF (opens the browser print dialog)',
            onclick: () => exportPdf(ok[current].name, ok[current].html),
        }, '⬇ PDF'),
        el('button', {
            class: 'small', onclick: () => download(`${ok[current].name}.checkcif.html`, ok[current].html, 'text/html'),
        }, '⬇ .html'),
        el('button', {
            class: 'small', onclick: () => download(`${ok[current].name}.checkcif.txt`, ok[current].text, 'text/plain'),
        }, '⬇ .txt'),
        el('button', {
            class: 'small', title: 'View the report full page',
            onclick: () => setFullscreen(true),
        }, '⛶ full page'),
    );

    container.append(
        el('div', { class: 'toolbar report-toolbar' }, ...controls),
        frame,
        fsClose,
    );
    show(0);
}

// --- exports -------------------------------------------------------------

/**
 * Produce a PDF of the report using the browser's own print engine (Save as
 * PDF). The report is written into an off-screen frame, every alert
 * explanation is expanded, print-optimised CSS is injected, then the frame is
 * printed. This yields a crisp, vector, fully paginated PDF with no external
 * dependencies — reliable even for reports with hundreds of alerts (a
 * canvas-rasterising library would hit browser canvas-size limits there).
 */
function exportPdf(_fileName, html) {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.tabIndex = -1;
    frame.style.cssText = 'position:fixed;left:-9999px;top:0;width:860px;height:1100px;border:0;';
    document.body.appendChild(frame);

    const cleanup = () => { try { frame.remove(); } catch { /* already gone */ } };

    try {
        const doc = frame.contentDocument;
        doc.open();
        doc.write(html);          // trusted, self-contained report (no scripts)
        doc.close();

        // Expand every alert so its explanation is part of the PDF.
        doc.querySelectorAll('details').forEach((d) => { d.open = true; });

        // Print-friendly overrides: force light scheme, keep alerts intact
        // across page breaks, and make level badges print their colour.
        const style = doc.createElement('style');
        style.textContent = [
            '@media print {',
            '  :root { color-scheme: light; }',
            '  html, body { background: #fff !important; }',
            '  body { margin: 0 !important; max-width: none !important; }',
            '  h1, h2 { break-after: avoid; page-break-after: avoid; }',
            '  details.alert { break-inside: avoid; page-break-inside: avoid; }',
            '  .badge { -webkit-print-color-adjust: exact; print-color-adjust: exact; }',
            '}',
        ].join('\n');
        doc.head.appendChild(style);

        // Let layout settle, then print the frame's document.
        setTimeout(() => {
            try {
                frame.contentWindow.focus();
                frame.contentWindow.print();
            } catch { /* print unavailable */ }
            setTimeout(cleanup, 3000);
        }, 200);
    } catch {
        cleanup();
    }
}