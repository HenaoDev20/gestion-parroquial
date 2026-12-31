import { AppError } from '../../../shared/errors/AppError.js';

export class MatrimonioPublicService {
    constructor(cursillosService, obtenerInscripciones, obtenerParroquia = () => process.env.PUBLIC_PARROQUIA_ID) {
        this.cursillos = cursillosService;
        this.obtenerInscripciones = obtenerInscripciones;
        this.obtenerParroquia = obtenerParroquia;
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
        const cursillo = catalogo.find(c => c.codigo === 'MATRIMONIO');
        if (!cursillo) throw new AppError('Matrimonio no está disponible', 404, 'NOT_FOUND');
        return cursillo;
    }

    async grupos() {
        return this.cursillos.listarGruposAbiertos(this.parroquia(), 'MATRIMONIO');
    }

    async inscribir(body) {
        const parroquiaId = this.parroquia();
        // La inicialización del cifrado se reserva al registro. El Service
        // existente valida la pareja y toma su primer correo como contacto.
        return this.obtenerInscripciones().inscribirVisitante(parroquiaId, body);
    }
}
