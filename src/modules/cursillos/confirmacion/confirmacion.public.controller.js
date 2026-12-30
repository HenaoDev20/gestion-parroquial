export class ConfirmacionPublicController {
    constructor(service) {
        this.service = service;
    }

    oferta = async (_req, res) => res.json({
        success: true, data: await this.service.oferta(), message: 'Cursillo de Confirmación', errors: []
    });

    grupos = async (_req, res) => res.json({
        success: true, data: await this.service.grupos(), message: 'Grupos abiertos de Confirmación', errors: []
    });

    inscribir = async (req, res) => {
        const resultado = await this.service.inscribir(req.body);
        return res.status(201).json({
            success: true,
            data: {
                id: resultado.id,
                grupoId: resultado.grupoId,
                radicado: resultado.radicado,
                estado: resultado.estado
            },
            message: 'Inscripción al cursillo de Confirmación registrada',
            errors: []
        });
    };
}
