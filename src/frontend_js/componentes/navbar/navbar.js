/**
 * NAVBAR — barra de navegación fija superior
 * ------------------------------------------
 * Componente reutilizable (mismo patrón que selectorUsuarios / confirmModal).
 *
 * Expone en window:
 *   - initNavbar()                 → inyecta la barra y cablea los botones.
 *   - actualizarNavbarUsuario(txt) → refresca el indicador de usuario activo.
 *   - abrirManual()                → abre el manual de uso en el navegador.
 *
 * Depende de:
 *   - window.CATALOGO_SERVICIOS / window.ejecutarServicio (catalogoServicios.js):
 *     los menús salen de ahí; un servicio nuevo se agrega en el catálogo, no acá.
 *   - window.recargarVistaActual() (controlador.js)
 *
 * No conoce la lógica de navegación: cada ítem lleva data-servicio y el catálogo
 * sabe qué hacer. Si algo no está disponible todavía, avisa por consola y no rompe.
 */
(function () {
    // Libro abierto en SVG: toma el color del botón y se ve igual en Windows y Linux (el emoji no).
    const ICONO_MANUAL = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 6C10 4.5 6.5 4 3 4v15c3.5 0 7 .5 9 2 2-1.5 5.5-2 9-2V4c-3.5 0-7 .5-9 2zM12 6v15"/>
        </svg>`;

    // "i" dentro de un círculo, mismo criterio que el del manual.
    const ICONO_ACERCA_DE = `
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.01"/>
        </svg>`;

    const catalogo = () => window.CATALOGO_SERVICIOS || [];

    // Botones de un grupo del catálogo (los que van en la navbar).
    function items(grupo, clase) {
        return catalogo()
            .filter(s => s.grupo === grupo && s.navbar !== false)
            .map(s => `<button class="${clase}" data-servicio="${s.id}">${s.label}</button>`)
            .join('');
    }

    function recargar() {
        if (typeof window.recargarVistaActual === 'function') {
            window.recargarVistaActual();
        } else {
            console.warn('[navbar] window.recargarVistaActual no está disponible todavía');
        }
    }

    window.initNavbar = function initNavbar() {
        if (document.getElementById('appNavbar')) return; // evitar doble init

        const nav = document.createElement('nav');
        nav.id = 'appNavbar';
        nav.className = 'app-navbar';
        nav.innerHTML = `
            <div class="nav-logo" aria-hidden="true"></div>
            <div class="nav-links">
                <div class="nav-dropdown">
                    <button class="nav-btn nav-dropdown-toggle">AFIP ▾</button>
                    <div class="nav-dropdown-menu">${items('AFIP', 'nav-drop-item')}</div>
                </div>
                <div class="nav-dropdown nav-dropdown-atm">
                    <button class="nav-btn nav-dropdown-toggle">ATM ▾</button>
                    <div class="nav-dropdown-menu">${items('ATM', 'nav-drop-item')}</div>
                </div>
                ${items('General', 'nav-btn')}
            </div>
            <div class="nav-right">
                <span class="nav-usuario" id="navUsuario"></span>
                <button class="nav-btn nav-manual" data-servicio="manual" title="Manual de uso" aria-label="Manual de uso">${ICONO_MANUAL}</button>
                <button class="nav-btn nav-manual" data-servicio="acercaDe" title="Acerca de" aria-label="Acerca de">${ICONO_ACERCA_DE}</button>
                <button class="nav-btn" id="navConfigDatos" title="Carpeta de datos">📁</button>
                <button class="nav-btn nav-recargar" id="navRecargar" title="Recargar vista (Ctrl+Shift+R)" aria-label="Recargar vista">⟳<span class="nav-texto"> Recargar</span></button>
            </div>
        `;
        document.body.insertBefore(nav, document.body.firstChild);

        // Cierra TODOS los menús desplegables abiertos.
        function cerrarDropdowns() {
            nav.querySelectorAll('.nav-dropdown-menu.abierto').forEach(m => m.classList.remove('abierto'));
        }

        // Todos los ítems (menús + botones sueltos): el catálogo sabe qué hace cada uno
        // (vista, subservicio ATM, lanzador, evento de módulo).
        nav.querySelectorAll('[data-servicio]').forEach(btn => {
            btn.addEventListener('click', () => {
                if (typeof window.ejecutarServicio === 'function') {
                    window.ejecutarServicio(btn.dataset.servicio);
                } else {
                    console.warn('[navbar] window.ejecutarServicio no está disponible todavía');
                }
                cerrarDropdowns();
            });
        });

        // Dropdowns (AFIP, ATM…): cada toggle abre su propio menú y cierra los demás.
        nav.querySelectorAll('.nav-dropdown-toggle').forEach(toggle => {
            const menu = toggle.nextElementSibling;
            toggle.addEventListener('click', (e) => {
                e.stopPropagation();
                const estaAbierto = menu.classList.contains('abierto');
                cerrarDropdowns();
                if (!estaAbierto) menu.classList.add('abierto');
            });
        });
        document.addEventListener('click', cerrarDropdowns); // click afuera cierra

        // Botón recargar vista
        nav.querySelector('#navRecargar').addEventListener('click', recargar);

        // Botón carpeta de datos (abre el modal de configDatos)
        nav.querySelector('#navConfigDatos').addEventListener('click', () => {
            if (typeof window.abrirConfigDatos === 'function') {
                window.abrirConfigDatos();
            } else {
                console.warn('[navbar] window.abrirConfigDatos no está disponible todavía');
            }
        });
    };

    window.abrirManual = async function () {
        const res = await window.electronAPI.abrirManual();
        if (!res.ok) alert('No se pudo abrir el manual: ' + (res.error || 'error'));
    };

    window.actualizarNavbarUsuario = function (texto) {
        const el = document.getElementById('navUsuario');
        if (el) el.textContent = texto ? `👤 ${texto}` : '';
    };
})();
