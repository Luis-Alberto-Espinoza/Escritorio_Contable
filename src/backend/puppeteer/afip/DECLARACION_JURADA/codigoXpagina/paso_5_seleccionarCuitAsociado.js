// paso_5_seleccionarCuitAsociado.js
// En la vista "Nuevo", elige la empresa/CUIT en el <select> nativo de Vaadin.
// Los clientes SIN asociados no tienen este select → se saltea (no es error).
//
// El <select> es nativo (v-select-select); sus opciones son "CUIT - RAZON SOCIAL".
// Localmente no siempre tenemos el número de CUIT del asociado (empresas[].cuit
// suele ser null), pero sí la razón social. Por eso matcheamos, en este orden:
//   1. CUIT del contribuyente (exacto; no depende de cómo esté escrito el nombre), y si no,
//   2. razón social comparada SIN mayúsculas, acentos, puntos ni espacios
//      ("El Roble sas" = "EL ROBLE S.A.S.").

/**
 * @param {import('puppeteer').Page} page
 * @param {string} empresaObjetivo  razón social (o CUIT) a seleccionar.
 * @param {string} [cuitObjetivo]    CUIT del contribuyente: si viene, se busca primero por él.
 * @returns {Promise<{seleccionado:boolean, skipped?:boolean, texto?:string}>}
 */
async function ejecutar(page, empresaObjetivo, cuitObjetivo) {
    const objetivo = String(empresaObjetivo || '').trim();
    const cuit = String(cuitObjetivo || '').replace(/\D/g, '');
    if (!objetivo && !cuit) {
        console.log('[DDJJ paso_5] Sin empresa objetivo → skip.');
        return { seleccionado: false, skipped: true };
    }
    // CUIT: el explícito; si no vino, los dígitos del objetivo (por si mandaron un CUIT ahí).
    const objetivoDigits = cuit.length >= 8 ? cuit : objetivo.replace(/\D/g, '');

    // Vaadin pinta el form de "Nuevo" ANTES de llenar el <select> de CUIT/s (carga async).
    // Si leemos de una, la lista está vacía y parece "cliente sin asociados" → skip mudo y
    // la DDJJ sale para otro CUIT (en Windows/PC lenta pasa seguido). Si está el caption
    // "CUIT/s", esperamos las opciones (20s, igual que paso_2).
    const tieneCuitBox = await page.evaluate(() =>
        [...document.querySelectorAll('.v-captiontext')].some(c => /cuit/i.test(c.textContent))
    );
    if (tieneCuitBox) {
        try {
            await page.waitForFunction(() => Array.from(document.querySelectorAll('select.v-select-select'))
                .some(sel => Array.from(sel.options).some(o => (o.textContent || '').replace(/\D/g, '').length >= 8)),
            { timeout: 20000 });
        } catch (_) {
            throw new Error('La lista de CUIT/s del portal no cargó en 20s: no se pudo elegir la empresa');
        }
    }

    const resultado = await page.evaluate((obj, objDigits) => {
        // Solo letras y números: "EL ROBLE S.A.S." → "elroblesas" (puntos/espacios/acentos fuera).
        const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]/g, '');
        // La opción es "CUIT - RAZON SOCIAL": comparar el nombre sin el CUIT del frente.
        const nombreDe = (t) => norm(String(t || '').replace(/^[\d\s-]+/, ''));
        const objN = norm(obj);

        // Solo los selects que de verdad listan CUITs (alguna opción con >=8 dígitos).
        // Los clientes de una sola empresa NO muestran la caja de CUIT → no hay select
        // de estos → es "form directo" y se saltea (no es error).
        const selectsCuit = Array.from(document.querySelectorAll('select.v-select-select'))
            .filter(sel => Array.from(sel.options)
                .some(o => (o.textContent || '').replace(/\D/g, '').length >= 8));

        if (selectsCuit.length === 0) return { seleccionado: false, skipped: true };

        // 1ª vuelta por CUIT (en todos los selects); recién si no aparece, por nombre.
        const porDigitos = (o) => objDigits.length >= 8 && (o.textContent || '').replace(/\D/g, '').includes(objDigits);
        const porTexto = (o) => objN.length > 0 && nombreDe(o.textContent).includes(objN);
        for (const criterio of [porDigitos, porTexto]) {
            for (const sel of selectsCuit) {
                const opt = Array.from(sel.options).find(criterio);
                if (!opt) continue;
                sel.value = opt.value;
                sel.dispatchEvent(new Event('change', { bubbles: true }));
                // Confirmar que quedó SOLO esa opción marcada (si no, mejor cortar que seguir con otro CUIT).
                const marcadas = Array.from(sel.options).filter(o => o.selected);
                const ok = marcadas.length === 1 && marcadas[0] === opt;
                return { seleccionado: ok, noQuedo: !ok, texto: (opt.textContent || '').trim() };
            }
        }
        // Hay caja de CUIT pero el objetivo no está en la lista → error real.
        return { seleccionado: false, skipped: false };
    }, objetivo, objetivoDigits);

    if (resultado.seleccionado) {
        console.log(`[DDJJ paso_5] Empresa seleccionada → "${resultado.texto}"`);
    } else if (resultado.noQuedo) {
        throw new Error(`Se intentó elegir "${resultado.texto}" pero el portal no la dejó seleccionada`);
    } else if (resultado.skipped) {
        console.log('[DDJJ paso_5] No hay select de empresa (cliente sin asociados) → skip.');
    } else {
        throw new Error(`No se encontró "${objetivo}"${cuit ? ` (CUIT ${cuit})` : ''} en el select de empresa/CUIT del portal`);
    }

    return resultado;
}

module.exports = { ejecutar };
