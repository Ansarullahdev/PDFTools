/* PDF Toolkit - All functionality */

// Theme toggle
(function() {
    const stored = localStorage.getItem('pdf-tools-theme');
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    const theme = stored !== null ? stored : (prefersDark ? 'dark' : 'light');
    document.documentElement.setAttribute('data-theme', theme);

    document.getElementById('theme-toggle')?.addEventListener('click', () => {
        const current = document.documentElement.getAttribute('data-theme');
        const next = current === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        localStorage.setItem('pdf-tools-theme', next);
    });
})();

// State
const state = {
    splitter: { file: null },
    'pdfToPng': { file: null },
    'pngToPdf': { files: [] },
    merge: { files: [] },
    compress: { file: null },
    extract: { file: null },
    rotate: { file: null }
};
const toolToState = {
    'splitter': 'splitter', 'pdf-to-png': 'pdfToPng', 'png-to-pdf': 'pngToPdf',
    'merge': 'merge', 'compress': 'compress', 'extract-pages': 'extract', 'rotate': 'rotate'
};

// Parse page range (e.g., "1,3-5,8" -> [1,3,4,5,8])
function parsePageRange(str, maxPages) {
    if (!str.trim()) return [];
    const pages = new Set();
    const parts = str.split(',').map(s => s.trim());
    for (const part of parts) {
        if (part.includes('-')) {
            const [a, b] = part.split('-').map(n => parseInt(n.trim(), 10));
            const start = Math.max(1, Math.min(a, b));
            const end = Math.min(maxPages, Math.max(a, b));
            for (let i = start; i <= end; i++) pages.add(i);
        } else {
            const n = parseInt(part, 10);
            if (n >= 1 && n <= maxPages) pages.add(n);
        }
    }
    return Array.from(pages).sort((a, b) => a - b);
}

// Resize image to max dimension, return as JPEG blob for smaller file size
async function resizeImageForPdf(file, maxDim, quality = 0.85) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
            URL.revokeObjectURL(url);
            let w = img.width, h = img.height;
            if (w > maxDim || h > maxDim) {
                if (w > h) {
                    h = Math.round((h * maxDim) / w);
                    w = maxDim;
                } else {
                    w = Math.round((w * maxDim) / h);
                    h = maxDim;
                }
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);
            canvas.toBlob(resolve, 'image/jpeg', quality);
        };
        img.onerror = reject;
        img.src = url;
    });
}

// Download blob
function downloadBlob(blob, filename) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
}

// Setup navigation
document.querySelectorAll('.nav-btn').forEach(btn => {
    btn.addEventListener('click', () => {
        const tool = btn.dataset.tool;
        document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tool-section').forEach(s => s.classList.remove('active'));
        btn.classList.add('active');
        document.getElementById(tool).classList.add('active');
        document.querySelector('.main-nav').classList.remove('open');
    });
});

document.querySelector('.mobile-menu-btn')?.addEventListener('click', () => {
    document.querySelector('.main-nav').classList.toggle('open');
});

document.querySelectorAll('[name="split-mode"]').forEach(radio => {
    radio.addEventListener('change', () => {
        document.getElementById('split-range').classList.toggle('hidden', radio.value !== 'range');
    });
});

// Upload zone logic
function setupUploadZone(zoneSelector, inputId, toolKey, options = {}) {
    const zone = document.querySelector(`.upload-zone[data-tool="${toolKey}"]`);
    const input = document.getElementById(inputId);
    const optionsPanel = document.getElementById(options.optionsPanelId || `${toolKey}-options`);

    if (!zone || !input) return;

    const accept = options.accept || 'application/pdf';
    input.accept = accept;
    if (options.multiple) input.multiple = true;

    zone.addEventListener('click', () => input.click());

    zone.addEventListener('dragover', (e) => {
        e.preventDefault();
        zone.classList.add('dragover');
    });
    zone.addEventListener('dragleave', () => zone.classList.remove('dragover'));
    zone.addEventListener('drop', (e) => {
        e.preventDefault();
        zone.classList.remove('dragover');
        if (e.dataTransfer.files.length) {
            input.files = e.dataTransfer.files;
            input.dispatchEvent(new Event('change'));
        }
    });

    input.addEventListener('change', (e) => {
        const files = Array.from(e.target.files || []);
        if (files.length) {
            const sk = toolToState[toolKey] || toolKey;
            if (options.multiple || toolKey === 'png-to-pdf') {
                state[sk].files = files;
            } else {
                state[sk].file = files[0];
            }
            optionsPanel?.classList.remove('hidden');
            if (options.onChange) options.onChange(files);
        }
    });
}

