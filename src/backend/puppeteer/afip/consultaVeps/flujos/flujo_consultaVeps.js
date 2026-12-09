// Flujo Descargar VEP (sesión AFIP ya iniciada). Lote por login:
//   abrirSeti (una vez por login): el de DDJJ pendientes (portal → "ddjj y" → Seti, pestaña nueva).
//   procesarCliente (uno por contribuyente, en la MISMA pestaña de Seti):
//     Consulta de VEP → elegir CUIT → Aplicar (como una persona: si el CUIT no está en el
//     desplegable, este login no lo representa) → después, la API directo (_apiSeti.js):
//     lista por estado y por página → PDF de cada VEP (+ cada subVEP de los consolidados) → Excel.
//     PDF y Excel son opcionales (trabajo.pdf / trabajo.excel): "solo Excel" no baja ningún PDF,
//     pero igual lista los subVEPs para que aparezcan en el Excel.
//
// Devuelve, además de files (lista plana), el árbol para la pantalla:
//   arbol = [{ nro, ruta|null, hijos: [{ nro, ruta|null }] }]  (un nodo por VEP; hijos = subVEPs)
//   excel = ruta del Excel resumen (o undefined)
//
// El rango (desde/hasta, AAAAMM) es de PERÍODO FISCAL, igual para las tres categorías
// (decidido 2026-12-09): la lista no trae fecha de generación, pero la descripción trae el
// período de la obligación ("SIJPDJ02/26" → 202602). Es el mismo criterio del filtro mes/anio
// de AFIP (probado en vivo), pero ese acepta un solo mes y deja afuera los consolidados.
//   - Se pide la lista de "generados en los últimos N meses" (N = lo más chico que llegue
//     al mes "desde") y se filtra acá por el período de la descripción.
//   - Consolidado ("VCON#3", sin período): entra entero si alguno de sus subVEPs cae en el rango.
//   - VEP sin período que no es consolidado: entra por las dudas, con aviso.

const fs = require('fs');
const path = require('path');
const { getDownloadPathContribuyente } = require('../../../../cliente/carpetaContribuyente.js');
const { nombreArchivo } = require('../../../../comun/nombreArchivo.js');
const { generarExcelVeps } = require('../../../../afip/consultaVeps/excelVeps.js');
const { abrirSeti } = require('../../ddjjPendientes/codigoXpagina/paso_1_abrirSeti.js');
const { irAConsultaVeps } = require('../codigoXpagina/paso_1_irAConsultaVeps.js');
const { elegirCuit } = require('../codigoXpagina/paso_2_elegirCuit.js');
const { aplicar } = require('../codigoXpagina/paso_3_aplicar.js');
const api = require('../codigoXpagina/_apiSeti.js');

const CATEGORIAS = ['pagados', 'pendientes', 'expirados'];
const TEXTO_CATEGORIA = { pagados: 'Pagados', pendientes: 'Pendientes', expirados: 'Expirados' };

// Estado numérico del VEP → texto de la tabla de Seti.
const TEXTO_ESTADO = { 0: 'Pendiente', 1: 'Pendiente', 2: 'Pagado', 3: 'Expirado', 4: 'Rechazado' };

/** Meses entre `desde` (AAAAMM) y hoy, contando los dos. */
function mesesHastaHoy(desde) {
    const hoy = new Date();
    const ahora = hoy.getFullYear() * 12 + hoy.getMonth() + 1;
    const inicio = Number(desde.slice(0, 4)) * 12 + Number(desde.slice(4));
    return ahora - inicio + 1;
}

/** "SIJPDJ02/26" → "202602" (null si la descripción no trae período, como "VCON#3"). */
function periodoFiscal(v) {
    const m = /(\d{2})\/(\d{2})\s*$/.exec(String((v && v.descripcion) || ''));
    if (!m || Number(m[1]) < 1 || Number(m[1]) > 12) return null;
    return `20${m[2]}${m[1]}`;
}
/** "2026-08-27 15:50:09.0" → "2026-08-27" (undefined si no hay: nombreArchivo pone hoy). */
const diaDePago = (v) => (/^\d{4}-\d{2}-\d{2}/.test(v.fechaDePago || '') ? v.fechaDePago.slice(0, 10) : undefined);

