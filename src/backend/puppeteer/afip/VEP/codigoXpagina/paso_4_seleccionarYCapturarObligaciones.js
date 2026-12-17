/**
 * PASO 4: Capturar / seleccionar obligaciones en las solapas de CCMA
 *
 * La página de CCMA tiene dos solapas con deuda (más Servicio Doméstico, que no
 * se usa acá):
 *   - AM:   "Autónomos y Monotributistas"     (div #divAM,   casillas check_mon_* / check_aut_*)
 *   - PROV: "Monotrib. componente subnacional" (div #divPROV, casillas check_pcia_*)
 * Las dos vienen cargadas en el HTML aunque se vea una sola, y comparten el
 * formulario: lo tildado en ambas sale en UN solo VEP. Por eso se leen las dos
 * sin cambiar de solapa, y cada fila se identifica por el NOMBRE de su casilla
 * (…_capital = obligación, …_interes = interés) dentro del div de su solapa.
 *
 * MODO 1 (sin periodosSeleccionados): captura los datos de las dos solapas
 * MODO 2 (con periodosSeleccionados): tilda lo elegido en su solapa y tabla, y controla
 *
 * @param {Object} page - Página de Puppeteer
 * @param {Array<{solapa: string, tipo: string, periodo: string}>} periodosSeleccionados
 *        ej: [{ solapa: "PROV", tipo: "intereses", periodo: "11/2026" }]
 */

// Divs de cada solapa en la página de ARCA
const SOLAPAS = { AM: 'divAM', PROV: 'divPROV' };

async function ejecutar(page, periodosSeleccionados = null) {
    try {
        // PARTE 1: Mostrar la solapa "Autónomos y Monotributistas" (como entra el usuario)
        console.log("  → Seleccionando 'Autónomos y Monotributistas' (sAM)...");

        const clickedSAM = await page.evaluate(() => {
            const celda = document.getElementById('sAM');
            if (celda) {
                celda.click();
                return true;
            }
            return false;
        });

        if (!clickedSAM) {
            throw new Error('No se encontró la celda de Autónomos y Monotributistas (sAM)');
        }

        // Esperar (máx 10 s) a que alguna de las dos solapas tenga su tabla de deuda.
        // No importa cuál se vea: las dos vienen cargadas en el HTML.
        console.log("  → Esperando tablas de deuda (AM y componente subnacional)...");
        const hayTablas = await page.evaluate((divs) => {
            return new Promise((resolve) => {
                let intentos = 0;
                const verificar = () => {
                    const hay = divs.some(id => {
                        const div = document.getElementById(id);
                        return div && Array.from(div.querySelectorAll('table'))
                            .some(t => (t.textContent || '').includes('Período'));
                    });
                    if (hay) return resolve(true);
                    if (++intentos >= 40) return resolve(false); // 40 x 250 ms
                    setTimeout(verificar, 250);
                };
                verificar();
            });
        }, Object.values(SOLAPAS));

        if (!hayTablas) {
            // ===== NO ES UN ERROR: el cliente no tiene deuda =====
            console.log("  ✅ No se encontraron tablas de deuda - Cliente sin deuda pendiente");
            return {
                success: true,
                sinDeuda: true,
                message: 'El cliente no tiene deuda pendiente'
            };
        }

        // MODO 1: Capturar datos (primera pasada)
        if (!periodosSeleccionados) {
            console.log("  → Capturando obligaciones e intereses de las dos solapas...");
            const datosCapturados = await capturarDatos(page);

            if (!datosCapturados.obligaciones.length && !datosCapturados.intereses.length) {
                // ===== NO ES UN ERROR: tablas sin filas pendientes =====
                console.log("  ✅ Tablas sin obligaciones - Cliente sin deuda pendiente");
                return {
                    success: true,
                    sinDeuda: true,
                    message: 'El cliente no tiene deuda pendiente'
                };
            }

            const cuenta = (lista, solapa) => lista.filter(p => p.solapa === solapa).length;
            console.log(`  ✅ Paso 4 completado:`);
            for (const solapa of Object.keys(SOLAPAS)) {
                console.log(`     - ${solapa}: ${cuenta(datosCapturados.obligaciones, solapa)} período(s) de obligaciones, ` +
                    `${cuenta(datosCapturados.intereses, solapa)} de intereses`);
            }

            // Siempre requiere selección del usuario
            return {
                success: true,
                requiereSeleccion: true,
                periodos: datosCapturados  // { obligaciones: [{ solapa, periodo, filas }], intereses: [...] }
            };
        }

        // MODO 2: Tildar lo elegido (segunda pasada)
        console.log(`  → Seleccionando ${periodosSeleccionados.length} período(s)...`);
        await seleccionarPeriodos(page, periodosSeleccionados);

        // Habilitar el botón de cada solapa con algo elegido
        const solapasElegidas = [...new Set(periodosSeleccionados.map(p => p.solapa))];
        for (const solapa of solapasElegidas) {
            await habilitarBoton(page, solapa);
        }

        // Esperar a que la página procese la selección
        console.log("  → Esperando que la página se actualice...");
        await new Promise(resolve => setTimeout(resolve, 2000));

        console.log("  ✅ Paso 4 completado: Períodos seleccionados correctamente");

        return {
            success: true,
            message: `${periodosSeleccionados.length} período(s) seleccionado(s)`
        };

    } catch (error) {
        console.error("  ❌ Error en paso_4_seleccionarYCapturarObligaciones:", error);
        return {
            success: false,
            message: error.message
        };
    }
}

