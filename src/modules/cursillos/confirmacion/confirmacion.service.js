import { AppError } from '../../../shared/errors/AppError.js';
import { validarInscripcionConfirmacion } from './confirmacion.validators.js';

const ESTADOS_OCUPADOS = ['PENDIENTE_APROBACION', 'PENDIENTE_DOCUMENTOS', 'EN_REVISION', 'APROBADA'];

function identidad(valor) {
    const valido = typeof valor === 'number' || (typeof valor === 'string' && /^\d+$/.test(valor));
    const id = valido ? Number(valor) : NaN;
    if (!Number.isSafeInteger(id) || id < 1) throw new AppError('Identidad inválida', 401, 'UNAUTHORIZED');
    return id;
}

function validarCorreo(valor) {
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

export class ConfirmacionService {
    constructor(inscripcionesRepository, confirmacionRepository, crypto, reloj = () => new Date(), confirmaciones = null) {
        this.inscripciones = inscripcionesRepository;
        this.confirmacion = confirmacionRepository;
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
        // Parroquia aportada por configuración del servidor, nunca por el Body.
        return this.#registrar(identidad(parroquiaId), null, body, validarCorreo(body?.correoContacto));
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
            return await this.confirmacion.listarInscripcionesAdministracion(parroquiaId, { grupoId, estado, limite, offset });
        } catch {
            throw new AppError('No se pudieron consultar las inscripciones', 500, 'ENROLLMENT_LIST_FAILED');
        }
    }

    async obtenerInscripcionAdministracion(user, inscripcionId) {
        const parroquiaId = parroquiaAdministracion(user);
        const id = entero(inscripcionId, 'Identificador de inscripción');
        let detalle;
        try {
            detalle = await this.confirmacion.obtenerInscripcionAdministracion(parroquiaId, id);
        } catch {
            throw new AppError('No se pudo consultar el detalle de la inscripción', 500, 'ENROLLMENT_DETAIL_FAILED');
        }
        if (!detalle) throw new AppError('Inscripción no encontrada', 404, 'NOT_FOUND');
        if (!this.crypto || typeof this.crypto.descifrar !== 'function') {
            throw new AppError('La consulta del formulario no está configurada', 503, 'CONFIRMACION_NOT_CONFIGURED');
        }
        try {
            const contexto = `parroquia:${parroquiaId}:inscripcion:${id}`;
            const descifrar = (sobre, campo, version) => this.crypto.descifrar(sobre, `${contexto}:${campo}`, version);
            const padrino = detalle.padrino;
            if (!padrino || !['PADRINO', 'MADRINA'].includes(padrino.rol)) throw new Error('Formulario incompleto');
            return {
                id: detalle.id, grupoId: detalle.grupo_id, grupoNombre: detalle.grupo_nombre,
                radicado: detalle.radicado, estado: detalle.estado, correoContacto: detalle.correo_contacto,
                creadoEn: detalle.creado_en, actualizadoEn: detalle.actualizado_en,
                aprobadoPor: detalle.aprobado_por, aprobadoEn: detalle.aprobado_en,
                nombreConfirmando: detalle.nombre_confirmando, tipoDocumento: detalle.tipo_documento,
                numeroDocumento: descifrar(detalle.numero_documento_cifrado, 'numeroDocumento', detalle.version_clave),
                edadDeclarada: detalle.edad_declarada,
                fechaBautismo: descifrar(detalle.fecha_bautismo_cifrada, 'fechaBautismo', detalle.version_clave),
                parroquiaBautismo: detalle.parroquia_bautismo, celularContacto: detalle.celular_contacto,
                padrino: {
                    rol: padrino.rol, nombreCompleto: padrino.nombre_completo,
                    cedula: descifrar(padrino.cedula_cifrada, `${padrino.rol}:cedula`, padrino.version_clave),
                    ciudadExpedicion: padrino.ciudad_expedicion
                }
            };
        } catch {
            // No exponer datos parciales, sobres cifrados ni errores internos.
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
                const actual = await this.confirmacion.bloquearInscripcionParaAprobacion(client, parroquiaId, id);
                if (!actual) throw new AppError('Inscripción no encontrada', 404, 'NOT_FOUND');
                const yaAprobada = actual.estado === 'APROBADA';
                if (!yaAprobada && actual.estado !== 'PENDIENTE_APROBACION') {
                    throw new AppError('La inscripción no está pendiente de aprobación', 409, 'ENROLLMENT_NOT_APPROVABLE');
                }
                // Repetir conserva administrador y fecha originales, sin otra escritura.
                const aprobada = yaAprobada ? actual
                    : await this.confirmacion.aprobarInscripcion(client, parroquiaId, id, aprobadoPor);
                if (!aprobada) {
                    throw new AppError('No se pudo aprobar la inscripción. Actualiza la consulta antes de reintentar',
                        409, 'APPROVAL_CONFLICT');
                }
                // Pendiente y aprobada ya ocupan un cupo: no sumar otro.
                if (!yaAprobada && this.confirmaciones) {
                    await this.confirmaciones.registrar(client, parroquiaId, id);
                }
                return {
                    id: aprobada.id, grupoId: aprobada.grupo_id, radicado: aprobada.radicado,
                    estado: aprobada.estado, aprobadoPor: aprobada.aprobado_por,
                    aprobadoEn: aprobada.aprobado_en, yaAprobada
                };
            });
        } catch (error) {
            if (error instanceof AppError) throw error;
            // También cubre fallos de COMMIT con resultado incierto. No exponer SQL.
            throw new AppError('No se pudo confirmar la aprobación. Consulta la inscripción antes de reintentar',
                500, 'ENROLLMENT_APPROVAL_FAILED');
        }
        // La notificación se envía después del COMMIT. El servicio compartido
        // conserva el estado del envío e impide reenviar correos ya procesados.
        if (this.confirmaciones) {
            resultado.correo = await this.confirmaciones.enviarPendiente(parroquiaId, id);
        }
        return resultado;
    }

    async #registrar(parroquiaId, usuarioId, body, correoContacto) {
        const ahora = this.reloj();
        const datos = validarInscripcionConfirmacion(body, { ahora });
        try {
            return await this.inscripciones.enTransaccion(async client => {
                const grupo = await this.inscripciones.bloquearGrupo(client, parroquiaId, datos.grupoId, 'CONFIRMACION');
                if (!grupo) throw new AppError('Grupo no encontrado', 404, 'NOT_FOUND');
                if (grupo.estado !== 'ABIERTO' || !grupo.cursillo_activo) {
                    throw new AppError('El grupo no está disponible para inscripciones', 409, 'GROUP_UNAVAILABLE');
                }
                // Comparar el número: cambiar TI/CC/NUIP no elude el duplicado.
                const documentoHmac = this.crypto.huellaDocumento(datos.numeroDocumento, `parroquia:${parroquiaId}:numeroDocumento`);
                if (await this.confirmacion.existeInscripcionActiva(client, parroquiaId, datos.grupoId, documentoHmac, ESTADOS_OCUPADOS)) {
                    throw new AppError('El participante ya tiene una inscripción activa en este grupo', 409, 'DUPLICATE_ENROLLMENT');
                }
                const ocupados = await this.inscripciones.contarInscripciones(client, parroquiaId, datos.grupoId, ESTADOS_OCUPADOS);
                // Un cupo por confirmando; no sumar al padrino o madrina.
                if (ocupados >= grupo.cupo_maximo) throw new AppError('El grupo no tiene cupos disponibles', 409, 'CAPACITY_FULL');

                const id = await this.inscripciones.reservarIdentificador(client);
                const anio = new Intl.DateTimeFormat('en', { timeZone: 'America/Bogota', year: 'numeric' }).format(ahora);
                const radicado = `CUR-CONF-${anio}-${String(id).padStart(5, '0')}`;
                const inscripcion = await this.inscripciones.crearInscripcion(client, {
                    id, parroquiaId, grupoId: datos.grupoId, usuarioId, radicado, correoContacto
                });
                const contexto = `parroquia:${parroquiaId}:inscripcion:${id}`;
                const cifrar = (valor, campo) => this.crypto.cifrar(valor, `${contexto}:${campo}`);
                await this.confirmacion.crearDetalle(client, parroquiaId, id, {
                    nombreConfirmando: datos.nombreConfirmando, tipoDocumento: datos.tipoDocumento,
                    numeroDocumentoCifrado: cifrar(datos.numeroDocumento, 'numeroDocumento'),
                    numeroDocumentoHmac: documentoHmac, edadDeclarada: datos.edadDeclarada,
                    fechaBautismoCifrada: cifrar(datos.fechaBautismo, 'fechaBautismo'),
                    parroquiaBautismo: datos.parroquiaBautismo, celularContacto: datos.celularContacto,
                    versionClave: this.crypto.versionClave
                });
                await this.confirmacion.crearPadrino(client, parroquiaId, id, {
                    rol: datos.padrino.rol, nombreCompleto: datos.padrino.nombreCompleto,
                    cedulaCifrada: cifrar(datos.padrino.cedula, `${datos.padrino.rol}:cedula`),
                    ciudadExpedicion: datos.padrino.ciudadExpedicion, versionClave: this.crypto.versionClave
                });
                // Estado inicial de la base, no del formulario. Solo se anuncia
                // éxito después del COMMIT de la transacción común.
                return { id: inscripcion.id, grupoId: inscripcion.grupo_id,
                    radicado: inscripcion.radicado, estado: inscripcion.estado };
            });
        } catch (error) {
            if (error instanceof AppError) throw error;
            // Los errores SQL pueden contener datos personales. No propagarlos
            // al logger ni afirmar que un COMMIT incierto fracasó definitivamente.
            throw new AppError('No se pudo confirmar la inscripción. Consulta su estado antes de reenviarla',
                500, 'ENROLLMENT_FAILED');
        }
    }
}
