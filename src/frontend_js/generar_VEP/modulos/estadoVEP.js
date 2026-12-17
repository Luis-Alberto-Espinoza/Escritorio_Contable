/**
 * MÓDULO: Estado VEP
 * Maneja el estado centralizado de la aplicación VEP
 * Patrón Singleton para mantener un único estado global
 */

const EstadoVEP = {
    // Resultados de primera pasada
    procesadosAuto: [],
    requierenSeleccion: [],
    errores: [],

    // Selecciones del usuario
    periodosSeleccionados: {}, // { clienteId: [{ solapa, tipo, periodo }, ...] }
    clientesExcluidos: new Set(), // Set de clienteIds excluidos
    solapaActiva: {}, // { clienteId: 'AM' | 'PROV' } solapa que el usuario dejó abierta

    // Datos originales
    usuariosOriginales: [],
    visible: true, // bandera del lote: la segunda pasada usa la misma que la primera

    /**
     * Inicializa el estado con los resultados del backend
     * @param {Object} resultados - Resultados agrupados del backend
     */
    setResultados(resultados) {
        this.procesadosAuto = resultados.procesadosAuto || [];
        this.requierenSeleccion = resultados.requierenSeleccion || [];
        this.errores = resultados.errores || [];

        console.log('📊 Estado actualizado:', {
            procesadosAuto: this.procesadosAuto.length,
            requierenSeleccion: this.requierenSeleccion.length,
            errores: this.errores.length
        });
    },

    /**
     * Agrega un período seleccionado para un cliente.
     * La selección se guarda por (solapa, tipo, período): cada solapa de ARCA
     * (AM / PROV) y cada tabla (OBLIGACIONES / INTERESES) son independientes
     * aunque compartan períodos.
     * @param {string} clienteId - ID del cliente
     * @param {string} periodo - Período seleccionado
     * @param {string} tipo - 'obligaciones' | 'intereses'
     * @param {string} solapa - 'AM' | 'PROV'
     */
    agregarSeleccionPeriodo(clienteId, periodo, tipo = 'obligaciones', solapa = 'AM') {
        if (!this.periodosSeleccionados[clienteId]) {
            this.periodosSeleccionados[clienteId] = [];
        }

        const yaEsta = this.periodosSeleccionados[clienteId].some(
            p => p.periodo === periodo && p.tipo === tipo && p.solapa === solapa
        );
        if (!yaEsta) {
            this.periodosSeleccionados[clienteId].push({ solapa, tipo, periodo });
        }
    },

    /**
     * Quita un período seleccionado de un cliente (por solapa y tipo).
     * @param {string} clienteId - ID del cliente
     * @param {string} periodo - Período a quitar
     * @param {string} tipo - 'obligaciones' | 'intereses'
     * @param {string} solapa - 'AM' | 'PROV'
     */
    quitarSeleccionPeriodo(clienteId, periodo, tipo = 'obligaciones', solapa = 'AM') {
        if (this.periodosSeleccionados[clienteId]) {
            this.periodosSeleccionados[clienteId] = this.periodosSeleccionados[clienteId]
                .filter(p => !(p.periodo === periodo && p.tipo === tipo && p.solapa === solapa));

            // Si no quedan períodos, eliminar la entrada
            if (this.periodosSeleccionados[clienteId].length === 0) {
                delete this.periodosSeleccionados[clienteId];
            }
        }
    },

    /**
     * Indica si un período de una tabla específica está seleccionado.
     * @param {string} clienteId - ID del cliente
     * @param {string} periodo - Período
     * @param {string} tipo - 'obligaciones' | 'intereses'
     * @param {string} solapa - 'AM' | 'PROV'
     * @returns {boolean}
     */
    estaPeriodoSeleccionado(clienteId, periodo, tipo, solapa = 'AM') {
        const sel = this.periodosSeleccionados[clienteId] || [];
        return sel.some(p => p.periodo === periodo && p.tipo === tipo && p.solapa === solapa);
    },

    /**
     * Cuántos períodos tiene tildados un cliente en una solapa (para el título de la solapa).
     * @param {string} clienteId - ID del cliente
     * @param {string} solapa - 'AM' | 'PROV'
     * @returns {number}
     */
    contarSeleccionadosSolapa(clienteId, solapa) {
        const sel = this.periodosSeleccionados[clienteId] || [];
        return sel.filter(p => p.solapa === solapa).length;
    },

    /**
     * Excluye un cliente del procesamiento
     * @param {string} clienteId - ID del cliente
     */
    excluirCliente(clienteId) {
        this.clientesExcluidos.add(clienteId);
        console.log(`🚫 Cliente ${clienteId} excluido`);
    },

    /**
     * Incluye un cliente previamente excluido
     * @param {string} clienteId - ID del cliente
     */
    incluirCliente(clienteId) {
        this.clientesExcluidos.delete(clienteId);
        console.log(`✅ Cliente ${clienteId} incluido`);
    },

    /**
     * Verifica si un cliente está excluido
     * @param {string} clienteId - ID del cliente
     * @returns {boolean}
     */
    estaExcluido(clienteId) {
        return this.clientesExcluidos.has(clienteId);
    },

    /**
     * Obtiene los períodos seleccionados de un cliente con su solapa y tabla.
     * El backend necesita las dos para tildar en ARCA la casilla correcta.
     * @param {string} clienteId - ID del cliente
     * @returns {Array<{solapa: string, tipo: string, periodo: string}>}
     */
    obtenerPeriodosCliente(clienteId) {
        const sel = this.periodosSeleccionados[clienteId] || [];
        return sel.map(p => ({ solapa: p.solapa, tipo: p.tipo, periodo: p.periodo }));
    },

    /**
     * Recopila todos los clientes con períodos seleccionados
     * @returns {Object} Objeto { clienteId: [{ solapa, tipo, periodo }], ... }
     */
    recopilarSelecciones() {
        const selecciones = {};

        for (const cliente of this.requierenSeleccion) {
            const clienteId = cliente.usuario.id;

            // Solo incluir clientes NO excluidos
            if (!this.estaExcluido(clienteId)) {
                const periodos = this.obtenerPeriodosCliente(clienteId);

                if (periodos.length > 0) {
                    selecciones[clienteId] = periodos;
                }
            }
        }

        console.log('📋 Selecciones recopiladas:', selecciones);
        return selecciones;
    },

    /**
     * Valida que las selecciones sean correctas
     * @returns {Object} { valido: boolean, mensaje: string }
     */
    validarSelecciones() {
        const clientesNoExcluidos = this.requierenSeleccion.filter(
            c => !this.estaExcluido(c.usuario.id)
        );

        const clientesSinPeriodos = clientesNoExcluidos.filter(
            c => !this.periodosSeleccionados[c.usuario.id] ||
                 this.periodosSeleccionados[c.usuario.id].length === 0
        );

        if (clientesSinPeriodos.length > 0) {
            const nombres = clientesSinPeriodos.map(c => c.usuario.nombre).join(', ');
            return {
                valido: false,
                mensaje: `Los siguientes clientes no tienen períodos seleccionados: ${nombres}`
            };
        }

        return { valido: true, mensaje: 'Selecciones válidas' };
    },

    /**
     * Resetea el estado completo
     */
    reset() {
        this.procesadosAuto = [];
        this.requierenSeleccion = [];
        this.errores = [];
        this.periodosSeleccionados = {};
        this.clientesExcluidos.clear();
        this.solapaActiva = {};
        this.usuariosOriginales = [];
        this.visible = true;

        console.log('🔄 Estado reseteado');
    },

    /**
     * Obtiene estadísticas del estado actual
     * @returns {Object}
     */
    obtenerEstadisticas() {
        return {
            totalProcesadosAuto: this.procesadosAuto.length,
            totalRequierenSeleccion: this.requierenSeleccion.length,
            totalErrores: this.errores.length,
            clientesConSeleccion: Object.keys(this.periodosSeleccionados).length,
            clientesExcluidos: this.clientesExcluidos.size
        };
    }
};

// Exportar como módulo ES6
export default EstadoVEP;
