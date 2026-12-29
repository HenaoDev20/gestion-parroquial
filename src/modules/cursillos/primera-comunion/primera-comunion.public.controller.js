export class PrimeraComunionPublicController {
    constructor(service) { this.service = service; }

    oferta = async (_req, res) => res.json({
        success: true, data: await this.service.oferta(), message: 'Cursillo de Primera Comunión', errors: []
    });

    grupos = async (_req, res) => res.json({
        success: true, data: await this.service.grupos(), message: 'Grupos abiertos de Primera Comunión', errors: []
    });
}
