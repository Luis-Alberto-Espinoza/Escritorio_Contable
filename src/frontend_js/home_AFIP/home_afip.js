/**
 * Inicializa el módulo Home AFIP
 * Configura los event listeners para los botones de servicios
 */
function inicializarHomeAfip() {
    const btnLanzadorAfip = document.getElementById('btnLanzadorAfip');
    if (btnLanzadorAfip) {
        btnLanzadorAfip.addEventListener('click', () => {
            if (window.abrirLanzadorSesion) {
                window.abrirLanzadorSesion('afip');
            } else {
                console.error('window.abrirLanzadorSesion no está disponible');
            }
        });
    }

    const btnGenerarVEP = document.getElementById('btnGenerarVEP');
    const btnGenerarFactura = document.getElementById('btnGenerarFactura');

    if (btnGenerarVEP) {
        btnGenerarVEP.addEventListener('click', () => {
            console.log('Cargando módulo Generar VEP...');
            cargarModuloGenerarVEP();
        });
    }

    if (btnGenerarFactura) {
        btnGenerarFactura.addEventListener('click', () => {
            console.log('Cargando módulo Generar Factura...');
            cargarModuloGenerarFactura();
        });
    }

    const btnPlanesDePago = document.getElementById('btnPlanesDePago');
    if (btnPlanesDePago) {
        btnPlanesDePago.addEventListener('click', () => {
            console.log('Cargando módulo Planes de Pago...');
            cargarModuloPlanesDePagoDesdeHome();
        });
    }

    const btnCuentaTributaria = document.getElementById('btnCuentaTributaria');
    if (btnCuentaTributaria) {
        btnCuentaTributaria.addEventListener('click', () => {
            console.log('Cargando módulo Cuenta Tributaria...');
            cargarModuloCuentaTributariaDesdeHome();
        });
    }

    const btnConsultaComprobantes = document.getElementById('btnConsultaComprobantes');
    if (btnConsultaComprobantes) {
        btnConsultaComprobantes.addEventListener('click', () => {
            console.log('Cargando módulo Consulta de Comprobantes...');
            document.dispatchEvent(new CustomEvent('cargarModuloConsultaComprobantes'));
        });
    }

    const btnDeclaracionJurada = document.getElementById('btnDeclaracionJurada');
    if (btnDeclaracionJurada) {
        btnDeclaracionJurada.addEventListener('click', () => {
            console.log('Cargando módulo Declaración Jurada...');
            document.dispatchEvent(new CustomEvent('cargarModuloDeclaracionJurada'));
        });
    }

    const btnDatosRegistrales = document.getElementById('btnDatosRegistrales');
    if (btnDatosRegistrales) {
        btnDatosRegistrales.addEventListener('click', () => {
            document.dispatchEvent(new CustomEvent('cargarModuloDatosRegistrales'));
        });
    }

    const btnDdjjPendientes = document.getElementById('btnDdjjPendientes');
    if (btnDdjjPendientes) {
        btnDdjjPendientes.addEventListener('click', () => {
            document.dispatchEvent(new CustomEvent('cargarModuloDdjjPendientes'));
        });
    }

    const btnDdjjDescargas = document.getElementById('btnDdjjDescargas');
    if (btnDdjjDescargas) {
        btnDdjjDescargas.addEventListener('click', () => {
            document.dispatchEvent(new CustomEvent('cargarModuloDdjjDescargas'));
        });
    }

    const btnImportarLibroIva = document.getElementById('btnImportarLibroIva');
    if (btnImportarLibroIva) {
        btnImportarLibroIva.addEventListener('click', () => {
            document.dispatchEvent(new CustomEvent('cargarModuloImportarLibroIva'));
        });
    }

    const btnDescargarLibroIvaDdjj = document.getElementById('btnDescargarLibroIvaDdjj');
    if (btnDescargarLibroIvaDdjj) {
        btnDescargarLibroIvaDdjj.addEventListener('click', () => {
            document.dispatchEvent(new CustomEvent('cargarModuloDescargarLibroIvaDdjj'));
        });
    }

    const btnConsultaVeps = document.getElementById('btnConsultaVeps');
    if (btnConsultaVeps) {
        btnConsultaVeps.addEventListener('click', () => {
            document.dispatchEvent(new CustomEvent('cargarModuloConsultaVeps'));
        });
    }
}

/**
 * Carga el módulo de Generar VEP
 */
async function cargarModuloGenerarVEP() {
    // Esta función será llamada desde el controlador principal
    // Por ahora, emitimos un evento personalizado que el controlador puede capturar
    const evento = new CustomEvent('cargarModuloVEP');
    document.dispatchEvent(evento);
}

/**
 * Carga el módulo de Generar Factura (selector de usuario existente)
 */
async function cargarModuloGenerarFactura() {
    // Esta función será llamada desde el controlador principal
    // Emitimos un evento personalizado que el controlador puede capturar
    const evento = new CustomEvent('cargarModuloFactura');
    document.dispatchEvent(evento);
}

/**
 * Carga el módulo de Planes de Pago (selector de usuario → vista Planes de Pago)
 */
async function cargarModuloPlanesDePagoDesdeHome() {
    const evento = new CustomEvent('cargarModuloPlanesDePago');
    document.dispatchEvent(evento);
}

/**
 * Carga el módulo de Cuenta Tributaria (Flujo A — consulta SCT con selección)
 */
async function cargarModuloCuentaTributariaDesdeHome() {
    const evento = new CustomEvent('cargarModuloCuentaTributaria');
    document.dispatchEvent(evento);
}

// Exponer la función de inicialización globalmente
window.inicializarHomeAfip = inicializarHomeAfip;
