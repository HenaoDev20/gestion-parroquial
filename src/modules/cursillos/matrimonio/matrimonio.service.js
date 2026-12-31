import { AppError } from '../../../shared/errors/AppError.js';
import { validarInscripcionMatrimonio } from './matrimonio.validators.js';

const ESTADOS_OCUPADOS = ['PENDIENTE_APROBACION', 'PENDIENTE_DOCUMENTOS', 'EN_REVISION', 'APROBADA'];

function identidad(valor) {
    const valido = typeof valor === 'number' || (typeof valor === 'string' && /^\d+$/.test(valor));
    const id = valido ? Number(valor) : NaN;
    if (!Number.isSafeInteger(id) || id < 1) throw new AppError('Identidad inválida', 401, 'UNAUTHORIZED');
    return id;
}

function entero(valor, campo, minimo = 1, maximo = Number.MAX_SAFE_INTEGER) {
    const valido = typeof valor === 'number' || (typeof valor === 'string' && /^\d+$/.test(valor));
    const numero = valido ? Number(valor) : NaN;
    if (!Number.isSafeInteger(numero) || numero < minimo || numero > maximo) {
        throw new AppError(`${campo} inválido`, 400, 'VALIDATION_ERROR');
    }
    return numero;
}

export class MatrimonioService {
    constructor(inscripcionesRepository, matrimonioRepository, crypto, reloj = () => new Date(), confirmaciones = null) {
        this.inscripciones = inscripcionesRepository;
        this.matrimonio = matrimonioRepository;
        this.crypto = crypto;
        this.reloj = reloj;
        this.confirmaciones = confirmaciones;
    }

