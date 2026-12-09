// atm/retenciones/tiposRetencion.js
// Los 5 tipos de Retenciones de la Oficina Virtual de ATM y el armado del recorrido
// (aparte del flujo para probarlo sin ATM). El frontend pide por cliente CONSULTAS
// { tipo, periodo }: así "Procesar los restantes" repite solo lo que faltó.
// Ids iguales a TIPOS_RETENCION de atm_lote.js.

// Índices del submenú de la Oficina Virtual. Los de antes del 3 NO se procesan:
//   0 "Inscripciones", 1 "Reimprimir Certificado/Constancia",
//   2 "Retenciones/Percepciones I.B. hasta 03/2022".
const TIPOS_RETENCION = [
    { id: 'sirtac',     nombre: 'Retenciones SIRTAC I.B.',              submenuIndex: 3 },
    { id: 'sircarRet',  nombre: 'Retenciones Comerciales SIRCAR I.B.',  submenuIndex: 4 },
    { id: 'sircarPerc', nombre: 'Percepciones Comerciales SIRCAR I.B.', submenuIndex: 5 },
    { id: 'sircreb',    nombre: 'Retenciones SIRCREB I.B.',             submenuIndex: 6 },
    { id: 'sircupa',    nombre: 'Retenciones SIRCUPA I.B.',             submenuIndex: 7 }
];

const PERIODO_VALIDO = /^\d{4}-\d{2}$/;

/**
 * Limpia lo que llega del frontend: [{ tipo: 'sircreb', periodo: '2026-03' }, ...].
 * Descarta tipos desconocidos, periodos mal escritos y repetidos.
 */
function normalizarConsultas(pedido) {
    const consultas = (Array.isArray(pedido) ? pedido : [])
        .filter(Boolean)
        .map(item => ({ tipo: item.tipo, periodo: item.periodo }));

    const vistos = new Set();
    return consultas.filter(c => {
        const clave = `${c.tipo}|${c.periodo}`;
        if (vistos.has(clave)) return false;
        vistos.add(clave);
        return TIPOS_RETENCION.some(t => t.id === c.tipo) && PERIODO_VALIDO.test(c.periodo || '');
    });
}

/**
 * Arma el recorrido: los tipos en el orden del menú de ATM, cada uno con SUS periodos
 * ordenados. Los tipos sin nada pedido no aparecen (no se entra a ese menú).
 * @returns {Array<{ tipo: Object, periodos: string[] }>}
 */
function armarRecorrido(consultas) {
    return TIPOS_RETENCION
        .map(tipo => ({
            tipo,
            periodos: consultas.filter(c => c.tipo === tipo.id).map(c => c.periodo).sort()
        }))
        .filter(paso => paso.periodos.length > 0);
}

/** Todos los meses distintos que se piden, ordenados. */
function periodosDe(consultas) {
    return [...new Set(consultas.map(c => c.periodo))].sort();
}

/** Texto corto del rango: "2026-03" o "2026-01 a 2026-03 (3 periodos)". */
function describirPeriodos(periodos) {
    if (periodos.length === 0) return 'sin periodo';
    if (periodos.length === 1) return periodos[0];
    return `${periodos[0]} a ${periodos[periodos.length - 1]} (${periodos.length} periodos)`;
}

/**
 * ¿La consulta quedó HECHA (no hay que repetirla)? Hecha = bajaron sus archivos, o ATM
 * dijo que no hay registros. Pendiente = falló, bajó incompleta, había registros y no bajó
 * nada, o ATM devolvió archivos de otro mes.
 */
function consultaHecha(resultado) {
    if (!resultado || !resultado.success || resultado.error) return false;
    if (resultado.periodoArchivoInesperado) return false;
    if ((resultado.registros || 0) > 0 && (resultado.files || []).length === 0) return false;
    return true;
}

module.exports = {
    TIPOS_RETENCION,
    normalizarConsultas,
    armarRecorrido,
    periodosDe,
    describirPeriodos,
    consultaHecha
};
