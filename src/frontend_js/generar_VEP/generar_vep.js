/**
 * CONTROLADOR VEP (Refactorizado)
 * Orquestador principal - delega responsabilidades a módulos
 */

// Importar módulos
import EstadoVEP from './modulos/estadoVEP.js';
import {
    renderizarTodosLosGrupos,
    limpiarTodosLosGrupos,
    mostrarSeccionResultados,
    ocultarSeccionResultados
} from './modulos/renderizadorResultados.js';
import {
    inicializarEventListeners as inicializarEventosPeriodos,
    recopilarSelecciones,
    validarSelecciones
} from './modulos/manejadorPeriodos.js';
import {
    renderizarArchivosDescargados,
    limpiarArchivos,
    ocultarSeccionArchivos
} from './modulos/renderizadorArchivos.js';

// Definición de medios de pago.
// `img`: la imagen que se muestra al lado del <select> cuando el medio queda
// elegido. Ojo el mapeo id→archivo: 'pago_mis_cuentas' usa 'mis_cuentas.gif'.
const MEDIOS_PAGO = [
    { id: 'pago_qr', nombre: 'Pago QR', img: '../generar_VEP/assets/pago_qr.gif' },
    { id: 'pagar_link', nombre: 'Pagar Link', img: '../generar_VEP/assets/pagar_link.gif' },
    { id: 'pago_mis_cuentas', nombre: 'Pago Mis Cuentas', img: '../generar_VEP/assets/mis_cuentas.gif' },
    { id: 'interbanking', nombre: 'Interbanking', img: '../generar_VEP/assets/interbanking.gif' },
    { id: 'xn_group', nombre: 'XN Group', img: '../generar_VEP/assets/xn_group.gif' }
];

// Estado local (solo UI del selector)
const mediosPagoSeleccionados = {};

// Estado: almacena el CUIT seleccionado para usuarios con múltiples CUITs
const cuitsSeleccionados = {};

let selectorUsuarios = null;

// Lanzadores (componentes/lanzadorAutomatizacion): switch + arrancar ↔ ⏹ Cancelar.
let lanzadorVep = null;     // Generar VEP, 1ra pasada
let lanzadorPago = null;    // Generar VEP, 2da pasada: sin switch, usa EstadoVEP.visible
let lanzadorDeuda = null;   // Consultar Deuda

// ==============================================
// INICIALIZACIÓN
// ==============================================

document.addEventListener('DOMContentLoaded', () => {
    inicializarVEP();
});

window.inicializarGenerarVEP = inicializarVEP;

function inicializarVEP() {
    console.log('🔵 Inicializando vista VEP...');

    if (typeof SelectorUsuarios === 'undefined') {
        console.error('❌ SelectorUsuarios no está definido. Reintentando...');
        setTimeout(inicializarVEP, 100);
        return;
    }

    const contenedor = document.getElementById('selector-usuarios-vep');
    if (!contenedor) {
        console.error('❌ No se encontró el contenedor selector-usuarios-vep');
        return;
    }

    // Antes que el selector: su onCambioSeleccion ya habilita los lanzadores.
    crearLanzadores();

    // Crear selector de usuarios
    selectorUsuarios = new SelectorUsuarios('selector-usuarios-vep', {
        // Modelo plano: El Roble aparece operable (vía su representante). El backend
        // ya computó puedeOperar; no se usan campoCredencial/campoEstado.
        fuente: 'contribuyentes',
        servicio: 'afip',
        // Lote: elegibles los de clave sin validar, NO los de clave incorrecta
        // (filtro de habilitados + botón "Clave"; ver actualizarClave.js)
        ...(window.opcionesClaveEnSelector ? window.opcionesClaveEnSelector('afip', () => selectorUsuarios, { lote: true }) : {}),

        // Ocultar columna CUIT por defecto (usaremos "CUIT a Usar")
        mostrarColumnaCUIT: false,

        onCambioSeleccion: (usuariosSeleccionados) => {
            actualizarEstadoGeneracion(usuariosSeleccionados);

            // Si estamos en modo consulta deuda, actualizar formularios y ocultar medios de pago
            if (moduloActivo === 'consultar-deuda') {
                renderizarFormulariosDeuda();
                // Asegurar que las columnas de medios de pago estén ocultas después de re-renderizar
                setTimeout(() => ocultarColumnasMediosPago(), 50);
            }
        },
        renderizarColumnasExtras: renderizarColumnasMediosPago,
        headersColumnasExtras: [
            'CUIT a Usar',
            'Medio de pago'
        ]
    });

    configurarEventListeners();

    console.log('✅ Vista VEP inicializada');
}

function renderizarColumnasMediosPago(usuario) {
    // Si estamos en modo consulta de deuda, no renderizar columnas de medios de pago
    if (moduloActivo === 'consultar-deuda') {
        return '';
    }

    let columnasHTML = '';

    // COLUMNA 1: CUIT. En el modelo plano cada contribuyente es UN solo CUIT
    // (la vieja maquinaria de cuitAsociados / radios quedó obsoleta).
    const cuitAMostrar = usuario.cuit || 'N/A';
    columnasHTML += `
        <td class="cuit-selector-cell" style="text-align: center; padding: 8px; font-family: monospace; font-size: 12px;">
            ${cuitAMostrar}
        </td>
    `;

    // COLUMNA 2: Medio de pago → un <select> (texto) + la imagen del medio
    // elegido al lado. El <select> nativo no puede mostrar imágenes dentro de
    // las <option> (limitación del navegador), por eso la imagen va aparte y se
    // actualiza al elegir.
    const disabled = '';

    const medioSel = mediosPagoSeleccionados[usuario.id] || null;
    const opciones = MEDIOS_PAGO.map(medio => `
        <option value="${medio.id}" ${medioSel && medioSel.id === medio.id ? 'selected' : ''}>${medio.nombre}</option>
    `).join('');

    columnasHTML += `
        <td class="medio-pago-cell">
            <div class="medio-pago-selector">
                <select class="select-medio-pago" data-usuario-id="${usuario.id}" ${disabled}>
                    <option value="">— Elegir medio —</option>
                    ${opciones}
                </select>
                <img class="img-medio-pago-seleccionado ${medioSel ? '' : 'oculto'}"
                     data-usuario-id="${usuario.id}"
                     src="${medioSel ? medioSel.img : ''}"
                     alt="${medioSel ? medioSel.nombre : ''}" />
            </div>
        </td>
    `;

    return columnasHTML;
}

// ==============================================
// EVENT LISTENERS
// ==============================================

