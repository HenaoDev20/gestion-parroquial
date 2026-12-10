import { randomUUID } from 'node:crypto';

// El registro pertenece a la transacción de aprobación; SMTP ocurre después.
export class ConfirmacionesCursillosService {
    constructor(repository, correo) {
        this.repository = repository;
        this.correo = correo;
    }

    async registrar(client, parroquiaId, inscripcionId) {
        return this.repository.crearConfirmacion(client, parroquiaId, inscripcionId);
    }

    async enviarPendiente(parroquiaId, inscripcionId) {
        try {
            const actual = await this.repository.obtenerConfirmacion(parroquiaId, inscripcionId);
            if (!actual) return { estado: 'NO_PROGRAMADA' };
            if (actual.estado !== 'PENDIENTE') return { estado: actual.estado };
            const datos = await this.repository.obtenerDatosConfirmacion(parroquiaId, inscripcionId);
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
            // No anunciar entrega si falla la persistencia del resultado.
            // ENVIANDO interrumpido queda para revisión, sin reenvío automático.
            return { estado: 'CONSULTAR', errorCodigo: 'CONFIRMATION_STATUS_UNAVAILABLE' };
        }
    }
}
