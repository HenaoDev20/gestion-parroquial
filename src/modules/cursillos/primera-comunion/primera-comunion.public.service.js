import { AppError } from '../../../shared/errors/AppError.js';

export class PrimeraComunionPublicService {
    constructor(cursillosService, obtenerParroquia = () => process.env.PUBLIC_PARROQUIA_ID) {
        this.cursillos = cursillosService;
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
        const cursillo = catalogo.find(c => c.codigo === 'PRIMERA_COMUNION');
        if (!cursillo) throw new AppError('Primera Comunión no está disponible', 404, 'NOT_FOUND');
        return cursillo;
    }

    async grupos() {
        return this.cursillos.listarGruposAbiertos(this.parroquia(), 'PRIMERA_COMUNION');
    }
}
