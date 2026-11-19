// Lee la "Secuencia" del PDF del formulario (F.5111): "Original" o "Rectificativa N".
// La lista de fenix no la muestra y el acuse no la trae: sale solo de este PDF.
//   "Secuencia: Original"        → 'Original'
//   "Secuencia: Rectificativa 1" → 'Rect1'
// pdfjs como en el portable de Windows: worker con require.resolve y bytes, no la ruta.

/**
 * @param {Buffer} pdf  el PDF del formulario
 * @returns {Promise<string|null>} 'Original' | 'Rect<N>' | null si no se encontró
 */
async function leerSecuencia(pdf) {
    const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
    pdfjsLib.GlobalWorkerOptions.workerSrc = require.resolve('pdfjs-dist/legacy/build/pdf.worker.js');
    const doc = await pdfjsLib.getDocument({ data: new Uint8Array(pdf), verbosity: 0 }).promise;
    try {
        const pagina = await doc.getPage(1);
        const texto = (await pagina.getTextContent()).items.map(i => i.str).join(' ').replace(/\s+/g, ' ');
        const m = texto.match(/Secuencia\s*:\s*(Original|Rectificativa\s*(\d+))/i);
        if (!m) return null;
        return m[2] ? `Rect${m[2]}` : 'Original';
    } finally {
        await doc.destroy().catch(() => {});
    }
}

module.exports = { leerSecuencia };
