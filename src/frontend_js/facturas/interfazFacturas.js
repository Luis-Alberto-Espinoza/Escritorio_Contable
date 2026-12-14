import { procesarDatosTextareas } from './procesarDatosMasivos.js';
import { procesarFormularioFactura, avisar } from './facturas.js'; // Removida la importación de realizarAccionFacturacion
import { implementarSeguro } from './paraStorage.js';
import { inicializarFacturas } from './index_01.js';
import { pdvOfrecibles } from './pdvOfrecibles.js';
import { registrarManejadorPdv } from '../autenticacion/auth.js';


let datosMasivos = [];
let datosValidados = false;
let flatpickrFechaComprobante; // Para la fecha del comprobante
let flatpickrDatepicker;       // Para la selección múltiple de fechas
let selectorUsuariosFactura = null;
let plantillaFormulario = '';  // HTML del formulario tal como vino de factura.html

/**
 * Entrada de la vista (la llama el controlador cada vez que se entra): arranca
 * sin cliente; el formulario se arma recién al elegir uno.
 */
export function inicializarVistaFacturacion() {
    const facturasDiv = document.getElementById('facturasDiv');
    if (!facturasDiv) {
        console.error('No se encontró facturasDiv');
        return;
    }
    plantillaFormulario = facturasDiv.innerHTML;
    facturasDiv.innerHTML = '';
    facturasDiv.classList.add('contenido-oculto');
    window.usuarioSeleccionado = null;
    montarSelectorUsuarios();
}

function montarSelectorUsuarios() {
    selectorUsuariosFactura = new SelectorUsuarios('facturacion-selector-usuarios', {
        mostrarTablaSeleccionados: false,
        seleccionUnica: true,

        // Modelo plano: el backend ya computó puedeOperar para 'facturacion'
        // (acceso AFIP propio o por representante + ≥1 PDV).
        fuente: 'contribuyentes',
        servicio: 'facturacion',
        // Botón "Clave": la corrige y la verifica ahí mismo (trae también los puntos de venta).
        ...(window.opcionesClaveEnSelector
            ? window.opcionesClaveEnSelector('afip', () => selectorUsuariosFactura, { verificar: 'facturacion' })
            : {}),

        onCambioSeleccion: (seleccionados) => elegirCliente(seleccionados[0] || null)
    });
}

// Cada cliente arranca con el formulario de cero (no arrastra datos del anterior).
// El mismo cliente otra vez (ej. tras corregir su clave) no borra lo cargado.
function elegirCliente(usuario) {
    const facturasDiv = document.getElementById('facturasDiv');
    const mismoCliente = usuario && window.usuarioSeleccionado
        && String(usuario.id) === String(window.usuarioSeleccionado.id);
    window.usuarioSeleccionado = usuario;
    if (mismoCliente) return;
    facturasDiv.classList.toggle('contenido-oculto', !usuario);
    if (usuario) armarFormulario();
    else facturasDiv.innerHTML = '';
}

// Formulario de cero (el de factura.html) para el cliente elegido.
function armarFormulario() {
    document.getElementById('facturasDiv').innerHTML = plantillaFormulario;
    inicializarInterfazFacturas();
}

// Auxiliar "Limpiar" del lanzador: mismo cliente, formulario de cero.
async function limpiarFormulario() {
    const ok = await showConfirmModal({
        title: 'Limpiar formulario',
        icon: '🧹',
        confirmText: 'Limpiar',
        message: 'Se borran los datos cargados y lo procesado. El cliente queda elegido.\n\n¿Desea continuar?'
    });
    if (ok) armarFormulario();
}