    async inscribir(user, body) {
        if (!user || !['feligrés', 'secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('Inicia sesión con un usuario válido', 401, 'UNAUTHORIZED');
        }
        return this.#registrar(identidad(user.parroquiaId), identidad(user.id), body);
    }

    async inscribirVisitante(parroquiaId, body) {
        // La parroquia la resuelve el servidor. El correo de contacto será el
        // del primer contrayente, validado junto con los datos de ambas personas.
        return this.#registrar(identidad(parroquiaId), null, body);
    }

    async listarInscripcionesAdministracion(user, filtros = {}) {
        if (!user) throw new AppError('Inicia sesión para consultar inscripciones', 401, 'UNAUTHORIZED');
        if (!['secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('No tienes permiso para consultar inscripciones', 403, 'FORBIDDEN');
        }
        const parroquiaId = identidad(user.parroquiaId);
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
            return await this.matrimonio.listarInscripcionesAdministracion(parroquiaId, { grupoId, estado, limite, offset });
        } catch {
            throw new AppError('No se pudieron consultar las inscripciones', 500, 'ENROLLMENT_LIST_FAILED');
        }
    }

    async obtenerInscripcionAdministracion(user, inscripcionId) {
        if (!user) throw new AppError('Inicia sesión para consultar inscripciones', 401, 'UNAUTHORIZED');
        if (!['secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('No tienes permiso para consultar inscripciones', 403, 'FORBIDDEN');
        }
        const parroquiaId = identidad(user.parroquiaId);
        const id = entero(inscripcionId, 'Identificador de inscripción');
        let detalle;
        try {
            detalle = await this.matrimonio.obtenerInscripcionAdministracion(parroquiaId, id);
        } catch {
            throw new AppError('No se pudo consultar el detalle de la inscripción', 500, 'ENROLLMENT_DETAIL_FAILED');
        }
        if (!detalle) throw new AppError('Inscripción no encontrada', 404, 'NOT_FOUND');
        if (!this.crypto || typeof this.crypto.descifrar !== 'function') {
            throw new AppError('La consulta del formulario no está configurada', 503, 'MATRIMONIO_NOT_CONFIGURED');
        }
        try {
            const personas = detalle.contrayentes;
            if (!Array.isArray(personas) || personas.length !== 2
                || !personas.some(p => p?.posicion === 1) || !personas.some(p => p?.posicion === 2)) {
                throw new Error('Formulario incompleto');
            }
            const contrayentes = [...personas].sort((a, b) => a.posicion - b.posicion).map(persona => ({
                posicion: persona.posicion, nombreCompleto: persona.nombre_completo,
                cedula: this.crypto.descifrar(persona.cedula_cifrada,
                    `parroquia:${parroquiaId}:inscripcion:${id}:contrayente:${persona.posicion}:cedula`, persona.version_clave),
                celular: persona.celular, correo: persona.correo
            }));
            return {
                id: detalle.id, grupoId: detalle.grupo_id, grupoNombre: detalle.grupo_nombre,
                radicado: detalle.radicado, estado: detalle.estado, correoContacto: detalle.correo_contacto,
                fechaProbableBoda: detalle.fecha_probable_boda, parroquiaBoda: detalle.parroquia_boda,
                creadoEn: detalle.creado_en, actualizadoEn: detalle.actualizado_en,
                aprobadoPor: detalle.aprobado_por, aprobadoEn: detalle.aprobado_en, contrayentes
            };
        } catch {
            // Nunca devolver una pareja parcialmente descifrada ni errores internos.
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
                const actual = await this.matrimonio.bloquearInscripcionParaAprobacion(client, parroquiaId, id);
                if (!actual) throw new AppError('Inscripción no encontrada', 404, 'NOT_FOUND');
                const yaAprobada = actual.estado === 'APROBADA';
                if (!yaAprobada && actual.estado !== 'PENDIENTE_APROBACION') {
                    throw new AppError('La inscripción no está pendiente de aprobación', 409, 'ENROLLMENT_NOT_APPROVABLE');
                }
                // Repetir no altera la auditoría original ni vuelve a escribir.
                const aprobada = yaAprobada ? actual
                    : await this.matrimonio.aprobarInscripcion(client, parroquiaId, id, aprobadoPor);
                if (!aprobada) {
                    throw new AppError('No se pudo aprobar la inscripción. Actualiza la consulta antes de reintentar',
                        409, 'APPROVAL_CONFLICT');
                }
                // La pareja ya ocupa un cupo desde su solicitud pendiente.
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
            // Incluye un COMMIT de resultado incierto; no exponer datos SQL.
            throw new AppError('No se pudo confirmar la aprobación. Consulta la inscripción antes de reintentar',
                500, 'ENROLLMENT_APPROVAL_FAILED');
        }
        // Enviar después del COMMIT. Los fallos de correo no revierten la
        // aprobación; el coordinador conserva un resultado por contrayente.
        if (this.confirmaciones) {
            resultado.correos = await this.confirmaciones.enviarPendientes(parroquiaId, id);
        }
        return resultado;
    }

    async #registrar(parroquiaId, usuarioId, body) {
        const datos = validarInscripcionMatrimonio(body);
        const ahora = this.reloj();
        try {
            return await this.inscripciones.enTransaccion(async client => {
                const grupo = await this.inscripciones.bloquearGrupo(client, parroquiaId, datos.grupoId, 'MATRIMONIO');
                if (!grupo) throw new AppError('Grupo no encontrado', 404, 'NOT_FOUND');
                if (grupo.estado !== 'ABIERTO' || !grupo.cursillo_activo) {
                    throw new AppError('El grupo no está disponible para inscripciones', 409, 'GROUP_UNAVAILABLE');
                }
                const fechaFin = await this.matrimonio.obtenerFechaFinGrupo(client, parroquiaId, datos.grupoId);
                if (!fechaFin || !/^\d{4}-\d{2}-\d{2}$/.test(fechaFin)) {
                    throw new AppError('No se pudo verificar la fecha final del grupo', 500, 'GROUP_DATE_UNAVAILABLE');
                }
                if (datos.fechaProbableBoda <= fechaFin) {
                    throw new AppError('La fecha probable de boda debe ser posterior a la finalización del cursillo',
                        400, 'WEDDING_DATE_INVALID');
                }
                const huellas = datos.contrayentes.map(persona =>
                    this.crypto.huellaDocumento(persona.cedula, `parroquia:${parroquiaId}:cedula`));
                for (const huella of huellas) {
                    if (await this.matrimonio.existeInscripcionActiva(client, parroquiaId, datos.grupoId, huella, ESTADOS_OCUPADOS)) {
                        throw new AppError('Uno de los contrayentes ya tiene una inscripción activa en este grupo',
                            409, 'DUPLICATE_ENROLLMENT');
                    }
                }
                const ocupados = await this.inscripciones.contarInscripciones(client, parroquiaId, datos.grupoId, ESTADOS_OCUPADOS);
                // Cada solicitud de pareja consume un cupo, no dos.
                if (ocupados >= grupo.cupo_maximo) throw new AppError('El grupo no tiene cupos disponibles', 409, 'CAPACITY_FULL');
                const id = await this.inscripciones.reservarIdentificador(client);
                const anio = new Intl.DateTimeFormat('en', { timeZone: 'America/Bogota', year: 'numeric' }).format(ahora);
                const inscripcion = await this.inscripciones.crearInscripcion(client, {
                    id, parroquiaId, grupoId: datos.grupoId, usuarioId,
                    radicado: `CUR-MAT-${anio}-${String(id).padStart(5, '0')}`,
                    correoContacto: datos.contrayentes[0].correo
                });
                await this.matrimonio.crearDetalle(client, parroquiaId, id, {
                    fechaProbableBoda: datos.fechaProbableBoda, parroquiaBoda: datos.parroquiaBoda
                });
                for (const [indice, persona] of datos.contrayentes.entries()) {
                    await this.matrimonio.crearContrayente(client, parroquiaId, id, {
                        posicion: persona.posicion, nombreCompleto: persona.nombreCompleto,
                        cedulaCifrada: this.crypto.cifrar(persona.cedula,
                            `parroquia:${parroquiaId}:inscripcion:${id}:contrayente:${persona.posicion}:cedula`),
                        cedulaHmac: huellas[indice], versionClave: this.crypto.versionClave,
                        celular: persona.celular, correo: persona.correo
                    });
                }
                // El coordinador común devuelve este resultado tras COMMIT.
                return { id: inscripcion.id, grupoId: inscripcion.grupo_id,
                    radicado: inscripcion.radicado, estado: inscripcion.estado };
            });
        } catch (error) {
            if (error instanceof AppError) throw error;
            // No propagar SQL, documentos ni un resultado incierto de COMMIT.
            throw new AppError('No se pudo confirmar la inscripción. Consulta su estado antes de reenviarla',
                500, 'ENROLLMENT_FAILED');
        }
    }
}
