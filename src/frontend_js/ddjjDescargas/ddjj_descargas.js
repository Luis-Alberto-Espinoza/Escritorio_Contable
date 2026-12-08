// DDJJ descargas — elegir clientes y bajar el PDF y/o el acuse de sus DDJJ presentadas (lote).
//
// "Qué bajar": un criterio general (formulario, desde/hasta, PDF/Acuse) y una fila por cliente
// con lo suyo. "Aplicar a todos" copia el general a todas las filas; si se toca una fila a
// mano, se destilda (el criterio ya no es único). Un cliente nuevo arranca con el general.
// El backend agrupa por login (representante) y avisa el progreso por onUpdate.

window.inicializarModuloDdjjDescargas = () => {
    // Adentro de la función: el script se recarga en cada entrada y una const global chocaría.
    const ERRORES_DE_ACCESO = new Set(['INVALID_CREDENTIALS', 'UPDATE_PASSWORD_REQUIRED', 'LOGIN_FAILED', 'SIN_ACCESO']);
    const raiz = document.getElementById('ddjjDescargasDiv');
    const $ = (sel) => raiz.querySelector(sel);

    const resultados = $('#resultadosDd');
    const contenido = $('#resultadosContenidoDd');
    const contador = $('#contadorDd');
    const cuerpo = $('#dd-tabla tbody');
    const opciones = $('#dd-opciones');
    const lineaError = $('#dd-error');
    const chkTodos = $('#dd-todos');
    const chkPdf = $('#dd-pdf');
    const chkAcuse = $('#dd-acuse');

    // Configuración por cliente (id → { desde, hasta, pdf, acuse }); sobrevive a los cambios de selección.
    const porCliente = new Map();
    let seleccionados = [];

    // Tras CANCELAR (guía §3.5.7): los que quedaron sin salir (cancelados, con error o parciales),
    // por id. El botón pasa a "Descargar los N restantes".
    // Distinto de ATM Lote: QUITAR un cliente de la selección lo saca de los restantes (así se
    // saltea el que se trabó y se sigue con el siguiente); AGREGAR uno, o Descartar, los olvida.
    let restantes = null;
    const estadoFinal = new Map();   // id → estado del 'resultado' de la corrida en curso

    // ===== Criterio general =====
    function mesAnterior() {
        const d = new Date();
        d.setDate(1);
        d.setMonth(d.getMonth() - 1);
        return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}`;
    }

    const calendarioPeriodo = (input, inicial, onChange) => crearCalendario(input, {
        modo: 'periodo', formato: 'Ym', ver: 'm/Y', inicial, obligatorio: true, onChange
    });

    const calDesde = calendarioPeriodo($('#dd-desde'), mesAnterior(), () => cambioGeneral());
    const calHasta = calendarioPeriodo($('#dd-hasta'), mesAnterior(), () => cambioGeneral());

    const general = () => ({
        desde: $('#dd-desde').value,
        hasta: $('#dd-hasta').value,
        pdf: chkPdf.checked,
        acuse: chkAcuse.checked
    });

    function cambioGeneral() {
        ocultarError();
        if (chkTodos.checked) {
            const g = general();
            seleccionados.forEach(u => porCliente.set(u.id, { ...g }));
            pintarTabla();
        }
    }
    chkPdf.addEventListener('change', cambioGeneral);
    chkAcuse.addEventListener('change', cambioGeneral);
    chkTodos.addEventListener('change', cambioGeneral);
    $('#dd-formulario').addEventListener('input', ocultarError);

    // ===== Tabla por cliente =====
    const nombreDe = (u) => u.razonSocial || [u.nombre, u.apellido].filter(Boolean).join(' ') || String(u.cuit);

    function tocarFila(id, cambio) {
        porCliente.set(id, { ...porCliente.get(id), ...cambio });
        chkTodos.checked = false;   // ya no es un criterio único
        ocultarError();
        const tr = cuerpo.querySelector(`tr[data-id="${id}"]`);
        if (tr) tr.classList.remove('dd-fila-error');
    }

    function pintarTabla() {
        cuerpo.innerHTML = '';
        opciones.style.display = seleccionados.length ? '' : 'none';
        for (const u of seleccionados) {
            if (!porCliente.has(u.id)) porCliente.set(u.id, { ...general() });
            const conf = porCliente.get(u.id);
            const tr = document.createElement('tr');
            tr.dataset.id = u.id;

            const tdNombre = document.createElement('td');
            tdNombre.textContent = `${nombreDe(u)} (${u.cuit})`;
            tr.appendChild(tdNombre);

            for (const campo of ['desde', 'hasta']) {
                const td = document.createElement('td');
                const input = document.createElement('input');
                input.type = 'text';
                input.className = 'dd-input dd-periodo';
                input.placeholder = 'mm/aaaa';
                input.setAttribute('aria-label', `${campo} ${nombreDe(u)}`);
                td.appendChild(input);
                tr.appendChild(td);
                // El calendario necesita el input en el DOM: se arma después de agregar la fila.
                tr[`_${campo}`] = input;
            }
            for (const campo of ['pdf', 'acuse']) {
                const td = document.createElement('td');
                td.className = 'dd-centro';
                const chk = document.createElement('input');
                chk.type = 'checkbox';
                chk.checked = !!conf[campo];
                chk.setAttribute('aria-label', `${campo} ${nombreDe(u)}`);
                chk.addEventListener('change', () => tocarFila(u.id, { [campo]: chk.checked }));
                td.appendChild(chk);
                tr.appendChild(td);
            }
            cuerpo.appendChild(tr);
            for (const campo of ['desde', 'hasta']) {
                calendarioPeriodo(tr[`_${campo}`], conf[campo], () => {
                    const valor = tr[`_${campo}`].value;
                    if (valor !== porCliente.get(u.id)[campo]) tocarFila(u.id, { [campo]: valor });
                });
            }
        }
        actualizarLanzador();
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
        if (!calDesde.validar() | !calHasta.validar()) return null;
        const organismo = $('#dd-organismo').value;
        const formulario = $('#dd-formulario').value.trim();
        if (!formulario) {
            mostrarError('Falta el formulario (ej. "F.5111 - DIU Mendoza").');
            return null;
        }

        const problemas = [];
        const aCorrer = restantes ? seleccionados.filter(u => restantes.has(String(u.id))) : seleccionados;
        const trabajos = aCorrer.map(u => {
            const c = porCliente.get(u.id) || general();
            let problema = '';
            if (!/^\d{6}$/.test(c.desde || '') || !/^\d{6}$/.test(c.hasta || '')) problema = 'falta el período desde/hasta';
            else if (c.desde > c.hasta) problema = '"desde" es posterior a "hasta"';
            else if (!c.pdf && !c.acuse) problema = 'no tiene marcado PDF ni Acuse';
            const tr = cuerpo.querySelector(`tr[data-id="${u.id}"]`);
            if (tr) tr.classList.toggle('dd-fila-error', !!problema);
            if (problema) problemas.push(`${nombreDe(u)}: ${problema}`);
            return { id: u.id, cuit: u.cuit, nombre: nombreDe(u), desde: c.desde, hasta: c.hasta, pdf: !!c.pdf, acuse: !!c.acuse };
        });
        if (problemas.length) {
            mostrarError(`Revisá: ${problemas.join(' · ')}`);
            return null;
        }
        ocultarError();
        return { trabajos, organismo, formulario, sonRestantes: !!restantes };
    }

    const verMes = (p) => `${p.slice(4)}/${p.slice(0, 4)}`;
    const queBaja = (t) => [t.pdf && 'PDF', t.acuse && 'acuse'].filter(Boolean).join(' + ');
    const rango = (t) => t.desde === t.hasta ? verMes(t.desde) : `${verMes(t.desde)} a ${verMes(t.hasta)}`;

    // ===== Lanzador (componentes/lanzadorAutomatizacion: switch, Descargar ↔ Cancelar) =====
    const lanzador = window.lanzadorAutomatizacion.crear($('#lanzadorDd'), {
        acciones: [{
            texto: 'Descargar',
            preparar,
            confirmar: ({ trabajos, formulario, sonRestantes }) => ({
                title: 'Descargar DDJJ presentadas',
                message: (sonRestantes ? 'Solo los que quedaron sin salir (cancelados, con error o parciales).\n\n' : '')
                    + `Se van a bajar las DDJJ presentadas (${formulario}) de ${trabajos.length} cliente(s):\n\n - `
                    + trabajos.map(t => `${t.nombre}: ${rango(t)} · ${queBaja(t)}`).join('\n - ')
            }),
            rueda: { servicio: 'ARCA', subservicio: 'Descargar DDJJ presentadas', mensaje: 'Iniciando sesión en AFIP…' },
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

    const selector = new SelectorUsuarios('selector-contribuyentes-dd', {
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
        }
    });
    pintarTabla();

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
            bloque = el('div', 'dd-cliente');
            bloque.dataset.cuit = cuit;
            contenido.appendChild(bloque);
        }
        return bloque;
    }

    const ETIQUETA = {
        procesando: '⏳', exito: '✓ Éxito', sinDatos: 'SIN DATOS', parcial: '⚠ PARCIAL', error: '✗ FALLO', cancelado: '⏹ CANCELADO'
    };

    function pintarCliente(datos) {
        const bloque = bloqueDe(datos.cuit);
        bloque.innerHTML = '';
        const estado = datos.estado || 'procesando';
        const archivos = datos.files || [];

        const fila = el('div', `dd-resultado dd-resultado-${estado}`);
        const span = el('span', 'dd-resultado-texto');
        span.appendChild(el('strong', null, `${ETIQUETA[estado] || ''} ${datos.nombre || ''} (${datos.cuit})`));
        // El detalle de las fallas va abajo, en su lista: acá solo el resumen.
        const resumen = estado === 'procesando' ? datos.mensaje : (datos.mensaje || '').split(' · ').filter(p => !/falla\(s\)/.test(p)).join(' · ');
        if (resumen) span.appendChild(document.createTextNode(` — ${resumen}`));
        fila.appendChild(span);
        if (datos.downloadDir && archivos.length) {
            fila.appendChild(window.archivoResultado.crearBotones(null, { abrir: false, rutaCarpeta: datos.downloadDir, etiquetaCarpeta: 'Carpeta' }));
        }
        bloque.appendChild(fila);

        if ((datos.fallas || []).length) {
            const ul = el('ul', 'dd-fallas');
            datos.fallas.forEach(f => ul.appendChild(el('li', null, f)));
            bloque.appendChild(ul);
        }
        if (archivos.length) {
            const plegable = el('details', 'dd-plegable');
            plegable.appendChild(el('summary', null, `Ver ${archivos.length} archivo(s)`));
            const lista = el('div', 'ar-bloque');
            archivos.forEach(ruta => lista.appendChild(window.archivoResultado.crearFila(ruta, { carpeta: false, etiquetaAbrir: 'Abrir' })));
            plegable.appendChild(lista);
            bloque.appendChild(plegable);
        }
        // Solo los errores de acceso van a la fila del selector (ahí ofrece "Clave").
        if (estado === 'error' && datos.id != null && ERRORES_DE_ACCESO.has(datos.error)) {
            selector.marcarFila(datos.id, datos.mensaje, 'error');
        }
    }

    function irAResultados() {
        resultados.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function onUpdate(datos) {
        resultados.style.display = 'block';
        const inicio = contenido.querySelector('.dd-inicio');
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
            contenido.appendChild(el('div', 'dd-resultado dd-resultado-fin', `Terminado: ${partes.join(', ')}.`));
            lanzador.refrescar();
            irAResultados();
        }
    }

    // ipcRenderer.on acumula listeners: se registra UNA vez y se redirige a la vista actual.
    window.__ddOnUpdate = onUpdate;
    if (!window.__ddListenerRegistrado) {
        window.electronAPI.ddjjDescargas.onUpdate((datos) => window.__ddOnUpdate && window.__ddOnUpdate(datos));
        window.__ddListenerRegistrado = true;
    }

    async function procesar({ trabajos, organismo, formulario }, { visible }) {
        estadoFinal.clear();
        contenido.innerHTML = '';
        contador.textContent = '';
        resultados.style.display = 'block';
        contenido.appendChild(el('div', 'dd-resultado dd-resultado-procesando dd-inicio',
            `⏳ Iniciando ${trabajos.length} cliente(s)...`));
        irAResultados();

        try {
            const r = await window.electronAPI.ddjjDescargas.procesar({ trabajos, organismo, formulario, visible });
            if (!r || !r.success) {
                contenido.appendChild(el('div', 'dd-resultado dd-resultado-error', (r && r.message) || 'Error desconocido'));
            }
        } catch (e) {
            contenido.appendChild(el('div', 'dd-resultado dd-resultado-error', e.message));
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
