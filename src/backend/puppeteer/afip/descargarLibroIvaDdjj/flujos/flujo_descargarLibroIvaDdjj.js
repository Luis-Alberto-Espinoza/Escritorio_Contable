// Flujo Descargar Libro IVA y DDJJ (sesión AFIP ya iniciada). Por cliente, y por cada lista que eligió
// el usuario (Libro IVA y/o Declaración Jurada de IVA):
//   Portal IVA → representar al cliente → la lista de presentadas → las filas cuyo período cae
//   en el rango (la original y TODAS las rectificativas, aunque haya varias del mismo período)
//   → por fila, sus dos PDF:
//     Libro IVA:   Acuse (Seti, pestaña nueva) + Vista Previa (el ojo, IVA Simple)
//                  + presentación F.2083 (botón Presentación)
//                  + si se pidió, Excel (Resumen, Compras, Ventas, Control) con el zip del botón XML.
//     DDJJ de IVA: Acuse (Seti, pestaña nueva) + Formulario (solo F.2051; los viejos no lo
//                  tienen: se avisa, no es error).
// El acuse deja la lista en su lugar. "Ver" y "Descargar formulario" sacan a la pestaña del portal de la lista: para la fila
// siguiente se cierran las pestañas y se vuelve a abrir Portal IVA (lento pero seguro: cada
// fila arranca de una pantalla conocida).
// El resultado no miente (guía §3.5.4): exito / sinDatos / parcial / error.

const fs = require('fs');
const path = require('path');
const { abrirLista, LISTAS } = require('../codigoXpagina/paso_1_abrirLista.js');
const { descargarAcuse } = require('../codigoXpagina/paso_2_acuse.js');
const { descargarVistaPrevia } = require('../codigoXpagina/paso_3_vistaPreviaLibro.js');
const { descargarFormulario, tieneFormulario } = require('../codigoXpagina/paso_4_formularioDdjj.js');
const { periodoAAAAMM, verMes, secuenciaCorta, cerrarOtrasPestanas } = require('../codigoXpagina/_comun.js');
const { getDownloadPathContribuyente } = require('../../../../cliente/carpetaContribuyente.js');
const { nombreArchivo } = require('../../../../comun/nombreArchivo.js');
const { armarExcelLibroIva } = require('../../../../afip/descargarLibroIvaDdjj/service/excelLibroIva.js');

const LOG = '        [DescargarLibroIvaDdjj]';
const SERVICIO = { libro: 'LibroIva', ddjj: 'DdjjIva' };

/** Resultado de un cliente. */
function cerrarTrabajo(t) {
    const partes = [];
    if (t.files.length) partes.push(`${t.files.length} archivo(s)`);
    if (t.sinDatos.length) partes.push(`${t.sinDatos.join(' y ')}: sin presentaciones en el rango`);
    if (t.avisos.length) partes.push(t.avisos.join('; '));
    if (t.fallas.length) partes.push(`${t.fallas.length} falla(s): ${t.fallas.join('; ')}`);

    let estado;
    if (!t.fallas.length) estado = t.files.length ? 'exito' : 'sinDatos';
    else estado = t.files.length ? 'parcial' : 'error';

    return {
        success: estado !== 'error',
        estado,
        error: estado === 'error' ? 'DESCARGA_FALLIDA' : undefined,
        descargaIncompleta: t.fallas.length > 0,
        message: partes.join(' · ') || 'Sin presentaciones en el rango',
        files: t.files,
        fallas: t.fallas,
        downloadDir: t.downloadDir
    };
}

/**
 * @param {import('puppeteer').Page} page  Pestaña del portal AFIP (logueada).
 * @param {{contribuyente:{id,cuit,nombre}, desde:string, hasta:string, libro:boolean, ddjj:boolean}} trabajo
 *        desde/hasta en AAAAMM
 * @param {string} downloadsPath
 * @param {(msg: string) => void} avisar
 * @param {() => boolean} seCerro  navegador cerrado / cancelado
 * @returns {Promise<Object>} resultado de cerrarTrabajo (o null si se cortó)
 */
