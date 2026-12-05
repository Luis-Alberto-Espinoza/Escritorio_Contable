/**
 * ACERCA DE — modal con los datos de autoría del programa.
 * --------------------------------------------------------
 * Mismo patrón que configDatos (componente global auto-registrado).
 *
 * Expone en window:
 *   - abrirAcercaDe() → abre el modal.
 *
 * Backend: window.electronAPI.acercaDe.* (ver preload.js + comun/handlers.js).
 * La versión la da el backend (app.getVersion → package.json): acá no se escribe.
 * Los links se abren en el navegador; la pantalla pide una clave, no una dirección.
 *
 * Actualización (window.electronAPI.actualizacion, backend comun/actualizacion.js):
 * al abrir se pregunta a GitHub si hay versión nueva; el botón abre "Guardar como"
 * y la descarga la hace el programa. Al terminar se descomprime sola y aparece
 * "Abrir la versión nueva" (lanza el .exe nuevo y cierra este). El estado vive en el backend: si se cierra el
 * modal mientras baja, al volver a abrirlo se ve cómo va.
 */
(function () {
    let modalInstance = null;

    function ensureModal() {
        if (document.getElementById('acercaDeModal')) return;

        const wrap = document.createElement('div');
        wrap.innerHTML = `
        <div class="modal fade modal-global" id="acercaDeModal" tabindex="-1" aria-labelledby="adTitulo" aria-hidden="true">
          <div class="modal-dialog modal-dialog-centered">
            <div class="modal-content">
              <div class="modal-header">
                <h5 class="modal-title" id="adTitulo">Acerca de</h5>
                <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal" aria-label="Cerrar"></button>
              </div>
              <div class="modal-body">
                <p class="ad-nombre" id="adNombre"></p>
                <dl class="ad-datos">
                  <dt>Versión</dt>   <dd id="adVersion"></dd>
                  <dt>Ubicación</dt>
                  <dd>
                    <span id="adUbicacion"></span>
                    <button type="button" class="ui-btn ui-btn--ghost ad-boton ad-boton--linea" id="adAbrirUbicacion">Abrir carpeta</button>
                  </dd>
                  <dt>Autor</dt>     <dd id="adAutor"></dd>
                  <dt>Contacto</dt>
                  <dd>
                    <button type="button" class="ad-link" data-link="github" id="adGithub"></button>
                    <button type="button" class="ad-link" data-link="mail" id="adMail"></button>
                    <span class="ad-estado ad-estado--chico" id="adMailCopiado" aria-live="polite"></span>
                  </dd>
                  <dt>Proyecto</dt>
                  <dd><button type="button" class="ad-link" data-link="proyecto" id="adProyecto"></button></dd>
                  <dt>Manual</dt>
                  <dd><button type="button" class="ad-link" data-link="manual">Manual de uso</button></dd>
                  <dt>Actualización</dt>
                  <dd>
                    <p class="ad-estado" id="adVersionEstado" aria-live="polite"></p>
                    <button type="button" class="ui-btn ad-boton" id="adDescargar">Descargar la última versión</button>
                    <div class="ad-confirmar" id="adConfirmar" hidden>
                      <p class="ad-estado ad-estado--chico" id="adConfirmarTexto" aria-live="polite"></p>
                      <button type="button" class="ui-btn ad-boton" id="adConfirmarSi">Sí</button>
                      <button type="button" class="ui-btn ui-btn--ghost ad-boton" id="adConfirmarNo">Cancelar</button>
                    </div>
                    <p class="ad-estado ad-estado--chico" id="adDescargaEstado" aria-live="polite"></p>
                    <button type="button" class="ui-btn ad-boton" id="adAbrirNueva" hidden>Abrir la versión nueva</button>
                    <button type="button" class="ui-btn ui-btn--ghost ad-boton" id="adAbrirCarpeta" hidden>Abrir carpeta</button>
                  </dd>
                  <dt>Licencia</dt>  <dd id="adLicencia"></dd>
                </dl>
                <p class="ad-copyright" id="adCopyright"></p>
                <p class="ad-aviso">No es un programa oficial de ARCA (ex AFIP) ni de ATM.</p>
              </div>
              <div class="modal-footer">
                <button type="button" class="btn btn-sm btn-tono" data-bs-dismiss="modal">Cerrar</button>
              </div>
            </div>
          </div>
        </div>`;
        document.body.appendChild(wrap.firstElementChild);

        document.querySelectorAll('#acercaDeModal [data-link]').forEach(btn => {
            btn.addEventListener('click', async () => {
                const res = await window.electronAPI.acercaDe.abrirLink(btn.dataset.link);
                if (res.copiado) {
                    // Si el programa de correo no abre, igual queda copiada: no es un error.
                    const aviso = document.getElementById('adMailCopiado');
                    aviso.textContent = 'Dirección copiada al portapapeles.';
                    clearTimeout(aviso._reloj);
                    aviso._reloj = setTimeout(() => { aviso.textContent = ''; }, 5000);
                    return;
                }
                if (!res.ok) alert('No se pudo abrir el link: ' + (res.error || 'error'));
            });
        });

        document.getElementById('adAbrirUbicacion').addEventListener('click', () => {
            window.electronAPI.acercaDe.abrirUbicacion();
        });

        const act = window.electronAPI.actualizacion;
        const btnDescargar = document.getElementById('adDescargar');
        const confirmar = document.getElementById('adConfirmar');
        const btnSi = document.getElementById('adConfirmarSi');
        const btnNo = document.getElementById('adConfirmarNo');
        let alConfirmar = null; // qué hace "sí" en la pregunta que está abierta
        let alNegar = null;

        // Pregunta dentro del modal (no el confirm del sistema, que no se puede estilar).
        function preguntar({ texto, titulo, si, no, siHace, noHace }) {
            const p = document.getElementById('adConfirmarTexto');
            p.textContent = texto;
            p.title = titulo || '';
            btnSi.textContent = si;
            btnNo.textContent = no;
            alConfirmar = siHace;
            alNegar = noHace;
            confirmar.hidden = false;
            btnNo.focus();
        }

        // Respuesta de act.descargar(): arrancó, se canceló o falló.
        function manejarRespuesta(res) {
            if (res.ok) return pintarDescarga(res.estado);
            if (res.cancelado) { btnDescargar.disabled = false; return; }
            if (res.error === 'ya_descargando') return act.estado().then(e => pintarDescarga(e));
            pintarDescarga({ fase: 'error', error: res.error });
        }

        btnDescargar.addEventListener('click', async () => {
            btnDescargar.disabled = true; // se bloquea ya: el cuadro "Guardar como" tarda un instante
            manejarRespuesta(await act.descargar());
        });
        btnSi.addEventListener('click', () => { confirmar.hidden = true; if (alConfirmar) alConfirmar(); });
        btnNo.addEventListener('click', () => { confirmar.hidden = true; if (alNegar) alNegar(); });

        // La pregunta ocupa el lugar de los dos botones: un solo paso a la vez en pantalla.
        const btnAbrirNueva = document.getElementById('adAbrirNueva');
        const btnAbrirCarpeta = document.getElementById('adAbrirCarpeta');
        const mostrarBotonesListo = (ver) => { btnAbrirNueva.hidden = !ver; btnAbrirCarpeta.hidden = !ver; };
        btnAbrirNueva.addEventListener('click', async () => {
            const e = await act.estado();
            mostrarBotonesListo(false);
            preguntar({
                texto: `Se va a cerrar esta versión y se va a abrir la v${e.version || 'nueva'}. ¿Continuar?`,
                si: 'Sí, abrir',
                no: 'Cancelar',
                siHace: async () => {
                    const res = await act.abrirNueva();
                    if (!res.ok) pintarDescarga(e, res.error);
                },
                noHace: () => { mostrarBotonesListo(true); btnAbrirNueva.focus(); },
            });
        });
        document.getElementById('adAbrirCarpeta').addEventListener('click', async () => {
            const res = await act.abrirCarpeta();
            if (!res.ok) alert(res.error || 'No se pudo abrir la carpeta');
        });
        act.onProgreso(pintarDescarga);
    }

    /** Solo el nombre de la última carpeta: la ruta completa no entra en el modal.
     *  esArchivo = la ruta termina en un archivo (se saca primero). */
    function carpetaCorta(ruta, esArchivo) {
        const partes = String(ruta || '').split(/[\\/]/).filter(Boolean);
        if (esArchivo) partes.pop();
        return partes.pop() || ruta;
    }

    function megas(bytes) {
        return (bytes / 1048576).toFixed(1).replace('.', ',') + ' MB';
    }

    /** Pinta el estado de la descarga que manda el backend.
     *  aviso = un mensaje extra (ej. la versión nueva no se pudo abrir). */
    let faseActual = 'inactivo'; // la última que se pintó (pintarVersion la respeta)

    function pintarDescarga(e, aviso) {
        const texto = document.getElementById('adDescargaEstado');
        const textoVersion = document.getElementById('adVersionEstado');
        const btn = document.getElementById('adDescargar');
        const abrir = document.getElementById('adAbrirCarpeta');
        const abrirNueva = document.getElementById('adAbrirNueva');
        if (!texto) return; // el modal todavía no se armó

        faseActual = e.fase;
        btn.disabled = ['descargando', 'descomprimiendo'].includes(e.fase);
        // Ya descargada: el botón Descargar sobra.
        btn.hidden = e.fase === 'preparado';
        abrir.hidden = e.fase !== 'preparado';
        abrirNueva.hidden = e.fase !== 'preparado' || !e.rutaExe;

        // La ruta completa queda en el cartelito del mouse; en pantalla, solo la carpeta.
        texto.title = e.ruta || '';
        const carpeta = carpetaCorta(e.carpeta);
        if (e.fase === 'descargando') {
            const avance = e.total ? `${e.porcentaje} por ciento` : megas(e.recibido || 0);
            texto.textContent = `Descargando: ${avance}. Se guarda ${e.nombre} en la carpeta ${carpeta}.`;
        } else if (e.fase === 'descomprimiendo') {
            texto.textContent = 'Descargado. Descomprimiendo la versión nueva...';
        } else if (e.fase === 'preparado') {
            // El "Listo" reemplaza al "Hay una versión nueva" de arriba; abajo, solo avisos.
            textoVersion.title = e.carpetaNueva || '';
            textoVersion.textContent = (e.registrada
                ? `La v${e.version} ya está descargada en la carpeta `
                : `Listo. La v${e.version || 'nueva'} quedó en la carpeta `)
                + `${carpetaCorta(e.carpetaNueva)}.`
                + (e.existia ? ' La carpeta ya existía y se reemplazó.' : '')
                + (e.rutaExe ? '' : ' No se encontró el programa adentro: revisá la carpeta.');
            texto.textContent = aviso || '';
        } else if (e.fase === 'error') {
            texto.textContent = e.error || 'No se pudo descargar. Volvé a intentarlo.';
        } else {
            texto.textContent = '';
        }
    }

    /** Pregunta a GitHub si hay versión nueva y lo pinta. El botón cambia según el caso:
     *  versión nueva = botón principal; al día = discreto ("de nuevo"); sin saber = principal. */
    async function pintarVersion() {
        const texto = document.getElementById('adVersionEstado');
        const btn = document.getElementById('adDescargar');
        const boton = (etiqueta, discreto) => {
            btn.textContent = etiqueta;
            btn.classList.toggle('ui-btn--ghost', discreto);
        };
        if (faseActual === 'preparado') return;
        texto.textContent = 'Buscando versión nueva...';
        const r = await window.electronAPI.actualizacion.revisar();
        if (r.descargada) return pintarDescarga(r.descargada); // bajada antes: no ofrecer otra
        if (faseActual === 'preparado') return; // ya descargada: manda el "Listo"
        if (!r.ok) {
            texto.textContent = 'No se pudo revisar si hay versión nueva.';
            boton('Descargar la última versión', false);
        } else if (r.hayNueva) {
            texto.textContent = `Hay una versión nueva: v${r.ultima}.`;
            boton(`Descargar v${r.ultima}`, false);
        } else {
            texto.textContent = 'Estás al día.';
            boton('Descargar de nuevo', true);
        }
    }

    function pintar(info) {
        const poner = (id, texto) => { document.getElementById(id).textContent = texto; };
        poner('adNombre', info.nombre);
        poner('adVersion', info.version);
        poner('adAutor', info.autor);
        poner('adGithub', 'GitHub: ' + info.github.replace('https://', ''));
        poner('adMail', 'Mail: ' + info.mail);
        poner('adProyecto', info.proyecto.replace('https://', ''));
        poner('adLicencia', info.licencia);
        // En pantalla solo el nombre de la carpeta; la ruta completa, en el cartelito.
        poner('adUbicacion', carpetaCorta(info.ubicacion));
        document.getElementById('adUbicacion').title = info.ubicacion || '';
        poner('adCopyright', `© ${info.anio} ${info.autor}`);
    }

    window.abrirAcercaDe = async function abrirAcercaDe() {
        ensureModal();
        pintar(await window.electronAPI.acercaDe.info());
        if (!modalInstance) {
            modalInstance = new bootstrap.Modal(document.getElementById('acercaDeModal'));
        }
        modalInstance.show();
        // El modal se arma una sola vez: una pregunta que quedó abierta al cerrarlo se
        // cancela, si no al volver se ven la pregunta y los botones a la vez.
        document.getElementById('adConfirmar').hidden = true;
        pintarDescarga(await window.electronAPI.actualizacion.estado());
        pintarVersion(); // sin await: el modal se ve ya, el estado llega cuando responda GitHub
    };
})();
