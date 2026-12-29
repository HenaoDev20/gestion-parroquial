import { AppError } from '../../../shared/errors/AppError.js';
import { validarInscripcionPrimeraComunion } from './primera-comunion.validators.js';

const ESTADOS_OCUPADOS = ['PENDIENTE_APROBACION', 'PENDIENTE_DOCUMENTOS', 'EN_REVISION', 'APROBADA'];

function identidad(valor) {
    const valido = typeof valor === 'number' || (typeof valor === 'string' && /^\d+$/.test(valor));
    const id = valido ? Number(valor) : NaN;
    if (!Number.isSafeInteger(id) || id < 1) throw new AppError('Identidad inválida', 401, 'UNAUTHORIZED');
    return id;
}

function correoContacto(valor) {
    if (typeof valor !== 'string') throw new AppError('Ingresa un correo de contacto válido', 400, 'VALIDATION_ERROR');
    const correo = valor.trim();
    if (correo.length > 254 || !/^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(correo)) {
        throw new AppError('Ingresa un correo de contacto válido', 400, 'VALIDATION_ERROR');
    }
    return correo;
}

function parroquiaAdministracion(user) {
    if (!user) throw new AppError('Inicia sesión para consultar inscripciones', 401, 'UNAUTHORIZED');
    if (!['secretaria', 'parroco'].includes(user.role)) {
        throw new AppError('No tienes permiso para consultar inscripciones', 403, 'FORBIDDEN');
    }
    return identidad(user.parroquiaId);
}

function entero(valor, campo, minimo = 1, maximo = Number.MAX_SAFE_INTEGER) {
    const valido = typeof valor === 'number' || (typeof valor === 'string' && /^\d+$/.test(valor));
    const numero = valido ? Number(valor) : NaN;
    if (!Number.isSafeInteger(numero) || numero < minimo || numero > maximo) {
        throw new AppError(`${campo} inválido`, 400, 'VALIDATION_ERROR');
    }
    return numero;
}

export class PrimeraComunionService {
    constructor(inscripcionesRepository, primeraComunionRepository, crypto, reloj = () => new Date(), confirmaciones = null) {
        this.inscripciones = inscripcionesRepository;
        this.primeraComunion = primeraComunionRepository;
        this.crypto = crypto;
        this.reloj = reloj;
        this.confirmaciones = confirmaciones;
    }

