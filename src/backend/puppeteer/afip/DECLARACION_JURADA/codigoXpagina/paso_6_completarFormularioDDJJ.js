// paso_6_completarFormularioDDJJ.js
// Completa la cabecera del alta en la vista "Nuevo":
//   Organismo (combo) → Formulario (combo, depende de Organismo) → Período Fiscal.
// NO clickea Aceptar (eso es el paso siguiente). Deja el form listo para revisar.

const combos = require('./_combosVaadin.js');
const nav = require('./_navegacion.js');
const { emularFoco } = require('../../../archivos_comunes/navegador/emularFoco.js');

const SEL_PERIODO = 'input.eFormPeriodoFiscalField';
const INTENTOS_PERIODO = 3;

/**
 * Escribe el período y comprueba lo que quedó; si no coincide, borra y vuelve a escribir.
 * A veces faltaban los primeros dígitos. Dos causas posibles, las dos cubiertas:
 *   - Vaadin todavía repintando el campo (aparece tras elegir Formulario) → esperar idle.
 *   - Foco diferido con la ventana atrás (mismo caso que el CUIT de ATM) → emularFoco +
 *     barrera de timers antes de la primera tecla.
 * @returns {Promise<string>} lo que quedó en el campo
 */
async function escribirPeriodo(page, periodo) {
    await emularFoco(page, 'DDJJ paso_6');
    await page.waitForSelector(SEL_PERIODO, { visible: true, timeout: 15000 });
    let quedo = '';
    for (let intento = 1; intento <= INTENTOS_PERIODO; intento++) {
        await nav.esperarVaadinIdle(page);
        const input = await page.$(SEL_PERIODO);
        if (!input) throw new Error('No apareció el input de Período Fiscal');
        await input.click({ clickCount: 3 });          // seleccionar lo que haya
        await input.press('Backspace');                 // limpiar
        await page.evaluate(() => new Promise(r => setTimeout(r, 20)));   // barrera: que corra lo del foco
        await input.type(periodo, { delay: 60 });

        quedo = await page.$eval(SEL_PERIODO, el => el.value);
        if (quedo === periodo) {
            if (intento > 1) console.log(`[DDJJ paso_6] Período escrito OK en el intento ${intento}`);
            break;
        }
        console.warn(`[DDJJ paso_6] Período quedó "${quedo}" (se pidió ${periodo}), intento ${intento}/${INTENTOS_PERIODO}`);
    }
    console.log(`[DDJJ paso_6] Período → "${quedo}"`);
    return quedo;
}

/**
 * @param {import('puppeteer').Page} page
 * @param {Object} datos { organismo, formulario, periodo }
 */
async function ejecutar(page, datos) {
    const { organismo, formulario, periodo } = datos || {};
    if (!organismo) throw new Error('Falta el Organismo');
    if (!formulario) throw new Error('Falta el Formulario');
    if (!/^\d{6}$/.test(String(periodo || ''))) {
        throw new Error(`Período inválido "${periodo}" (formato esperado AAAAMM, ej: 202605)`);
    }

    // 1. Organismo.
    await combos.seleccionar(page, 'Organismo', organismo);
    const valorOrganismo = await combos.leerValor(page, 'Organismo');
    console.log(`[DDJJ paso_6] Organismo → "${valorOrganismo}"`);

    // 2. Formulario (se pobló al elegir Organismo).
    await combos.seleccionar(page, 'Formulario', formulario);
    const valorFormulario = await combos.leerValor(page, 'Formulario');
    console.log(`[DDJJ paso_6] Formulario → "${valorFormulario}"`);

    // 3. Período Fiscal: input que aparece tras elegir Formulario. Teclado real, verificado.
    const valorPeriodo = await escribirPeriodo(page, String(periodo));

    return {
        valorOrganismo,
        valorFormulario,
        valorPeriodo,
        organismoOk: combos.norm(valorOrganismo).includes(combos.norm(organismo)) || !!valorOrganismo,
        formularioOk: !!valorFormulario,
        periodoOk: valorPeriodo === String(periodo)
    };
}

module.exports = { ejecutar };
