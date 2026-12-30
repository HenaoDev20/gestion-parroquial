import { AppError } from '../../../shared/errors/AppError.js';

export class ConfirmacionPublicService {
    constructor(obtenerInscripciones, obtenerParroquia = () => process.env.PUBLIC_PARROQUIA_ID, cursillosService = null) {
        this.obtenerInscripciones = obtenerInscripciones;
        this.obtenerParroquia = obtenerParroquia;
        this.cursillos = cursillosService;
    }

    parroquia() {
        const valor = this.obtenerParroquia();
        if (typeof valor !== 'string' || !/^\d+$/.test(valor)
            || !Number.isSafeInteger(Number(valor)) || Number(valor) < 1) {
            throw new AppError('La parroquia pública no está configurada', 503, 'PUBLIC_PARROQUIA_NOT_CONFIGURED');
        }
        return Number(valor);
    }

    async oferta() {
        const catalogo = await this.cursillos.listarCatalogo(this.parroquia());
        const cursillo = catalogo.find(c => c.codigo === 'CONFIRMACION');
        if (!cursillo) throw new AppError('Confirmación no está disponible', 404, 'NOT_FOUND');
        return cursillo;
    }

    async grupos() {
        return this.cursillos.listarGruposAbiertos(this.parroquia(), 'CONFIRMACION');
    }

    async inscribir(body) {
        // Conservar la preparación del formulario antes de resolver la parroquia.
        const inscripciones = this.obtenerInscripciones();
        return inscripciones.inscribirVisitante(this.parroquia(), body);
    }
}
