// Descargar Libro IVA y DDJJ — elegir clientes y, para cada uno, un rango de períodos y qué bajar
// (Libro IVA y/o Declaración Jurada de IVA). De cada presentación en el rango se bajan sus dos PDF.
// Un criterio general arriba ("Aplicar a todos") + una fila por cliente, como DDJJ descargas.
// El backend agrupa por login (representante) y avisa el progreso por onUpdate.

window.inicializarModuloDescargarLibroIvaDdjj = () => {
    // Adentro de la función: el script se recarga en cada entrada y una const global chocaría.
    const ERRORES_DE_ACCESO = new Set(['INVALID_CREDENTIALS', 'UPDATE_PASSWORD_REQUIRED', 'LOGIN_FAILED', 'SIN_ACCESO']);
    const raiz = document.getElementById('descargarLibroIvaDdjjDiv');
    const $ = (sel) => raiz.querySelector(sel);

    const resultados = $('#resultadosDli');
    const contenido = $('#resultadosContenidoDli');
    const contador = $('#contadorDli');
    const opciones = $('#dli-opciones');
    const lineaError = $('#dli-error');
    const chkLibro = $('#dli-libro');
    const chkDdjj = $('#dli-ddjj');
    const chkExcel = $('#dli-excel');
    const chkTodos = $('#dli-todos');
    const cuerpo = $('#dli-tabla tbody');

    // Configuración por cliente (id → { desde, hasta, libro, excel, ddjj }); sobrevive a los cambios de selección.
    const porCliente = new Map();
    let seleccionados = [];

    // Tras CANCELAR (guía §3.5.7): los que quedaron sin salir (cancelados, con error o parciales),
    // por id. El botón pasa a "Descargar los N restantes". Quitar un cliente de la selección lo
    // saca de los restantes; agregar uno, o Descartar, los olvida.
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
    calendarioPeriodo($('#dli-desde'), mesAnterior(), () => cambioGeneral());
    calendarioPeriodo($('#dli-hasta'), mesAnterior(), () => cambioGeneral());

    const general = () => ({
        desde: $('#dli-desde').value,
        hasta: $('#dli-hasta').value,
        libro: chkLibro.checked,
        excel: chkExcel.checked,
        ddjj: chkDdjj.checked
    });

    // El Excel sale del Libro IVA: sin Libro IVA, el switch queda apagado y sin uso.
    const ajustarExcel = (chkL, chkE) => { chkE.disabled = !chkL.checked; };

    function cambioGeneral() {
        ocultarError();
        ajustarExcel(chkLibro, chkExcel);
        if (chkTodos.checked) {
            const g = general();
            seleccionados.forEach(u => porCliente.set(u.id, { ...g }));
            pintarTabla();
        }
    }
    chkLibro.addEventListener('change', cambioGeneral);
    chkDdjj.addEventListener('change', cambioGeneral);
    chkExcel.addEventListener('change', cambioGeneral);
    chkTodos.addEventListener('change', cambioGeneral);

    const nombreDe = (u) => u.nombreMostrado || u.razonSocial || [u.nombre, u.apellido].filter(Boolean).join(' ') || String(u.cuit);

    // ===== Tabla por cliente =====
    function tocarFila(id, cambio) {
        porCliente.set(id, { ...porCliente.get(id), ...cambio });
        chkTodos.checked = false;   // ya no es un criterio único
        ocultarError();
        const tr = cuerpo.querySelector(`tr[data-id="${id}"]`);
        if (tr) tr.classList.remove('dli-fila-error');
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
                input.className = 'dli-input dli-periodo';
                input.placeholder = 'mm/aaaa';
                input.setAttribute('aria-label', `${campo === 'desde' ? 'Desde' : 'Hasta'} ${nombreDe(u)}`);
                td.appendChild(input);
                tr.appendChild(td);
                inputs[campo] = input;   // el calendario necesita el input en el DOM: se arma después
            }
            const switches = {};
            for (const [campo, texto] of [['libro', 'Libro IVA'], ['excel', 'Excel del libro'], ['ddjj', 'Declaración Jurada']]) {
                const td = document.createElement('td');
                td.className = 'dli-centro';
                const label = document.createElement('label');
                label.className = 'ui-switch';
                const chk = document.createElement('input');
                chk.type = 'checkbox';
                chk.checked = !!conf[campo];
                chk.setAttribute('aria-label', `${texto} ${nombreDe(u)}`);
                chk.addEventListener('change', () => {
                    tocarFila(u.id, { [campo]: chk.checked });
                    if (campo === 'libro') ajustarExcel(switches.libro, switches.excel);
                });
                switches[campo] = chk;
                label.appendChild(chk);
                td.appendChild(label);
                tr.appendChild(td);
            }
            ajustarExcel(switches.libro, switches.excel);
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
            else if (!c.libro && !c.ddjj) problema = 'no tiene marcado Libro IVA ni Declaración Jurada';
            const tr = cuerpo.querySelector(`tr[data-id="${u.id}"]`);
            if (tr) tr.classList.toggle('dli-fila-error', !!problema);
            if (problema) problemas.push(`${nombreDe(u)}: ${problema}`);
            return { id: u.id, cuit: u.cuit, nombre: nombreDe(u), desde: c.desde, hasta: c.hasta, libro: !!c.libro, excel: !!c.libro && !!c.excel, ddjj: !!c.ddjj };
        });
        if (problemas.length) {
            mostrarError(`Revisá: ${problemas.join(' · ')}`);
            return null;
        }
        ocultarError();
        return { trabajos, sonRestantes: !!restantes };
    }

    const verMes = (p) => `${p.slice(4)}/${p.slice(0, 4)}`;
    const queBaja = (t) => [t.libro && (t.excel ? 'Libro IVA con Excel' : 'Libro IVA'), t.ddjj && 'DDJJ'].filter(Boolean).join(' y ');
    const rango = (t) => t.desde === t.hasta ? verMes(t.desde) : `${verMes(t.desde)} a ${verMes(t.hasta)}`;

    // ===== Lanzador (componentes/lanzadorAutomatizacion: switch, Descargar ↔ Cancelar) =====
    const lanzador = window.lanzadorAutomatizacion.crear($('#lanzadorDli'), {
        acciones: [{
            texto: 'Descargar',
            preparar,
            confirmar: (d) => ({
                title: 'Descargar Libro IVA y DDJJ de IVA (Portal IVA)',
                message: (d.sonRestantes ? 'Solo los que quedaron sin salir (cancelados, con error o parciales).\n\n' : '')
                    + `Del Libro IVA se baja el acuse, la vista previa y la presentación (y el Excel, si está marcado); de la DDJJ, el acuse y el formulario. ${d.trabajos.length} cliente(s):\n\n - `
                    + d.trabajos.map(t => `${t.nombre}: ${queBaja(t)}, ${rango(t)}`).join('\n - ')
            }),
            rueda: { servicio: 'ARCA', subservicio: 'Descargar Libro IVA y DDJJ de IVA (Portal IVA)', mensaje: 'Iniciando sesión en AFIP…' },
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

    const selector = new SelectorUsuarios('selector-contribuyentes-dli', {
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
            bloque = el('div', 'dli-cliente');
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

        const fila = el('div', `dli-resultado dli-resultado-${estado}`);
        const span = el('span', 'dli-resultado-texto');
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
            const ul = el('ul', 'dli-fallas');
            datos.fallas.forEach(f => ul.appendChild(el('li', null, f)));
            bloque.appendChild(ul);
        }
        if (archivos.length) {
            const plegable = el('details', 'dli-plegable');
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
        const inicio = contenido.querySelector('.dli-inicio');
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
            contenido.appendChild(el('div', 'dli-resultado dli-resultado-fin', `Terminado: ${partes.join(', ')}.`));
            lanzador.refrescar();
            irAResultados();
        }
    }

    // ipcRenderer.on acumula listeners: se registra UNA vez y se redirige a la vista actual.
    window.__dliOnUpdate = onUpdate;
    if (!window.__dliListenerRegistrado) {
        window.electronAPI.descargarLibroIvaDdjj.onUpdate((datos) => window.__dliOnUpdate && window.__dliOnUpdate(datos));
        window.__dliListenerRegistrado = true;
    }

    async function procesar({ trabajos }, { visible }) {
        estadoFinal.clear();
        contenido.innerHTML = '';
        contador.textContent = '';
        resultados.style.display = 'block';
        contenido.appendChild(el('div', 'dli-resultado dli-resultado-procesando dli-inicio',
            `Iniciando ${trabajos.length} cliente(s)...`));
        irAResultados();

        try {
            const r = await window.electronAPI.descargarLibroIvaDdjj.procesar({ trabajos, visible });
            if (!r || !r.success) {
                contenido.appendChild(el('div', 'dli-resultado dli-resultado-error', (r && r.message) || 'Error desconocido'));
            }
        } catch (e) {
            contenido.appendChild(el('div', 'dli-resultado dli-resultado-error', e.message));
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