function inicializarInterfazFacturas() {
    datosMasivos = [];
    datosValidados = false;

    const selectPdvFactura = document.getElementById('selectPuntoDeVentaFactura');
    if (selectPdvFactura) selectPdvFactura.addEventListener('change', alCambiarPdvFactura);

    // 2. Ahora busca los elementos dentro de facturasDiv
    const fechaComprobante = document.getElementById('fechaComprobante');
    const datepicker = document.getElementById('datepicker');
    const selectMes = document.getElementById('selectMes');
    const selectAnio = document.getElementById('selectAnio');
    const periodoManual = document.getElementById('periodoManual');
    const textareaFechas = document.getElementById('textareaFechas');
    const textareaMontos = document.getElementById('textareaMontos');
    const ingresoManual = document.getElementById('ingresoManual');
    const ingresoMasivo = document.getElementById('ingresoMasivo');
    const seccionManual = document.getElementById('seccionManual');
    const seccionMasiva = document.getElementById('seccionMasiva');
    const periodoTotal = document.getElementById('periodoTotal');
    const periodoDiasHabiles = document.getElementById('periodoDiasHabiles');
    const calendario = document.getElementById('calendario');
    const fechasText = document.getElementById('fechasFacturas');
    const facturasForm = document.getElementById('facturasForm');

    const { authManager } = inicializarFacturas({ limpiar: limpiarFormulario });

    // Calendarios comunes (componentes/calendario): mismo formato d/m/Y que leía la pantalla
    if (fechaComprobante) {
        // Arranca con hoy: AFIP la necesita sí o sí
        flatpickrFechaComprobante = crearCalendario(fechaComprobante, { formato: 'd/m/Y', inicial: 'hoy' });
    } else {
        console.error('El elemento con ID "fechaComprobante" no existe.');
    }

    if (datepicker) {
        flatpickrDatepicker = crearCalendario(datepicker, {
            modo: 'varios',
            formato: 'd/m/Y',
            inicial: null,
            onChange: (_fechas, texto) => {
                const fechasFacturas = document.getElementById('fechasFacturas');
                if (fechasFacturas) fechasFacturas.value = texto;
            }
        });
    }

    // Función para actualizar solo el calendario de selección múltiple
    function actualizarCalendario() {
        const mes = selectMes.value;
        const anio = selectAnio.value;

        if (mes && anio && flatpickrDatepicker) {
            const nuevaFecha = new Date(anio, mes - 1, 1);
            flatpickrDatepicker.setDate([], false);  // Limpiar fechas seleccionadas
            flatpickrDatepicker.jumpToDate(nuevaFecha);
        }
    }

    // Event listeners para los selectores de mes y año
    if (selectMes) selectMes.addEventListener('change', actualizarCalendario);
    if (selectAnio) selectAnio.addEventListener('change', actualizarCalendario);

    // 2. Función para mostrar/ocultar según selección
    function actualizarVista() {
        if (periodoManual.checked) {
            // Mostrar elementos de ingreso manual
            datepicker.style.display = 'block';
            calendario.style.display = 'block';
            fechasText.style.display = 'block';
        } else {
            // Ocultar elementos de ingreso manual
            datepicker.style.display = 'none';
            fechasText.style.display = 'none';
            calendario.style.display = 'none';
        }
    }

    // 3. Escuchar cambios en todos los radios
    periodoTotal.addEventListener('change', actualizarVista);
    periodoDiasHabiles.addEventListener('change', actualizarVista);
    periodoManual.addEventListener('change', actualizarVista);

    // 4. Inicializar estado al cargar
    actualizarVista();


    //Manejo de ingreso masivo y manual
    function actualizarMetodoIngreso() {
        if (ingresoManual.checked) {
            seccionManual.style.display = 'block';
            seccionMasiva.style.display = 'none';
        } else if (ingresoMasivo.checked) {
            seccionManual.style.display = 'none';
            seccionMasiva.style.display = 'block';
        }
    }

    ingresoManual.addEventListener('change', actualizarMetodoIngreso);
    ingresoMasivo.addEventListener('change', actualizarMetodoIngreso);

    facturasForm.addEventListener('submit', async (event) => {
        // Pegado desde Excel: el mismo "Procesar" valida las columnas antes de calcular.
        if (ingresoMasivo.checked) {
            const resultado = procesarDatosTextareas(textareaFechas, textareaMontos);
            if (resultado.errores.length > 0) {
                event.preventDefault();
                avisar(resultado.errores.join('\n'));
                return;
            }
            datosMasivos = resultado.datos;
            datosValidados = true;
        }

        // Antes de procesar el formulario, obtener la empresa seleccionada
        const selectEmpresaDisponible = document.getElementById('selectEmpresaDisponible');
        let empresaElegida = null;
        if (selectEmpresaDisponible) {
            empresaElegida = selectEmpresaDisponible.value;
        }
        // Guardar la empresa elegida en window para que facturas.js la pueda usar
        window.empresaElegida = empresaElegida;

        const datos = procesarFormularioFactura(event, facturasForm, datosMasivos, datosValidados);
        if (!datos) return;
        const calculo = await window.electronAPI.factura.calcular(datos);
        // El lanzador se ve solo con algo para facturar (si falla, no queda el cálculo anterior).
        const lanzador = document.getElementById('lanzadorFactura');
        authManager.cargarCalculo(calculo.success ? calculo.paquete : null);
        lanzador.classList.toggle('contenido-oculto', !calculo.success);
        if (!calculo.success) {
            avisar(calculo.error);
            return;
        }
        implementarSeguro('respuesta', calculo.paquete.codigo);
        configurarBotonesExpandirTablas();
    });

    configurarUsuarioEnFacturas();
    // Recién con los PDV cargados se sabe qué campo está habilitado.
    configurarEmpresasDisponibles().then(enfocarPrimerCampo);
}

