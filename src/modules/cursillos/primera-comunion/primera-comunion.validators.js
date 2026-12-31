import { AppError } from '../../../shared/errors/AppError.js';

function invalido(campo, mensaje) {
    throw new AppError(`${campo}: ${mensaje}`, 400, 'VALIDATION_ERROR');
}

function texto(valor, campo, minimo, maximo) {
    if (typeof valor !== 'string') invalido(campo, 'es obligatorio');
    const limpio = valor.trim();
    if ([...limpio].length < minimo || [...limpio].length > maximo || /[\r\n\x00-\x1f\x7f]/.test(limpio)) {
        invalido(campo, `ingresa texto de ${minimo} a ${maximo} caracteres`);
    }
    return limpio;
}

function nombre(valor, campo, minimo = 2, maximo = 40) {
    const limpio = texto(valor, campo, minimo, maximo);
    if (!/^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u.test(limpio)) {
        invalido(campo, 'ingresa un nombre válido');
    }
    return limpio;
}

function nombreOpcional(valor, campo) {
    return valor == null || (typeof valor === 'string' && valor.trim() === '')
        ? null : nombre(valor, campo);
}

function documento(valor, campo, patron, mensaje) {
    // Nunca convertir identificaciones a número: conservar los ceros iniciales.
    if (typeof valor !== 'string') invalido(campo, mensaje);
    const limpio = valor.trim().toUpperCase();
    if (!patron.test(limpio)) invalido(campo, mensaje);
    return limpio;
}

function nacimiento(valor, ahora) {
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

// Entrada plana para el futuro formulario. La salida coincide con el Repository
// antes del cifrado; no acepta estado, parroquia, radicado ni identidad del cliente.
export function validarInscripcionPrimeraComunion(body, { ahora = new Date() } = {}) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        invalido('formulario', 'debe ser un objeto');
    }
    const tipoId = typeof body.grupoId === 'number'
        || (typeof body.grupoId === 'string' && /^\d+$/.test(body.grupoId));
    const grupoId = tipoId ? Number(body.grupoId) : NaN;
    if (!Number.isSafeInteger(grupoId) || grupoId < 1) invalido('grupoId', 'selecciona un grupo válido');
    const primerNombreNino = nombre(body.primerNombreNino, 'primerNombreNino');
    const segundoNombreNino = nombreOpcional(body.segundoNombreNino, 'segundoNombreNino');
    const primerApellidoNino = nombre(body.primerApellidoNino, 'primerApellidoNino');
    const segundoApellidoNino = nombreOpcional(body.segundoApellidoNino, 'segundoApellidoNino');
    const documentoNino = documento(body.documentoNino, 'documentoNino', /^[A-Z0-9]{8,12}$/,
        'usa entre 8 y 12 caracteres alfanuméricos, sin puntos ni guiones');
    if (!['M', 'F'].includes(body.sexoNino)) invalido('sexoNino', 'selecciona M o F');
    const fechaNacimiento = nacimiento(body.fechaNacimiento, ahora);
    const parroquiaBautismo = texto(body.parroquiaBautismo, 'parroquiaBautismo', 1, 120);
    const ciudadDeptoBautismo = texto(body.ciudadDeptoBautismo, 'ciudadDeptoBautismo', 1, 120);
    // Formato provisional del diccionario: fijo local de 7 dígitos o celular
    // colombiano de 10 iniciado en 3. No añadir indicativos por inferencia.
    const telefonoContacto = documento(body.telefonoContacto, 'telefonoContacto', /^(?:[0-9]{7}|3[0-9]{9})$/,
        'usa un fijo de 7 dígitos o un celular de 10 dígitos que comience por 3');

    const progenitores = [];
    for (const prefijo of ['padre', 'madre']) {
        const sufijos = ['Nombre', 'Documento', 'ExpedicionDocumento'];
        const incluido = sufijos.some(sufijo => {
            const valor = body[prefijo + sufijo];
            return valor != null && (typeof valor !== 'string' || valor.trim() !== '');
        });
        if (!incluido) continue;
        progenitores.push({
            rol: prefijo.toUpperCase(),
            nombreCompleto: nombre(body[prefijo + 'Nombre'], prefijo + 'Nombre', 3, 120),
            documento: documento(body[prefijo + 'Documento'], prefijo + 'Documento', /^[0-9]{6,11}$/,
                'usa entre 6 y 11 dígitos, sin puntos ni espacios'),
            expedicionDocumento: texto(body[prefijo + 'ExpedicionDocumento'], prefijo + 'ExpedicionDocumento', 3, 80)
        });
    }
    if (!progenitores.length) invalido('progenitores', 'registra al menos un padre o madre completo');

    return { grupoId, primerNombreNino, segundoNombreNino, primerApellidoNino, segundoApellidoNino,
        documentoNino, sexoNino: body.sexoNino, fechaNacimiento, parroquiaBautismo,
        ciudadDeptoBautismo, telefonoContacto, progenitores };
}