// ========== PDF Splitter ==========
setupUploadZone('.upload-zone[data-tool="splitter"]', 'split-input', 'splitter', { optionsPanelId: 'split-options' });

document.getElementById('split-btn').addEventListener('click', async () => {
    const file = state.splitter.file;
    if (!file) return;

    const btn = document.getElementById('split-btn');
    btn.disabled = true;
    btn.classList.add('loading');

    try {
        const bytes = await file.arrayBuffer();
        const pdfDoc = await PDFLib.PDFDocument.load(bytes);
        const totalPages = pdfDoc.getPageCount();

        const mode = document.querySelector('input[name="split-mode"]:checked').value;
        let pageIndices;
        if (mode === 'range') {
            const rangeStr = document.getElementById('split-range').value;
            pageIndices = parsePageRange(rangeStr, totalPages);
            if (pageIndices.length === 0) {
                alert('Invalid page range');
                return;
            }
        } else {
            pageIndices = Array.from({ length: totalPages }, (_, i) => i + 1);
        }

        const output = document.getElementById('split-output');
        const downloadsDiv = document.getElementById('split-downloads');
        downloadsDiv.innerHTML = '';
        output.classList.remove('hidden');
        document.getElementById('split-options').classList.add('hidden');

        const baseName = file.name.replace(/\.pdf$/i, '');

        for (const pageNum of pageIndices) {
            const newPdf = await PDFLib.PDFDocument.create();
            const [page] = await newPdf.copyPages(pdfDoc, [pageNum - 1]);
            newPdf.addPage(page);
            const pdfBytes = await newPdf.save({ useObjectStreams: true });
            const blob = new Blob([pdfBytes], { type: 'application/pdf' });

            const dbtn = document.createElement('button');
            dbtn.className = 'download-btn';
            dbtn.textContent = `Download page ${pageNum} (${baseName}_page_${pageNum}.pdf)`;
            dbtn.onclick = () => downloadBlob(blob, `${baseName}_page_${pageNum}.pdf`);
            downloadsDiv.appendChild(dbtn);
        }

        document.querySelector('#split-output .output-info').textContent =
            `Split ${pageIndices.length} page(s). Click to download each file.`;
    } catch (err) {
        alert('Error: ' + err.message);
    } finally {
        btn.disabled = false;
        btn.classList.remove('loading');
    }
});

// ========== PDF to PNG ==========
setupUploadZone('.upload-zone[data-tool="pdf-to-png"]', 'pdf2png-input', 'pdf-to-png', { optionsPanelId: 'pdf2png-options' });

document.getElementById('pdf2png-scale').addEventListener('input', (e) => {
    document.getElementById('scale-value').textContent = e.target.value + 'x';
});

document.getElementById('pdf2png-quality').addEventListener('input', (e) => {
    document.getElementById('quality-value').textContent = Math.round(parseFloat(e.target.value) * 100) + '%';
});

document.getElementById('pdf2png-format').addEventListener('change', (e) => {
    document.getElementById('pdf2png-quality-wrap').style.display = e.target.value === 'jpeg' ? 'flex' : 'none';
});