/**
 * @param {import('puppeteer').Page} seti
 * @param {{contribuyente: {id, cuit, nombre}, desde, hasta, pagados, pendientes, expirados, pdf, excel}} trabajo
 * @param {string} downloadsPath
 * @param {(mensaje: string) => void} avisar  progreso para la rueda
 * @returns {Promise<{success, estado, error?, message, files, arbol, excel?, fallas, downloadDir?}>}
 */
async function procesarCliente(seti, trabajo, downloadsPath, avisar = () => {}) {
    const { contribuyente, desde, hasta } = trabajo;
    const conPdf = trabajo.pdf !== false;
    const conExcel = trabajo.excel !== false;
    const cuit = String(contribuyente.cuit);
    const files = [];
    const arbol = [];
    let excel;
    const fallas = [];
    const avisos = [];   // se muestran con las fallas, pero no hacen "parcial"
    let downloadDir;
    const enRango = (p) => !!p && p >= desde && p <= hasta;
    try {
        // 1. Como una persona: elegir el CUIT y Aplicar (valida que este login lo represente).
        await irAConsultaVeps(seti);
        await elegirCuit(seti, cuit);
        await aplicar(seti, cuit);

        // 2. Las listas, por categoría.
        const meses = mesesHastaHoy(desde);
        const ultimosMeses = api.ULTIMOS_MESES.find(n => n >= meses) || api.ULTIMOS_MESES[api.ULTIMOS_MESES.length - 1];
        if (meses > ultimosMeses) fallas.push(`AFIP solo deja consultar los últimos ${ultimosMeses} meses: lo anterior no se trajo`);

        const elegidas = CATEGORIAS.filter(c => trabajo[c]);
        const veps = []; // { estadoTexto, vep, periodo, subs? }
        for (const categoria of elegidas) {
            avisar(`Consultando VEP ${TEXTO_CATEGORIA[categoria].toLowerCase()}...`);
            try {
                let lista = await api.listarVeps(seti, cuit, categoria, ultimosMeses);
                // Defensa: que el estado sea el pedido (la API filtra, pero no cuesta mirar).
                lista = lista.filter(v => api.ESTADOS[categoria].numero.includes(Number(v.estado)));
                const estadoTexto = api.ESTADOS[categoria].texto;
                let entran = 0;
                let c = 0;
                const consolidados = lista.filter(v => v.isSuperVep).length;
                for (const v of lista) {
                    if (v.isSuperVep) {
                        // Sin período propio: decide por sus subVEPs (se guardan, no se piden dos veces).
                        c++;
                        avisar(`Revisando consolidado ${c} de ${consolidados} (${TEXTO_CATEGORIA[categoria].toLowerCase()})...`);
                        let subs;
                        try {
                            subs = await api.listarSubVeps(seti, v.nroVep);
                        } catch (e) {
                            fallas.push(`Consolidado ${v.nroVep}: no se pudieron leer sus subVEPs para ver si entra en el rango (${e.message})`);
                            continue;
                        }
                        const periodos = subs.map(periodoFiscal).filter(enRango).sort();
                        if (!periodos.length) continue;
                        veps.push({ estadoTexto, vep: v, periodo: periodos[0], subs });
                    } else {
                        const p = periodoFiscal(v);
                        if (p && !enRango(p)) continue;
                        if (!p) avisos.push(`VEP ${v.nroVep} ("${v.descripcion || ''}") no trae período: se incluyó por las dudas`);
                        veps.push({ estadoTexto, vep: v, periodo: p });
                    }
                    entran++;
                }
                console.log(`        [ConsultaVeps] ${cuit}: ${TEXTO_CATEGORIA[categoria]} → ${entran} de ${lista.length} VEP en el rango (últimos ${ultimosMeses} meses, ${consolidados} consolidado(s))`);
            } catch (e) {
                console.error(`        [ConsultaVeps] ${cuit}: falló la consulta de ${TEXTO_CATEGORIA[categoria]}: ${e.message}`);
                fallas.push(`No se pudo consultar ${TEXTO_CATEGORIA[categoria]}: ${e.message}`);
            }
        }

        if (veps.length === 0) {
            if (fallas.length) return { success: false, estado: 'error', error: 'CONSULTA_FALLIDA', message: fallas.join(' · '), files, arbol, fallas: [...fallas, ...avisos] };
            return { success: true, estado: 'sinDatos', message: `Sin VEP ${elegidas.map(c => TEXTO_CATEGORIA[c].toLowerCase()).join(', ')} en el rango`, files, arbol, fallas: [...fallas, ...avisos] };
        }

        // 3. Los PDF (consolidado + cada subVEP). Sin PDF, solo se arman las filas del Excel.
        downloadDir = await getDownloadPathContribuyente(downloadsPath, cuit, contribuyente.nombre || '', 'archivos_afip');
        const filasExcel = [];
        /**
         * Agrega la fila del Excel y (si va con PDF) lo baja; devuelve la ruta o null.
         * Fecha del nombre: el día de pago si está pagado; si no, el período fiscal (nunca hoy).
         */
        const guardarPdf = async (vep, estadoTexto, detalle, fecha) => {
            const fila = { estadoTexto, vep };
            filasExcel.push(fila);
            if (!conPdf) return null;
            try {
                const pdf = await api.pdfDelVep(seti, vep.nroVep);
                const nombre = nombreArchivo({ servicio: 'VEP', cuit, detalle, fecha, extension: 'pdf' });
                const ruta = path.join(downloadDir, nombre);
                fs.writeFileSync(ruta, pdf);
                files.push(ruta);
                fila.archivo = nombre;
                return ruta;
            } catch (e) {
                fila.error = e.message;
                fallas.push(`VEP ${vep.nroVep}: ${e.message}`);
                return null;
            }
        };

        const aFecha = (p) => (p ? `${p.slice(0, 4)}-${p.slice(4)}` : 'SinPeriodo');
        let n = 0;
        for (const { estadoTexto, vep, periodo, subs } of veps) {
            n++;
            avisar(`${conPdf ? 'Bajando' : 'Leyendo'} VEP ${n} de ${veps.length} (${vep.nroVep})...`);
            const fecha = diaDePago(vep) || aFecha(periodo);
            const nodo = { nro: String(vep.nroVep), ruta: await guardarPdf(vep, estadoTexto, [estadoTexto, String(vep.nroVep)], fecha), hijos: [] };
            arbol.push(nodo);
            for (const sub of subs || []) {
                const texto = TEXTO_ESTADO[Number(sub.estado)] || estadoTexto;
                const fechaSub = diaDePago(sub) || diaDePago(vep) || aFecha(periodoFiscal(sub));
                const ruta = await guardarPdf(sub, texto, [texto, String(vep.nroVep), 'Sub', String(sub.nroVep)], fechaSub);
                nodo.hijos.push({ nro: String(sub.nroVep), ruta });
            }
        }

        // 4. El Excel resumen.
        if (conExcel) {
            try {
                const rutaExcel = path.join(downloadDir, nombreArchivo({ servicio: 'VEP', cuit, detalle: ['Resumen', ...(desde === hasta ? [desde] : [desde, hasta])], extension: 'xlsx' }));
                await generarExcelVeps(filasExcel, contribuyente, { desde, hasta }, rutaExcel);
                files.push(rutaExcel);
                excel = rutaExcel;
            } catch (e) {
                fallas.push(`Excel resumen: ${e.message}`);
            }
        }

        const cuantos = `${veps.length} VEP` + (filasExcel.length > veps.length ? ` y ${filasExcel.length - veps.length} subVEP` : '');
        console.log(`        [ConsultaVeps] ${cuit}: ${cuantos}, ${files.length} archivo(s), ${fallas.length} falla(s) → ${downloadDir}`);
        const estado = fallas.length ? (files.length ? 'parcial' : 'error') : 'exito';
        const final = conPdf ? 'descargados' : 'en el Excel';
        const message = fallas.length ? `${cuantos} · ${fallas.length} falla(s)` : `${cuantos} ${final}`;
        return { success: estado !== 'error', estado, error: estado === 'error' ? 'DESCARGA_FALLIDA' : undefined, message, files, arbol, excel, fallas: [...fallas, ...avisos], downloadDir };
    } catch (error) {
        // Navegador cerrado (Cancelar): no es una falla de AFIP, no se anota como ERROR.
        if (error.code === 'NAVEGADOR_CERRADO') console.log(`        [ConsultaVeps] ${cuit}: se cerró el navegador, se corta.`);
        else console.error(`        [ConsultaVeps] ERROR ${cuit}: ${error.message}`);
        const estado = files.length ? 'parcial' : 'error';
        return { success: false, estado, error: error.code || 'FLUJO_ERROR', message: error.message, files, arbol, excel, fallas: [...fallas, ...avisos], downloadDir };
    }
}

module.exports = { abrirSeti, procesarCliente };