function configurarEventListeners() {
    // Tabs de navegación entre módulos
    const tabConsultarDeuda = document.getElementById('tab-consultar-deuda');
    const tabGenerarVEP = document.getElementById('tab-generar-vep');

    if (tabConsultarDeuda) {
        tabConsultarDeuda.addEventListener('click', () => cambiarModulo('consultar-deuda'));
    }

    if (tabGenerarVEP) {
        tabGenerarVEP.addEventListener('click', () => cambiarModulo('generar-vep'));
    }

    // Eventos de medios de pago y CUITs
    const contenedor = document.getElementById('selector-usuarios-vep');
    if (contenedor) {
        contenedor.addEventListener('change', (e) => {
            // Event listener para selección de CUIT
            if (e.target.classList.contains('cuit-radio')) {
                const usuarioId = e.target.dataset.usuarioId;
                const cuitSeleccionado = e.target.value;

                // Guardar CUIT seleccionado
                cuitsSeleccionados[usuarioId] = cuitSeleccionado;

                console.log(`✅ Usuario ${usuarioId} → CUIT seleccionado: ${cuitSeleccionado}`);

                // Habilitar medios de pago para este usuario sin re-renderizar todo
                const filaUsuario = document.querySelector(`.tabla-seleccionados tbody tr[data-usuario-id="${usuarioId}"]`);
                if (filaUsuario) {
                    const selectMedioPago = filaUsuario.querySelector('.select-medio-pago');
                    if (selectMedioPago) {
                        selectMedioPago.disabled = false;
                    }
                }

                // Actualizar estado
                const usuariosSeleccionados = selectorUsuarios.obtenerSeleccionados();
                actualizarEstadoGeneracion(usuariosSeleccionados);
            }

            // Event listener para selección de medio de pago (select)
            if (e.target.classList.contains('select-medio-pago')) {
                const usuarioId = e.target.dataset.usuarioId;
                const medioId = e.target.value;
                const medio = MEDIOS_PAGO.find(m => m.id === medioId) || null;

                if (medio) {
                    mediosPagoSeleccionados[usuarioId] = medio;
                } else {
                    // Volvió a "— Elegir medio —": limpiar la selección.
                    delete mediosPagoSeleccionados[usuarioId];
                }

                // Actualizar la imagen del medio elegido al lado del select.
                const img = e.target.parentElement.querySelector('.img-medio-pago-seleccionado');
                if (img) {
                    if (medio) {
                        img.src = medio.img;
                        img.alt = medio.nombre;
                        img.classList.remove('oculto');
                    } else {
                        img.removeAttribute('src');
                        img.alt = '';
                        img.classList.add('oculto');
                    }
                }

                const usuariosSeleccionados = selectorUsuarios.obtenerSeleccionados();
                actualizarEstadoGeneracion(usuariosSeleccionados);
            }
        });
    }

    // Botón cancelar todo
    const btnLimpiar = document.getElementById('btn-limpiar-resultados');
    if (btnLimpiar) {
        btnLimpiar.addEventListener('click', limpiarResultados);
    }

    // Botón nuevo proceso VEP
    const btnNuevoProceso = document.getElementById('btn-nuevo-proceso-vep');
    if (btnNuevoProceso) {
        btnNuevoProceso.addEventListener('click', iniciarNuevoProceso);
    }

    // Reintentar uno o todos desde Errores: pasa por el lanzador, se ve ⏹ Cancelar y se puede cortar.
    // Solo los de la 1ra pasada: los de la 2da se reintentan eligiendo de nuevo en su tabla.
    const seccionResultados = document.getElementById('seccion-resultados');
    if (seccionResultados) {
        seccionResultados.addEventListener('click', (e) => {
            const uno = e.target.closest('.btn-reintentar');
            const todos = e.target.closest('#btn-reintentar-todos');
            if ((!uno && !todos) || lanzadorVep.enCurso() || lanzadorPago.enCurso()) return;
            const errores = EstadoVEP.errores.filter(err => !err.segundaPasada
                && (todos || String(err.usuario.id) === String(uno.dataset.usuarioId)));
            const reintento = errores.map(err =>
                EstadoVEP.usuariosOriginales.find(u => String(u.usuario.id) === String(err.usuario.id))
                || { usuario: err.usuario, medioPago: err.medioPago });
            if (reintento.length) lanzadorVep.lanzar(0, { reintento });
        });
    }

    // Botón nueva consulta de deuda
    const btnNuevaConsultaDeuda = document.getElementById('btn-nueva-consulta-deuda');
    if (btnNuevaConsultaDeuda) {
        btnNuevaConsultaDeuda.addEventListener('click', iniciarNuevaConsultaDeuda);
    }
}

// ==============================================
// LANZADORES
// ==============================================

function crearLanzadores() {
    const crear = window.lanzadorAutomatizacion.crear;
    lanzadorVep = crear(document.getElementById('lanzador-vep'), {
        acciones: [{
            texto: 'Generar VEP para 0 cliente(s)',
            preparar: prepararGenerarVEP,
            confirmar: (usuarios) => ({
                title: 'Generar VEP desde CCMA',
                message: `Se va a generar el VEP de ${usuarios.length} cliente(s).`,
                confirmText: 'Generar'
            }),
            // datos.reintento = clientes desde Errores (lanzadorVep.lanzar), con lo de la corrida original
            ejecutar: (datos, { visible }) => datos.reintento
                ? reintentarClientes(datos.reintento)
                : generarVEP(datos, visible)
        }]
    });
    lanzadorPago = crear(document.getElementById('lanzador-vep-pago'), {
        navegador: false,
        acciones: [{
            texto: 'Confirmar y Continuar',
            preparar: prepararSegundaPasada,
            ejecutar: confirmarYContinuar
        }]
    });
    // Se ve solo con clientes que requieren selección; la validación de períodos es al tocarlo.
    lanzadorPago.habilitar(true);
    lanzadorDeuda = crear(document.getElementById('lanzador-deuda'), {
        acciones: [{
            texto: 'Consultar Deuda para 0 cliente(s)',
            preparar: prepararConsultaDeuda,
            confirmar: (payload) => ({
                title: 'Consultar deuda',
                message: `Se va a consultar la deuda de ${payload.length} cliente(s).`,
                confirmText: 'Consultar'
            }),
            ejecutar: (payload, { visible }) => ejecutarConsultaDeuda(payload, visible)
        }]
    });
}

function mostrarLanzadorPago(mostrar) {
    const caja = document.getElementById('lanzador-vep-pago');
    if (caja) caja.style.display = mostrar ? '' : 'none';
}

// ==============================================
// LÓGICA DE GENERACIÓN
// ==============================================

