// Paso 2 — Abrir "Filtros" (si quedó plegado) y elegir el contribuyente en "Cuit del Contribuyente".
//
// Al entrar, el acordeón de Filtros está abierto; después de "Aplicar" se pliega solo, así que
// el cliente siguiente lo tiene que volver a abrir.
// El desplegable es un @vueform/multiselect con id fijo "cuitcontribuyente". Las opciones están
// SIEMPRE en el DOM: <li id="cuitcontribuyente-multiselect-option-30707982272" aria-selected=…>.
// Ojo: "Generado por el Usuario" también tiene una opción con el CUIT del login, por eso se
// busca con el prefijo "cuitcontribuyente-" y no solo por el final del id.

const { esperar } = require('../../ddjjPendientes/codigoXpagina/_seti.js');

const TIMEOUT_SELECCION = 10000;
const selectorOpcion = (cuit) => `li[id="cuitcontribuyente-multiselect-option-${cuit}"]`;

async function filtrosAbiertos(page) {
    return page.evaluate(() => {
        const cuerpo = document.querySelector('.e-filter .accordion-collapse');
        return !!cuerpo && cuerpo.classList.contains('show');
    }).catch(() => false);
}

async function abrirFiltros(page) {
    if (await filtrosAbiertos(page)) return;
    const boton = await page.$('.e-filter .accordion-button');
    if (!boton) throw new Error('Seti: no encontré el botón "Filtros" de Consulta de VEP.');
    await boton.click();
    await page.waitForFunction(() => {
        const cuerpo = document.querySelector('.e-filter .accordion-collapse');
        return cuerpo && cuerpo.classList.contains('show');
    }, { timeout: 10000 }).catch(() => { throw new Error('Seti: no se abrió el panel "Filtros".'); });
    await esperar(400); // animación del acordeón
}

async function estaSeleccionado(page, cuit) {
    return page.$eval(selectorOpcion(cuit), li => li.getAttribute('aria-selected') === 'true').catch(() => false);
}

/**
 * @param {import('puppeteer').Page} page  Pestaña de Seti en "Consulta de VEP".
 * @param {string} cuit
 * @throws Error con code 'NO_REPRESENTADO' si el CUIT no figura en el desplegable.
 */
async function elegirCuit(page, cuit) {
    await abrirFiltros(page);

    const opcion = await page.$(selectorOpcion(cuit));
    if (!opcion) {
        const disponibles = await page.$$eval('li[id^="cuitcontribuyente-multiselect-option-"]',
            lis => lis.map(li => li.textContent.replace(/\s+/g, ' ').trim()));
        console.warn(`        [ConsultaVeps] Opciones del desplegable: ${disponibles.join(' | ')}`);
        const e = new Error(`El CUIT ${cuit} no figura en "Consulta de VEP" de este login (no lo representa en ARCA).`);
        e.code = 'NO_REPRESENTADO';
        throw e;
    }

    if (await estaSeleccionado(page, cuit)) return;

    try {
        const wrapper = await page.$('#cuitcontribuyente');
        await wrapper.click();
        await page.waitForFunction(
            (sel) => { const li = document.querySelector(sel); return li && li.offsetParent !== null; },
            { timeout: 5000 }, selectorOpcion(cuit)
        );
        await page.click(selectorOpcion(cuit));
    } catch (e) {
        // La lista no se abrió a la vista: el click por DOM igual dispara la selección.
        console.warn(`        [ConsultaVeps] Selección por mouse falló (${e.message}); pruebo por DOM.`);
        await page.$eval(selectorOpcion(cuit), li => li.click());
    }

    await page.waitForFunction(
        (sel) => { const li = document.querySelector(sel); return li && li.getAttribute('aria-selected') === 'true'; },
        { timeout: TIMEOUT_SELECCION }, selectorOpcion(cuit)
    ).catch(() => { throw new Error(`Seti no dejó elegido el CUIT ${cuit} en el desplegable.`); });
}

module.exports = { elegirCuit, abrirFiltros };
