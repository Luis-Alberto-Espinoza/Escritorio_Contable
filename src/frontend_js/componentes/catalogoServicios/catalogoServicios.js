/**
 * CATÁLOGO DE SERVICIOS — la lista única de "a dónde se puede ir" en la app
 * -------------------------------------------------------------------------
 * La usan la navbar (arma sus menús) y el buscador global (Ctrl+K / portada).
 * Un servicio nuevo se agrega ACÁ una sola vez y aparece en los dos.
 *
 * Cada ítem:
 *   id      → único (lo usa el HTML como data-servicio)
 *   label   → lo que se ve
 *   grupo   → 'AFIP' | 'ATM' | 'General'  (menú de la navbar y etiqueta del buscador)
 *   claves  → palabras clave extra para el buscador (ej. "ddjj" encuentra
 *             "Declaración Jurada", que no lo dice en el nombre)
 *   accion  → UNA de: { vista } | { sub } | { lanzador } | { evento } | { fn }
 *   navbar  → false = solo en el buscador (la navbar lo muestra a su manera, ej. 📁)
 *
 * Expone en window:
 *   - CATALOGO_SERVICIOS
 *   - ejecutarServicio(itemOId)   → hace la acción del ítem
 *
 * Depende de (definidas en controlador.js y componentes): navegarVista,
 * navegarAtmSub, abrirLanzadorSesion, abrirConfigDatos, abrirManual, abrirAcercaDe. Si alguna falta, avisa y no rompe.
 */