function prepararGenerarVEP() {
    const usuariosSeleccionados = selectorUsuarios.obtenerSeleccionados();

    if (usuariosSeleccionados.length === 0) {
        mostrarMensaje('error', 'No hay usuarios seleccionados');
        return null;
    }

    // VALIDACIÓN: Verificar que todos tengan medio de pago
    const faltantesMedio = usuariosSeleccionados.filter(u => !mediosPagoSeleccionados[u.id]);
    if (faltantesMedio.length > 0) {
        const nombresUsuarios = faltantesMedio.map(u => formatearNombreCompleto(u)).join(', ');
        mostrarMensaje('error',
            `⚠️ Debe seleccionar un medio de pago para continuar.\n\n` +
            `Cliente(s) sin medio de pago: ${nombresUsuarios}\n\n` +
            `Por favor, seleccione un medio de pago (QR, Link, etc.) en la tabla.`
        );
        return null;
    }
    return usuariosSeleccionados;
}

async function generarVEP(usuariosSeleccionados, visible) {
    // Preparar datos
    const payload = {
        usuarios: usuariosSeleccionados.map(u => ({
            usuario: {
                id: u.id,
                nombre: u.nombre,
                cuit: u.cuit   // el backend resuelve login/objetivo a partir de este cuit
            },
            medioPago: mediosPagoSeleccionados[u.id]
        })),
        periodosSeleccionados: EstadoVEP.periodosSeleccionados.length > 0
            ? EstadoVEP.periodosSeleccionados
            : null,
        visible
    };

    // Guardar para segunda pasada si es necesario
    EstadoVEP.usuariosOriginales = payload.usuarios;
    EstadoVEP.visible = payload.visible;

    console.log('📤 Enviando solicitud VEP (primera pasada):', payload);

    try {
        mostrarProgreso(true);

        const api = window.electronAPI || window.api;
        const resultado = await api.vep.generar(payload);

        mostrarProgreso(false);

        console.log('📥 Resultado VEP:', resultado);

        if (resultado.requiereSeleccion) {
            // Primera pasada: Mostrar resultados agrupados CON períodos para seleccionar
            manejarResultadosPrimeraPasada(resultado);
        } else if (resultado.success) {
            // Todo procesado automáticamente - SIEMPRE mostrar vista de resultados
            const tieneErrores = resultado.errores && resultado.errores.length > 0;
            const tieneProcesados = resultado.procesadosAuto && resultado.procesadosAuto.length > 0;

            if (tieneErrores || tieneProcesados) {
                // Mostrar interfaz de resultados persistente (NO popup temporal)
                console.log('📊 Mostrando resultados persistentes (sin requerir selección)');

                // Actualizar estado con los resultados
                EstadoVEP.setResultados({
                    procesadosAuto: resultado.procesadosAuto || [],
                    requierenSeleccion: [], // No hay períodos para seleccionar
                    errores: resultado.errores || []
                });

                // Renderizar todos los grupos (procesados y errores)
                renderizarTodosLosGrupos();

                // Renderizar archivos descargados
                if (resultado.procesadosAuto && resultado.procesadosAuto.length > 0) {
                    renderizarArchivosDescargados(resultado.procesadosAuto);
                }

                // Mostrar notificación según el resultado
                if (tieneErrores && !tieneProcesados) {
                    mostrarMensaje('error', `❌ ${resultado.errores.length} usuario(s) con errores. Revise los detalles abajo.`);
                } else if (tieneErrores && tieneProcesados) {
                    mostrarMensaje('warning', `⚠️ ${resultado.procesadosAuto.length} exitosos, ${resultado.errores.length} con errores`);
                } else if (tieneProcesados) {
                    mostrarMensaje('success', `✅ ${resultado.procesadosAuto.length} VEP generado(s) exitosamente`);
                }

                // Scroll automático a la sección de resultados
                scrollAResultados();

                // Ocultar "Confirmar y Continuar" ya que no hay nada que confirmar
                mostrarLanzadorPago(false);

                // Mostrar botón para iniciar nuevo proceso
                const seccionResultados = document.getElementById('seccion-resultados');
                if (seccionResultados) {
                    // Agregar botón de nuevo proceso al final de resultados si no existe
                    let btnNuevo = document.getElementById('btn-nuevo-proceso-desde-resultados');
                    if (!btnNuevo) {
                        const accionesDiv = seccionResultados.querySelector('.resultados-acciones');
                        if (accionesDiv) {
                            btnNuevo = document.createElement('button');
                            btnNuevo.id = 'btn-nuevo-proceso-desde-resultados';
                            btnNuevo.className = 'btn-confirmar';
                            btnNuevo.textContent = '✓ Iniciar Nuevo Proceso';
                            btnNuevo.style.display = 'inline-block';
                            btnNuevo.addEventListener('click', iniciarNuevoProceso);
                            accionesDiv.insertBefore(btnNuevo, accionesDiv.firstChild);
                        }
                    } else {
                        btnNuevo.style.display = 'inline-block';
                    }
                }

                limpiarSelecciones();
            } else {
                // Caso extremadamente raro: success pero sin procesados ni errores
                // (sinDeuda se maneja en el grupo de procesados)
                mostrarMensaje('success', `VEP generado exitosamente`);
                limpiarSelecciones();
            }
        } else {
            mostrarMensaje('error', `Error: ${resultado.message || 'Error desconocido'}`);
        }

    } catch (error) {
        console.error('❌ Error generando VEP:', error);
        mostrarProgreso(false);
        mostrarMensaje('error', `Error: ${error.message}`);
    }
}

// ==============================================
// REINTENTAR CLIENTES (uno o todos)
// ==============================================

async function reintentarClientes(originales) {
    const ids = new Set(originales.map(o => String(o.usuario.id)));
    try {
        mostrarProgreso(true, 'Reintentando…');
        const api = window.electronAPI || window.api;
        const resultado = await api.vep.generar({
            usuarios: originales,
            periodosSeleccionados: null,
            visible: EstadoVEP.visible   // el reintento es parte del mismo lote
        });
        mostrarProgreso(false);

        if (!resultado?.success && !resultado?.requiereSeleccion) {
            mostrarMensaje('error', `Error al reintentar: ${resultado?.message || 'Error desconocido'}`);
            return;
        }

        // Sacar a los reintentados de Errores y sumar lo nuevo sin tocar los demás resultados
        EstadoVEP.errores = EstadoVEP.errores.filter(e => !ids.has(String(e.usuario.id)));
        EstadoVEP.procesadosAuto.push(...(resultado.procesadosAuto || []));
        EstadoVEP.requierenSeleccion.push(...(resultado.requierenSeleccion || []));
        EstadoVEP.errores.push(...(resultado.errores || []));

        renderizarTodosLosGrupos();
        if (resultado.requierenSeleccion?.length) inicializarEventosPeriodos();
        if (resultado.procesadosAuto?.length) renderizarArchivosDescargados(EstadoVEP.procesadosAuto);

        const quien = originales.length === 1 ? originales[0].usuario.nombre : `${originales.length} clientes`;
        const fallaron = resultado.errores?.length || 0;
        if (fallaron) mostrarMensaje('error', `❌ ${quien}: ${fallaron} volvió/volvieron a fallar`);
        else if (resultado.requierenSeleccion?.length) mostrarMensaje('success', `✅ ${quien}: elegí los períodos y tocá "Confirmar y Continuar"`);
        else mostrarMensaje('success', `✅ ${quien}: listo`);
    } catch (error) {
        console.error('❌ Error reintentando VEP:', error);
        mostrarProgreso(false);
        mostrarMensaje('error', `Error al reintentar: ${error.message}`);
    }
}

