// Etiquetas de presentación; los códigos enviados a la API no se modifican.
export function etiquetaEstadoInscripcion(estado) {
    const etiquetas = {
        PENDIENTE_APROBACION: 'Pendiente de aprobación',
        PENDIENTE_DOCUMENTOS: 'Pendiente de documentos (estado anterior)',
        EN_REVISION: 'En revisión',
        APROBADA: 'Aprobada',
        RECHAZADA: 'Rechazada',
        CANCELADA: 'Cancelada'
    };
    return Object.hasOwn(etiquetas, estado) ? etiquetas[estado] : estado;
}
