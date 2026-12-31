import { AppError } from '../../../shared/errors/AppError.js';

function invalido(campo, mensaje) {
    throw new AppError(`${campo}: ${mensaje}`, 400, 'VALIDATION_ERROR');
}

function texto(valor, campo, minimo, maximo) {
    if (typeof valor !== 'string') invalido(campo, 'es obligatorio');
    const limpio = valor.trim();
    if ([...limpio].length < minimo || [...limpio].length > maximo || /[\x00-\x1f\x7f]/.test(limpio)) {
        invalido(campo, `ingresa texto de ${minimo} a ${maximo} caracteres`);
    }
    return limpio;
}

function nombre(valor, campo) {
    const limpio = texto(valor, campo, 2, 100);
    if (!/^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u.test(limpio)) {
        invalido(campo, 'ingresa un nombre válido');
    }
    return limpio;
}

function digitos(valor, campo, patron, mensaje) {
    if (typeof valor !== 'string' || !patron.test(valor.trim())) invalido(campo, mensaje);
    return valor.trim();
}

function correo(valor, campo) {
    const limpio = texto(valor, campo, 3, 254);
    if (limpio.length > 254 || !/^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(limpio)) {
        invalido(campo, 'ingresa un correo válido');
    }
    return limpio;
}

function fecha(valor) {
    if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor) || valor.startsWith('0000-')) {
        invalido('fechaProbableBoda', 'usa una fecha válida YYYY-MM-DD');
    }
    const resultado = new Date(`${valor}T00:00:00.000Z`);
    if (!Number.isFinite(resultado.getTime()) || resultado.toISOString().slice(0, 10) !== valor) {
        invalido('fechaProbableBoda', 'la fecha no existe');
    }
    // La comparación con fecha_fin del grupo corresponde al Service.
    return valor;
}

export function validarInscripcionMatrimonio(body) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        invalido('formulario', 'debe ser un objeto');
    }
    const tipoGrupo = typeof body.grupoId === 'number'
        || (typeof body.grupoId === 'string' && /^\d+$/.test(body.grupoId));
    const grupoId = tipoGrupo ? Number(body.grupoId) : NaN;
    if (!Number.isSafeInteger(grupoId) || grupoId < 1) invalido('grupoId', 'selecciona un grupo válido');
    if (!Array.isArray(body.contrayentes) || body.contrayentes.length !== 2) {
        invalido('contrayentes', 'registra exactamente dos personas');
    }
    // Array.from también valida posiciones vacías de un array disperso.
    const contrayentes = Array.from(body.contrayentes, (persona, indice) => {
        const campo = `contrayente ${indice + 1}`;
        if (!persona || typeof persona !== 'object' || Array.isArray(persona)) {
            invalido(campo, 'completa los datos de la persona');
        }
        return {
            posicion: indice + 1,
            nombreCompleto: nombre(persona.nombreCompleto, `${campo}, nombreCompleto`),
            cedula: digitos(persona.cedula, `${campo}, cedula`, /^[0-9]{6,10}$/, 'usa entre 6 y 10 dígitos, sin puntos ni espacios'),
            celular: digitos(persona.celular, `${campo}, celular`, /^3[0-9]{9}$/, 'usa 10 dígitos que comiencen por 3'),
            correo: correo(persona.correo, `${campo}, correo`)
        };
    });
    if (contrayentes[0].cedula === contrayentes[1].cedula) {
        invalido('contrayentes', 'las cédulas deben ser distintas');
    }
    return {
        grupoId,
        fechaProbableBoda: fecha(body.fechaProbableBoda),
        parroquiaBoda: texto(body.parroquiaBoda, 'parroquiaBoda', 2, 150),
        contrayentes
    };
}