function manejarResultadosPrimeraPasada(resultado) {
    console.log('🔵 Manejando resultados de primera pasada...');

    // Actualizar estado
    EstadoVEP.setResultados(resultado);

    // Renderizar todos los grupos
    renderizarTodosLosGrupos();

    // Inicializar eventos de períodos
    inicializarEventosPeriodos();

    // Los que ya se generaron solos (1 período) muestran su PDF ahora, no recién al final
    if (EstadoVEP.procesadosAuto.some(p => p.pdfDescargado?.path)) {
        renderizarArchivosDescargados(EstadoVEP.procesadosAuto);
    }

    // Scroll automático a la sección de resultados
    scrollAResultados();

    console.log('✅ Resultados renderizados');
}

function prepararSegundaPasada() {
    console.log('✅ Confirmando selección de períodos...');

    // Validar selecciones
    const validacion = validarSelecciones();

    if (!validacion.valido) {
        mostrarMensaje('error', validacion.mensaje);
        return null;
    }

    // Recopilar selecciones
    const { periodosSeleccionados, clientesExcluidos } = recopilarSelecciones();

    console.log('📋 Períodos seleccionados:', periodosSeleccionados);
    console.log('🚫 Clientes excluidos:', clientesExcluidos);
    return periodosSeleccionados;
}

async function confirmarYContinuar(periodosSeleccionados) {
    // Preparar payload para segunda pasada
    const payload = {
        usuarios: EstadoVEP.usuariosOriginales,
        periodosSeleccionados: periodosSeleccionados,
        visible: EstadoVEP.visible
    };

    console.log('📤 Enviando solicitud VEP (segunda pasada):', payload);

    try {
        mostrarProgreso(true);

        const api = window.electronAPI || window.api;
        const resultado = await api.vep.generar(payload);

        mostrarProgreso(false);

        console.log('📥 Resultado segunda pasada:', resultado);

        if (resultado.success) {
            // Segunda pasada completada - Mostrar resultados persistentes
            if (resultado.resultados && resultado.resultados.length > 0) {
                const exitosos = resultado.resultados.filter(r => r.status === 'success');
                // Los cancelados (⏹) van con los errores, marcados: se pintan en amarillo.
                const conErrores = resultado.resultados.filter(r => r.status === 'error' || r.status === 'cancelado');

                console.log('📊 Segunda pasada: Mostrando resultados persistentes');

                // Lo de antes no entra en la 2da: se conserva. Los procesados (y sus PDF) y los
                // errores de la 1ra pasada, con su Reintentar.
                const procesadosAnteriores = EstadoVEP.procesadosAuto;
                const erroresPrimeraPasada = EstadoVEP.errores.filter(e => !e.segundaPasada);

                // Limpiar grupos anteriores
                limpiarTodosLosGrupos();

                // OPCIÓN A: preservar la tabla. Solo quitamos los períodos que
                // se generaron OK; el resto queda disponible para generar otro
                // VEP sin repetir la primera pasada (volver a leer la deuda).
                const idsExitosos = new Set(exitosos.map(e => String(e.usuario.id)));
                const tablaPreservada = preservarPeriodosNoGenerados(
                    EstadoVEP.requierenSeleccion,
                    periodosSeleccionados,
                    idsExitosos
                );

                // Actualizar estado con resultados finales
                EstadoVEP.setResultados({
                    procesadosAuto: [...procesadosAnteriores, ...exitosos.map(e => ({
                        usuario: e.usuario,
                        medioPago: e.medioPago,
                        pdfDescargado: e.pdfDescargado
                    }))],
                    requierenSeleccion: tablaPreservada,
                    errores: [...erroresPrimeraPasada, ...conErrores.map(e => ({
                        usuario: e.usuario,
                        medioPago: e.medioPago,
                        error: e.error,
                        segundaPasada: true,   // su tabla queda arriba: se reintenta eligiendo de nuevo
                        ...(e.status === 'cancelado' ? { codigo: 'CANCELADO' } : {})
                    }))]
                });

                // La tabla queda, pero las tildes de selección se reinician
                EstadoVEP.periodosSeleccionados = {};

                // Renderizar todos los grupos
                renderizarTodosLosGrupos();

                // Renderizar archivos descargados (los de antes + los nuevos)
                if (EstadoVEP.procesadosAuto.length > 0) {
                    renderizarArchivosDescargados(EstadoVEP.procesadosAuto);
                }

                // Mostrar notificación según el resultado
                if (conErrores.length > 0 && exitosos.length === 0) {
                    mostrarMensaje('error', `❌ ${conErrores.length} usuario(s) con errores. Revise los detalles abajo.`);
                } else if (conErrores.length > 0 && exitosos.length > 0) {
                    mostrarMensaje('warning', `⚠️ ${exitosos.length} exitosos, ${conErrores.length} con errores`);
                } else if (exitosos.length > 0) {
                    mostrarMensaje('success', `✅ ${exitosos.length} VEP generado(s) exitosamente`);
                }

                // Foco/scroll a los archivos descargados (botón "Abrir")
                enfocarArchivosDescargados();

                // "Confirmar y Continuar" sigue visible si quedó tabla por procesar
                mostrarLanzadorPago(tablaPreservada.length > 0);

                // Mostrar botón de nuevo proceso
                const seccionResultados = document.getElementById('seccion-resultados');
                if (seccionResultados) {
                    let btnNuevo = document.getElementById('btn-nuevo-proceso-desde-resultados');
                    if (!btnNuevo) {
                        const accionesDiv = seccionResultados.querySelector('.resultados-acciones');
                        if (accionesDiv) {
                            btnNuevo = document.createElement('button');
                            btnNuevo.id = 'btn-nuevo-proceso-desde-resultados';
                            btnNuevo.className = 'btn-confirmar';
                            btnNuevo.textContent = '✓ Iniciar Nuevo Proceso';
                            btnNuevo.style.display = 'inline-block';
                            btnNuevo.addEventListener('click', iniciarNuevoProceso);
                            accionesDiv.insertBefore(btnNuevo, accionesDiv.firstChild);
                        }
                    } else {
                        btnNuevo.style.display = 'inline-block';
                    }
                }

                limpiarSelecciones();
            } else {
                // Caso sin procesados ni errores (sinDeuda se maneja en el grupo de procesados)
                mostrarMensaje('success', 'VEP generado exitosamente');
                limpiarSelecciones();
                limpiarTodosLosGrupos();
                EstadoVEP.reset();
            }
        } else {
            mostrarMensaje('error', `Error: ${resultado.message}`);
        }

    } catch (error) {
        console.error('❌ Error en segunda pasada:', error);
        mostrarProgreso(false);
        mostrarMensaje('error', `Error: ${error.message}`);
    }
}

