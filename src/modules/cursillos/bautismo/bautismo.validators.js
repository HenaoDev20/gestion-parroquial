import { AppError } from '../../../shared/errors/AppError.js';

export function validarCorreoContacto(valor) {
    if (typeof valor !== 'string') invalido('correoContacto', 'ingresa un correo válido');
    const correo = valor.trim();
    if (correo.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) {
        invalido('correoContacto', 'ingresa un correo válido');
    }
    return correo;
}

function invalido(campo, mensaje) {
    throw new AppError(`${campo}: ${mensaje}`, 400, 'VALIDATION_ERROR');
}

function texto(valor, campo, maximo, minimo = 1) {
    if (typeof valor !== 'string') invalido(campo, 'es obligatorio');
    const limpio = valor.trim();
    if ([...limpio].length < minimo || [...limpio].length > maximo) {
        invalido(campo, `debe tener entre ${minimo} y ${maximo} caracteres`);
    }
    return limpio;
}

function nombre(valor, campo) {
    const limpio = texto(valor, campo, 100, 2);
    if (!/^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u.test(limpio)) {
        invalido(campo, 'ingresa nombres y apellidos válidos');
    }
    return limpio;
}

function digitos(valor, campo, patron, mensaje) {
    // Son identificadores de texto; no convertirlos a número.
    if (typeof valor !== 'string' || !patron.test(valor)) invalido(campo, mensaje);
    return valor;
}

function fechaNacimiento(valor, ahora) {
    if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor) || valor.startsWith('0000-')) {
        invalido('fechaNacimiento', 'usa una fecha válida YYYY-MM-DD');
    }
    const fecha = new Date(`${valor}T00:00:00.000Z`);
    if (!Number.isFinite(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) {
        invalido('fechaNacimiento', 'la fecha no existe');
    }
    const partes = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(ahora);
    const parte = tipo => partes.find(p => p.type === tipo).value;
    const hoy = `${parte('year')}-${parte('month')}-${parte('day')}`;
    if (valor >= hoy) invalido('fechaNacimiento', 'debe ser anterior a hoy');
    return valor;
}

// Contrato de entrada: campos planos con los nombres de bautismo.html,
// más grupoId al confirmar. No recibe parroquia, usuario, radicado ni estado.
// Retorna una estructura nueva, sin modificar el Body original.
export function validarInscripcionBautismo(body, { ahora = new Date() } = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        invalido('formulario', 'debe ser un objeto');
    }
    const tipoIdValido = typeof body.grupoId === 'number'
        || (typeof body.grupoId === 'string' && /^\d+$/.test(body.grupoId));
    const grupoId = tipoIdValido ? Number(body.grupoId) : NaN;
    if (!Number.isSafeInteger(grupoId) || grupoId < 1) invalido('grupoId', 'selecciona un grupo válido');

    const nombreNino = nombre(body.nombreNino, 'nombreNino');
    const nuip = digitos(body.nuip, 'nuip', /^[0-9]{10,11}$/, 'debe contener entre 10 y 11 dígitos');
    if (!['M', 'F'].includes(body.sexo)) invalido('sexo', 'selecciona M o F');
    const nacimiento = fechaNacimiento(body.fechaNacimiento, ahora);

    const familiares = [];
    for (const prefijo of ['padre', 'madre', 'padrino', 'madrina']) {
        const progenitor = ['padre', 'madre'].includes(prefijo);
        const sufijos = progenitor
            ? ['Nombre', 'Cedula', 'Ciudad', 'Celular', 'EstadoCivil']
            : ['Nombre', 'Cedula', 'EstadoCivil'];
        const incluido = sufijos.some(sufijo => {
            const valor = body[prefijo + sufijo];
            return valor != null && (typeof valor !== 'string' || valor.trim() !== '');
        });
        if (!incluido) continue;

        familiares.push({
            rol: prefijo.toUpperCase(),
            nombreCompleto: nombre(body[prefijo + 'Nombre'], prefijo + 'Nombre'),
            cedula: digitos(body[prefijo + 'Cedula'], prefijo + 'Cedula', /^[0-9]{6,10}$/, 'debe contener entre 6 y 10 dígitos'),
            ciudadExpedicion: progenitor ? texto(body[prefijo + 'Ciudad'], prefijo + 'Ciudad', 80) : null,
            celular: progenitor ? digitos(body[prefijo + 'Celular'], prefijo + 'Celular', /^3[0-9]{9}$/, 'debe contener 10 dígitos e iniciar por 3') : null,
            // Texto mientras se acuerda un catálogo parroquial de opciones.
            estadoCivil: texto(body[prefijo + 'EstadoCivil'], prefijo + 'EstadoCivil', 30)
        });
    }
    if (!familiares.some(f => ['PADRE', 'MADRE'].includes(f.rol))) {
        invalido('progenitores', 'registra al menos un padre o madre con datos completos');
    }
    if (!familiares.some(f => ['PADRINO', 'MADRINA'].includes(f.rol))) {
        invalido('padrinos', 'registra al menos un padrino o madrina con datos completos');
    }

    return { grupoId, nombreNino, nuip, sexo: body.sexo, fechaNacimiento: nacimiento, familiares };
}
