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
                  <dt>Autor</dt>     <dd id="adAutor"></dd>
                  <dt>Contacto</dt>
                  <dd>
                    <button type="button" class="ad-link" data-link="github" id="adGithub"></button>
                    <button type="button" class="ad-link" data-link="mail" id="adMail"></button>
                  </dd>
                  <dt>Descargas</dt>
                  <dd><button type="button" class="ad-link" data-link="descargas">Versiones publicadas en GitHub</button></dd>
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
                if (!res.ok) alert('No se pudo abrir el link: ' + (res.error || 'error'));
            });
        });
    }

    function pintar(info) {
        const poner = (id, texto) => { document.getElementById(id).textContent = texto; };
        poner('adNombre', info.nombre);
        poner('adVersion', info.version);
        poner('adAutor', info.autor);
        poner('adGithub', 'GitHub: ' + info.github.replace('https://', ''));
        poner('adMail', 'Mail: ' + info.mail);
        poner('adLicencia', info.licencia);
        poner('adCopyright', `© ${info.anio} ${info.autor}`);
    }

    window.abrirAcercaDe = async function abrirAcercaDe() {
        ensureModal();
        pintar(await window.electronAPI.acercaDe.info());
        if (!modalInstance) {
            modalInstance = new bootstrap.Modal(document.getElementById('acercaDeModal'));
        }
        modalInstance.show();
    };
})();