function limpiarResultados() {
    const confirmacion = confirm('¿Limpiar los resultados? Se perderán las selecciones.');

    if (!confirmacion) return;

    limpiarTodosLosGrupos();
    EstadoVEP.reset();
    limpiarSelecciones();

    console.log('🧹 Resultados limpiados');
}

// ==============================================
// UTILIDADES
// ==============================================

/**
 * Formatea el nombre completo del usuario (nombre + apellido) con capitalización
 * @param {Object} usuario - Objeto usuario con propiedades nombre y apellido
 * @returns {string} Nombre completo capitalizado
 */
function formatearNombreCompleto(usuario) {
    const capitalizarTexto = (texto) => {
        if (!texto) return '';
        return texto.split(' ')
            .map(palabra => palabra.charAt(0).toUpperCase() + palabra.slice(1).toLowerCase())
            .join(' ');
    };

    const nombre = capitalizarTexto(usuario.nombre || '');
    const apellido = capitalizarTexto(usuario.apellido || '');

    return apellido ? `${nombre} ${apellido}` : nombre;
}

function actualizarEstadoGeneracion(usuariosSeleccionados) {
    const totalUsuarios = usuariosSeleccionados.length;

    // Validar CUIT seleccionado (para usuarios con múltiples CUITs)
    const usuariosSinCuit = usuariosSeleccionados.filter(u => {
        const cuitAsociados = u.cuitAsociados || [];
        const tieneCuitsAsociados = cuitAsociados.length > 1;
        return tieneCuitsAsociados && !cuitsSeleccionados[u.id];
    });

    // Validar medio de pago seleccionado
    const usuariosConMedio = usuariosSeleccionados.filter(
        u => mediosPagoSeleccionados[u.id]
    ).length;

    const faltantesCuit = usuariosSinCuit.length;
    const faltantesMedio = totalUsuarios - usuariosConMedio;
    const faltantes = faltantesCuit + faltantesMedio;

    // Actualizar contador
    lanzadorVep.cambiar(0, { texto: `Generar VEP para ${totalUsuarios} cliente(s)` });

    // Actualizar validación
    if (totalUsuarios > 0) {
        const esCompleto = faltantes === 0;
        const htmlContador = `
            <span class="${esCompleto ? 'completo' : 'incompleto'}">
                ${usuariosConMedio}/${totalUsuarios} ${esCompleto ? '✓' : ''}
            </span>
        `;
        selectorUsuarios.actualizarContadorValidacion(htmlContador);
    } else {
        selectorUsuarios.actualizarContadorValidacion('');
    }

    // Marcar filas sin medio
    usuariosSeleccionados.forEach(usuario => {
        const sinMedio = !mediosPagoSeleccionados[usuario.id];
        selectorUsuarios.marcarFilaSinMedioPago(usuario.id, sinMedio);
    });

    // Mostrar/ocultar advertencia
    const advertencia = document.getElementById('advertencia-medios');
    const textoAdvertencia = document.getElementById('texto-advertencia');

    if (faltantes > 0) {
        advertencia.style.display = 'flex';
        let mensaje = '';
        if (faltantesCuit > 0 && faltantesMedio > 0) {
            mensaje = `${faltantesCuit} usuario(s) sin CUIT seleccionado, ${faltantesMedio} sin medio de pago`;
        } else if (faltantesCuit > 0) {
            mensaje = `${faltantesCuit} cliente(s) sin CUIT seleccionado`;
        } else {
            mensaje = `${faltantesMedio} cliente(s) sin medio de pago asignado`;
        }
        textoAdvertencia.textContent = mensaje;
    } else {
        advertencia.style.display = 'none';
    }

    // Habilitar/deshabilitar botón
    lanzadorVep.habilitar(totalUsuarios > 0 && faltantes === 0);
}

function limpiarSelecciones() {
    selectorUsuarios.limpiarSeleccion();
    Object.keys(mediosPagoSeleccionados).forEach(key => {
        delete mediosPagoSeleccionados[key];
    });
}

// Rueda común (componentes/rueda): no bloquea y gira siempre, así no parece colgado.
function mostrarProgreso(mostrar, mensaje = 'Generando VEPs…') {
    if (!window.ruedaTrabajando) return;
    if (mostrar) {
        window.ruedaTrabajando.mostrar({ servicio: 'ARCA', subservicio: 'Generar VEP desde CCMA', mensaje });
    } else {
        window.ruedaTrabajando.ocultar();
    }
}

/**
 * Hace scroll suave hacia la sección de resultados
 */
function scrollAResultados() {
    // Pequeño delay para asegurar que el contenido esté renderizado
    setTimeout(() => {
        const seccionResultados = document.getElementById('seccion-resultados');
        if (seccionResultados) {
            seccionResultados.scrollIntoView({
                behavior: 'smooth',
                block: 'start',
                inline: 'nearest'
            });
            console.log('📜 Scroll automático a resultados');
        }
    }, 300); // 300ms para asegurar que el DOM esté actualizado
}

/**
 * OPCIÓN A: dada la tabla original (requierenSeleccion) y los períodos que se
 * acaban de generar, devuelve la tabla sin esos períodos, para no perder la
 * lectura de deuda y poder generar otro VEP sin repetir la primera pasada.
 *
 * @param {Array} requierenSeleccion - Clientes con su tabla de períodos
 * @param {Object} periodosGenerados - { clienteId: [periodo, ...] } generados
 * @param {Set<string>} idsExitosos - IDs de clientes que se generaron OK
 * @returns {Array} Tabla preservada (solo clientes con períodos restantes)
 */
function preservarPeriodosNoGenerados(requierenSeleccion, periodosGenerados, idsExitosos) {
    const preservados = [];

    for (const cliente of (requierenSeleccion || [])) {
        const clienteId = String(cliente.usuario.id);

        // Clientes fallidos o no procesados: se mantienen con la tabla completa
        if (!idsExitosos.has(clienteId)) {
            preservados.push(cliente);
            continue;
        }

        // Cada generado viene como { solapa, tipo, periodo }: se quita solo de SU solapa y tabla
        const generados = periodosGenerados[clienteId] || [];
        const sinGenerados = (lista, tipo) => (lista || []).filter(
            p => !generados.some(g => g.periodo === p.periodo && g.tipo === tipo && g.solapa === p.solapa)
        );

        const obligaciones = sinGenerados(cliente.periodos && cliente.periodos.obligaciones, 'obligaciones');
        const intereses = sinGenerados(cliente.periodos && cliente.periodos.intereses, 'intereses');

        // Solo conservar el cliente si todavía le quedan períodos sin generar
        if (obligaciones.length + intereses.length > 0) {
            preservados.push({
                ...cliente,
                periodos: { ...cliente.periodos, obligaciones, intereses }
            });
        }
    }

    return preservados;
}