async function procesarCliente(page, trabajo, downloadsPath, avisar, seCerro) {
    const { contribuyente, desde, hasta } = trabajo;
    const cuit = String(contribuyente.cuit);
    const t = { files: [], fallas: [], avisos: [], sinDatos: [], downloadDir: null };

    const guardar = async (tipo, fila, detalle, contenido, extension = 'pdf') => {
        if (!t.downloadDir) {
            t.downloadDir = await getDownloadPathContribuyente(downloadsPath, cuit, contribuyente.nombre || '', 'archivos_afip');
        }
        const aaaamm = periodoAAAAMM(fila.periodo);
        const ruta = path.join(t.downloadDir, nombreArchivo({
            servicio: SERVICIO[tipo], cuit,
            detalle: [secuenciaCorta(fila.secuencia), detalle],
            fecha: `${aaaamm.slice(0, 4)}-${aaaamm.slice(4)}`, extension
        }));
        fs.writeFileSync(ruta, contenido);
        t.files.push(ruta);
    };

    for (const tipo of ['libro', 'ddjj']) {
        if (!trabajo[tipo]) continue;
        const nombreLista = LISTAS[tipo].nombre;
        try {
            avisar(`Abriendo Portal IVA (${nombreLista})…`);
            let { portal, filas } = await abrirLista(page, cuit, tipo);
            const enRango = filas.filter(f => {
                const p = periodoAAAAMM(f.periodo);
                return p && p >= desde && p <= hasta;
            });
            console.log(`${LOG} ${cuit} ${nombreLista}: ${enRango.length} en el rango ${verMes(desde)}-${verMes(hasta)}`);
            if (!enRango.length) {
                t.sinDatos.push(nombreLista);
                continue;
            }

            let listaALaVista = true;
            for (const fila of enRango) {
                if (seCerro()) return null;
                const etiqueta = `${fila.periodo} ${fila.secuencia}`;
                try {
                    if (!listaALaVista) {
                        await cerrarOtrasPestanas(page);
                        avisar(`Volviendo a la lista de ${nombreLista}…`);
                        ({ portal } = await abrirLista(page, cuit, tipo));
                    }
                    listaALaVista = false;   // por las dudas: si algo falla a mitad, se reabre

                    const titulo = `${tipo === 'libro' ? 'Libro IVA' : 'DDJJ IVA'} ${etiqueta}`;
                    avisar(`${titulo}: bajando el acuse…`);
                    try {
                        await guardar(tipo, fila, 'Acuse', await descargarAcuse(portal, cuit, fila));
                        listaALaVista = true;   // el acuse abre otra pestaña: la lista sigue ahí
                    } catch (e) {
                        if (seCerro()) return null;
                        t.fallas.push(`${titulo}: acuse (${e.message})`);
                    }

                    if (tipo === 'libro') {
                        avisar(`${titulo}: abriendo la Vista Previa…`);
                        listaALaVista = false;
                        let vista = null;
                        try {
                            vista = await descargarVistaPrevia(portal, cuit, contribuyente.nombre, fila, avisar, { conZip: !!trabajo.excel });
                            await guardar(tipo, fila, 'VistaPrevia', vista.pdf);
                        } catch (e) {
                            if (seCerro()) return null;
                            t.fallas.push(`${titulo}: vista previa (${e.message})`);
                        }
                        if (vista) {
                            try {
                                if (!vista.presentacion) throw new Error(vista.errorPresentacion || 'no se pudo bajar');
                                await guardar(tipo, fila, 'Formulario', vista.presentacion);
                            } catch (e) {
                                if (seCerro()) return null;
                                t.fallas.push(`${titulo}: presentación F.2083 (${e.message})`);
                            }
                        }
                        if (vista && trabajo.excel) {
                            try {
                                if (!vista.zip) throw new Error(vista.errorZip || 'no se pudo bajar el zip');
                                avisar(`${titulo}: armando el Excel…`);
                                const aaaamm = periodoAAAAMM(fila.periodo);
                                const excel = await armarExcelLibroIva(vista.zip, {
                                    cuit, nombre: contribuyente.nombre, periodoAAAAMM: aaaamm,
                                    periodoTexto: fila.periodo, secuenciaTexto: fila.secuencia,
                                    // la de datosPresentacion de la Vista Previa (ya verificada contra la fila)
                                    numeroSecuencia: vista.numeroSecuencia
                                });
                                await guardar(tipo, fila, 'Excel', excel.buffer, 'xlsx');
                                if (!excel.cierra) {
                                    t.avisos.push(`${titulo}: en el Excel no cierra ${excel.conceptosQueNoCierran.join(', ')} (mirá la hoja Control)`);
                                }
                            } catch (e) {
                                if (seCerro()) return null;
                                t.fallas.push(`${titulo}: Excel (${e.message})`);
                            }
                        }
                    } else if (tieneFormulario(fila)) {
                        avisar(`${titulo}: bajando el formulario…`);
                        listaALaVista = false;
                        try {
                            await guardar(tipo, fila, 'Formulario', await descargarFormulario(portal, cuit, fila));
                        } catch (e) {
                            if (seCerro()) return null;
                            t.fallas.push(`${titulo}: formulario (${e.message})`);
                        }
                    } else {
                        t.avisos.push(`${titulo}: sin formulario para descargar (F.${fila.formulario}), solo acuse`);
                    }
                } catch (e) {
                    if (seCerro()) return null;
                    console.error(`${LOG} ${cuit} ${nombreLista} ${etiqueta}: ${e.message}`);
                    t.fallas.push(`${nombreLista} ${etiqueta} (${e.message})`);
                    listaALaVista = false;
                }
            }
        } catch (e) {
            if (seCerro()) return null;
            console.error(`${LOG} ${cuit} ${nombreLista}: ${e.message}`);
            t.fallas.push(`${nombreLista} (${e.message})`);
        } finally {
            await cerrarOtrasPestanas(page);
        }
    }
    return cerrarTrabajo(t);
}

module.exports = { procesarCliente, cerrarTrabajo };
