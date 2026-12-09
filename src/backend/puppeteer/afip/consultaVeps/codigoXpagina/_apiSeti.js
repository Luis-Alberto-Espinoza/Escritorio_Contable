// Pedidos a la API de Seti desde la pestaña ya logueada (misma sesión: solo cookies, sin
// encabezados especiales; así lo hace el propio Seti con axios, baseURL "/setiweb/api").
//
// Visto en vivo (2026-12-08):
//   GET pagos?usuario=TODOS&contribuyente=<CUIT>&estado=<codigo>&tipoDePago=TODOS&mes=-&anio=-
//       &ultimosMeses=<N>&orden={"valor":"vepId","tipo":"desc"}&pagina=<p>&totalPagina=20&cantTotal=<t>
//       → { success, data: { vepsConsultados: [...], cantTotal: "29" }, error }   (20 por página)
//   GET pagos/<nroVep>/subveps   → { success, data: [ subVEP… ], error }  (subVEP: isSubVep, superVep)
//   GET pagos/<nroVep>/ticket?formato=PDF  → el PDF (application/pdf)

const BASE = '/setiweb/api';
const POR_PAGINA = 20;
const MAX_PAGINAS = 100; // tope de seguridad: 2000 VEP

// Códigos del filtro "Estado" (api/params/estados?tipo=PAGO). Revertidos quedan afuera.
const ESTADOS = {
    pagados:    { codigo: 'setipago.consultarveps.estado.opcion4.pagados.rotulo',    numero: [2],    texto: 'Pagado' },
    pendientes: { codigo: 'setipago.consultarveps.estado.opcion2.pendientes.rotulo', numero: [0, 1], texto: 'Pendiente' },
    expirados:  { codigo: 'setipago.consultarveps.estado.opcion5.expirados.rotulo',  numero: [3],    texto: 'Expirado' }
};

// Lo que acepta "Generados en los últimos" (api/params/ultimos-meses).
const ULTIMOS_MESES = [1, 2, 3, 6, 12, 24, 72];

async function pedirJson(page, ruta) {
    const r = await page.evaluate(async (url) => {
        const res = await fetch(url, { credentials: 'include', headers: { 'Content-Type': 'application/json' } });
        return { status: res.status, texto: await res.text() };
    }, BASE + ruta);
    if (r.status !== 200) throw new Error(`AFIP respondió ${r.status} a ${ruta.split('?')[0]}`);
    let json;
    try { json = JSON.parse(r.texto); } catch (_) { throw new Error(`AFIP devolvió algo que no es JSON en ${ruta.split('?')[0]}`); }
    if (!json || json.success !== true || (json.error && typeof json.error === 'string' && json.error.trim())) {
        const detalle = json && json.error ? (typeof json.error === 'string' ? json.error : JSON.stringify(json.error)) : 'respuesta inesperada';
        throw new Error(`AFIP devolvió error en ${ruta.split('?')[0]}: ${detalle}`);
    }
    return json.data;
}

/**
 * Todos los VEP de un estado (todas las páginas).
 * @returns {Promise<Array<Object>>}
 * @throws si alguna página falla (nunca "sin VEP" por un error) o si no se juntó el total.
 */
async function listarVeps(page, cuit, estado, ultimosMeses) {
    const { codigo } = ESTADOS[estado];
    const orden = JSON.stringify({ valor: 'vepId', tipo: 'desc' });
    const veps = [];
    let total = 0;
    for (let pagina = 1; pagina <= MAX_PAGINAS; pagina++) {
        const params = new URLSearchParams({
            usuario: 'TODOS', contribuyente: String(cuit), estado: codigo, tipoDePago: 'TODOS',
            mes: '-', anio: '-', ultimosMeses: String(ultimosMeses), orden,
            pagina: String(pagina), totalPagina: String(POR_PAGINA), cantTotal: String(total)
        });
        const data = await pedirJson(page, `/pagos?${params}`);
        const lista = data && data.vepsConsultados;
        if (!Array.isArray(lista)) throw new Error('La consulta de VEP no trajo la lista (vepsConsultados).');
        total = Number(data.cantTotal) || 0;
        veps.push(...lista);
        if (lista.length < POR_PAGINA || veps.length >= total) break;
    }
    if (veps.length < total) throw new Error(`Faltaron VEP: llegaron ${veps.length} de ${total}.`);
    return veps;
}

async function listarSubVeps(page, nroVep) {
    const data = await pedirJson(page, `/pagos/${nroVep}/subveps`);
    if (!Array.isArray(data)) throw new Error(`Los subVEPs del ${nroVep} no vinieron como lista.`);
    return data;
}

/** El PDF del VEP (el mismo que da "tres puntos → PDF"). @returns {Promise<Buffer>} */
async function pdfDelVep(page, nroVep) {
    const r = await page.evaluate(async (url) => {
        const res = await fetch(url, { credentials: 'include' });
        if (res.status !== 200) return { status: res.status };
        const blob = await res.blob();
        const dataUrl = await new Promise((ok, mal) => {
            const lector = new FileReader();
            lector.onload = () => ok(lector.result);
            lector.onerror = () => mal(new Error('no se pudo leer el PDF'));
            lector.readAsDataURL(blob);
        });
        return { status: 200, base64: String(dataUrl).split(',')[1] || '' };
    }, `${BASE}/pagos/${nroVep}/ticket?formato=PDF`);
    if (r.status !== 200) throw new Error(`AFIP respondió ${r.status} al PDF del VEP ${nroVep}`);
    const buffer = Buffer.from(r.base64, 'base64');
    if (buffer.slice(0, 4).toString('latin1') !== '%PDF') throw new Error(`Lo que bajó del VEP ${nroVep} no es un PDF`);
    return buffer;
}

module.exports = { ESTADOS, ULTIMOS_MESES, listarVeps, listarSubVeps, pdfDelVep };
