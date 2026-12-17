// Load the viewer only for PDFs. The library and worker always come from one lockfile entry.
export async function loadPdfLibrary() {
    const [pdf, worker] = await Promise.all([
        import('pdfjs-dist/legacy/build/pdf.mjs'),
        import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
    ]);
    pdf.GlobalWorkerOptions.workerSrc = worker.default;
    return pdf;
}

export function pdfOptions(source) {
    const root = import.meta.env?.DEV ? '/node_modules/pdfjs-dist/' : '/libs/pdfjs/';
    return {
        ...source,
        isEvalSupported: false,
        cMapUrl: root + 'cmaps/',
        cMapPacked: true,
        standardFontDataUrl: root + 'standard_fonts/',
        wasmUrl: root + 'wasm/',
        iccUrl: root + 'iccs/',
    };
}
