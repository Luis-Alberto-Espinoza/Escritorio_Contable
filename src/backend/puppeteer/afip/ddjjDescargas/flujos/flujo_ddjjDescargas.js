// Flujo DDJJ descargas (sesión AFIP ya iniciada). Un grupo = los clientes de UN login.
//
//   abrirFenix (una vez por login): portal → "Mis Aplicaciones Web" (fenix).
//   descargarGrupo: UNA búsqueda por mes (la unión de los rangos de todos los clientes del
//     grupo: fenix trae las DDJJ de todos los CUIT del login juntas) → de la lista, las filas
//     "Presentado" de cada cliente cuyo rango incluye ese mes → por fila, PDF y/o Acuse
//     según lo que eligió para ese cliente. El nombre lleva la secuencia (Original / Rect1…),
//     que sale del PDF del formulario: por eso el formulario se baja SIEMPRE, aunque solo se
//     pida el acuse (en ese caso no se guarda).
//
// Por qué un mes por búsqueda y no todo junto: la tabla de fenix carga filas de a poco;
// con una búsqueda por mes las filas son pocas y no se escapa ninguna.
//
// El PDF deja la lista en su lugar; el Acuse la cambia (fenix muestra Seti) y hay que
// "volver". Si no vuelve, se repite la búsqueda del mes y se sigue con la fila siguiente.

const fs = require('fs');
const path = require('path');
const paso1Fenix = require('../../DECLARACION_JURADA/codigoXpagina/paso_1_abrirMisAplicaciones.js');
const { buscar, irABuscar, hayListaResultados } = require('../../DECLARACION_JURADA/codigoXpagina/_busquedaFenix.js');
const { descargarPdf } = require('../codigoXpagina/paso_1_descargarPdf.js');
const { descargarAcuse } = require('../codigoXpagina/paso_2_descargarAcuse.js');
const { leerSecuencia } = require('../codigoXpagina/leerSecuencia.js');
const { getDownloadPathContribuyente } = require('../../../../cliente/carpetaContribuyente.js');
const { nombreArchivo } = require('../../../../comun/nombreArchivo.js');

/** "202610" → "10/2026" */
const verMes = (aaaamm) => `${aaaamm.slice(4)}/${aaaamm.slice(0, 4)}`;

/** Meses AAAAMM de desde a hasta, inclusive. */
function mesesDelRango(desde, hasta) {
    const out = [];
    let a = Number(desde.slice(0, 4)), m = Number(desde.slice(4));
    const fin = Number(hasta);
    while (a * 100 + m <= fin) {
        out.push(`${a}${String(m).padStart(2, '0')}`);
        m++;
        if (m > 12) { m = 1; a++; }
    }
    return out;
}

/** "F.5111 - DIU Mendoza" → "F5111" */
function formularioCorto(texto) {
    const m = String(texto || '').match(/F\.?\s*(\d+)/i);
    return m ? `F${m[1]}` : 'DDJJ';
}

/** Abre fenix una vez por login (con el re-login intermedio que a veces pide AFIP). */
async function abrirFenix(page, credenciales) {
    return await paso1Fenix.ejecutar(page, credenciales);
}

/**
 * Resultado de un cliente (guía §3.5.4: el resultado no miente).
 * exito = bajó todo · sinDatos = no había presentadas y nada falló ·
 * parcial = falló algo pero bajó archivos · error = falló y no bajó nada.
 */
function cerrarTrabajo(t) {
    const partes = [];
    if (t.files.length) partes.push(`${t.files.length} archivo(s)`);
    if (t.sinDatos.length) partes.push(`sin DDJJ presentadas en ${t.sinDatos.map(verMes).join(', ')}`);
    if (t.fallas.length) partes.push(`${t.fallas.length} falla(s): ${t.fallas.join('; ')}`);

    let estado;
    if (!t.fallas.length) estado = t.files.length ? 'exito' : 'sinDatos';
    else estado = t.files.length ? 'parcial' : 'error';

    return {
        success: estado !== 'error',
        estado,
        error: estado === 'error' ? 'DESCARGA_FALLIDA' : undefined,
        descargaIncompleta: t.fallas.length > 0,
        message: partes.join(' · ') || 'Sin DDJJ presentadas en el rango',
        files: t.files,
        fallas: t.fallas,
        downloadDir: t.downloadDir
    };
}

/**
 * @param {import('puppeteer').Page} fenix   de abrirFenix (en el form de búsqueda)
 * @param {Array<{contribuyente:{id,cuit,nombre}, desde:string, hasta:string, pdf:boolean, acuse:boolean}>} trabajos
 *        desde/hasta en AAAAMM
 * @param {{organismo:string, formulario:string}} filtros
 * @param {string} downloadsPath
 * @param {Function} onProgreso   ({ tipo:'progreso'|'resultado', contribuyente, ...}) => void
 * @param {Function} seCerro      () => boolean (navegador cerrado / cancelado)
 */
