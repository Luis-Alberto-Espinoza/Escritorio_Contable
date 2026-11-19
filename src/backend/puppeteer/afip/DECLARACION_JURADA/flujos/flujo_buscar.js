// flujo_buscar.js
// Recuperar borrador: el LANDING de "Mis Aplicaciones Web" ES el form de búsqueda
// (Organismo/Formulario/Período/Estado/Desde/Hasta). Seteamos filtros (reusando paso_6) →
// "ACEPTAR" (dispara la búsqueda, NO "Buscar" que es el tab) → lista de resultados.
//
// Cada fila tiene un dropdown "Acciones" (v-filterselect): click en .v-filterselect-button
// abre el menú Ver / Editar / Borrar (.gwt-MenuItem). Para recuperar y seguir → "Editar".
//
// Estado de hoy: parsea la lista + (si hay 1 resultado) abre "Editar" y vuelca dónde cae
// (relevamiento del punto de "continuar editando"). El login lo hizo el manager.

const paso1 = require('../codigoXpagina/paso_1_abrirMisAplicaciones.js');
const nav = require('../codigoXpagina/_navegacion.js');
// Filtros + Aceptar + leer la lista + menú Acciones: compartido con DDJJ descargas.
const { buscar, abrirAccion } = require('../codigoXpagina/_busquedaFenix.js');
const { inspeccionar } = require('../codigoXpagina/_inspeccionar.js');

/** Confirma el popup "¿Realmente quiere borrar?" clickeando "Si"; captura el mensaje. */
async function confirmarBorrado(page) {
    await page.waitForFunction(() => Array.from(document.querySelectorAll('.v-button')).some(b => {
        if (b.offsetParent === null) return false;
        const c = b.querySelector('.v-button-caption');
        return c && /^si$/i.test((c.textContent || '').trim());
    }), { timeout: 8000 }).catch(() => {});

    const h = await page.evaluateHandle(() => Array.from(document.querySelectorAll('.v-button')).find(b => {
        if (b.offsetParent === null) return false;
        const c = b.querySelector('.v-button-caption');
        return c && /^si$/i.test((c.textContent || '').trim());
    }) || null);
    const el = h.asElement();
    if (!el) return { ok: false, motivo: 'no apareció la confirmación Si/No' };
    try { await el.scrollIntoView(); } catch (_) {}
    await el.click();

    // Capturar mensaje resultante (transitorio).
    let mensaje = '';
    const fin = Date.now() + 6000;
    while (Date.now() < fin) {
        mensaje = await page.evaluate(() => {
            const n = document.querySelector('.v-Notification, .v-label-errorDesc, .errorDesc');
            return n && n.offsetParent !== null ? (n.textContent || '').replace(/\s+/g, ' ').trim() : '';
        });
        if (mensaje) break;
        await new Promise(r => setTimeout(r, 400));
    }
    return { ok: true, mensaje };
}

/**
 * @param {import('puppeteer').Page} page
 * @param {Object} payload      { cliente, empresaObjetivo, organismo, formulario, periodo, accion }
 * @param {Object} credenciales { usuario, contrasena }
 */
async function ejecutar(page, payload, credenciales) {
    const { organismo, formulario, periodo } = payload || {};
    const accionElegida = (payload && payload.accion) || 'editar';   // Ver | Editar | Borrar
    try {
        const fenixPage = await paso1.ejecutar(page, credenciales);

        // Ya estamos en el form de BÚSQUEDA por default. Estado en blanco → todos los estados del período.
        const { resForm, resultados } = await buscar(fenixPage, { organismo, formulario, periodo });

        // Regla: si hay UN resultado, aplicamos la acción elegida (default "Editar" = recuperar).
        // Si hay varios, devolvemos la lista para que el usuario elija (no auto-actuamos).
        let accion = null, landing = null;
        if (resultados.length === 1 && /borrar/i.test(accionElegida) && /presentad/i.test(resultados[0].estado || '')) {
            // Red de seguridad: un PRESENTADO no se borra nunca (se rectifica).
            accion = { ok: false, motivo: 'el formulario está PRESENTADO: no se borra (para cambiarlo, rectificativa)' };
            console.warn(`[DDJJ flujo_buscar] ⛔ ${accion.motivo}`);
        } else if (resultados.length === 1 && /ver/i.test(accionElegida) && payload.visible === false) {
            // "Ver estado" sin navegador: alcanza con la lista, no hace falta abrir la DDJJ.
            accion = { ok: true, soloEstado: true };
        } else if (resultados.length === 1) {
            console.log(`[DDJJ flujo_buscar] 1 resultado → acción "${accionElegida}"...`);
            accion = await abrirAccion(fenixPage, 0, accionElegida);
            if (accion.ok) {
                await nav.esperarVaadinIdle(fenixPage);
                await new Promise(r => setTimeout(r, 1500));

                if (/borrar/i.test(accionElegida)) {
                    // Borrar abre confirmación Si/No → confirmamos con "Si".
                    const conf = await confirmarBorrado(fenixPage);
                    accion.borrado = conf.ok;
                    accion.mensaje = conf.mensaje;
                    console.log(conf.ok ? `[DDJJ flujo_buscar] Borrado confirmado (Sí). ${conf.mensaje || ''}`
                        : `[DDJJ flujo_buscar] No se confirmó el borrado: ${conf.motivo}`);
                } else {
                    // Ver / Editar → abre el documento; volcamos dónde cae.
                    await new Promise(r => setTimeout(r, 1000));
                    landing = await nav.volcarPagina(fenixPage, `flujo_buscar — tras "${accionElegida}"`);
                    console.log('[DDJJ flujo_buscar]\n' + landing.resumen);
                    await inspeccionar(fenixPage, `tras ${accionElegida}`);
                }
            } else {
                console.warn(`[DDJJ flujo_buscar] No pude aplicar "${accionElegida}":`, accion.motivo);
            }
        }

        const resumen = [
            '--- flujo_buscar ---',
            `Filtros: ${resForm.valorOrganismo} / ${resForm.valorFormulario} / ${resForm.valorPeriodo}`,
            `Resultados: ${resultados.length}`,
            ...resultados.map((r, i) => `  [${i}] ${r.estado} · ${r.periodo} · ${r.formulario} · mod ${r.fechaMod}`),
            accion
                ? (accion.ok
                    ? (/borrar/i.test(accionElegida)
                        ? `Acción "borrar": ${accion.borrado ? '✅ borrado confirmado' : '⚠️ no se confirmó'} ${accion.mensaje || ''}`
                        : accion.soloEstado ? 'Solo estado (navegador oculto): no se abrió la DDJJ.'
                        : `Acción "${accionElegida}": ✅ aplicada (abierto en el navegador)`)
                    : `Acción "${accionElegida}": ❌ ${accion.motivo}`)
                : (resultados.length > 1 ? `${resultados.length} resultados → elegí en la lista (no se auto-aplicó acción).` : '')
        ].filter(Boolean).join('\n');

        return {
            success: true,
            modo: 'buscar',
            cliente: payload && payload.cliente,
            url: fenixPage.url(),
            filtros: resForm,
            resultados,
            accion,
            landing,
            resumen
        };
    } catch (error) {
        console.error('[DDJJ flujo_buscar] Error:', error);
        return { success: false, error: 'FLUJO_ERROR', message: error.message, stack: error.stack };
    }
}

module.exports = { ejecutar };