(function () {
    const CATALOGO_SERVICIOS = [
        // ===== AFIP =====
        { id: 'inicioAfip', label: 'Inicio AFIP-ARCA', grupo: 'AFIP', accion: { vista: 'afip' }, claves: ['arca', 'inicio', 'menu'] },
        { id: 'lanzadorAfip', label: 'Lanzador', grupo: 'AFIP', accion: { lanzador: 'afip' }, claves: ['sesion', 'abrir', 'login', 'clave fiscal'] },
        { id: 'facturacion', label: 'Facturar por período', grupo: 'AFIP', accion: { vista: 'facturacion' }, claves: ['factura', 'facturar', 'emitir', 'comprobante', 'periodo'] },
        { id: 'facturaTipificada', label: 'Facturar con datos del receptor', grupo: 'AFIP', accion: { vista: 'facturaTipificada' }, claves: ['factura', 'facturar', 'comprobante', 'tipificada', 'receptor', 'cuit', 'dni', 'nota de credito', 'nota de debito', 'nc', 'nd'] },
        { id: 'facturaExcel', label: 'Facturar desde Excel', grupo: 'AFIP', accion: { vista: 'facturaExcel' }, claves: ['excel', 'planilla', 'lote', 'factura', 'facturar', 'comprobante', 'varias facturas'] },
        { id: 'mercadoPago', label: 'Facturar desde Mercado Pago', grupo: 'AFIP', accion: { vista: 'mercadoPago' }, claves: ['mp', 'mercadopago', 'factura', 'facturar', 'comprobante', 'cobros'] },
        { id: 'vep', label: 'Generar VEP desde CCMA', grupo: 'AFIP', accion: { vista: 'vep' }, claves: ['vep', 'volante', 'pago', 'deuda', 'ccma', 'autonomos', 'monotributo'] },
        { id: 'cuentaTributaria', label: 'Consultar Cuenta Tributaria (SCT)', grupo: 'AFIP', accion: { vista: 'cuentaTributaria' }, claves: ['sct', 'saldo', 'deuda', 'vep', 'pago'] },
        { id: 'consultaComprobantes', label: 'Consultar Comprobantes emitidos', grupo: 'AFIP', accion: { vista: 'consultaComprobantes' }, claves: ['emitidos', 'factura', 'comprobante', 'descargar', 'excel'] },
        { id: 'planesDePago', label: 'Descargar Planes de Pago', grupo: 'AFIP', accion: { vista: 'planesDePago' }, claves: ['plan', 'cuotas', 'mis facilidades', 'deuda', 'descargar'] },
        { id: 'declaracionJurada', label: 'Cargar DDJJ de Ingresos Brutos', grupo: 'AFIP', accion: { vista: 'declaracionJurada' }, claves: ['ddjj', 'declaracion jurada', 'dj', 'f5111', 'ingresos brutos', 'iibb'] },
        { id: 'datosRegistrales', label: 'Descargar Datos Registrales', grupo: 'AFIP', accion: { vista: 'datosRegistrales' }, claves: ['sistema registral', 'reflejo', 'constancia', 'descargar', 'pdf'] },
        { id: 'ddjjPendientes', label: 'Consultar DDJJ pendientes', grupo: 'AFIP', accion: { vista: 'ddjjPendientes' }, claves: ['ddjj', 'declaracion jurada', 'dj', 'seti', 'presentacion', 'sin presentar', 'declaraciones'] },
        { id: 'ddjjDescargas', label: 'Descargar DDJJ presentadas (cualquier formulario)', grupo: 'AFIP', accion: { vista: 'ddjjDescargas' }, claves: ['ddjj', 'declaracion jurada', 'dj', 'presentadas', 'acuse', 'rectificativa', 'formulario', 'f5111', 'descargar'] },
        { id: 'importarLibroIva', label: 'Importar Libro IVA (Portal IVA)', grupo: 'AFIP', accion: { vista: 'importarLibroIva' }, claves: ['iva', 'libro iva', 'portal iva', 'importar', 'ventas', 'compras'] },
        { id: 'descargarLibroIvaDdjj', label: 'Descargar Libro IVA y DDJJ de IVA (Portal IVA)', grupo: 'AFIP', accion: { vista: 'descargarLibroIvaDdjj' }, claves: ['iva', 'libro iva', 'portal iva', 'ddjj', 'declaracion jurada', 'dj', 'acuse', 'f2051', 'f2083', 'descargar'] },
        { id: 'consultaVeps', label: 'Descargar VEP (Consulta de VEP)', grupo: 'AFIP', accion: { vista: 'consultaVeps' }, claves: ['vep', 'volante', 'pago', 'pagos', 'pagado', 'expirado', 'pendiente', 'seti', 'consolidado', 'ticket', 'descargar'] },

        // ===== ATM =====
        { id: 'inicioAtm', label: 'Inicio ATM', grupo: 'ATM', accion: { vista: 'atm' }, claves: ['mendoza', 'rentas', 'inicio'] },
        { id: 'lanzadorAtm', label: 'Lanzador', grupo: 'ATM', accion: { lanzador: 'atm' }, claves: ['sesion', 'abrir', 'login', 'clave atm'] },
        { id: 'atmConstancias', label: 'Constancias', grupo: 'ATM', accion: { sub: 'constancias' }, claves: ['constancia', 'descargar'] },
        { id: 'atmPlanesPago', label: 'Planes de Pago', grupo: 'ATM', accion: { sub: 'planesPago' }, claves: ['plan', 'cuotas', 'deuda'] },
        { id: 'atmTasaCero', label: 'Tasa Cero', grupo: 'ATM', accion: { sub: 'tasaCero' }, claves: ['iibb', 'ingresos brutos'] },
        { id: 'atmRetenciones', label: 'Retenciones', grupo: 'ATM', accion: { sub: 'retenciones' }, claves: ['percepciones', 'descargar'] },
        { id: 'atmApremios', label: 'Apremios', grupo: 'ATM', accion: { sub: 'apremios' }, claves: ['inhibiciones', 'embargo', 'juicio', 'deuda'] },

        // ===== General (botones sueltos de la navbar) =====
        { id: 'clientes', label: 'Clientes', grupo: 'General', accion: { vista: 'clientes' }, claves: ['contribuyentes', 'alta', 'abm', 'usuarios'] },
        { id: 'pdf', label: 'PDF', grupo: 'General', accion: { vista: 'pdf' }, claves: ['tablas pdf', 'extraer'] },
        { id: 'plantillasExcel', label: 'Plantillas Excel', grupo: 'General', accion: { vista: 'plantillasExcel' }, claves: ['excel', 'plantilla'] },
        { id: 'historial', label: 'Historial', grupo: 'General', accion: { vista: 'historial' }, claves: ['log', 'bitacora', 'acciones'] },
        { id: 'carpetaDatos', label: 'Carpeta de datos', grupo: 'General', accion: { fn: 'abrirConfigDatos' }, claves: ['configuracion', 'datos'], navbar: false },
        { id: 'manual', label: 'Manual de uso', grupo: 'General', accion: { fn: 'abrirManual' }, claves: ['ayuda', 'instrucciones', 'tutorial', 'guia'], navbar: false },
        { id: 'acercaDe', label: 'Acerca de', grupo: 'General', accion: { fn: 'abrirAcercaDe' }, claves: ['version', 'autor', 'licencia', 'descargas', 'contacto'], navbar: false },
    ];

    // Llama a una función global si existe; si no, avisa (el controlador es un módulo y carga después).
    function llamar(nombre, ...args) {
        if (typeof window[nombre] === 'function') return window[nombre](...args);
        console.warn(`[catalogo] window.${nombre} no está disponible todavía`);
    }

    function ejecutarServicio(itemOId) {
        const item = typeof itemOId === 'string'
            ? CATALOGO_SERVICIOS.find(s => s.id === itemOId)
            : itemOId;
        if (!item) return console.warn('[catalogo] Servicio desconocido:', itemOId);

        const a = item.accion;
        if (a.vista) llamar('navegarVista', a.vista);
        else if (a.sub) llamar('navegarAtmSub', a.sub);
        else if (a.lanzador) llamar('abrirLanzadorSesion', a.lanzador);
        else if (a.evento) document.dispatchEvent(new CustomEvent(a.evento));
        else if (a.fn) llamar(a.fn);
    }

    window.CATALOGO_SERVICIOS = CATALOGO_SERVICIOS;
    window.ejecutarServicio = ejecutarServicio;
})();