/**
 * Lleva el foco a la sección de archivos descargados y enfoca el primer botón
 * "Abrir", para que el usuario acceda rápido al archivo recién generado.
 * Si no hubo archivos, cae al scroll de resultados normal.
 */
function enfocarArchivosDescargados() {
    setTimeout(() => {
        const seccion = document.getElementById('seccion-archivos-descargados');
        if (seccion && seccion.style.display !== 'none') {
            seccion.scrollIntoView({ behavior: 'smooth', block: 'start', inline: 'nearest' });
            const primerAbrir = seccion.querySelector('.ar-btn--principal');
            if (primerAbrir) {
                primerAbrir.focus({ preventScroll: true });
            }
            console.log('🎯 Foco en archivos descargados');
        } else {
            scrollAResultados();
        }
    }, 350);
}

function mostrarMensaje(tipo, mensaje) {
    const notificacion = document.createElement('div');
    notificacion.className = `notificacion notificacion-${tipo}`;
    notificacion.textContent = mensaje;

    // Colores según el tipo
    const colores = {
        'success': '#10b981',  // Verde
        'error': '#ef4444',    // Rojo
        'warning': '#f59e0b',  // Naranja/Amarillo
        'info': '#3b82f6'      // Azul (para mensajes informativos como "sin deuda")
    };

    notificacion.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        padding: 16px 24px;
        border-radius: 8px;
        color: white;
        font-weight: 500;
        z-index: 10000;
        animation: slideIn 0.3s ease;
        background: ${colores[tipo] || '#6b7280'};
        box-shadow: 0 4px 12px rgba(0,0,0,0.2);
    `;

    document.body.appendChild(notificacion);

    setTimeout(() => {
        notificacion.style.animation = 'slideOut 0.3s ease';
        setTimeout(() => notificacion.remove(), 300);
    }, 5000);
}

function iniciarNuevoProceso() {
    limpiarSelecciones();
    limpiarTodosLosGrupos();
    limpiarArchivos();
    ocultarSeccionArchivos();
    EstadoVEP.reset();

    // Ocultar el botón de nuevo proceso que se crea dinámicamente
    const btnNuevo = document.getElementById('btn-nuevo-proceso-desde-resultados');
    if (btnNuevo) {
        btnNuevo.style.display = 'none';
    }

    // Scroll al inicio
    window.scrollTo({ top: 0, behavior: 'smooth' });

    console.log('🔄 Iniciando nuevo proceso VEP');
}

// ==============================================
// MÓDULO: CONSULTAR DEUDA
// ==============================================

let moduloActivo = 'generar-vep'; // Estado del módulo activo
const formulariosPorCliente = {}; // Almacena los datos del formulario por cliente

/**
 * Cambia entre los módulos de Generar VEP y Consultar Deuda
 */
function cambiarModulo(modulo) {
    moduloActivo = modulo;

    // Obtener elementos
    const tabConsultarDeuda = document.getElementById('tab-consultar-deuda');
    const tabGenerarVEP = document.getElementById('tab-generar-vep');
    const moduloGenerarVEP = document.getElementById('modulo-generar-vep');
    const moduloConsultarDeuda = document.getElementById('modulo-consultar-deuda');
    const descripcionGenerarVEP = document.getElementById('descripcion-generar-vep');
    const descripcionConsultarDeuda = document.getElementById('descripcion-consultar-deuda');

    if (modulo === 'consultar-deuda') {
        // Activar módulo consultar deuda
        tabConsultarDeuda.classList.add('tab-activo');
        tabGenerarVEP.classList.remove('tab-activo');
        moduloGenerarVEP.style.display = 'none';
        moduloConsultarDeuda.style.display = 'block';
        descripcionGenerarVEP.style.display = 'none';
        descripcionConsultarDeuda.style.display = 'block';

        // Ocultar columnas de medios de pago (con delay para asegurar que la tabla esté renderizada)
        setTimeout(() => ocultarColumnasMediosPago(), 50);

        // Renderizar formularios para usuarios seleccionados
        renderizarFormulariosDeuda();
    } else {
        // Activar módulo generar VEP
        tabConsultarDeuda.classList.remove('tab-activo');
        tabGenerarVEP.classList.add('tab-activo');
        moduloGenerarVEP.style.display = 'block';
        moduloConsultarDeuda.style.display = 'none';
        descripcionGenerarVEP.style.display = 'block';
        descripcionConsultarDeuda.style.display = 'none';

        // Mostrar columnas de medios de pago
        mostrarColumnasMediosPago();
    }

    console.log(`🔄 Módulo cambiado a: ${modulo}`);
}

/**
 * Oculta las columnas de medios de pago en la tabla
 */
function ocultarColumnasMediosPago() {
    // Ocultar headers de medios de pago (columnas 3-8: CUIT a Usar + 5 medios)
    const tabla = document.querySelector('.tabla-seleccionados');
    if (!tabla) return;

    // Ocultar headers
    const headers = tabla.querySelectorAll('thead th');
    for (let i = 2; i < headers.length; i++) { // Desde columna 2 en adelante (después de checkbox y usuario)
        headers[i].style.display = 'none';
    }

    // Ocultar celdas de datos
    const filas = tabla.querySelectorAll('tbody tr');
    filas.forEach(fila => {
        const celdas = fila.querySelectorAll('td');
        for (let i = 2; i < celdas.length; i++) { // Desde columna 2 en adelante
            celdas[i].style.display = 'none';
        }
    });
}

/**
 * Muestra las columnas de medios de pago en la tabla
 */
function mostrarColumnasMediosPago() {
    const tabla = document.querySelector('.tabla-seleccionados');
    if (!tabla) return;

    // Mostrar headers
    const headers = tabla.querySelectorAll('thead th');
    for (let i = 2; i < headers.length; i++) {
        headers[i].style.display = '';
    }

    // Mostrar celdas de datos
    const filas = tabla.querySelectorAll('tbody tr');
    filas.forEach(fila => {
        const celdas = fila.querySelectorAll('td');
        for (let i = 2; i < celdas.length; i++) {
            celdas[i].style.display = '';
        }
    });
}

/**
 * Renderiza los formularios de deuda para cada cliente seleccionado
 */
function renderizarFormulariosDeuda() {
    const contenedor = document.getElementById('contenedor-formularios-deuda');
    const usuariosSeleccionados = selectorUsuarios.obtenerSeleccionados();

    if (usuariosSeleccionados.length === 0) {
        contenedor.innerHTML = `
            <div style="text-align: center; padding: 40px; color: var(--v-texto-2, #6b7280);">
                <p style="font-size: 16px; margin-bottom: 8px;">No hay clientes seleccionados</p>
                <p style="font-size: 14px;">Seleccione clientes desde la tabla superior</p>
            </div>
        `;
        actualizarEstadoConsultaDeuda(0);
        return;
    }

    // Obtener fecha actual para defaults
    const hoy = new Date();
    const mesActual = String(hoy.getMonth() + 1).padStart(2, '0');
    const anioActual = hoy.getFullYear();
    const diaActual = String(hoy.getDate()).padStart(2, '0');

    // Valores en el formato de los viejos inputs nativos (YYYY-MM y YYYY-MM-DD): el calendario
    // común los guarda igual en .value y muestra mm/aaaa y dd/mm/aaaa
    const periodoDesdeDefault = '2022-01';
    const periodoHastaDefault = `${anioActual}-${mesActual}`;
    const fechaCalculoDefault = `${anioActual}-${mesActual}-${diaActual}`;

    // Renderizar cards
    contenedor.innerHTML = usuariosSeleccionados.map(usuario => {
        const cuitAMostrar = usuario.cuit || usuario.cuil || 'N/A';
        const datosGuardados = formulariosPorCliente[usuario.id] || {};
        const nombreCompleto = formatearNombreCompleto(usuario);

        return `
            <div class="card-formulario-deuda" data-usuario-id="${usuario.id}">
                <div class="card-header-deuda">
                    <div class="cliente-info-deuda">
                        <div class="cliente-datos-deuda">
                            <span class="cliente-nombre-deuda">${nombreCompleto}</span>
                            <span class="cliente-cuit-deuda">${cuitAMostrar}</span>
                        </div>
                    </div>
                </div>
                <div class="card-body-deuda">
                    <div class="formulario-periodos-deuda">
                        <div class="campo-formulario-deuda">
                            <label for="desde-${usuario.id}">Período Desde</label>
                            <input
                                type="text"
                                id="desde-${usuario.id}"
                                data-usuario-id="${usuario.id}"
                                data-campo="desde"
                                value="${datosGuardados.desde || periodoDesdeDefault}"
                                class="input-periodo-deuda"
                            />
                            <span class="mensaje-error-campo">Seleccione un período válido</span>
                        </div>

                        <div class="campo-formulario-deuda">
                            <label for="hasta-${usuario.id}">Período Hasta</label>
                            <input
                                type="text"
                                id="hasta-${usuario.id}"
                                data-usuario-id="${usuario.id}"
                                data-campo="hasta"
                                value="${datosGuardados.hasta || periodoHastaDefault}"
                                class="input-periodo-deuda"
                            />
                            <span class="mensaje-error-campo">Seleccione un período válido</span>
                        </div>

                        <div class="campo-formulario-deuda">
                            <label for="fecha-${usuario.id}">Fecha de Cálculo</label>
                            <input
                                type="text"
                                id="fecha-${usuario.id}"
                                data-usuario-id="${usuario.id}"
                                data-campo="fecha"
                                value="${datosGuardados.fecha || fechaCalculoDefault}"
                                class="input-fecha-deuda"
                            />
                            <span class="mensaje-error-campo">Seleccione una fecha válida (hoy o posterior)</span>
                        </div>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    // Calendario común + validación en tiempo real. El calendario avisa con 'input' y
    // 'change' sobre ESTE input (el que guarda el valor), aunque en pantalla se vea otro.
    contenedor.querySelectorAll('.input-periodo-deuda, .input-fecha-deuda').forEach(input => {
        if (input.classList.contains('input-periodo-deuda')) {
            crearCalendario(input, {
                modo: 'periodo', formato: 'Y-m', ver: 'm/Y', inicial: null,
                minimo: '2022-01', maximo: periodoHastaDefault, anioMin: 2022, anioMax: anioActual
            });
        } else {
            crearCalendario(input, { formato: 'Y-m-d', ver: 'd/m/Y', inicial: null });
        }
        input.addEventListener('input', validarCampoDeuda);
        input.addEventListener('change', guardarDatosFormularioDeuda);
    });

    actualizarEstadoConsultaDeuda(usuariosSeleccionados.length);
}

