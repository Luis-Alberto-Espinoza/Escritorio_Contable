/**
 * PASO 4: Seleccionar "Autónomos y Monotributistas" y capturar/seleccionar obligaciones
 *
 * Este paso fusiona la selección de la sección y el procesamiento de obligaciones
 * ya que ambas acciones ocurren en la misma página.
 *
 * MODO 1 (sin periodosSeleccionados): Captura datos de todas las obligaciones
 * MODO 2 (con periodosSeleccionados): Tilda los períodos elegidos en su tabla y controla
 *
 * @param {Object} page - Página de Puppeteer
 * @param {Array<{periodo: string, tipo: string}>} periodosSeleccionados - ej: [{ periodo: "12/2025", tipo: "obligaciones" }]
 */
async function ejecutar(page, periodosSeleccionados = null) {
    try {
        // PARTE 1: Seleccionar sección (intentar sAM primero, luego sPROV)
        console.log("  → Intentando seleccionar 'Autónomos y Monotributistas' (sAM)...");

        let tipoTabla = null;

        // Intentar primero con sAM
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

        console.log("  → Click en sAM realizado. Esperando tablas...");

        // Esperar con polling hasta que aparezca la tabla (máx 10 segundos)
        const tablaEnDivAM = await page.evaluate(() => {
            return new Promise((resolve) => {
                let intentos = 0;
                const maxIntentos = 40; // 40 intentos x 250ms = 10 segundos

                const verificar = () => {
                    const divAM = document.getElementById('divAM');

                    // Verificar que el div esté VISIBLE
                    if (divAM && window.getComputedStyle(divAM).display !== 'none') {
                        // Buscar tabla solo dentro del div visible
                        const tablas = Array.from(divAM.querySelectorAll('table'));
                        for (const tabla of tablas) {
                            const texto = tabla.textContent || '';
                            if (texto.includes('MONOTRIBUTO - OBLIGACIONES') ||
                                texto.includes('AUTONOMOS') ||
                                texto.includes('Período')) {
                                resolve(true);
                                return;
                            }
                        }
                    }

                    intentos++;
                    if (intentos >= maxIntentos) {
                        resolve(false);
                    } else {
                        setTimeout(verificar, 250);
                    }
                };

                verificar();
            });
        });

        if (tablaEnDivAM) {
            console.log("  ✅ Tabla de MONOTRIBUTO encontrada en divAM");
            tipoTabla = 'MONOTRIBUTO';
        } else {
            // Si no hay tabla visible en divAM, intentar con sPROV
            console.log("  ⚠ No se encontró tabla visible en divAM. Intentando con Provincial (sPROV)...");

            const clickedSPROV = await page.evaluate(() => {
                const celda = document.getElementById('sPROV');
                if (celda) {
                    celda.click();
                    return true;
                }
                return false;
            });

            if (!clickedSPROV) {
                throw new Error('No se encontró la celda de Provincial (sPROV)');
            }

            console.log("  → Click en sPROV realizado. Esperando tablas...");

            // Esperar con polling hasta que aparezca la tabla (máx 10 segundos)
            const tablaEnDivPROV = await page.evaluate(() => {
                return new Promise((resolve) => {
                    let intentos = 0;
                    const maxIntentos = 40; // 40 intentos x 250ms = 10 segundos

                    const verificar = () => {
                        const divPROV = document.getElementById('divPROV');

                        if (divPROV && window.getComputedStyle(divPROV).display !== 'none') {
                            const tablas = Array.from(divPROV.querySelectorAll('table'));
                            for (const tabla of tablas) {
                                const texto = tabla.textContent || '';
                                if (texto.includes('MONOTRIBUTO - OBLIGACIONES') ||
                                    texto.includes('AUTONOMOS') ||
                                    texto.includes('Período')) {
                                    resolve(true);
                                    return;
                                }
                            }
                        }

                        intentos++;
                        if (intentos >= maxIntentos) {
                            resolve(false);
                        } else {
                            setTimeout(verificar, 250);
                        }
                    };

                    verificar();
                });
            });

            if (!tablaEnDivPROV) {
                // ===== NO ES UN ERROR: El cliente no tiene deuda =====
                // Si no se encuentran tablas de obligaciones, significa que el cliente
                // está al día con sus obligaciones y no tiene deuda pendiente
                console.log("  ✅ No se encontraron tablas de deuda - Cliente sin deuda pendiente");
                return {
                    success: true,
                    sinDeuda: true,
                    message: 'El cliente no tiene deuda pendiente'
                };
            }

            console.log("  ✅ Tabla de MONOTRIBUTO encontrada en divPROV");
            tipoTabla = 'PROVINCIAL';
        }

        // PARTE 2: Capturar datos o seleccionar períodos

        // MODO 1: Capturar datos (primera pasada)
        if (!periodosSeleccionados) {
            console.log(`  → Capturando datos de obligaciones (${tipoTabla})...`);
            const datosCapturados = await capturarDatosDeTabla(page, tipoTabla);

            if (!datosCapturados ||
                (!datosCapturados.obligaciones?.length && !datosCapturados.intereses?.length)) {
                // ===== NO ES UN ERROR: El cliente no tiene deuda =====
                // La tabla existe pero no contiene obligaciones ni intereses pendientes
                console.log("  ✅ Tabla sin obligaciones - Cliente sin deuda pendiente");
                return {
                    success: true,
                    sinDeuda: true,
                    message: 'El cliente no tiene deuda pendiente'
                };
            }

            const totalObligaciones = datosCapturados.obligaciones?.length || 0;
            const totalIntereses = datosCapturados.intereses?.length || 0;

            console.log(`  ✅ Paso 4 completado:`);
            console.log(`     - Obligaciones: ${totalObligaciones} períodos`);
            console.log(`     - Intereses: ${totalIntereses} períodos`);

            // Siempre requiere selección del usuario (mostrar modal con ambas tablas)
            console.log(`  → Requiere selección del usuario. Mostrando modal...`);
            return {
                success: true,
                requiereSeleccion: true,
                periodos: datosCapturados  // Ahora es { obligaciones: [...], intereses: [...] }
            };
        }

        // MODO 2: Hacer click en períodos seleccionados (segunda pasada)
        console.log(`  → Seleccionando ${periodosSeleccionados.length} período(s)...`);
        await seleccionarPeriodos(page, periodosSeleccionados, tipoTabla);

        // Habilitar el botón correspondiente
        await habilitarBoton(page, tipoTabla);

        // Esperar a que la página procese la selección y habilite el botón siguiente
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
 * Captura datos de todas las obligaciones de la tabla (MONOTRIBUTO o PROVINCIAL)
 * @param {Object} page - Página de Puppeteer
 * @param {string} tipoTabla - Tipo de tabla ('MONOTRIBUTO' o 'PROVINCIAL')
 * @returns {Array} Array de períodos con sus filas
 */
async function capturarDatosDeTabla(page, tipoTabla) {
    return await page.evaluate((tipo) => {
        // Helper: Extraer datos de una tabla específica
        const extraerDatosTabla = (tablaDatos, tipoConcepto) => {
            const filas = Array.from(tablaDatos.querySelectorAll('tr'));
            const filasDeDatos = filas.filter(fila => {
                const celdas = fila.querySelectorAll('td');
                return fila.querySelector('input[type="checkbox"]');
            });

            const mapaPeriodos = {};

            filasDeDatos.forEach(filaTabla => {
                const celdas = Array.from(filaTabla.querySelectorAll('td'));
                const periodo = celdas[0].textContent.trim();

                // Detectar el número de columnas para saber qué datos extraer
                const numColumnas = celdas.length;

                let impuesto, categoria, importe, concepto, subconcepto;

                if (numColumnas === 7) {
                    // Tabla de OBLIGACIONES: Período, Impuesto, Concepto, SubConcepto, Categoría, Importe, Selección
                    impuesto = celdas[1].textContent.trim();
                    concepto = celdas[2].textContent.trim();
                    subconcepto = celdas[3].textContent.trim();
                    categoria = celdas[4].textContent.trim();
                    importe = celdas[5].textContent.trim();
                } else if (numColumnas === 6) {
                    // Tabla de INTERESES: Período, Impuesto, Concepto, Subcpto, Importe, Selección
                    impuesto = celdas[1].textContent.trim();
                    concepto = celdas[2].textContent.trim();
                    subconcepto = celdas[3].textContent.trim();
                    categoria = '-';
                    importe = celdas[4].textContent.trim();
                }

                if (!mapaPeriodos[periodo]) {
                    mapaPeriodos[periodo] = {
                        periodo: periodo,
                        obligaciones: [],
                        intereses: []
                    };
                }

                // Convertir formato US a ARG
                const importeFormateado = importe
                    .replace(/,/g, 'TEMP')
                    .replace(/\./g, ',')
                    .replace(/TEMP/g, '.');

                const fila = {
                    impuesto: impuesto,
                    concepto: concepto,
                    subconcepto: subconcepto,
                    categoria: categoria,
                    importe: importeFormateado
                };

                // Agregar a la categoría correspondiente
                if (tipoConcepto === 'obligaciones') {
                    mapaPeriodos[periodo].obligaciones.push(fila);
                } else {
                    mapaPeriodos[periodo].intereses.push(fila);
                }
            });

            return mapaPeriodos;
        };

        // 1. Buscar AMBAS tablas: Obligaciones e Intereses
        const tablas = Array.from(document.querySelectorAll('table'));
        let tablaObligaciones = null;
        let tablaIntereses = null;

        // Buscar tabla de OBLIGACIONES
        for (const tabla of tablas) {
            const texto = tabla.textContent || '';
            if (texto.includes('OBLIGACIONES') && !texto.includes('INTERESES')) {
                let siguienteElemento = tabla.nextElementSibling;
                while (siguienteElemento) {
                    if (siguienteElemento.tagName === 'TABLE' &&
                        siguienteElemento.textContent.includes('Período') &&
                        siguienteElemento.textContent.includes('Importe')) {
                        tablaObligaciones = siguienteElemento;
                        break;
                    }
                    siguienteElemento = siguienteElemento.nextElementSibling;
                }
                if (tablaObligaciones) break;
            }
        }

        // Buscar tabla de INTERESES
        for (const tabla of tablas) {
            const texto = tabla.textContent || '';
            if (texto.includes('DIFERENCIAS E INTERESES') || texto.includes('INTERESES')) {
                let siguienteElemento = tabla.nextElementSibling;
                while (siguienteElemento) {
                    if (siguienteElemento.tagName === 'TABLE' &&
                        siguienteElemento.textContent.includes('Período') &&
                        siguienteElemento.textContent.includes('Importe')) {
                        tablaIntereses = siguienteElemento;
                        break;
                    }
                    siguienteElemento = siguienteElemento.nextElementSibling;
                }
                if (tablaIntereses) break;
            }
        }

        // 2. Extraer datos de ambas tablas y combinarlos
        let mapaPeriodosCombinado = {};

        if (tablaObligaciones) {
            const datosObligaciones = extraerDatosTabla(tablaObligaciones, 'obligaciones');
            mapaPeriodosCombinado = { ...datosObligaciones };
        }

        if (tablaIntereses) {
            const datosIntereses = extraerDatosTabla(tablaIntereses, 'intereses');

            // Combinar con los datos existentes
            for (const periodo in datosIntereses) {
                if (mapaPeriodosCombinado[periodo]) {
                    mapaPeriodosCombinado[periodo].intereses = datosIntereses[periodo].intereses;
                } else {
                    mapaPeriodosCombinado[periodo] = datosIntereses[periodo];
                }
            }
        }

        // ===== SI NO HAY TABLAS, DEVOLVER ARRAYS VACÍOS (Cliente sin deuda) =====
        // No es un error, simplemente no hay deuda pendiente
        if (!tablaObligaciones && !tablaIntereses) {
            return {
                obligaciones: [],
                intereses: []
            };
        }

        // 3. Convertir a arrays separados
        const periodosObligaciones = [];
        const periodosIntereses = [];

        Object.values(mapaPeriodosCombinado).forEach(item => {
            // Solo agregar si hay datos en cada categoría
            if (item.obligaciones.length > 0) {
                periodosObligaciones.push({
                    periodo: item.periodo,
                    filas: item.obligaciones
                });
            }

            if (item.intereses.length > 0) {
                periodosIntereses.push({
                    periodo: item.periodo,
                    filas: item.intereses
                });
            }
        });

        return {
            obligaciones: periodosObligaciones,
            intereses: periodosIntereses
        };
    }, tipoTabla);
}

/**
 * Deja tildadas en ARCA EXACTAMENTE las filas elegidas, en su tabla
 * (Obligaciones o Intereses), y controla el resultado antes de seguir.
 *
 * No hace clic a ciegas: el clic INVIERTE la casilla, y ARCA puede traer filas
 * ya tildadas o tildar filas solas (p. ej. los intereses al marcar la
 * obligación). Por eso mira el estado de cada casilla justo antes de tocarla.
 *
 * @param {Object} page - Página de Puppeteer
 * @param {Array<{periodo: string, tipo: string}>} periodosSeleccionados - ej: [{ periodo: "12/2025", tipo: "intereses" }]
 * @param {string} tipoTabla - Tipo de tabla ('MONOTRIBUTO' o 'PROVINCIAL'), solo para el mensaje de error
 */
async function seleccionarPeriodos(page, periodosSeleccionados, tipoTabla) {
    // Compatibilidad: un período suelto (string) se toma como obligación
    const elegidos = periodosSeleccionados.map(p =>
        typeof p === 'string' ? { periodo: p, tipo: 'obligaciones' } : p
    );

    // Corre dentro de la página. modo 'ajustar' hace los clics; modo 'controlar' solo mira.
    const recorrerTablas = (elegidosPagina, modo) => {
        // Misma búsqueda de tablas que capturarDatosDeTabla
        const tablaDespuesDe = (condicion) => {
            for (const tabla of Array.from(document.querySelectorAll('table'))) {
                if (!condicion(tabla.textContent || '')) continue;
                let sig = tabla.nextElementSibling;
                while (sig) {
                    if (sig.tagName === 'TABLE' &&
                        sig.textContent.includes('Período') &&
                        sig.textContent.includes('Importe')) {
                        return sig;
                    }
                    sig = sig.nextElementSibling;
                }
            }
            return null;
        };

        const tablas = {
            obligaciones: tablaDespuesDe(t => t.includes('OBLIGACIONES') && !t.includes('INTERESES')),
            intereses: tablaDespuesDe(t => t.includes('DIFERENCIAS E INTERESES') || t.includes('INTERESES'))
        };

        const quiero = new Set(elegidosPagina.map(e => `${e.tipo}|${e.periodo}`));
        const encontrados = new Set();
        const sobran = [];   // tildadas que no se eligieron
        const faltan = [];   // elegidas que no están tildadas

        // Filas con casilla de cada tabla, con su período
        const filasDe = (tipo) => {
            const tabla = tablas[tipo];
            if (!tabla) return [];
            return Array.from(tabla.querySelectorAll('tr'))
                .map(fila => ({ fila, checkbox: fila.querySelector('input[type="checkbox"]') }))
                .filter(x => x.checkbox && x.fila.querySelector('td'))
                .map(x => ({ ...x, periodo: x.fila.querySelector('td').textContent.trim() }));
        };

        // Dos vueltas al ajustar: primero destildar lo que sobra, después tildar lo
        // elegido. Se lee .checked justo antes de cada clic porque ARCA puede
        // cambiar otras filas al reaccionar a un clic.
        const vueltas = modo === 'ajustar' ? ['destildar', 'tildar'] : ['mirar'];
        for (const vuelta of vueltas) {
            for (const tipo of ['obligaciones', 'intereses']) {
                for (const { checkbox, periodo } of filasDe(tipo)) {
                    const clave = `${tipo}|${periodo}`;
                    const debeEstar = quiero.has(clave);
                    if (debeEstar) encontrados.add(clave);

                    if (vuelta === 'destildar' && !debeEstar && checkbox.checked) checkbox.click();
                    else if (vuelta === 'tildar' && debeEstar && !checkbox.checked) checkbox.click();
                    else if (vuelta === 'mirar') {
                        if (debeEstar && !checkbox.checked) faltan.push(`${periodo} (${tipo})`);
                        if (!debeEstar && checkbox.checked) sobran.push(`${periodo} (${tipo})`);
                    }
                }
            }
        }

        const noEncontrados = elegidosPagina
            .filter(e => !encontrados.has(`${e.tipo}|${e.periodo}`))
            .map(e => `${e.periodo} (${e.tipo})`);

        return {
            hayObligaciones: !!tablas.obligaciones,
            hayIntereses: !!tablas.intereses,
            noEncontrados,
            faltan,
            sobran
        };
    };

    const ajuste = await page.evaluate(recorrerTablas, elegidos, 'ajustar');

    if (!ajuste.hayObligaciones && !ajuste.hayIntereses) {
        throw new Error(`No se encontró la tabla de ${tipoTabla}`);
    }
    if (ajuste.noEncontrados.length > 0) {
        throw new Error(`No se encontraron en ARCA: ${ajuste.noEncontrados.join(', ')}`);
    }

    // Esperar a que ARCA procese los clics y controlar el estado final
    await new Promise(resolve => setTimeout(resolve, 1000));
    const control = await page.evaluate(recorrerTablas, elegidos, 'controlar');

    if (control.faltan.length > 0 || control.sobran.length > 0) {
        const partes = [];
        if (control.faltan.length) partes.push(`quedaron sin tildar: ${control.faltan.join(', ')}`);
        if (control.sobran.length) partes.push(`quedaron tildados sin elegirlos: ${control.sobran.join(', ')}`);
        throw new Error(`La selección en ARCA no coincide con la elegida (${partes.join('; ')}). No se generó el VEP.`);
    }

    console.log(`  ✅ Selección controlada en ARCA: ${elegidos.map(e => `${e.periodo} (${e.tipo})`).join(', ')}`);
}

/**
 * Habilita el botón de "Generar VEP" correspondiente según el tipo de tabla
 * @param {Object} page - Página de Puppeteer
 * @param {string} tipoTabla - Tipo de tabla ('MONOTRIBUTO' o 'PROVINCIAL')
 */
async function habilitarBoton(page, tipoTabla) {
    console.log(`  → Habilitando botón para tipo: ${tipoTabla}...`);

    const resultado = await page.evaluate((tipo) => {
        if (tipo === 'MONOTRIBUTO') {
            // Habilitar botón GenerarVEP (en divAM)
            const boton = document.getElementById('GenerarVEP');
            if (boton) {
                boton.setAttribute('haydeuda', '1');
                boton.style.display = 'block';
                return { boton: 'GenerarVEP', habilitado: true };
            }
            return { boton: 'GenerarVEP', habilitado: false };

        } else if (tipo === 'PROVINCIAL') {
            // Habilitar botón GenerarVEPAlone (en divPROV)
            const boton = document.getElementById('GenerarVEPAlone');
            if (boton) {
                boton.style.display = 'block';
                return { boton: 'GenerarVEPAlone', habilitado: true };
            }
            return { boton: 'GenerarVEPAlone', habilitado: false };
        }

        return { boton: 'ninguno', habilitado: false };
    }, tipoTabla);

    if (resultado.habilitado) {
        console.log(`  ✅ Botón ${resultado.boton} habilitado correctamente`);
    } else {
        console.log(`  ⚠️ No se pudo habilitar el botón ${resultado.boton}`);
    }
}

module.exports = { ejecutar };
