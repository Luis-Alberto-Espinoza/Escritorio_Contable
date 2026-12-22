/**
 * Vista Historial de acciones (bitácora). SOLO LECTURA.
 * --------------------------------------------------------
 * Lee del backend vía window.electronAPI.historial.{listar,buscar} y pinta la tabla.
 * No escribe nada: el historial lo graban los handlers de cada servicio (vep, etc.).
 *
 * Expone window.inicializarHistorial() — el controlador lo llama al cargar la vista.
 */
(function () {
    // Etiquetas legibles por dominio (clave técnica → texto). Si llega uno nuevo
    // sin mapear, se muestra la clave cruda (no rompe).
    const LABEL_DOMINIO = {
        vep: 'Generar VEP desde CCMA',
        consultaDeuda: 'Consulta de Deuda',
        factura: 'Facturas',
        declaracionJurada: 'Cargar DDJJ de Ingresos Brutos',
        tasaCero: 'Tasa Cero',
        retenciones: 'Retenciones',
        planDePago: 'Plan de Pago',
        constanciaFiscal: 'Constancias',
        apremios: 'Apremios',
        datosRegistrales: 'Descargar Datos Registrales',
        ddjjPendientes: 'Consultar DDJJ pendientes',
        ddjjDescargas: 'Descargar DDJJ presentadas',
        descargarLibroIvaDdjj: 'Descargar Libro IVA y DDJJ de IVA (Portal IVA)',
        consultaVeps: 'Descargar VEP (Consulta de VEP)',
        importarLibroIva: 'Importar Libro IVA (Portal IVA)'
    };

    const LABEL_ESTADO = {
        exito: 'Éxito',
        error: 'Error',
        sinDeuda: 'Sin deuda',
        parcial: 'Parcial'
    };

    let debounceId = null;

    // Escapa texto para meterlo en innerHTML sin riesgo (nombres/cuit vienen de datos).
    function esc(v) {
        if (v == null) return '';
        return String(v)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    // ISO (UTC) → fecha local y, en el renglón de abajo, la hora (así la columna es angosta).
    function formatearFecha(iso) {
        const d = new Date(iso);
        if (isNaN(d)) return esc(iso);
        const fecha = d.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
        const hora = d.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' });
        return `<div>${esc(fecha)}</div><div class="hist-hora">${esc(hora)}</div>`;
    }

    // Ruta completa (Linux o Windows). Generar VEP y Consulta de Deuda guardan solo el nombre.
    function esRutaCompleta(texto) {
        return /^([\\/]|[A-Za-z]:[\\/])/.test(texto);
    }

    // Qué archivos dejó la acción. Cada servicio lo guarda distinto: `archivos` (lista),
    // `archivo` (uno solo, o el primero de la lista) o `carpeta`.
    function datosArchivos(d) {
        const lista = Array.isArray(d.archivos) ? d.archivos.filter(a => typeof a === 'string' && a) : [];
        const archivo = (typeof d.archivo === 'string' && d.archivo) || lista[0] || '';
        // Retenciones guarda en `archivos` la cantidad, no la lista.
        const cantidad = typeof d.archivos === 'number' ? d.archivos : lista.length;
        const ruta = [archivo, d.carpeta].find(r => typeof r === 'string' && esRutaCompleta(r)) || '';
        // Con varios archivos el nombre de uno solo confunde: alcanza con el botón.
        const nombre = archivo && cantidad <= 1 ? window.archivoResultado.nombreDeArchivo(archivo) : '';
        return { nombre, ruta };
    }

    // El archivo se movió o se borró después de la acción: se avisa debajo del botón.
    function avisarQueFalta(botones) {
        const celda = botones.parentElement;
        if (celda.querySelector('.hist-falta')) return;
        const aviso = document.createElement('div');
        aviso.className = 'hist-falta';
        aviso.setAttribute('role', 'alert');
        aviso.textContent = 'El archivo ya no está en esa carpeta: se movió o se borró.';
        celda.appendChild(aviso);
    }

    // Arma la celda "Detalle": resumen + (error o datos del detalle).
    function celdaDetalle(entrada) {
        let html = `<div>${esc(entrada.resumen)}</div>`;
        if (entrada.estado === 'error' && entrada.error) {
            html += `<div class="hist-error">${esc(entrada.error)}</div>`;
        } else if (entrada.detalle) {
            const d = entrada.detalle;
            const partes = [];
            if (d.medioPago) partes.push(esc(d.medioPago));
            if (d.periodo) partes.push(esc(d.periodo));
            const { nombre, ruta } = datosArchivos(d);
            if (nombre) partes.push(esc(nombre));
            if (partes.length) html += `<div class="hist-detalle">${partes.join(' · ')}</div>`;
            // El botón lo pone archivoResultado.completarBotones después de pintar la tabla.
            if (ruta) html += `<div class="hist-archivo" data-ruta-archivo="${esc(ruta)}"></div>`;
        }
        return html;
    }

    function celdaCliente(cliente) {
        if (!cliente) return '<span class="hist-cliente-cuit">—</span>';
        return `<div class="hist-cliente-nombre">${esc(cliente.nombre)}</div>` +
               `<div class="hist-cliente-cuit">${esc(cliente.cuit)}</div>`;
    }

    function render(entradas) {
        const body = document.getElementById('histBody');
        const vacio = document.getElementById('histVacio');
        const contador = document.getElementById('histContador');
        if (!body) return;

        contador.textContent = `${entradas.length} ${entradas.length === 1 ? 'acción' : 'acciones'}`;

        if (!entradas.length) {
            body.innerHTML = '';
            vacio.style.display = 'block';
            return;
        }
        vacio.style.display = 'none';

        body.innerHTML = entradas.map(e => {
            const dom = LABEL_DOMINIO[e.dominio] || e.dominio;
            const est = LABEL_ESTADO[e.estado] || e.estado;
            const chipClase = `hist-chip--${esc(e.estado)}`;
            return `<tr>
                <td class="hist-fecha">${formatearFecha(e.ts)}</td>
                <td>${esc(dom)}</td>
                <td><span class="hist-chip ${chipClase}">${esc(est)}</span></td>
                <td>${celdaCliente(e.cliente)}</td>
                <td class="hist-celda-detalle">${celdaDetalle(e)}</td>
            </tr>`;
        }).join('');
        window.archivoResultado.completarBotones(body, { abrir: false, alFaltarArchivo: avisarQueFalta });
    }

    // Lee los filtros del DOM y trae del backend (buscar si hay texto, listar si no).
    async function refrescar() {
        if (!window.electronAPI || !window.electronAPI.historial) {
            console.error('[historial] window.electronAPI.historial no disponible');
            return;
        }
        const texto = document.getElementById('histBuscar').value.trim();
        const filtros = {
            dominio: document.getElementById('histDominio').value || undefined,
            estado: document.getElementById('histEstado').value || undefined
        };
        try {
            const entradas = texto
                ? await window.electronAPI.historial.buscar(texto, filtros)
                : await window.electronAPI.historial.listar(filtros);
            render(entradas || []);
        } catch (err) {
            console.error('[historial] error consultando:', err);
            render([]);
        }
    }

    function refrescarDebounce() {
        clearTimeout(debounceId);
        debounceId = setTimeout(refrescar, 200);
    }

    window.inicializarHistorial = function inicializarHistorial() {
        document.getElementById('histRefrescar').addEventListener('click', refrescar);
        document.getElementById('histDominio').addEventListener('change', refrescar);
        document.getElementById('histEstado').addEventListener('change', refrescar);
        document.getElementById('histBuscar').addEventListener('input', refrescarDebounce);
        refrescar();
    };
})();
