/**
 * MÓDULO: Renderizador de Resultados
 * Maneja el renderizado visual de los 3 grupos de resultados
 */

import { formatearCUIT, formatearMedioPago, formatearMoneda, formatearTotalPeriodo } from './utilidades.js';
import EstadoVEP from './estadoVEP.js';

/**
 * Muestra la sección completa de resultados
 */
export function mostrarSeccionResultados() {
    const seccion = document.getElementById('seccion-resultados');
    if (seccion) {
        seccion.style.display = 'block';
        console.log('✅ Sección de resultados mostrada');
    }
}

/**
 * Oculta la sección completa de resultados
 */
export function ocultarSeccionResultados() {
    const seccion = document.getElementById('seccion-resultados');
    if (seccion) {
        seccion.style.display = 'none';
        console.log('❌ Sección de resultados ocultada');
    }
}

/**
 * Renderiza el grupo de clientes procesados automáticamente
 * @param {Array} clientes - Array de clientes procesados
 */
export function renderizarGrupoProcesadosAuto(clientes) {
    const grupo = document.getElementById('grupo-procesados-auto');
    const contenido = document.getElementById('contenido-procesados-auto');
    const contador = document.getElementById('contador-procesados-auto');

    if (!clientes || clientes.length === 0) {
        grupo.style.display = 'none';
        return;
    }

    contador.textContent = clientes.length;
    grupo.style.display = 'block';

    const html = clientes.map(cliente => {
        const { usuario, medioPago, vepData, sinDeuda, message } = cliente;

        // Determinar mensaje e ícono según el estado
        const icono = sinDeuda ? 'ℹ️' : '✓';
        const mensaje = sinDeuda ? (message || 'Cliente sin deuda pendiente') : 'VEP generado exitosamente';
        const claseTarjeta = sinDeuda ? 'tarjeta-sin-deuda' : 'tarjeta-procesado';

        return `
            <div class="tarjeta-cliente ${claseTarjeta}">
                <div class="tarjeta-header">
                    <div class="cliente-info">
                        <span class="cliente-nombre">${usuario.nombre}</span>
                        <span class="cliente-cuit">${formatearCUIT(usuario.cuit)}</span>
                    </div>
                    <div class="cliente-medio-pago">
                        <span class="badge badge-medio-pago">${formatearMedioPago(medioPago)}</span>
                    </div>
                </div>
                <div class="tarjeta-body">
                    <div class="resultado-mensaje">
                        <span class="icono-exito">${icono}</span>
                        <span>${mensaje}</span>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    contenido.innerHTML = html;
}

/**
 * Renderiza el grupo de clientes que requieren selección
 * @param {Array} clientes - Array de clientes que requieren selección
 */
export function renderizarGrupoRequierenSeleccion(clientes) {
    const grupo = document.getElementById('grupo-requieren-seleccion');
    const contenido = document.getElementById('contenido-requieren-seleccion');
    const contador = document.getElementById('contador-requieren-seleccion');

    if (!clientes || clientes.length === 0) {
        grupo.style.display = 'none';
        return;
    }

    contador.textContent = clientes.length;
    grupo.style.display = 'block';

    const html = clientes.map(cliente => {
        const { usuario, medioPago, periodos } = cliente;
        const clienteId = usuario.id;
        const estaExcluido = EstadoVEP.estaExcluido(clienteId);

        return `
            <div class="tarjeta-cliente tarjeta-requiere-seleccion ${estaExcluido ? 'excluido' : ''}" data-cliente-id="${clienteId}">
                <!-- Header del cliente -->
                <div class="tarjeta-header">
                    <div class="cliente-info">
                        <label class="checkbox-cliente-wrapper">
                            <input
                                type="checkbox"
                                class="checkbox-incluir-cliente"
                                data-cliente-id="${clienteId}"
                                ${estaExcluido ? '' : 'checked'}
                            />
                            <span class="checkbox-label">Incluir en esta generación</span>
                        </label>
                        <div class="cliente-detalles">
                            <span class="cliente-nombre">${usuario.nombre}</span>
                            <span class="cliente-cuit">${formatearCUIT(usuario.cuit)}</span>
                        </div>
                        <span class="aviso-excluido">Queda afuera: no se genera su VEP</span>
                    </div>
                    <div class="cliente-medio-pago">
                        <span class="badge badge-medio-pago">${formatearMedioPago(medioPago)}</span>
                    </div>
                </div>

                <!-- Tabla de períodos -->
                <div class="tarjeta-body">
                    ${renderizarTablasPeriodos(periodos, clienteId)}
                </div>
            </div>
        `;
    }).join('');

    contenido.innerHTML = html;

    // Mostrar el lanzador de la 2da pasada si hay clientes
    const lanzadorPago = document.getElementById('lanzador-vep-pago');
    if (lanzadorPago) {
        lanzadorPago.style.display = '';
    }
}

// Solapas de CCMA, en el orden en que las muestra ARCA
const SOLAPAS = [
    { id: 'AM', nombre: 'Autónomos y monotributistas' },
    { id: 'PROV', nombre: 'Componente subnacional' }
];

/**
 * Texto del título de una solapa con su contador de tildadas.
 * Lo usa también manejadorPeriodos para actualizarlo sin re-renderizar.
 * @param {string} nombre - Nombre de la solapa
 * @param {number} cantidad - Períodos tildados en esa solapa
 * @returns {string}
 */
export function textoSolapa(nombre, cantidad) {
    if (cantidad === 0) return `${nombre}, ninguna tildada`;
    return `${nombre}, ${cantidad} ${cantidad === 1 ? 'tildada' : 'tildadas'}`;
}

/**
 * Renderiza las tablas de períodos de un cliente.
 * Si tiene deuda en las dos solapas de ARCA, las muestra en solapas (como ARCA),
 * cada una con su contador de tildadas. Si tiene en una sola, sin solapas.
 * @param {Object} periodos - { obligaciones: [{ solapa, periodo, filas }], intereses: [...] }
 * @param {string} clienteId - ID del cliente
 * @returns {string} HTML de las tablas
 */
function renderizarTablasPeriodos(periodos, clienteId) {
    const deSolapa = (lista, solapa) => (lista || []).filter(p => (p.solapa || 'AM') === solapa);

    const conDatos = SOLAPAS
        .map(s => ({
            ...s,
            obligaciones: deSolapa(periodos.obligaciones, s.id),
            intereses: deSolapa(periodos.intereses, s.id)
        }))
        .filter(s => s.obligaciones.length + s.intereses.length > 0);

    const tablasDe = (s) =>
        (s.obligaciones.length ? renderizarTablaPeriodos('OBLIGACIONES', s.obligaciones, clienteId, 'obligaciones', s.id) : '') +
        (s.intereses.length ? renderizarTablaPeriodos('DIFERENCIAS E INTERESES', s.intereses, clienteId, 'intereses', s.id) : '');

    // Una sola solapa con deuda: sin solapas, como antes
    if (conDatos.length <= 1) {
        return conDatos.map(tablasDe).join('');
    }

    // Solapa abierta: la que el usuario dejó, o la primera con deuda
    let activa = EstadoVEP.solapaActiva[clienteId];
    if (!conDatos.some(s => s.id === activa)) activa = conDatos[0].id;

    const idPanel = (solapa) => `vep-panel-${clienteId}-${solapa}`;
    const idSolapa = (solapa) => `vep-solapa-${clienteId}-${solapa}`;

    const botones = conDatos.map(s => {
        const esActiva = s.id === activa;
        return `
            <button
                type="button"
                role="tab"
                id="${idSolapa(s.id)}"
                class="vep-solapa${esActiva ? ' activa' : ''}"
                aria-selected="${esActiva}"
                aria-controls="${idPanel(s.id)}"
                tabindex="${esActiva ? '0' : '-1'}"
                data-cliente-id="${clienteId}"
                data-solapa="${s.id}"
                data-nombre="${s.nombre}"
            >${textoSolapa(s.nombre, EstadoVEP.contarSeleccionadosSolapa(clienteId, s.id))}</button>
        `;
    }).join('');

    const paneles = conDatos.map(s => `
        <div
            role="tabpanel"
            id="${idPanel(s.id)}"
            class="vep-panel-solapa"
            aria-labelledby="${idSolapa(s.id)}"
            ${s.id === activa ? '' : 'hidden'}
        >${tablasDe(s)}</div>
    `).join('');

    return `
        <div class="vep-solapas" role="tablist" aria-label="Solapas de ARCA">${botones}</div>
        ${paneles}
    `;
}

/**
 * Renderiza una tabla de períodos (obligaciones o intereses) con su botón de
 * "Seleccionar todos / Quitar todos" en el encabezado.
 * @param {string} titulo - Título visible de la tabla
 * @param {Array} lista - Períodos de esta tabla
 * @param {string} clienteId - ID del cliente
 * @param {string} tipo - 'obligaciones' | 'intereses' (para el handler del botón)
 * @param {string} solapa - 'AM' | 'PROV'
 * @returns {string} HTML de la tabla
 */
function renderizarTablaPeriodos(titulo, lista, clienteId, tipo, solapa) {
    // Estado del botón: si ya están todos seleccionados (en ESTA tabla), ofrece "Quitar todos"
    const todosSeleccionados = lista.length > 0 &&
        lista.every(p => EstadoVEP.estaPeriodoSeleccionado(clienteId, p.periodo, tipo, solapa));
    const labelBtn = todosSeleccionados ? 'Quitar todos' : 'Seleccionar todos';

    return `
        <div class="seccion-tabla-periodos">
            <div class="encabezado-tabla-periodos" style="display:flex; align-items:center; justify-content:space-between; gap:12px;">
                <h5 class="titulo-seccion-periodos">${titulo}</h5>
                <button
                    type="button"
                    class="btn-seleccionar-todos-periodos"
                    data-cliente-id="${clienteId}"
                    data-tipo="${tipo}"
                    data-solapa="${solapa}"
                    style="cursor:pointer; padding:4px 10px; font-size:12px; border:1px solid #3b82f6; border-radius:6px; background:${todosSeleccionados ? '#3b82f6' : '#fff'}; color:${todosSeleccionados ? '#fff' : '#3b82f6'};"
                >${labelBtn}</button>
            </div>
            <div class="tabla-periodos-wrapper">
                <table class="tabla-periodos-cliente">
                    <thead>
                        <tr>
                            <th class="col-check">Seleccionar</th>
                            <th class="col-periodo">Período</th>
                            <th class="col-detalle">Detalle</th>
                            <th class="col-total">Total</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${renderizarFilasPeriodos(lista, clienteId, tipo, solapa)}
                    </tbody>
                </table>
            </div>
        </div>
    `;
}

/**
 * Renderiza las filas de períodos de un cliente
 * @param {Array} periodos - Array de períodos con sus filas
 * @param {string} clienteId - ID del cliente
 * @param {string} tipo - 'obligaciones' | 'intereses'
 * @param {string} solapa - 'AM' | 'PROV'
 * @returns {string} HTML de las filas
 */
function renderizarFilasPeriodos(periodos, clienteId, tipo = 'obligaciones', solapa = 'AM') {
    return periodos.map(periodo => {
        const { periodo: per, filas } = periodo;
        const estaSeleccionado = EstadoVEP.estaPeriodoSeleccionado(clienteId, per, tipo, solapa);
        const total = formatearTotalPeriodo(filas);

        return `
            <tr class="fila-periodo ${estaSeleccionado ? 'seleccionada' : ''}">
                <td class="col-check">
                    <input
                        type="checkbox"
                        class="checkbox-periodo"
                        data-cliente-id="${clienteId}"
                        data-periodo="${per}"
                        data-tipo="${tipo}"
                        data-solapa="${solapa}"
                        ${estaSeleccionado ? 'checked' : ''}
                    />
                </td>
                <td class="col-periodo">
                    <strong>${per}</strong>
                </td>
                <td class="col-detalle">
                    ${renderizarDetallesPeriodo(filas)}
                </td>
                <td class="col-total">
                    <strong>${total}</strong>
                </td>
            </tr>
        `;
    }).join('');
}

/**
 * Renderiza los detalles de las filas de un período
 * @param {Array} filas - Array de filas del período
 * @returns {string} HTML de los detalles
 */
function renderizarDetallesPeriodo(filas) {
    return `
        <div class="periodo-detalles">
            ${filas.map(fila => `
                <div class="detalle-fila">
                    <span class="detalle-impuesto">Imp. ${fila.impuesto}</span>
                    <span class="detalle-categoria">Cat. ${fila.categoria}</span>
                    <span class="detalle-importe">${formatearMoneda(fila.importe)}</span>
                </div>
            `).join('')}
        </div>
    `;
}

/**
 * Renderiza el grupo de clientes con errores
 * @param {Array} clientes - Array de clientes con errores
 */
export function renderizarGrupoErrores(clientes) {
    const grupo = document.getElementById('grupo-errores');
    const contenido = document.getElementById('contenido-errores');
    const contador = document.getElementById('contador-errores');

    if (!clientes || clientes.length === 0) {
        grupo.style.display = 'none';
        return;
    }

    contador.textContent = clientes.length;
    grupo.style.display = 'block';

    // Los de la 2da pasada no se reintentan acá: su tabla de períodos sigue arriba
    const reintentables = clientes.filter(c => !c.segundaPasada).length;
    const btnTodos = document.getElementById('btn-reintentar-todos');
    if (btnTodos) {
        btnTodos.textContent = `🔄 Reintentar todos (${reintentables})`;
        btnTodos.style.display = reintentables >= 2 ? '' : 'none';
    }

    const html = clientes.map(cliente => {
        const { usuario, medioPago, error, codigo, segundaPasada } = cliente;
        const cancelado = codigo === 'CANCELADO';

        return `
            <div class="tarjeta-cliente tarjeta-error${cancelado ? ' tarjeta-cancelada' : ''}">
                <div class="tarjeta-header">
                    <div class="cliente-info">
                        <span class="cliente-nombre">${usuario.nombre}</span>
                        <span class="cliente-cuit">${formatearCUIT(usuario.cuit)}</span>
                    </div>
                    <div class="cliente-medio-pago">
                        <span class="badge badge-medio-pago">${formatearMedioPago(medioPago)}</span>
                    </div>
                </div>
                <div class="tarjeta-body">
                    <div class="error-mensaje">
                        <span class="icono-error">${cancelado ? '⏹' : '✕'}</span>
                        <span class="error-texto">${error || 'Error desconocido'}</span>
                    </div>
                    <div class="error-acciones">
                        ${segundaPasada
                            ? `<span class="error-ayuda">Elegí de nuevo los períodos arriba y tocá "Confirmar y Continuar"</span>`
                            : `<button
                            class="btn-reintentar"
                            data-usuario-id="${usuario.id}"
                        >
                            🔄 Reintentar
                        </button>`}
                    </div>
                </div>
            </div>
        `;
    }).join('');

    contenido.innerHTML = html;
}

/**
 * Renderiza todos los grupos a la vez
 */
export function renderizarTodosLosGrupos() {
    console.log('🎨 Renderizando todos los grupos...');

    renderizarGrupoProcesadosAuto(EstadoVEP.procesadosAuto);
    renderizarGrupoRequierenSeleccion(EstadoVEP.requierenSeleccion);
    renderizarGrupoErrores(EstadoVEP.errores);

    mostrarSeccionResultados();

    console.log('✅ Todos los grupos renderizados');
}

/**
 * Limpia todos los grupos
 */
export function limpiarTodosLosGrupos() {
    const contenidos = [
        'contenido-procesados-auto',
        'contenido-requieren-seleccion',
        'contenido-errores'
    ];

    contenidos.forEach(id => {
        const elem = document.getElementById(id);
        if (elem) elem.innerHTML = '';
    });

    ocultarSeccionResultados();
    console.log('🧹 Todos los grupos limpiados');
}
