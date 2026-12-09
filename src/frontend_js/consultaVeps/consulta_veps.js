// Descargar VEP — elegir clientes y, para cada uno, un rango de períodos y qué bajar
// (pagados, pendientes, expirados) y qué archivos (PDF y/o Excel). De cada VEP se baja el PDF
// (y el de cada subVEP) + un Excel. En resultados, los PDF van en árbol: consolidado y sus subVEPs.
// Un criterio general arriba ("Aplicar a todos") + una fila por cliente, como Libro IVA.
// El backend agrupa por login (representante) y avisa el progreso por onUpdate.

window.inicializarModuloConsultaVeps = () => {
    // Adentro de la función: el script se recarga en cada entrada y una const global chocaría.
    const ERRORES_DE_ACCESO = new Set(['INVALID_CREDENTIALS', 'UPDATE_PASSWORD_REQUIRED', 'LOGIN_FAILED', 'SIN_ACCESO']);
    const raiz = document.getElementById('consultaVepsDiv');
    const $ = (sel) => raiz.querySelector(sel);

    const resultados = $('#resultadosCv');
    const contenido = $('#resultadosContenidoCv');
    const contador = $('#contadorCv');
    const opciones = $('#cv-opciones');
    const lineaError = $('#cv-error');
    const chkPagados = $('#cv-pagados');
    const chkPendientes = $('#cv-pendientes');
    const chkExpirados = $('#cv-expirados');
    const chkPdf = $('#cv-pdf');
    const chkExcel = $('#cv-excel');
    const chkTodos = $('#cv-todos');
    const cuerpo = $('#cv-tabla tbody');

    // Configuración por cliente (id → { desde, hasta, pagados, pendientes, expirados, pdf, excel }); sobrevive a los cambios de selección.
    const porCliente = new Map();
    let seleccionados = [];

    // Tras CANCELAR (guía §3.5.7): los que quedaron sin salir (cancelados, con error o parciales),
    // por id. El botón pasa a "Descargar los N restantes". Quitar un cliente de la selección lo
    // saca de los restantes; agregar uno, o Descartar, los olvida.
    let restantes = null;
    const estadoFinal = new Map();   // id → estado del 'resultado' de la corrida en curso

    // ===== Criterio general =====
    function mesDe(desplazamiento) {
        const d = new Date();
        d.setDate(1);
        d.setMonth(d.getMonth() + desplazamiento);
        return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
    }

    const calendarioPeriodo = (input, inicial, onChange) => crearCalendario(input, {
        modo: 'periodo', formato: 'Ym', ver: 'm/Y', inicial, obligatorio: true, onChange
    });
    calendarioPeriodo($('#cv-desde'), mesDe(-1), () => cambioGeneral());
    calendarioPeriodo($('#cv-hasta'), mesDe(0), () => cambioGeneral());

    const general = () => ({
        desde: $('#cv-desde').value,
        hasta: $('#cv-hasta').value,
        pagados: chkPagados.checked,
        pendientes: chkPendientes.checked,
        expirados: chkExpirados.checked,
        pdf: chkPdf.checked,
        excel: chkExcel.checked
    });

    function cambioGeneral() {
        ocultarError();
        if (chkTodos.checked) {
            const g = general();
            seleccionados.forEach(u => porCliente.set(u.id, { ...g }));
            pintarTabla();
        }
    }
    chkPagados.addEventListener('change', cambioGeneral);
    chkPendientes.addEventListener('change', cambioGeneral);
    chkExpirados.addEventListener('change', cambioGeneral);
    chkPdf.addEventListener('change', cambioGeneral);
    chkExcel.addEventListener('change', cambioGeneral);
    chkTodos.addEventListener('change', cambioGeneral);

    const nombreDe = (u) => u.nombreMostrado || u.razonSocial || [u.nombre, u.apellido].filter(Boolean).join(' ') || String(u.cuit);

    // ===== Tabla por cliente =====
    function tocarFila(id, cambio) {
        porCliente.set(id, { ...porCliente.get(id), ...cambio });
        chkTodos.checked = false;   // ya no es un criterio único
        ocultarError();
        const tr = cuerpo.querySelector(`tr[data-id="${id}"]`);
        if (tr) tr.classList.remove('cv-fila-error');
    }

    function pintarTabla() {
        cuerpo.innerHTML = '';
        for (const u of seleccionados) {
            if (!porCliente.has(u.id)) porCliente.set(u.id, { ...general() });
            const conf = porCliente.get(u.id);
            const tr = document.createElement('tr');
            tr.dataset.id = u.id;

            const tdNombre = document.createElement('td');
            tdNombre.textContent = `${nombreDe(u)} (${u.cuit})`;
            tr.appendChild(tdNombre);

            const inputs = {};
            for (const campo of ['desde', 'hasta']) {
                const td = document.createElement('td');
                const input = document.createElement('input');
                input.type = 'text';
                input.className = 'cv-input cv-periodo';
                input.placeholder = 'mm/aaaa';
                input.setAttribute('aria-label', `${campo === 'desde' ? 'Desde' : 'Hasta'} ${nombreDe(u)}`);
                td.appendChild(input);
                tr.appendChild(td);
                inputs[campo] = input;   // el calendario necesita el input en el DOM: se arma después
            }
            for (const [campo, texto] of [['pagados', 'Pagados'], ['pendientes', 'Pendientes'], ['expirados', 'Expirados'], ['pdf', 'PDF'], ['excel', 'Excel']]) {
                const td = document.createElement('td');
                td.className = 'cv-centro'
                    + (campo === 'pagados' ? ' cv-col-vep-ini' : '')
                    + (campo === 'pdf' || campo === 'excel' ? ' cv-col-archivos' : '')
                    + (campo === 'pdf' ? ' cv-col-archivos-ini' : '');
                const label = document.createElement('label');
                label.className = 'ui-switch';
                const chk = document.createElement('input');
                chk.type = 'checkbox';
                chk.checked = !!conf[campo];
                chk.setAttribute('aria-label', `${texto} ${nombreDe(u)}`);
                chk.addEventListener('change', () => tocarFila(u.id, { [campo]: chk.checked }));
                label.appendChild(chk);
                td.appendChild(label);
                tr.appendChild(td);
            }
            cuerpo.appendChild(tr);
            for (const campo of ['desde', 'hasta']) {
                calendarioPeriodo(inputs[campo], conf[campo], () => {
                    const valor = inputs[campo].value;
                    if (valor !== porCliente.get(u.id)[campo]) tocarFila(u.id, { [campo]: valor });
                });
            }
        }
    }

    // ===== Validación (antes de arrancar) =====
    function mostrarError(texto) {
        lineaError.textContent = texto;
        lineaError.style.display = '';
    }
    function ocultarError() {
        lineaError.style.display = 'none';
    }

    function preparar() {
        if (!seleccionados.length) return null;
        const problemas = [];
        const aCorrer = restantes ? seleccionados.filter(u => restantes.has(String(u.id))) : seleccionados;
        const trabajos = aCorrer.map(u => {
            const c = porCliente.get(u.id) || general();
            let problema = '';
            if (!/^\d{6}$/.test(c.desde || '') || !/^\d{6}$/.test(c.hasta || '')) problema = 'falta el período desde/hasta';
            else if (c.desde > c.hasta) problema = '"desde" es posterior a "hasta"';
            else if (!c.pagados && !c.pendientes && !c.expirados) problema = 'no tiene marcado pagados, pendientes ni expirados';
            else if (!c.pdf && !c.excel) problema = 'no tiene marcado PDF ni Excel';
            const tr = cuerpo.querySelector(`tr[data-id="${u.id}"]`);
            if (tr) tr.classList.toggle('cv-fila-error', !!problema);
            if (problema) problemas.push(`${nombreDe(u)}: ${problema}`);
            return { id: u.id, cuit: u.cuit, nombre: nombreDe(u), desde: c.desde, hasta: c.hasta, pagados: !!c.pagados, pendientes: !!c.pendientes, expirados: !!c.expirados, pdf: !!c.pdf, excel: !!c.excel };
        });
        if (problemas.length) {
            mostrarError(`Revisá: ${problemas.join(' · ')}`);
            return null;
        }
        ocultarError();
        return { trabajos, sonRestantes: !!restantes };
    }

    const verMes = (p) => `${p.slice(4)}/${p.slice(0, 4)}`;
    const queBaja = (t) => [t.pagados && 'pagados', t.pendientes && 'pendientes', t.expirados && 'expirados'].filter(Boolean).join(', ');
    const archivos = (t) => t.pdf && t.excel ? 'PDF y Excel' : (t.pdf ? 'solo PDF' : 'solo Excel');
    const rango = (t) => t.desde === t.hasta ? verMes(t.desde) : `${verMes(t.desde)} a ${verMes(t.hasta)}`;

    // ===== Lanzador (componentes/lanzadorAutomatizacion: switch, Descargar ↔ Cancelar) =====
    const lanzador = window.lanzadorAutomatizacion.crear($('#lanzadorCv'), {
        acciones: [{
            texto: 'Descargar',
            preparar,
            confirmar: (d) => ({
                title: 'Descargar VEP (Consulta de VEP)',
                message: (d.sonRestantes ? 'Solo los que quedaron sin salir (cancelados, con error o parciales).\n\n' : '')
                    + `El PDF es el de cada VEP (y de cada subVEP de los consolidados); el Excel, un resumen. ${d.trabajos.length} cliente(s):\n\n - `
                    + d.trabajos.map(t => `${t.nombre}: ${queBaja(t)}, ${rango(t)}, ${archivos(t)}`).join('\n - ')
            }),
            rueda: { servicio: 'ARCA', subservicio: 'Descargar VEP', mensaje: 'Iniciando sesión en AFIP…' },
            ejecutar: procesar
        }],
        auxiliares: [{
            texto: 'Descartar',
            ayuda: 'Saca los resultados de la pantalla y olvida los restantes (los archivos quedan en las carpetas).',
            mostrar: () => !!restantes || resultados.style.display !== 'none',
            alHacer: () => {
                contenido.innerHTML = '';
                contador.textContent = '';
                resultados.style.display = 'none';
                restantes = null;
                actualizarLanzador();
            }
        }]
    });

    function actualizarLanzador() {
        opciones.style.display = seleccionados.length ? '' : 'none';
        if (restantes) {
            lanzador.habilitar(true);
            lanzador.cambiar(0, {
                texto: `Descargar ${restantes.size === 1 ? 'el restante' : `los ${restantes.size} restantes`}`,
                nota: 'Los que salieron bien no se repiten. Para saltear uno, quitalo de la selección.'
            });
        } else {
            lanzador.habilitar(seleccionados.length > 0);
            lanzador.cambiar(0, { texto: seleccionados.length > 1 ? `Descargar (${seleccionados.length})` : 'Descargar', nota: '' });
        }
        lanzador.refrescar();
    }

    /** Selección nueva: quitar saca de los restantes; agregar los olvida (vuelve a "todos"). */
    function ajustarRestantes(lista) {
        if (!restantes) return;
        const antes = new Set(seleccionados.map(u => String(u.id)));
        if (lista.some(u => !antes.has(String(u.id)))) {
            restantes = null;
            return;
        }
        const ahora = new Set(lista.map(u => String(u.id)));
        for (const id of [...restantes]) if (!ahora.has(id)) restantes.delete(id);
        if (!restantes.size) restantes = null;
    }

    const selector = new SelectorUsuarios('selector-contribuyentes-cv', {
        mostrarTablaSeleccionados: true,
        botonLimpiar: true,
        fuente: 'contribuyentes',
        servicio: 'afip',
        // Lote: no deja elegir los de clave incorrecta (fallarían y acercan el captcha).
        ...(window.opcionesClaveEnSelector ? window.opcionesClaveEnSelector('afip', () => selector, { lote: true }) : {}),
        onCambioSeleccion: (lista) => {
            ajustarRestantes(lista);
            seleccionados = lista.slice();
            pintarTabla();
            actualizarLanzador();
        }
    });
    actualizarLanzador();

    // ===== Resultados =====
    function el(tag, clase, texto) {
        const e = document.createElement(tag);
        if (clase) e.className = clase;
        if (texto != null) e.textContent = texto;
        return e;
    }

    function bloqueDe(cuit) {
        let bloque = contenido.querySelector(`[data-cuit="${cuit}"]`);
        if (!bloque) {
            bloque = el('div', 'cv-cliente');
            bloque.dataset.cuit = cuit;
            contenido.appendChild(bloque);
        }
        return bloque;
    }

    const ETIQUETA = {
        procesando: 'Procesando', exito: 'Éxito', sinDatos: 'SIN DATOS', parcial: 'PARCIAL', error: 'FALLO', cancelado: 'CANCELADO'
    };

    function pintarCliente(datos) {
        const bloque = bloqueDe(datos.cuit);
        bloque.innerHTML = '';
        const estado = datos.estado || 'procesando';
        const archivos = datos.files || [];

        const fila = el('div', `cv-resultado cv-resultado-${estado}`);
        const span = el('span', 'cv-resultado-texto');
        span.appendChild(el('strong', null, `${ETIQUETA[estado] || ''}: ${datos.nombre || ''} (${datos.cuit})`));
        // El detalle de las fallas va abajo, en su lista: acá solo el resumen.
        const resumen = estado === 'procesando' ? datos.mensaje : (datos.mensaje || '').split(' · ').filter(p => !/falla\(s\)/.test(p)).join(' · ');
        if (resumen) span.appendChild(document.createTextNode(`. ${resumen}`));
        fila.appendChild(span);
        if (datos.downloadDir && archivos.length) {
            fila.appendChild(window.archivoResultado.crearBotones(null, { abrir: false, rutaCarpeta: datos.downloadDir, etiquetaCarpeta: 'Carpeta' }));
        }
        bloque.appendChild(fila);

        if ((datos.fallas || []).length) {
            const ul = el('ul', 'cv-fallas');
            datos.fallas.forEach(f => ul.appendChild(el('li', null, f)));
            bloque.appendChild(ul);
        }
        if (archivos.length) {
            const plegable = el('details', 'cv-plegable');
            plegable.appendChild(el('summary', null, `Ver ${archivos.length} archivo(s)`));
            plegable.appendChild(listaEnArbol(datos));
            bloque.appendChild(plegable);
        }
        // Solo los errores de acceso van a la fila del selector (ahí ofrece "Clave").
        if (estado === 'error' && datos.id != null && ERRORES_DE_ACCESO.has(datos.error)) {
            selector.marcarFila(datos.id, datos.mensaje, 'error');
        }
    }

    /**
     * Los PDF en árbol: cada VEP arriba y, corridos a la derecha, los subVEPs de los consolidados.
     * Lo que no se bajó no se muestra (está en la lista de fallas); si el consolidado falló pero
     * algún subVEP no, queda un renglón de texto como raíz. El Excel va al final, aparte.
     */
    function listaEnArbol(datos) {
        const fila = (ruta) => window.archivoResultado.crearFila(ruta, { carpeta: false, etiquetaAbrir: 'Abrir' });
        const lista = el('div', 'ar-bloque');
        for (const nodo of datos.arbol || []) {
            const hijos = (nodo.hijos || []).filter(h => h.ruta);
            if (!nodo.ruta && !hijos.length) continue;
            const grupo = el('div', hijos.length ? 'cv-consolidado' : 'cv-suelto');
            grupo.appendChild(nodo.ruta ? fila(nodo.ruta) : el('div', 'cv-sin-pdf', `Consolidado ${nodo.nro} (sin PDF)`));
            if (hijos.length) {
                const sub = el('div', 'cv-hijos');
                hijos.forEach(h => sub.appendChild(fila(h.ruta)));
                grupo.appendChild(sub);
            }
            lista.appendChild(grupo);
        }
        if (datos.excel) {
            const excel = el('div', 'cv-excel');
            excel.appendChild(fila(datos.excel));
            lista.appendChild(excel);
        }
        return lista;
    }

    function irAResultados() {
        resultados.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function onUpdate(datos) {
        resultados.style.display = 'block';
        const inicio = contenido.querySelector('.cv-inicio');
        if (inicio) inicio.remove();
        if (datos.tipo === 'progreso' || datos.tipo === 'resultado') {
            pintarCliente(datos);
            if (datos.tipo === 'resultado' && datos.id != null) estadoFinal.set(String(datos.id), datos.estado);
            contador.textContent = `(${datos.procesados}/${datos.total})`;
            if (datos.tipo === 'progreso' && window.ruedaTrabajando) window.ruedaTrabajando.recibirAviso(datos);
        } else if (datos.tipo === 'finalizado') {
            const partes = [`${datos.exitosos} con éxito`];
            if (datos.sinDatos) partes.push(`${datos.sinDatos} sin datos`);
            if (datos.parciales) partes.push(`${datos.parciales} parcial(es)`);
            if (datos.fallidos) partes.push(`${datos.fallidos} con error`);
            if (datos.cancelados) partes.push(`${datos.cancelados} cancelado(s)`);
            contenido.appendChild(el('div', 'cv-resultado cv-resultado-fin', `Terminado: ${partes.join(', ')}.`));
            lanzador.refrescar();
            irAResultados();
        }
    }

    // ipcRenderer.on acumula listeners: se registra UNA vez y se redirige a la vista actual.
    window.__cvOnUpdate = onUpdate;
    if (!window.__cvListenerRegistrado) {
        window.electronAPI.consultaVeps.onUpdate((datos) => window.__cvOnUpdate && window.__cvOnUpdate(datos));
        window.__cvListenerRegistrado = true;
    }

    async function procesar({ trabajos }, { visible }) {
        estadoFinal.clear();
        contenido.innerHTML = '';
        contador.textContent = '';
        resultados.style.display = 'block';
        contenido.appendChild(el('div', 'cv-resultado cv-resultado-procesando cv-inicio',
            `Iniciando ${trabajos.length} cliente(s)...`));
        irAResultados();

        try {
            const r = await window.electronAPI.consultaVeps.procesar({ trabajos, visible });
            if (!r || !r.success) {
                contenido.appendChild(el('div', 'cv-resultado cv-resultado-error', (r && r.message) || 'Error desconocido'));
            }
        } catch (e) {
            contenido.appendChild(el('div', 'cv-resultado cv-resultado-error', e.message));
        }
        fijarRestantes(trabajos);
    }

    /** Si la corrida se cortó (algún CANCELADO), quedan como restantes los que no salieron. */
    function fijarRestantes(trabajos) {
        const estadoDe = (t) => estadoFinal.get(String(t.id)) || 'cancelado';   // sin resultado = no salió
        const cortado = trabajos.some(t => estadoDe(t) === 'cancelado');
        const lista = cortado ? trabajos.filter(t => ['cancelado', 'error', 'parcial'].includes(estadoDe(t))) : [];
        restantes = lista.length ? new Set(lista.map(t => String(t.id))) : null;
        actualizarLanzador();
    }
};