/**
 * Valida un campo de período o fecha
 */
function validarCampoDeuda(e) {
    const input = e.target;
    const valor = input.value.trim();
    const esPeriodo = input.classList.contains('input-periodo-deuda');

    let esValido = false;

    if (esPeriodo) {
        // Formato YYYY-MM (lo deja el calendario común)
        if (valor) {
            const [anio, mes] = valor.split('-').map(Number);
            const anioMin = 2022;
            const hoy = new Date();
            const mesActual = hoy.getMonth() + 1;
            const anioActual = hoy.getFullYear();

            // Validar rango de años
            if (anio >= anioMin && anio <= anioActual) {
                // Si es el año actual, validar que el mes no sea futuro
                if (anio === anioActual && mes <= mesActual) {
                    esValido = true;
                } else if (anio < anioActual) {
                    esValido = true;
                }
            }
        }
    } else {
        // Formato YYYY-MM-DD (lo deja el calendario común)
        if (valor) {
            // Crear fecha desde el valor del input (YYYY-MM-DD)
            const [anio, mes, dia] = valor.split('-').map(Number);
            const fechaSeleccionada = new Date(anio, mes - 1, dia);
            const hoy = new Date();

            // Normalizar ambas fechas a medianoche para comparar solo día/mes/año
            fechaSeleccionada.setHours(0, 0, 0, 0);
            hoy.setHours(0, 0, 0, 0);

            // Validar que la fecha no sea pasada (debe ser hoy o futura)
            if (fechaSeleccionada >= hoy) {
                esValido = true;
            }
        }
    }

    // Aplicar estilos
    if (esValido || !valor) {
        input.classList.remove('error');
    } else {
        input.classList.add('error');
    }

    return esValido;
}

/**
 * Guarda los datos del formulario de un cliente
 */
function guardarDatosFormularioDeuda(e) {
    const input = e.target;
    const usuarioId = input.dataset.usuarioId;
    const campo = input.dataset.campo;
    const valor = input.value.trim();

    if (!formulariosPorCliente[usuarioId]) {
        formulariosPorCliente[usuarioId] = {};
    }

    formulariosPorCliente[usuarioId][campo] = valor;
}

/**
 * Actualiza el estado del botón de consulta de deuda
 */
function actualizarEstadoConsultaDeuda(totalUsuarios) {
    lanzadorDeuda.cambiar(0, { texto: `Consultar Deuda para ${totalUsuarios} cliente(s)` });
    lanzadorDeuda.habilitar(totalUsuarios > 0);
}

/**
 * Valida los formularios y arma el payload de la consulta de deuda (null = no arranca)
 */