/**
 * Captura obligaciones e intereses de las dos solapas.
 * @param {Object} page - Página de Puppeteer
 * @returns {Promise<{obligaciones: Array, intereses: Array}>}
 *          Cada item: { solapa: 'AM'|'PROV', periodo: 'MM/AAAA', filas: [{ impuesto, concepto, subconcepto, categoria, importe }] }
 */
async function capturarDatos(page) {
    return await page.evaluate((solapas) => {
        const obligaciones = [];
        const intereses = [];

        for (const [solapa, divId] of Object.entries(solapas)) {
            const div = document.getElementById(divId);
            if (!div) continue;

            // Agrupar por período, respetando el orden en que los muestra ARCA
            const grupos = { obligaciones: new Map(), intereses: new Map() };

            for (const checkbox of div.querySelectorAll('input[type="checkbox"]')) {
                const nombre = checkbox.name || '';
                const tipo = /_capital$/.test(nombre) ? 'obligaciones'
                    : /_interes$/.test(nombre) ? 'intereses' : null;
                if (!tipo) continue;

                const fila = checkbox.closest('tr');
                const celdas = fila ? Array.from(fila.querySelectorAll('td')) : [];
                if (celdas.length < 5) continue;

                const texto = i => (celdas[i] ? celdas[i].textContent.trim() : '');
                const periodo = texto(0);

                // OBLIGACIONES: Período, Impuesto, Concepto, SubConcepto, Categoría, Importe, Selección (7)
                // INTERESES:    Período, Impuesto, Concepto, Subcpto, Importe, Selección (6)
                const importe = texto(celdas.length - 2);
                const filaDatos = {
                    impuesto: texto(1),
                    concepto: texto(2),
                    subconcepto: texto(3),
                    categoria: celdas.length >= 7 ? texto(4) : '-',
                    // Formato US de ARCA (29,790.79) a ARG (29.790,79)
                    importe: importe
                        .replace(/,/g, 'TEMP')
                        .replace(/\./g, ',')
                        .replace(/TEMP/g, '.')
                };

                const mapa = grupos[tipo];
                if (!mapa.has(periodo)) mapa.set(periodo, []);
                mapa.get(periodo).push(filaDatos);
            }

            for (const [periodo, filas] of grupos.obligaciones) obligaciones.push({ solapa, periodo, filas });
            for (const [periodo, filas] of grupos.intereses) intereses.push({ solapa, periodo, filas });
        }

        return { obligaciones, intereses };
    }, SOLAPAS);
}

/**
 * Deja tildadas en ARCA EXACTAMENTE las filas elegidas (en su solapa y su
 * tabla) y controla el resultado antes de seguir.
 *
 * No hace clic a ciegas: el clic INVIERTE la casilla, y ARCA tilda solo las
 * demás filas del mismo período al marcar una obligación (selectAll). Por eso
 * mira el estado de cada casilla justo antes de tocarla.
 *
 * @param {Object} page - Página de Puppeteer
 * @param {Array<{solapa: string, tipo: string, periodo: string}>} elegidos
 */
