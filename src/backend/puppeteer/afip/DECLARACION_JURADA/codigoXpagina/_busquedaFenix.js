// _busquedaFenix.js
// La BÚSQUEDA de "Mis Aplicaciones Web" (fenix), compartida por:
//   - DDJJ → Buscar borrador (flujos/flujo_buscar.js)
//   - DDJJ descargas (ddjjDescargas): bajar PDF / Acuse de las presentadas
//
// El landing de fenix ES el form de búsqueda (Organismo / Formulario / Período / Estado…).
// "ACEPTAR" dispara la búsqueda (NO "Buscar", que es la solapa). La lista trae las DDJJ de
// TODOS los CUIT del login (encabezado "CUITS: [27…, 30…], Formulario: 5111, Período fiscal: …").
//
// Cada fila tiene un desplegable "Acciones" (v-filterselect): la flecha .v-filterselect-button
// abre el menú (.gwt-MenuItem). Según el estado: Ver / Editar / Borrar (borrador) o
// Ver / Rectificar / PDF / Acuse (presentada).

const paso6 = require('./paso_6_completarFormularioDDJJ.js');
const nav = require('./_navegacion.js');

const SEL_FILAS = '.v-table-row, .v-table-row-odd';

/** Vuelca las tablas de resultados (headers + filas; marca botones/íconos por celda). */
async function volcarResultados(page, { max = 500 } = {}) {
    return await page.evaluate((selFilas, m) => {
        const txt = (el) => (el && el.textContent || '').replace(/\s+/g, ' ').trim();
        const celda = (c) => {
            const b = c.querySelector('.v-button-caption');
            const img = c.querySelector('img');
            if (b || img) return `[btn:${(b && txt(b)) || (img && (img.getAttribute('src') || '').split('/').pop()) || '?'}]`;
            return txt(c);
        };
        return Array.from(document.querySelectorAll('.v-table')).map(t => {
            let headers = Array.from(t.querySelectorAll('.v-table-header-cell .v-table-caption-container')).map(txt).filter(Boolean);
            if (!headers.length) headers = Array.from(t.querySelectorAll('.v-table-header-cell')).map(txt).filter(Boolean);
            const filas = Array.from(t.querySelectorAll(selFilas)).slice(0, m)
                .map(tr => Array.from(tr.querySelectorAll('.v-table-cell-content')).map(celda));
            return { headers, filas };
        }).filter(t => t.headers.length || t.filas.length);
    }, SEL_FILAS, max);
}

/** De las celdas crudas arma objetos {cuit, est, formulario, periodo, estado, fechaMod} por match
 *  (robusto al orden de columnas). Descarta filas que no parecen una DDJJ.
 *  est = columna "EST." (establecimiento; casi siempre 0): la celda que sigue al CUIT.
 *  Original y rectificativa del mismo período son filas distintas con distinta fecha. */
function parseResultados(tablas) {
    const out = [];
    for (const t of tablas) {
        for (const cells of t.filas) {
            const find = (re) => cells.find(c => re.test(c)) || '';
            const periodo = cells.find(c => /^\d{6}$/.test(c)) || '';
            const estado = find(/borrador|presentad|en proceso|con error/i);
            if (!periodo && !estado) continue;     // no parece fila de DDJJ
            const iCuit = cells.findIndex(c => /^\d{11}$/.test(c));
            const est = iCuit >= 0 && /^\d{1,3}$/.test(cells[iCuit + 1] || '') ? cells[iCuit + 1] : '';
            out.push({
                cuit: iCuit >= 0 ? cells[iCuit] : '',
                est,
                formulario: find(/F\.\d/i),
                periodo,
                estado,
                fechaMod: find(/\d{2}-\d{2}-\d{4}/),
                cells
            });
        }
    }
    return out;
}

/** Marca (data-ddjj-acc) la flecha "Acciones" de una fila: por índice o por la fila parseada. */
async function marcarAcciones(page, fila) {
    return await page.evaluate((selFilas, f) => {
        const txt = (el) => (el && el.textContent || '').replace(/\s+/g, ' ').trim();
        const rows = Array.from(document.querySelectorAll(selFilas));
        const row = typeof f === 'number'
            ? rows[f]
            // Por clave: la fila cuyas celdas tienen el mismo CUIT, EST., período y fecha.
            : rows.find(r => {
                const cs = Array.from(r.querySelectorAll('.v-table-cell-content')).map(txt);
                const iCuit = cs.indexOf(f.cuit);
                return iCuit >= 0 && (cs[iCuit + 1] || '') === (f.est || cs[iCuit + 1] || '')
                    && cs.includes(f.periodo) && (!f.fechaMod || cs.includes(f.fechaMod));
            });
        if (!row) return false;
        const btn = row.querySelector('.v-filterselect-button');
        if (!btn) return false;
        document.querySelectorAll('[data-ddjj-acc]').forEach(e => e.removeAttribute('data-ddjj-acc'));
        btn.setAttribute('data-ddjj-acc', '1');
        return true;
    }, SEL_FILAS, fila);
}

/**
 * Abre el desplegable "Acciones" de una fila y clickea la opción.
 * @param {number|Object} fila  índice en la tabla, o la fila de parseResultados (se busca por clave)
 * @param {string} accion       'Ver' | 'Editar' | 'Borrar' | 'Rectificar' | 'PDF' | 'Acuse'
 */
