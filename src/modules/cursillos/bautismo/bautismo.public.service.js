import { AppError } from '../../../shared/errors/AppError.js';

export class BautismoPublicService {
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
        const bautismo = catalogo.find(c => c.codigo === 'BAUTISMO');
        if (!bautismo) throw new AppError('Bautismo no está disponible', 404, 'NOT_FOUND');
        return bautismo;
    }

    async grupos() {
        return this.cursillos.listarGruposAbiertos(this.parroquia(), 'BAUTISMO');
    }

    async inscribir(body) {
        return this.obtenerInscripciones().inscribirVisitante(this.parroquia(), body);
    }
}
