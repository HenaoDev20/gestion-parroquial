import { api } from './api.js';
import { iniciarAdministracionCursillos } from './cursillos.admin.js';
import { iniciarInscripcionesBautismo } from './bautismo.inscripciones.admin.js';
import { iniciarInscripcionesPrimeraComunion } from './primera-comunion.inscripciones.admin.js';
import { iniciarInscripcionesConfirmacion } from './confirmacion.inscripciones.admin.js';
import { iniciarInscripcionesMatrimonio } from './matrimonio.inscripciones.admin.js';
import { iniciarSesionAdministracion } from './cursillo.admin.sesion.js';

const configuraciones = {
    BAUTISMO: iniciarInscripcionesBautismo,
    PRIMERA_COMUNION: iniciarInscripcionesPrimeraComunion,
    CONFIRMACION: iniciarInscripcionesConfirmacion,
    MATRIMONIO: iniciarInscripcionesMatrimonio
};
const codigo = document.body.dataset.cursillo;
if (Object.hasOwn(configuraciones, codigo)) {
    const verificar = iniciarSesionAdministracion(api, {
        iniciarGrupos: iniciarAdministracionCursillos,
        iniciarInscripciones: configuraciones[codigo]
    });
    void verificar();
}