async function seleccionarPeriodos(page, elegidos) {
    const sinSolapa = elegidos.filter(e => !SOLAPAS[e.solapa]);
    if (sinSolapa.length > 0) {
        throw new Error(`Selección sin solapa válida: ${sinSolapa.map(e => `${e.periodo} (${e.tipo})`).join(', ')}`);
    }

    // Corre dentro de la página. modo 'ajustar' hace los clics; modo 'controlar' solo mira.
    const recorrer = (solapas, elegidosPagina, modo) => {
        const clave = (solapa, tipo, periodo) => `${solapa}|${tipo}|${periodo}`;
        const nombreSolapa = { AM: 'Autónomos y monotributistas', PROV: 'Componente subnacional' };
        const describir = (solapa, tipo, periodo) => `${periodo} ${tipo} (${nombreSolapa[solapa] || solapa})`;

        // Todas las casillas de deuda de las dos solapas, con su clave
        const casillas = [];
        for (const [solapa, divId] of Object.entries(solapas)) {
            const div = document.getElementById(divId);
            if (!div) continue;
            for (const checkbox of div.querySelectorAll('input[type="checkbox"]')) {
                const nombre = checkbox.name || '';
                const tipo = /_capital$/.test(nombre) ? 'obligaciones'
                    : /_interes$/.test(nombre) ? 'intereses' : null;
                const td = checkbox.closest('tr') && checkbox.closest('tr').querySelector('td');
                if (!tipo || !td) continue;
                const periodo = td.textContent.trim();
                casillas.push({ checkbox, solapa, tipo, periodo, clave: clave(solapa, tipo, periodo) });
            }
        }

        const quiero = new Set(elegidosPagina.map(e => clave(e.solapa, e.tipo, e.periodo)));
        const existentes = new Set(casillas.map(c => c.clave));
        const noEncontrados = elegidosPagina
            .filter(e => !existentes.has(clave(e.solapa, e.tipo, e.periodo)))
            .map(e => describir(e.solapa, e.tipo, e.periodo));

        // Set: un período con varias filas (varios impuestos) se nombra una sola vez
        const faltan = new Set();
        const sobran = new Set();

        if (modo === 'ajustar') {
            // Primero destildar lo que sobra, después tildar lo elegido.
            // Se lee .checked justo antes de cada clic.
            for (const c of casillas) {
                if (!quiero.has(c.clave) && c.checkbox.checked) c.checkbox.click();
            }
            for (const c of casillas) {
                if (quiero.has(c.clave) && !c.checkbox.checked) c.checkbox.click();
            }
        } else {
            for (const c of casillas) {
                const debeEstar = quiero.has(c.clave);
                if (debeEstar && !c.checkbox.checked) faltan.add(describir(c.solapa, c.tipo, c.periodo));
                if (!debeEstar && c.checkbox.checked) sobran.add(describir(c.solapa, c.tipo, c.periodo));
            }
        }

        return { hayCasillas: casillas.length > 0, noEncontrados, faltan: [...faltan], sobran: [...sobran] };
    };

    const ajuste = await page.evaluate(recorrer, SOLAPAS, elegidos, 'ajustar');

    if (!ajuste.hayCasillas) {
        throw new Error('No se encontraron las tablas de deuda en ARCA');
    }
    if (ajuste.noEncontrados.length > 0) {
        throw new Error(`No se encontraron en ARCA: ${ajuste.noEncontrados.join(', ')}`);
    }

    // Esperar a que ARCA procese los clics y controlar el estado final
    await new Promise(resolve => setTimeout(resolve, 1000));
    const control = await page.evaluate(recorrer, SOLAPAS, elegidos, 'controlar');

    if (control.faltan.length > 0 || control.sobran.length > 0) {
        const partes = [];
        if (control.faltan.length) partes.push(`quedaron sin tildar: ${control.faltan.join(', ')}`);
        if (control.sobran.length) partes.push(`quedaron tildados sin elegirlos: ${control.sobran.join(', ')}`);
        throw new Error(`La selección en ARCA no coincide con la elegida (${partes.join('; ')}). No se generó el VEP.`);
    }

    console.log(`  ✅ Selección controlada en ARCA: ${elegidos.map(e => `${e.periodo} ${e.tipo} (${e.solapa})`).join(', ')}`);
}

/**
 * Habilita el botón de "Generar VEP" de una solapa.
 * Cualquiera de los dos manda las casillas de AMBAS solapas (mismo formulario),
 * así que mezclar solapas da un único VEP.
 * @param {Object} page - Página de Puppeteer
 * @param {string} solapa - 'AM' | 'PROV'
 */
async function habilitarBoton(page, solapa) {
    console.log(`  → Habilitando botón para la solapa: ${solapa}...`);

    const resultado = await page.evaluate((solapaPagina) => {
        if (solapaPagina === 'AM') {
            const boton = document.getElementById('GenerarVEP');
            if (boton) {
                boton.setAttribute('haydeuda', '1');
                boton.style.display = 'block';
                return { boton: 'GenerarVEP', habilitado: true };
            }
            return { boton: 'GenerarVEP', habilitado: false };
        }

        if (solapaPagina === 'PROV') {
            const boton = document.getElementById('GenerarVEPAlone');
            if (boton) {
                boton.style.display = 'block';
                return { boton: 'GenerarVEPAlone', habilitado: true };
            }
            return { boton: 'GenerarVEPAlone', habilitado: false };
        }

        return { boton: 'ninguno', habilitado: false };
    }, solapa);

    if (resultado.habilitado) {
        console.log(`  ✅ Botón ${resultado.boton} habilitado correctamente`);
    } else {
        console.log(`  ⚠️ No se pudo habilitar el botón ${resultado.boton}`);
    }
}

module.exports = { ejecutar };