    async inscribir(user, body) {
        if (!user || !['feligrés', 'secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('Inicia sesión con un usuario válido', 401, 'UNAUTHORIZED');
        }
        return this.#registrar(identidad(user.parroquiaId), identidad(user.id), body, null);
    }

    async inscribirVisitante(parroquiaId, body) {
        // El contexto de parroquia debe proporcionarlo el servidor, no el Body.
        return this.#registrar(identidad(parroquiaId), null, body, correoContacto(body?.correoContacto));
    }

    async listarInscripcionesAdministracion(user, filtros = {}) {
        const parroquiaId = parroquiaAdministracion(user);
        if (!filtros || typeof filtros !== 'object' || Array.isArray(filtros)) {
            throw new AppError('Filtros inválidos', 400, 'VALIDATION_ERROR');
        }
        const grupoId = filtros.grupoId == null || filtros.grupoId === ''
            ? null : entero(filtros.grupoId, 'Grupo');
        let estado = null;
        if (filtros.estado != null && filtros.estado !== '') {
            if (typeof filtros.estado !== 'string') throw new AppError('Estado inválido', 400, 'VALIDATION_ERROR');
            estado = filtros.estado.trim().toUpperCase();
            if (![...ESTADOS_OCUPADOS, 'RECHAZADA', 'CANCELADA'].includes(estado)) {
                throw new AppError('Estado inválido', 400, 'VALIDATION_ERROR');
            }
        }
        const limite = entero(filtros.limite ?? 50, 'Límite', 1, 100);
        const offset = entero(filtros.offset ?? 0, 'Desplazamiento', 0);
        try {
            return await this.primeraComunion.listarInscripcionesAdministracion(parroquiaId, { grupoId, estado, limite, offset });
        } catch {
            throw new AppError('No se pudieron consultar las inscripciones', 500, 'ENROLLMENT_LIST_FAILED');
        }
    }

    async obtenerInscripcionAdministracion(user, inscripcionId) {
        const parroquiaId = parroquiaAdministracion(user);
        const id = entero(inscripcionId, 'Identificador de inscripción');
        let detalle;
        try {
            detalle = await this.primeraComunion.obtenerInscripcionAdministracion(parroquiaId, id);
        } catch {
            throw new AppError('No se pudo consultar el detalle de la inscripción', 500, 'ENROLLMENT_DETAIL_FAILED');
        }
        if (!detalle) throw new AppError('Inscripción no encontrada', 404, 'NOT_FOUND');
        if (!this.crypto || typeof this.crypto.descifrar !== 'function') {
            throw new AppError('La consulta del formulario no está configurada', 503, 'PRIMERA_COMUNION_NOT_CONFIGURED');
        }
        try {
            const contexto = `parroquia:${parroquiaId}:inscripcion:${id}`;
            const descifrar = (sobre, campo, version) => this.crypto.descifrar(sobre, `${contexto}:${campo}`, version);
            return {
                id: detalle.id, grupoId: detalle.grupo_id, grupoNombre: detalle.grupo_nombre,
                radicado: detalle.radicado, estado: detalle.estado, correoContacto: detalle.correo_contacto,
                creadoEn: detalle.creado_en, actualizadoEn: detalle.actualizado_en,
                aprobadoPor: detalle.aprobado_por, aprobadoEn: detalle.aprobado_en,
                primerNombreNino: detalle.primer_nombre_nino, segundoNombreNino: detalle.segundo_nombre_nino,
                primerApellidoNino: detalle.primer_apellido_nino, segundoApellidoNino: detalle.segundo_apellido_nino,
                sexoNino: detalle.sexo_nino,
                documentoNino: descifrar(detalle.documento_nino_cifrado, 'documentoNino', detalle.version_clave),
                fechaNacimiento: descifrar(detalle.fecha_nacimiento_cifrada, 'fechaNacimiento', detalle.version_clave),
                parroquiaBautismo: detalle.parroquia_bautismo,
                ciudadDeptoBautismo: detalle.ciudad_depto_bautismo, telefonoContacto: detalle.telefono_contacto,
                progenitores: detalle.progenitores.map(p => ({
                    rol: p.rol, nombreCompleto: p.nombre_completo,
                    documento: descifrar(p.documento_cifrado, `${p.rol}:documento`, p.version_clave),
                    expedicionDocumento: p.expedicion_documento
                }))
            };
        } catch {
            // No devolver formularios parcialmente descifrados ni errores con datos privados.
            throw new AppError('No se pudo recuperar el formulario de la inscripción', 500, 'ENROLLMENT_DETAIL_FAILED');
        }
    }

    async aprobarInscripcion(user, inscripcionId) {
        if (!user) throw new AppError('Inicia sesión para aprobar inscripciones', 401, 'UNAUTHORIZED');
        if (!['secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('No tienes permiso para aprobar inscripciones', 403, 'FORBIDDEN');
        }
        const parroquiaId = identidad(user.parroquiaId);
        const aprobadoPor = identidad(user.id);
        const id = entero(inscripcionId, 'Identificador de inscripción');
        let resultado;
        try {
            resultado = await this.inscripciones.enTransaccion(async client => {
                const actual = await this.primeraComunion.bloquearInscripcionParaAprobacion(client, parroquiaId, id);
                if (!actual) throw new AppError('Inscripción no encontrada', 404, 'NOT_FOUND');
                const yaAprobada = actual.estado === 'APROBADA';
                if (!yaAprobada && actual.estado !== 'PENDIENTE_APROBACION') {
                    throw new AppError('La inscripción no está pendiente de aprobación', 409, 'ENROLLMENT_NOT_APPROVABLE');
                }
                // Una repetición conserva la auditoría original, incluso histórica.
                const aprobada = yaAprobada ? actual
                    : await this.primeraComunion.aprobarInscripcion(client, parroquiaId, id, aprobadoPor);
                if (!aprobada) {
                    throw new AppError('No se pudo aprobar la inscripción. Actualiza la consulta antes de reintentar',
                        409, 'APPROVAL_CONFLICT');
                }
                if (!yaAprobada && this.confirmaciones) {
                    await this.confirmaciones.registrar(client, parroquiaId, id);
                }
                // Pendiente y aprobada ya cuentan como ocupadas: no sumar otro cupo.
                return {
                    id: aprobada.id, grupoId: aprobada.grupo_id, radicado: aprobada.radicado,
                    estado: aprobada.estado, aprobadoPor: aprobada.aprobado_por,
                    aprobadoEn: aprobada.aprobado_en, yaAprobada
                };
            });
        } catch (error) {
            if (error instanceof AppError) throw error;
            // Incluye fallos de COMMIT con resultado incierto. No exponer el error SQL.
            throw new AppError('No se pudo confirmar la aprobación. Consulta la inscripción antes de reintentar',
                500, 'ENROLLMENT_APPROVAL_FAILED');
        }
        // SMTP ocurre después del COMMIT; su fallo no revierte la aprobación.
        if (this.confirmaciones) {
            resultado.correo = await this.confirmaciones.enviarPendiente(parroquiaId, id);
        }
        return resultado;
    }

    async #registrar(parroquiaId, usuarioId, body, correo) {
        const ahora = this.reloj();
        const datos = validarInscripcionPrimeraComunion(body, { ahora });
        try {
            return await this.inscripciones.enTransaccion(async client => {
                const grupo = await this.inscripciones.bloquearGrupo(client, parroquiaId, datos.grupoId, 'PRIMERA_COMUNION');
                if (!grupo) throw new AppError('Grupo no encontrado', 404, 'NOT_FOUND');
                if (grupo.estado !== 'ABIERTO' || !grupo.cursillo_activo) {
                    throw new AppError('El grupo no está disponible para inscripciones', 409, 'GROUP_UNAVAILABLE');
                }
                const documentoHmac = this.crypto.huellaDocumento(datos.documentoNino, `parroquia:${parroquiaId}:documentoNino`);
                if (await this.primeraComunion.existeInscripcionActiva(client, parroquiaId, datos.grupoId, documentoHmac, ESTADOS_OCUPADOS)) {
                    throw new AppError('El participante ya tiene una inscripción activa en este grupo', 409, 'DUPLICATE_ENROLLMENT');
                }
                const ocupados = await this.inscripciones.contarInscripciones(client, parroquiaId, datos.grupoId, ESTADOS_OCUPADOS);
                if (ocupados >= grupo.cupo_maximo) throw new AppError('El grupo no tiene cupos disponibles', 409, 'CAPACITY_FULL');

                const id = await this.inscripciones.reservarIdentificador(client);
                const anio = new Intl.DateTimeFormat('en', { timeZone: 'America/Bogota', year: 'numeric' }).format(ahora);
                const radicado = `CUR-PC-${anio}-${String(id).padStart(5, '0')}`;
                const inscripcion = await this.inscripciones.crearInscripcion(client, {
                    id, parroquiaId, grupoId: datos.grupoId, usuarioId, radicado, correoContacto: correo
                });
                const contexto = `parroquia:${parroquiaId}:inscripcion:${id}`;
                const cifrar = (valor, campo) => this.crypto.cifrar(valor, `${contexto}:${campo}`);
                await this.primeraComunion.crearDetalle(client, parroquiaId, id, {
                    primerNombreNino: datos.primerNombreNino, segundoNombreNino: datos.segundoNombreNino,
                    primerApellidoNino: datos.primerApellidoNino, segundoApellidoNino: datos.segundoApellidoNino,
                    sexoNino: datos.sexoNino, documentoNinoCifrado: cifrar(datos.documentoNino, 'documentoNino'),
                    documentoNinoHmac: documentoHmac, fechaNacimientoCifrada: cifrar(datos.fechaNacimiento, 'fechaNacimiento'),
                    versionClave: this.crypto.versionClave, parroquiaBautismo: datos.parroquiaBautismo,
                    ciudadDeptoBautismo: datos.ciudadDeptoBautismo, telefonoContacto: datos.telefonoContacto
                });
                await this.primeraComunion.crearProgenitores(client, parroquiaId, id, datos.progenitores.map(p => ({
                    rol: p.rol, nombreCompleto: p.nombreCompleto, expedicionDocumento: p.expedicionDocumento,
                    documentoCifrado: cifrar(p.documento, `${p.rol}:documento`), versionClave: this.crypto.versionClave
                })));
                // El estado inicial lo define la base, no el formulario.
                // La transacción solo devuelve este resultado después del COMMIT.
                return { id: inscripcion.id, grupoId: inscripcion.grupo_id, radicado: inscripcion.radicado, estado: inscripcion.estado };
            });
        } catch (error) {
            if (error instanceof AppError) throw error;
            throw new AppError('No se pudo confirmar la inscripción. Consulta su estado antes de reenviarla', 500, 'ENROLLMENT_FAILED');
        }
    }
}