// Elegido el cliente, se sigue escribiendo en el formulario (no en el selector).
function enfocarPrimerCampo() {
    const campo = document.querySelector('#facturasDiv :is(select, input:not([type=hidden]), textarea):not(:disabled)');
    if (campo) campo.focus();
}

function configurarUsuarioEnFacturas() {
    const selectUsuariosFacturas = document.getElementById('selectUsuarios');
    const usuarioSeleccionado = window.usuarioSeleccionado;

    if (selectUsuariosFacturas && usuarioSeleccionado) {
        const nombreCapitalizado = usuarioSeleccionado.nombre
            ? usuarioSeleccionado.nombre.charAt(0).toUpperCase() + usuarioSeleccionado.nombre.slice(1).toLowerCase()
            : 'Sin nombre';
        selectUsuariosFacturas.textContent = nombreCapitalizado;
        selectUsuariosFacturas.style.background = '#e9e9e9';
        selectUsuariosFacturas.style.color = '#222';
        selectUsuariosFacturas.style.padding = '4px 8px';
        selectUsuariosFacturas.style.fontWeight = 'bold';
    }
}

async function configurarEmpresasDisponibles() {
    const selectEmpresaDisponible = document.getElementById('selectEmpresaDisponible');
    const usuario = window.usuarioSeleccionado;

    if (!selectEmpresaDisponible || !usuario) return;

    // Modelo plano: el contribuyente ES la empresa. No hay cascada empresa→PDV;
    // hay UNA sola "empresa" = la razón social del contribuyente seleccionado.
    const razonSocial = usuario.razonSocial || usuario.nombre || '';

    selectEmpresaDisponible.innerHTML = '';
    const option = document.createElement('option');
    option.value = razonSocial;
    option.textContent = razonSocial || 'Sin razón social';
    selectEmpresaDisponible.appendChild(option);
    selectEmpresaDisponible.disabled = true;   // nada que elegir: es el contribuyente
    window.empresaElegida = razonSocial;

    // Tipo de contribuyente: siempre visible; preseleccionado si el cliente lo tiene.
    const selectTipo = document.getElementById('selectTipoContribuyenteFactura');
    if (selectTipo) selectTipo.value = usuario.tipoContribuyente || '';

    // Los PDV salen del contribuyente (cacheados, sin claves) vía IPC.
    await popularPuntosDeVentaFactura(usuario.cuit);
}

/**
 * Pobla el <select id="selectPuntoDeVentaFactura"> con los PDV cacheados del
 * contribuyente (modelo plano), pedidos por CUIT al backend
 * (contribuyente:puntosDeVenta — sin claves). Si no hay PDV, deshabilita.
 *
 * Si ya sabemos qué PDV ofrece HOY Comprobantes en línea (lo aprende cada factura
 * en el paso 0), se muestran solo esos: el ABM es un historial y trae PDV viejos
 * que AFIP ya no deja usar (ej. los de Monotributo de quien pasó a RI).
 *
 * @param {string} cuit
 * @param {string[]|null} [habilitadosForzados] lista recién devuelta por AFIP
 */
async function popularPuntosDeVentaFactura(cuit, habilitadosForzados = null) {
    const selectPdv = document.getElementById('selectPuntoDeVentaFactura');
    if (!selectPdv) return;

    if (!habilitadosForzados) mostrarAvisoPdv(null);
    selectPdv.innerHTML = '<option value="">Cargando puntos de venta…</option>';
    selectPdv.disabled = true;

    const pdvs = await pdvOfrecibles(cuit, habilitadosForzados);

    selectPdv.innerHTML = '';

    if (pdvs.length === 0) {
        const opt = document.createElement('option');
        opt.value = '';
        opt.textContent = '— sin puntos de venta —';
        selectPdv.appendChild(opt);
        selectPdv.disabled = true;
        return;
    }

    pdvsMostrados = pdvs;
    pdvs.forEach(p => {
        const opt = document.createElement('option');
        opt.value = p.numero;
        opt.textContent = etiquetaPdv(p);
        selectPdv.appendChild(opt);
    });
    selectPdv.disabled = false;
    selectPdv.selectedIndex = 0;
    alCambiarPdvFactura();
}

// PDV que está mostrando el desplegable (con su sistema, si lo sabemos).
let pdvsMostrados = [];

const NOMBRE_TIPO = { B: 'Responsable Inscripto', C: 'Monotributo' };