document.getElementById('pdf2png-btn').addEventListener('click', async () => {
    const file = state.pdfToPng.file;
    if (!file) return;

    const btn = document.getElementById('pdf2png-btn');
    btn.disabled = true;
    btn.classList.add('loading');
    let fileUrl;

    try {
        const format = document.getElementById('pdf2png-format').value;
        const quality = parseFloat(document.getElementById('pdf2png-quality').value) || 0.82;
        const scale = parseFloat(document.getElementById('pdf2png-scale').value) || 1.5;
        const maxDim = 1400;
        fileUrl = URL.createObjectURL(file);
        const pdf = await pdfjsLib.getDocument(fileUrl).promise;
        const totalPages = pdf.numPages;

        const output = document.getElementById('pdf2png-output');
        const downloadsDiv = document.getElementById('pdf2png-downloads');
        downloadsDiv.innerHTML = '';
        output.classList.remove('hidden');
        document.getElementById('pdf2png-options').classList.add('hidden');

        const baseName = file.name.replace(/\.pdf$/i, '');
        const ext = format === 'jpeg' ? 'jpg' : 'png';
        const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';

        for (let i = 1; i <= totalPages; i++) {
            const page = await pdf.getPage(i);
            let viewport = page.getViewport({ scale });
            let w = viewport.width, h = viewport.height;
            if (w > maxDim || h > maxDim) {
                const s = Math.min(maxDim / w, maxDim / h);
                viewport = page.getViewport({ scale: scale * s });
                w = viewport.width;
                h = viewport.height;
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            await page.render({ canvasContext: ctx, viewport }).promise;

            canvas.toBlob((blob) => {
                const dbtn = document.createElement('button');
                dbtn.className = 'download-btn';
                dbtn.textContent = `Download page ${i} (${baseName}_page_${i}.${ext})`;
                dbtn.onclick = () => downloadBlob(blob, `${baseName}_page_${i}.${ext}`);
                downloadsDiv.appendChild(dbtn);
            }, mime, format === 'jpeg' ? quality : undefined);
        }

        document.querySelector('#pdf2png-output .output-info').textContent =
            `Converted ${totalPages} page(s). Using ${format.toUpperCase()} for smaller files (~10MB target).`;
    } catch (err) {
        alert('Error: ' + err.message);
    } finally {
        if (fileUrl) URL.revokeObjectURL(fileUrl);
        btn.disabled = false;
        btn.classList.remove('loading');
    }
});

// ========== PNG to PDF ==========
setupUploadZone('.upload-zone[data-tool="png-to-pdf"]', 'png2pdf-input', 'png-to-pdf', {
    accept: 'image/png,image/jpeg,image/jpg',
    multiple: true,
    optionsPanelId: 'png2pdf-options',
    onChange: (files) => {
        const preview = document.getElementById('png2pdf-preview');
        preview.innerHTML = '';
        files.forEach((file, i) => {
            const div = document.createElement('div');
            div.className = 'image-preview-item';
            const img = document.createElement('img');
            img.src = URL.createObjectURL(file);
            const rm = document.createElement('button');
            rm.className = 'remove-img';
            rm.textContent = '×';
            rm.onclick = () => {
                state.pngToPdf.files = state.pngToPdf.files.filter((_, idx) => idx !== i);
                div.remove();
            };
            div.appendChild(img);
            div.appendChild(rm);
            preview.appendChild(div);
        });
    }
});

document.getElementById('png2pdf-btn').addEventListener('click', async () => {
    const files = state.pngToPdf.files;
    if (!files.length) return;

    const btn = document.getElementById('png2pdf-btn');
    btn.disabled = true;
    btn.classList.add('loading');

    try {
        const maxDim = parseInt(document.getElementById('png2pdf-maxdim').value, 10) || 1200;
        const pdfDoc = await PDFLib.PDFDocument.create();

        for (const file of files) {
            const blob = await resizeImageForPdf(file, maxDim, 0.85);
            const bytes = await blob.arrayBuffer();
            const img = await pdfDoc.embedJpg(bytes);
            const page = pdfDoc.addPage([img.width, img.height]);
            page.drawImage(img, { x: 0, y: 0, width: img.width, height: img.height });
        }

        const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
        const blob = new Blob([pdfBytes], { type: 'application/pdf' });

        document.getElementById('png2pdf-output').classList.remove('hidden');
        document.getElementById('png2pdf-options').classList.add('hidden');
        document.querySelector('#png2pdf-output .output-info').textContent =
            `Created PDF with ${files.length} page(s).`;
        document.getElementById('png2pdf-download').onclick = () =>
            downloadBlob(blob, 'converted.pdf');
    } catch (err) {
        alert('Error: ' + err.message);
    } finally {
        btn.disabled = false;
        btn.classList.remove('loading');
    }
});

// ========== Merge PDF ==========
setupUploadZone('.upload-zone[data-tool="merge"]', 'merge-input', 'merge', {
    optionsPanelId: 'merge-options',
    multiple: true,
    onChange: (files) => {
        const list = document.getElementById('merge-file-list');
        list.innerHTML = '';
        files.forEach((file, i) => {
            const item = document.createElement('div');
            item.className = 'file-item';
            item.textContent = file.name;
            const rm = document.createElement('button');
            rm.className = 'remove-btn';
            rm.textContent = 'Remove';
            rm.onclick = () => {
                state.merge.files = state.merge.files.filter((_, idx) => idx !== i);
                item.remove();
            };
            item.appendChild(rm);
            list.appendChild(item);
        });
    }
});

document.getElementById('merge-btn').addEventListener('click', async () => {
    const files = state.merge.files;
    if (!files.length) return;

    const btn = document.getElementById('merge-btn');
    btn.disabled = true;
    btn.classList.add('loading');

    try {
        const merged = await PDFLib.PDFDocument.create();

        for (const file of files) {
            const bytes = await file.arrayBuffer();
            const src = await PDFLib.PDFDocument.load(bytes);
            const pages = await merged.copyPages(src, Array.from({ length: src.getPageCount() }, (_, i) => i));
            pages.forEach(p => merged.addPage(p));
        }

        const pdfBytes = await merged.save({ useObjectStreams: true });
        const blob = new Blob([pdfBytes], { type: 'application/pdf' });

        document.getElementById('merge-output').classList.remove('hidden');
        document.getElementById('merge-options').classList.add('hidden');
        document.querySelector('#merge-output .output-info').textContent =
            `Merged ${files.length} file(s) into one PDF.`;
        document.getElementById('merge-download').onclick = () =>
            downloadBlob(blob, 'merged.pdf');
    } catch (err) {
        alert('Error: ' + err.message);
    } finally {
        btn.disabled = false;
        btn.classList.remove('loading');
    }
});

// ========== Compress PDF ==========
setupUploadZone('.upload-zone[data-tool="compress"]', 'compress-input', 'compress', { optionsPanelId: 'compress-options' });

document.getElementById('compress-btn').addEventListener('click', async () => {
    const file = state.compress.file;
    if (!file) return;

    const btn = document.getElementById('compress-btn');
    btn.disabled = true;
    btn.classList.add('loading');

    try {
        const bytes = await file.arrayBuffer();
        const pdfDoc = await PDFLib.PDFDocument.load(bytes, { ignoreEncryption: true });
        const pdfBytes = await pdfDoc.save({ useObjectStreams: true });

        const blob = new Blob([pdfBytes], { type: 'application/pdf' });
        const origSize = (file.size / 1024).toFixed(1);
        const newSize = (blob.size / 1024).toFixed(1);

        document.getElementById('compress-output').classList.remove('hidden');
        document.getElementById('compress-options').classList.add('hidden');
        document.querySelector('#compress-output .output-info').textContent =
            `Original: ${origSize} KB → Compressed: ${newSize} KB`;
        document.getElementById('compress-download').onclick = () =>
            downloadBlob(blob, file.name.replace(/\.pdf$/i, '_compressed.pdf'));
    } catch (err) {
        alert('Error: ' + err.message);
    } finally {
        btn.disabled = false;
        btn.classList.remove('loading');
    }
});

// ========== Extract Pages ==========
setupUploadZone('.upload-zone[data-tool="extract-pages"]', 'extract-input', 'extract-pages', { optionsPanelId: 'extract-options' });

document.getElementById('extract-btn').addEventListener('click', async () => {
    const file = state.extract.file;
    if (!file) return;

    const rangeStr = document.getElementById('extract-range').value;
    if (!rangeStr.trim()) {
        alert('Enter page range (e.g., 1,3-5,8)');
        return;
    }

    const btn = document.getElementById('extract-btn');
    btn.disabled = true;
    btn.classList.add('loading');

    try {
        const bytes = await file.arrayBuffer();
        const pdfDoc = await PDFLib.PDFDocument.load(bytes);
        const totalPages = pdfDoc.getPageCount();
        const pageIndices = parsePageRange(rangeStr, totalPages);

        if (pageIndices.length === 0) {
            alert('Invalid page range');
            return;
        }

        const newPdf = await PDFLib.PDFDocument.create();
        const pages = await newPdf.copyPages(pdfDoc, pageIndices.map(n => n - 1));
        pages.forEach(p => newPdf.addPage(p));

        const pdfBytes = await newPdf.save({ useObjectStreams: true });
        const blob = new Blob([pdfBytes], { type: 'application/pdf' });

        document.getElementById('extract-output').classList.remove('hidden');
        document.getElementById('extract-options').classList.add('hidden');
        document.querySelector('#extract-output .output-info').textContent =
            `Extracted pages: ${pageIndices.join(', ')}`;
        document.getElementById('extract-download').onclick = () =>
            downloadBlob(blob, file.name.replace(/\.pdf$/i, '_extracted.pdf'));
    } catch (err) {
        alert('Error: ' + err.message);
    } finally {
        btn.disabled = false;
        btn.classList.remove('loading');
    }
});

// ========== Rotate PDF ==========
setupUploadZone('.upload-zone[data-tool="rotate"]', 'rotate-input', 'rotate', { optionsPanelId: 'rotate-options' });

document.getElementById('rotate-btn').addEventListener('click', async () => {
    const file = state.rotate.file;
    if (!file) return;

    const mode = document.querySelector('input[name="rotate-mode"]:checked').value;
    const rangeStr = document.getElementById('rotate-range').value;
    const angle = parseInt(document.querySelector('input[name="rotate-dir"]:checked').value, 10);

    const btn = document.getElementById('rotate-btn');
    btn.disabled = true;
    btn.classList.add('loading');

    try {
        const bytes = await file.arrayBuffer();
        const pdfDoc = await PDFLib.PDFDocument.load(bytes);
        const totalPages = pdfDoc.getPageCount();

        let pageIndices;
        if (mode === 'all') {
            pageIndices = Array.from({ length: totalPages }, (_, i) => i);
        } else {
            const parsed = parsePageRange(rangeStr, totalPages);
            if (parsed.length === 0) {
                alert('Invalid page range');
                return;
            }
            pageIndices = parsed.map(n => n - 1);
        }

        for (const idx of pageIndices) {
            const page = pdfDoc.getPage(idx);
            const { rotate } = page;
            page.setRotation(rotate + angle);
        }

        const pdfBytes = await pdfDoc.save({ useObjectStreams: true });
        const blob = new Blob([pdfBytes], { type: 'application/pdf' });

        document.getElementById('rotate-output').classList.remove('hidden');
        document.getElementById('rotate-options').classList.add('hidden');
        document.querySelector('#rotate-output .output-info').textContent =
            `Rotated ${pageIndices.length} page(s).`;
        document.getElementById('rotate-download').onclick = () =>
            downloadBlob(blob, file.name.replace(/\.pdf$/i, '_rotated.pdf'));
    } catch (err) {
        alert('Error: ' + err.message);
    } finally {
        btn.disabled = false;
        btn.classList.remove('loading');
    }
});