async function abrirAccion(page, fila, accion) {
    const marcado = await marcarAcciones(page, fila);
    if (!marcado) {
        return { ok: false, motivo: typeof fila === 'number' ? 'sin dropdown de Acciones en la fila' : 'la fila ya no está en la lista' };
    }

    const el = await page.$('[data-ddjj-acc]');
    try { await el.scrollIntoView(); } catch (_) {}
    await el.click();
    await page.waitForFunction(() => {
        const p = document.querySelector('.v-filterselect-suggestpopup');
        return p && p.querySelectorAll('.gwt-MenuItem').length > 0;
    }, { timeout: 10000 }).catch(() => {});

    const opciones = await page.evaluate(() =>
        Array.from(document.querySelectorAll('.v-filterselect-suggestpopup .gwt-MenuItem')).map(m => (m.textContent || '').trim()).filter(Boolean));
    console.log('[DDJJ fenix] Acciones disponibles:', opciones.join(' · ') || '(ninguna)');

    const handle = await page.evaluateHandle((acc) => {
        return Array.from(document.querySelectorAll('.v-filterselect-suggestpopup .gwt-MenuItem'))
            .find(m => new RegExp(`^\\s*${acc}\\s*$`, 'i').test(m.textContent || '')) || null;
    }, accion);
    const item = handle.asElement();
    if (!item) {
        await page.keyboard.press('Escape').catch(() => {});   // no dejar el menú abierto
        return { ok: false, opciones, motivo: `no apareció la opción "${accion}"` };
    }
    await item.click();
    return { ok: true, opciones, accion };
}

/** Click en el botón visible cuyo caption cumple `patron` (string de RegExp). */
async function clickBoton(page, patron, { preferirClase } = {}) {
    const handle = await page.evaluateHandle((p, clase) => {
        const btns = Array.from(document.querySelectorAll('.v-button')).filter(b => {
            if (b.offsetParent === null) return false;
            const c = b.querySelector('.v-button-caption');
            return c && new RegExp(p, 'i').test((c.textContent || '').trim());
        });
        return (clase && btns.find(b => b.className.includes(clase))) || btns[0] || null;
    }, patron, preferirClase || null);
    const el = handle.asElement();
    if (!el) return false;
    try { await el.scrollIntoView(); } catch (_) {}
    await el.click();
    return true;
}

/** ¿Está la lista de resultados? (encabezado "CUITS: [" de fenix) */
function hayListaResultados() {
    return /CUITS:\s*\[/i.test(document.body ? document.body.innerText : '');
}

/**
 * Completa los filtros y busca. Debe estar en el form de búsqueda (landing de fenix o tras irABuscar).
 * @param {Object} filtros { organismo, formulario, periodo (AAAAMM) }
 * @param {Object} [opciones]
 * @param {boolean} [opciones.confirmarLista]  true = esperar el encabezado "CUITS: [" de la lista;
 *        si no aparece es ERROR (no "sin resultados"). false = espera fija (como siempre en Buscar).
 * @returns {Promise<{resForm, tablas, resultados}>}
 */
async function buscar(page, filtros, { confirmarLista = false } = {}) {
    const resForm = await paso6.ejecutar(page, filtros);
    console.log(`[DDJJ fenix] Filtros: "${resForm.valorOrganismo}" / "${resForm.valorFormulario}" / "${resForm.valorPeriodo}"`);
    if (!resForm.periodoOk) throw new Error(`El período no quedó cargado (quedó "${resForm.valorPeriodo}", se pidió ${filtros.periodo})`);

    console.log('[DDJJ fenix] Click "Aceptar" (inicia la búsqueda)...');
    await nav.esperarVaadinIdle(page);
    if (!await clickBoton(page, '^aceptar$', { preferirClase: 'eFormAceptarButton' })) {
        throw new Error('No se encontró el botón "Aceptar" de la búsqueda');
    }
    await nav.esperarVaadinIdle(page);

    if (confirmarLista) {
        await page.waitForFunction(hayListaResultados, { timeout: 30000 })
            .catch(() => { throw new Error(`La búsqueda del período ${filtros.periodo} no mostró la lista de resultados (30 s)`); });
        await nav.esperarVaadinIdle(page);
        await new Promise(r => setTimeout(r, 800));   // filas de la tabla, que llegan después del encabezado
    } else {
        await new Promise(r => setTimeout(r, 2000));
    }

    const tablas = await volcarResultados(page);
    const resultados = parseResultados(tablas);
    console.log(`[DDJJ fenix] ${resultados.length} resultado(s):`);
    resultados.forEach((r, i) => console.log(`   [${i}] ${r.estado || '?'} · período ${r.periodo} · est ${r.est || '?'} · ${r.formulario} · mod ${r.fechaMod} · CUIT ${r.cuit}`));
    return { resForm, tablas, resultados };
}

/** Vuelve al form de búsqueda con la solapa "BUSCAR" (para buscar otro período). */
async function irABuscar(page) {
    if (!await clickBoton(page, '^buscar$')) throw new Error('No se encontró la solapa "Buscar" de Mis Aplicaciones Web');
    await nav.esperarVaadinIdle(page);
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.v-captiontext'))
        .some(c => /^organismo$/i.test((c.textContent || '').replace(/[\s*]+/g, ' ').trim())),
    { timeout: 20000 }).catch(() => { throw new Error('La solapa "Buscar" no mostró el formulario de búsqueda'); });
}

module.exports = { volcarResultados, parseResultados, abrirAccion, buscar, irABuscar, clickBoton, hayListaResultados };