async function descargarGrupo(fenix, trabajos, filtros, downloadsPath, onProgreso, seCerro) {
    const estado = trabajos.map(t => ({
        ...t,
        meses: new Set(mesesDelRango(t.desde, t.hasta)),
        files: [], fallas: [], sinDatos: [], downloadDir: null, cerrado: false
    }));
    const meses = [...new Set(estado.flatMap(t => [...t.meses]))].sort();
    let enFormulario = true;   // fenix arranca en el form de búsqueda

    const avisar = (t, mensaje) => onProgreso({ tipo: 'progreso', contribuyente: t.contribuyente, mensaje });
    const cerrarLosQueTerminan = (mes) => {
        for (const t of estado) {
            if (t.cerrado || t.hasta > mes) continue;
            t.cerrado = true;
            onProgreso({ tipo: 'resultado', contribuyente: t.contribuyente, ...cerrarTrabajo(t) });
        }
    };

    // Busca el mes; un reintento desde la solapa Buscar si la primera falla.
    const buscarMes = async (mes) => {
        const f = { organismo: filtros.organismo, formulario: filtros.formulario, periodo: mes };
        for (let intento = 1; intento <= 2; intento++) {
            try {
                if (!enFormulario) await irABuscar(fenix);
                enFormulario = false;
                const { resultados } = await buscar(fenix, f, { confirmarLista: true });
                return resultados;
            } catch (e) {
                if (seCerro()) throw e;
                console.warn(`        [DdjjDescargas] Búsqueda ${verMes(mes)} (intento ${intento}): ${e.message}`);
                enFormulario = false;
                if (intento === 2) throw e;
            }
        }
        return [];
    };

    for (const mes of meses) {
        if (seCerro()) return;
        const delMes = estado.filter(t => t.meses.has(mes));
        avisar(delMes[0], `Buscando las DDJJ de ${verMes(mes)}…`);

        let resultados;
        try {
            resultados = await buscarMes(mes);
        } catch (e) {
            if (seCerro()) return;
            delMes.forEach(t => t.fallas.push(`búsqueda ${verMes(mes)} (${e.message})`));
            cerrarLosQueTerminan(mes);
            continue;
        }

        for (const t of delMes) {
            const cuit = String(t.contribuyente.cuit);
            // Solo presentadas de ESTE cliente (la lista trae todos los CUIT del login).
            const filas = resultados.filter(r => r.cuit === cuit && /presentad/i.test(r.estado || ''));
            if (!filas.length) {
                t.sinDatos.push(mes);
                continue;
            }
            if (!t.downloadDir) {
                t.downloadDir = await getDownloadPathContribuyente(downloadsPath, cuit, t.contribuyente.nombre || '', 'archivos_afip');
            }

            for (const fila of filas) {
                if (seCerro()) return;
                // Para los mensajes: el período, y el establecimiento solo si no es el 0.
                const etiqueta = fila.est && fila.est !== '0' ? `${verMes(mes)} (establecimiento ${fila.est})` : verMes(mes);
                let secuencia = null;   // 'Original' | 'Rect1'… (del PDF del formulario)
                const guardar = (tipo, pdf) => {
                    const ruta = path.join(t.downloadDir, nombreArchivo({
                        servicio: 'DDJJ', cuit,
                        detalle: [formularioCorto(fila.formulario), secuencia, tipo].filter(Boolean),
                        fecha: `${mes.slice(0, 4)}-${mes.slice(4)}`, extension: 'pdf'
                    }));
                    fs.writeFileSync(ruta, pdf);
                    t.files.push(ruta);
                };

                // El formulario: para guardarlo (si lo pidió) y para leer la secuencia.
                avisar(t, t.pdf ? `Bajando el PDF de ${etiqueta}…` : `Leyendo la secuencia de ${etiqueta}…`);
                try {
                    const pdfFormulario = await descargarPdf(fenix, fila);
                    secuencia = await leerSecuencia(pdfFormulario).catch(e => {
                        console.warn(`        [DdjjDescargas] No se pudo leer la secuencia (${e.message})`);
                        return null;
                    });
                    if (!secuencia) console.warn(`        [DdjjDescargas] ${cuit} ${etiqueta}: el PDF no dice la secuencia; el nombre va sin ella.`);
                    if (t.pdf) guardar('Formulario', pdfFormulario);
                } catch (e) {
                    if (seCerro()) return;
                    // Solo es falla si el cliente pidió el PDF; si no, el acuse sale sin la secuencia.
                    if (t.pdf) t.fallas.push(`PDF ${etiqueta} (${e.message})`);
                    else console.warn(`        [DdjjDescargas] ${cuit} ${etiqueta}: sin PDF del formulario, el acuse va sin secuencia (${e.message})`);
                }

                if (t.acuse) {
                    avisar(t, `Bajando el acuse de ${etiqueta}…`);
                    let volvio = true;
                    try {
                        const r = await descargarAcuse(fenix, fila);
                        volvio = r.volvio;
                        guardar('Acuse', r.pdf);
                    } catch (e) {
                        if (seCerro()) return;
                        volvio = e.volvio !== false && await fenix.evaluate(hayListaResultados).catch(() => false);
                        t.fallas.push(`Acuse ${etiqueta} (${e.message})`);
                    }
                    if (!volvio) {
                        // Sin lista no se puede seguir con la fila siguiente: buscar el mes de nuevo.
                        try {
                            resultados = await buscarMes(mes);
                        } catch (e) {
                            if (seCerro()) return;
                            t.fallas.push(`no se pudo volver a la lista de ${verMes(mes)} (${e.message})`);
                            break;
                        }
                    }
                }
            }
        }
        cerrarLosQueTerminan(mes);
    }
    cerrarLosQueTerminan('999999');   // por las dudas: nadie queda sin resultado
}

module.exports = { abrirFenix, descargarGrupo, mesesDelRango, formularioCorto, cerrarTrabajo };
