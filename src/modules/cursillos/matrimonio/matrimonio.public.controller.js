export class MatrimonioPublicController {
    constructor(service) {
        this.service = service;
    }

    oferta = async (_req, res) => res.json({
        success: true, data: await this.service.oferta(), message: 'Cursillo de Matrimonio', errors: []
    });

    grupos = async (_req, res) => res.json({
        success: true, data: await this.service.grupos(), message: 'Grupos abiertos de Matrimonio', errors: []
    });

    inscribir = async (req, res) => {
        // El Service público resuelve la parroquia; no usa sesión, Body ni
        // query para conceder identidad o permisos administrativos.
        const resultado = await this.service.inscribir(req.body);
        return res.status(201).json({
            success: true,
            data: {
                id: resultado.id,
                grupoId: resultado.grupoId,
                radicado: resultado.radicado,
                estado: resultado.estado
            },
            message: 'Inscripción al cursillo de Matrimonio registrada',
            errors: []
        });
    };
}