/**
 * Al elegir PDV, el tipo de contribuyente es la letra de ese PDV (sale del sistema
 * que trajo AFIP en el análisis) y queda TRABADO: es dato de AFIP, cambiarlo solo
 * sirve para que AFIP rechace la factura. Solo si el PDV no tiene letra conocida
 * (ej. creado después del último análisis) el usuario lo elige. Si la letra no
 * coincide con lo guardado del cliente, el cartel amarillo avisa que se corrige.
 */
function alCambiarPdvFactura() {
    mostrarAvisoPdv(null);
    const selectPdv = document.getElementById('selectPuntoDeVentaFactura');
    const selectTipo = document.getElementById('selectTipoContribuyenteFactura');
    if (!selectPdv || !selectTipo) return;

    const pdv = pdvsMostrados.find(p => p.numero === selectPdv.value);
    const letra = pdv ? letraDePdv(pdv) : null;
    trabarTipoContribuyente(letra);
    if (!letra) return;

    // Se compara con el tipo GUARDADO del cliente (no con lo que dejó el PDV anterior).
    const delCliente = window.usuarioSeleccionado && window.usuarioSeleccionado.tipoContribuyente;
    if (delCliente && delCliente !== letra) {
        mostrarAvisoPdv(
            `El punto de venta ${pdv.numero} es de ${NOMBRE_TIPO[letra]} (Factura ${letra}). ` +
            `El cliente figuraba como ${delCliente}: se corrige a ${letra}.`
        );
    }
}

/**
 * letra = 'B'|'C' → select gris con esa letra (viaja por el hidden, porque un
 * select disabled no entra en el FormData). null → select libre y obligatorio.
 */
function trabarTipoContribuyente(letra) {
    const selectTipo = document.getElementById('selectTipoContribuyenteFactura');
    const oculto = document.getElementById('tipoContribuyenteFacturaTrabado');
    const nota = document.getElementById('notaTipoContribuyenteFactura');
    if (!selectTipo) return;

    if (letra) {
        selectTipo.value = letra;
        selectTipo.disabled = true;
        if (oculto) { oculto.name = 'tipoContribuyenteElegido'; oculto.value = letra; }
    } else {
        // Al destrabar queda lo guardado del cliente (o vacío para que elija).
        if (selectTipo.disabled) {
            selectTipo.value = (window.usuarioSeleccionado && window.usuarioSeleccionado.tipoContribuyente) || '';
        }
        selectTipo.disabled = false;
        if (oculto) { oculto.removeAttribute('name'); oculto.value = ''; }
    }
    if (nota) nota.hidden = !letra;
}

const normSistema = (s) => String(s || '').replace(/\s+/g, ' ').trim().toLowerCase();

// Único lugar con los sistemas de PDV que sabemos facturar: la letra que sale
// y el texto que se muestra. letraDePdv y etiquetaPdv leen de acá, así no se
// desincronizan si AFIP cambia un nombre.
const TIPO_POR_SISTEMA = {
    'factura en linea - responsable inscripto': { letra: 'B', texto: 'Responsable Inscripto (Factura B)' },
    'factura en linea - monotributo': { letra: 'C', texto: 'Monotributo (Factura C)' }
};

const tipoDePdv = (p) => TIPO_POR_SISTEMA[normSistema(p.sistema)] || null;

// 'B' | 'C' según el sistema del PDV; null si no lo conocemos.
function letraDePdv(p) {
    const tipo = tipoDePdv(p);
    return tipo ? tipo.letra : null;
}

// Texto del PDV en el desplegable: "número — dirección — tipo".
// La dirección (descripcion) va como en los otros servicios de facturación.
// El tipo se suma porque la letra que sale depende del sistema del PDV (el
// backend decide igual) y evita elegir a ciegas si varios comparten domicilio.
// Lo que falte (dirección o tipo) simplemente no se muestra.
function etiquetaPdv(p) {
    const tipo = tipoDePdv(p);
    return [p.numero, p.descripcion, tipo && tipo.texto].filter(Boolean).join(' — ');
}

// Aviso dentro del formulario, pegado al desplegable de PDV (null = sacarlo).
function mostrarAvisoPdv(texto) {
    const contenedor = document.getElementById('puntoDeVentaFacturaContainer');
    if (!contenedor) return;
    let aviso = document.getElementById('avisoPdvFactura');
    if (!texto) {
        if (aviso) aviso.remove();
        contenedor.classList.remove('pdv-a-revisar');
        return;
    }
    if (!aviso) {
        aviso = document.createElement('p');
        aviso.id = 'avisoPdvFactura';
        aviso.className = 'aviso-pdv-factura';
        contenedor.prepend(aviso);
    }
    aviso.textContent = texto;
    contenedor.classList.add('pdv-a-revisar');
}

