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
    // Mantener documentos como texto, sin perder ceros iniciales.
    if (typeof valor !== 'string') invalido(campo, mensaje);
    const limpio = valor.trim();
    if (!patron.test(limpio)) invalido(campo, mensaje);
    return limpio;
}

function entero(valor, campo, minimo, maximo = Number.MAX_SAFE_INTEGER) {
    const tipoValido = typeof valor === 'number' || (typeof valor === 'string' && /^\d+$/.test(valor));
    const numero = tipoValido ? Number(valor) : NaN;
    if (!Number.isSafeInteger(numero) || numero < minimo || numero > maximo) {
        invalido(campo, `ingresa un entero entre ${minimo} y ${maximo}`);
    }
    return numero;
}

function fechaBautismo(valor, ahora) {
    if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor) || valor.startsWith('0000-')) {
        invalido('fechaBautismo', 'usa una fecha válida YYYY-MM-DD');
    }
    const fecha = new Date(`${valor}T00:00:00.000Z`);
    if (!Number.isFinite(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) {
        invalido('fechaBautismo', 'la fecha no existe');
    }
    const partes = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(ahora);
    const parte = tipo => partes.find(p => p.type === tipo).value;
    const hoy = `${parte('year')}-${parte('month')}-${parte('day')}`;
    if (valor >= hoy) invalido('fechaBautismo', 'debe ser anterior a hoy');
    return valor;
}

// Campos planos del futuro formulario. Se produce un único objeto padrino,
// sin agregar requisitos de padres/acudientes ni aceptar estado o identidad.
export function validarInscripcionConfirmacion(body, { ahora = new Date() } = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        invalido('formulario', 'debe ser un objeto');
    }
    const grupoId = entero(body.grupoId, 'grupoId', 1);
    const nombreConfirmando = nombre(body.nombreConfirmando, 'nombreConfirmando');
    if (!['TI', 'CC', 'NUIP'].includes(body.tipoDocumento)) {
        invalido('tipoDocumento', 'selecciona TI, CC o NUIP');
    }
    const numeroDocumento = digitos(body.numeroDocumento, 'numeroDocumento', /^[0-9]{7,10}$/,
        'usa entre 7 y 10 dígitos, sin puntos ni espacios');
    const edadDeclarada = entero(body.edadDeclarada, 'edadDeclarada', 10, 99);
    const bautismo = fechaBautismo(body.fechaBautismo, ahora);
    const parroquiaBautismo = texto(body.parroquiaBautismo, 'parroquiaBautismo', 2, 150);
    const celularContacto = digitos(body.celularContacto, 'celularContacto', /^3[0-9]{9}$/,
        'usa 10 dígitos que comiencen por 3');
    if (!['PADRINO', 'MADRINA'].includes(body.rolPadrino)) {
        invalido('rolPadrino', 'selecciona un padrino o una madrina');
    }
    const padrino = {
        rol: body.rolPadrino,
        nombreCompleto: nombre(body.nombrePadrino, 'nombrePadrino'),
        cedula: digitos(body.cedulaPadrino, 'cedulaPadrino', /^[0-9]{6,10}$/,
            'usa entre 6 y 10 dígitos, sin puntos ni espacios'),
        ciudadExpedicion: texto(body.ciudadExpedicion, 'ciudadExpedicion', 2, 100)
    };
    return { grupoId, nombreConfirmando, tipoDocumento: body.tipoDocumento,
        numeroDocumento, edadDeclarada, fechaBautismo: bautismo,
        parroquiaBautismo, celularContacto, padrino };
}