function prepararConsultaDeuda() {
    const usuariosSeleccionados = selectorUsuarios.obtenerSeleccionados();

    if (usuariosSeleccionados.length === 0) {
        mostrarMensaje('error', 'No hay usuarios seleccionados');
        return null;
    }

    // Validar todos los formularios
    let todosValidos = true;
    // [data-campo]: solo los inputs que guardan el valor (el que se ve copia las clases)
    const inputs = document.querySelectorAll('.input-periodo-deuda[data-campo], .input-fecha-deuda[data-campo]');

    inputs.forEach(input => {
        const evento = { target: input };
        if (!validarCampoDeuda(evento)) {
            todosValidos = false;
        }
    });

    if (!todosValidos) {
        mostrarMensaje('error', 'Por favor corrija los errores en los formularios antes de continuar');
        return null;
    }

    // Preparar payload (leyendo valores directamente del DOM)
    const payload = usuariosSeleccionados.map(u => {
        const cuitAUsar = u.cuit || u.cuil;

        // Leer valores directamente de los inputs en lugar del objeto guardado
        const inputDesde = document.getElementById(`desde-${u.id}`);
        const inputHasta = document.getElementById(`hasta-${u.id}`);
        const inputFecha = document.getElementById(`fecha-${u.id}`);

        // Convertir al formato esperado por el backend
        // período "YYYY-MM" → "MM/AAAA"; fecha "YYYY-MM-DD" → "DD/MM/AAAA"
        const convertirPeriodo = (valorMonth) => {
            if (!valorMonth) return '';
            const [anio, mes] = valorMonth.split('-');
            return `${mes}/${anio}`;
        };

        const convertirFecha = (valorDate) => {
            if (!valorDate) return '';
            const [anio, mes, dia] = valorDate.split('-');
            return `${dia}/${mes}/${anio}`;
        };

        return {
            usuario: {
                id: u.id,
                nombre: u.nombre,
                cuit: cuitAUsar   // el backend resuelve login/objetivo desde el cuit
            },
            periodoDesde: convertirPeriodo(inputDesde ? inputDesde.value.trim() : ''),
            periodoHasta: convertirPeriodo(inputHasta ? inputHasta.value.trim() : ''),
            fechaCalculo: convertirFecha(inputFecha ? inputFecha.value.trim() : '')
        };
    });

    return payload;
}

/**
 * Ejecuta la consulta de deuda (componentes/lanzadorAutomatizacion: Consultar ↔ ⏹ Cancelar)
 */
async function ejecutarConsultaDeuda(payload, visible) {
    console.log('📤 Enviando solicitud de consulta de deuda:', payload);

    try {
        mostrarProgreso(true, `Consultando deuda de ${payload.length} cliente(s)…`);

        const api = window.electronAPI || window.api;
        const resultado = await api.consultaDeuda.consultar(payload, { visible });

        mostrarProgreso(false);

        console.log('📥 Resultado consulta deuda:', resultado);

        if (resultado.success) {
            mostrarResultadosConsultaDeuda(resultado.resultados);
            mostrarMensaje('success', `✅ ${resultado.resultados.length} consulta(s) completada(s)`);
        } else {
            mostrarMensaje('error', `Error: ${resultado.message || 'Error desconocido'}`);
        }

    } catch (error) {
        console.error('❌ Error consultando deuda:', error);
        mostrarProgreso(false);
        mostrarMensaje('error', `Error: ${error.message}`);
    }
}

/**
 * Muestra los resultados de la consulta de deuda
 */
function mostrarResultadosConsultaDeuda(resultados) {
    const seccionResultados = document.getElementById('seccion-resultados-deuda');
    const listaArchivos = document.getElementById('lista-archivos-deuda');

    // Renderizar archivos
    listaArchivos.innerHTML = resultados.map((r, indice) => {
        const nombreCompleto = formatearNombreCompleto(r.usuario);

        if (r.status === 'success') {
            return `
                <div class="archivo-item">
                    <div class="archivo-info">
                        <span class="archivo-icono">📊</span>
                        <div class="archivo-detalles">
                            <div class="archivo-usuario">${nombreCompleto}</div>
                            <div class="archivo-nombre">${r.archivoExcel}</div>
                        </div>
                    </div>
                    <div class="archivo-acciones" data-indice="${indice}"></div>
                </div>
            `;
        } else if (r.status === 'cancelado') {
            return `
                <div class="archivo-item archivo-item-cancelado">
                    <div class="archivo-info">
                        <span class="archivo-icono">⏹</span>
                        <div class="archivo-detalles">
                            <div class="archivo-usuario">${nombreCompleto}</div>
                            <div class="archivo-nombre">${r.error}</div>
                        </div>
                    </div>
                </div>
            `;
        } else {
            return `
                <div class="archivo-item" style="border-left-color: #ef4444;">
                    <div class="archivo-info">
                        <span class="archivo-icono">❌</span>
                        <div class="archivo-detalles">
                            <div class="archivo-usuario">${nombreCompleto}</div>
                            <div class="archivo-nombre" style="color: var(--v-txt-error, #ef4444);">${r.error}</div>
                        </div>
                    </div>
                </div>
            `;
        }
    }).join('');

    // Botones Abrir / Carpeta: componente común (componentes/archivoResultado)
    listaArchivos.querySelectorAll('.archivo-acciones[data-indice]').forEach(lugar => {
        const ruta = resultados[Number(lugar.dataset.indice)].rutaCompleta;
        lugar.appendChild(window.archivoResultado.crearBotones(ruta, { etiquetaAbrir: 'Abrir', etiquetaCarpeta: 'Carpeta' }));
    });

    // Mostrar sección
    seccionResultados.style.display = 'block';

    // Scroll a resultados
    setTimeout(() => {
        seccionResultados.scrollIntoView({
            behavior: 'smooth',
            block: 'start'
        });
    }, 300);
}

/**
 * Inicia una nueva consulta de deuda
 */
function iniciarNuevaConsultaDeuda() {
    // Limpiar resultados
    const seccionResultados = document.getElementById('seccion-resultados-deuda');
    seccionResultados.style.display = 'none';

    // Limpiar formularios guardados
    Object.keys(formulariosPorCliente).forEach(key => {
        delete formulariosPorCliente[key];
    });

    // Re-renderizar formularios
    renderizarFormulariosDeuda();

    // Scroll al inicio
    window.scrollTo({ top: 0, behavior: 'smooth' });

    console.log('🔄 Iniciando nueva consulta de deuda');
}

// Estilos para animaciones
const style = document.createElement('style');
style.textContent = `
    @keyframes slideIn {
        from { transform: translateX(400px); opacity: 0; }
        to { transform: translateX(0); opacity: 1; }
    }
    @keyframes slideOut {
        from { transform: translateX(0); opacity: 1; }
        to { transform: translateX(400px); opacity: 0; }
    }
`;
document.head.appendChild(style);