/**
 * Vuelta del paso 0 con PDV_NO_HABILITADO: en vez de un error, se recarga el
 * desplegable con lo que AFIP ofreció y se pide elegir de nuevo.
 * @param {string[]} habilitados  números de PDV que ofrece Comprobantes en línea
 * @param {string} [elegido]      el PDV que se había elegido
 */
/**
 * Vuelta con TIPO_PDV_DISTINTO: AFIP dijo de qué tipo es el PDV y el backend ya
 * corrigió el cliente. Se recargan los PDV (con el sistema corregido → el tipo
 * queda trabado en la letra nueva) y se avisa en el cartel amarillo.
 * @param {{puntoVenta: string, letra: 'B'|'C'}} detalle
 */
async function mostrarTipoCorregidoFactura(detalle) {
    const usuario = window.usuarioSeleccionado;
    if (!usuario || !detalle) return;
    usuario.tipoContribuyente = detalle.letra;
    const selectPdv = document.getElementById('selectPuntoDeVentaFactura');
    const elegido = selectPdv ? selectPdv.value : null;
    await popularPuntosDeVentaFactura(usuario.cuit);
    if (selectPdv && elegido && pdvsMostrados.some(p => p.numero === elegido)) {
        selectPdv.value = elegido;
        alCambiarPdvFactura();
    }
    mostrarAvisoPdv(
        `AFIP indica que el punto de venta ${detalle.puntoVenta} es de ${NOMBRE_TIPO[detalle.letra]} ` +
        `(Factura ${detalle.letra}). Se corrigió el cliente: revisá y volvé a generar.`
    );
    if (selectPdv) selectPdv.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

async function mostrarPdvHabilitadosFactura(habilitados, elegido) {
    const usuario = window.usuarioSeleccionado;
    if (!usuario) return;
    await popularPuntosDeVentaFactura(usuario.cuit, habilitados);
    mostrarAvisoPdv(
        `AFIP no habilita ${elegido ? `el punto de venta ${elegido}` : 'ese punto de venta'} para facturar. ` +
        'Estos son los que ofrece hoy: elegí uno y volvé a generar.'
    );
    // Al elegir otro PDV, alCambiarPdvFactura saca este aviso.
    const selectPdv = document.getElementById('selectPuntoDeVentaFactura');
    if (selectPdv) {
        selectPdv.scrollIntoView({ behavior: 'smooth', block: 'center' });
        selectPdv.focus();
    }
}

// Solo los de esta vista: MP tiene los suyos (con la misma clase) y no hay que sumarles listeners.
function configurarBotonesExpandirTablas() {
    const botonesExpandir = document.querySelectorAll('#facturasDiv .btn-expandir');
    botonesExpandir.forEach(boton => {
        boton.addEventListener('click', function() {
            const tipoTabla = this.getAttribute('data-tabla');
            const tablaContent = document.getElementById(`tabla-${tipoTabla}-content`);
            const textoExpandir = this.querySelector('.texto-expandir');
            const iconoExpandir = this.querySelector('.icono-expandir');
            
            if (!tablaContent) {
                console.warn(`No se encontró el elemento con id tabla-${tipoTabla}-content`);
                return;
            }
            
            if (tablaContent.classList.contains('tabla-colapsada')) {
                // Expandir tabla
                tablaContent.classList.remove('tabla-colapsada');
                tablaContent.classList.add('tabla-expandida');
                textoExpandir.textContent = 'Colapsar Tabla';
                iconoExpandir.textContent = '▲';
                this.classList.add('btn-activo');
            } else {
                // Colapsar tabla
                tablaContent.classList.remove('tabla-expandida');
                tablaContent.classList.add('tabla-colapsada');
                textoExpandir.textContent = 'Expandir Tabla';
                iconoExpandir.textContent = '▼';
                this.classList.remove('btn-activo');
            }
        });
    });
}

// Exportar funciones para que puedan ser llamadas desde controlador.js al cambiar de usuario
window.configurarUsuarioEnFacturas = configurarUsuarioEnFacturas;
window.configurarEmpresasDisponibles = configurarEmpresasDisponibles;

// Vuelta del paso 0 con aviso de PDV (auth.js la reparte a la pantalla visible).
registrarManejadorPdv('selectPuntoDeVentaFactura', {
    noHabilitado: mostrarPdvHabilitadosFactura,
    tipoCorregido: mostrarTipoCorregidoFactura
});