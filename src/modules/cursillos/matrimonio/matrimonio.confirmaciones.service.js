import { randomUUID } from 'node:crypto';

export class MatrimonioConfirmacionesService {
    constructor(repository, correo) {
        this.repository = repository;
        this.correo = correo;
    }

    // Se ejecutará con el client de la transacción de aprobación.
    async registrar(client, parroquiaId, inscripcionId) {
        return this.repository.crearConfirmaciones(client, parroquiaId, inscripcionId);
    }

    // Se invocará después del COMMIT. Cada resultado identifica la posición,
    // sin devolver direcciones de correo, documentos ni mensajes internos SMTP.
    async enviarPendientes(parroquiaId, inscripcionId) {
        let actuales;
        try {
            actuales = await this.repository.obtenerConfirmaciones(parroquiaId, inscripcionId);
        } catch {
            return [1, 2].map(posicion => ({ posicion, estado: 'CONSULTAR', errorCodigo: 'CONFIRMATION_STATUS_UNAVAILABLE' }));
        }
        const resultados = [];
        for (const posicion of [1, 2]) {
            const actual = actuales.find(n => n.posicion === posicion);
            const resultado = actual ? await this.#enviar(parroquiaId, actual) : { estado: 'NO_PROGRAMADA' };
            resultados.push({ posicion, ...resultado });
        }
        return resultados;
    }

    async #enviar(parroquiaId, actual) {
        if (actual.estado !== 'PENDIENTE') return { estado: actual.estado };
        try {
            const datos = await this.repository.obtenerDatosConfirmacion(parroquiaId, actual.id);
            if (!datos) return { estado: 'PENDIENTE', errorCodigo: 'CONFIRMATION_DATA_UNAVAILABLE' };
            const token = randomUUID();
            const intento = await this.repository.iniciarIntento(parroquiaId, actual.id, token);
            if (!intento) return { estado: 'CONSULTAR', errorCodigo: 'CONFIRMATION_NOT_CLAIMED' };
            let resultado;
            try {
                resultado = await this.correo.enviarConfirmacion(datos);
            } catch {
                resultado = { estado: 'INCIERTA', errorCodigo: 'SEND_UNKNOWN_RESULT' };
            }
            if (!['ENVIADA', 'FALLIDA', 'INCIERTA'].includes(resultado?.estado)) {
                resultado = { estado: 'INCIERTA', errorCodigo: 'SEND_UNKNOWN_RESULT' };
            }
            const guardado = await this.repository.finalizarIntento(parroquiaId, actual.id, token, resultado);
            if (!guardado) return { estado: 'CONSULTAR', errorCodigo: 'CONFIRMATION_RESULT_NOT_SAVED' };
            return { estado: guardado.estado, ...(guardado.error_codigo ? { errorCodigo: guardado.error_codigo } : {}) };
        } catch {
            // Un fallo de un destinatario no impide procesar el otro.
            return { estado: 'CONSULTAR', errorCodigo: 'CONFIRMATION_STATUS_UNAVAILABLE' };
        }
    }
}
