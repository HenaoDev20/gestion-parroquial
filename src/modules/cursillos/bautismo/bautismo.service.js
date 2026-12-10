import { AppError } from '../../../shared/errors/AppError.js';
import { validarInscripcionBautismo, validarCorreoContacto } from './bautismo.validators.js';

// Compatibilidad antes y después de la migración 007: ambos nombres del
// pendiente ocupan cupo e impiden duplicados. EN_REVISION conserva históricos.
const ESTADOS_OCUPADOS = ['PENDIENTE_APROBACION', 'PENDIENTE_DOCUMENTOS', 'EN_REVISION', 'APROBADA'];

function identificador(valor) {
    const tipoValido = typeof valor === 'number'
        || (typeof valor === 'string' && /^\d+$/.test(valor));
    const id = tipoValido ? Number(valor) : NaN;
    if (!Number.isSafeInteger(id) || id < 1) {
        throw new AppError('Identidad de sesión inválida', 401, 'UNAUTHORIZED');
    }
    return id;
}

export class BautismoService {
    // Las dependencias se inyectarán al componer las rutas. El constructor no
    // abre conexiones ni carga claves: importar el módulo no afecta reservas.
    constructor(inscripcionesRepository, bautismoRepository, crypto, reloj = () => new Date(), confirmaciones = null) {
        this.inscripciones = inscripcionesRepository;
        this.bautismo = bautismoRepository;
        this.crypto = crypto;
        this.reloj = reloj;
        this.confirmaciones = confirmaciones;
    }

    async inscribir(user, body) {
        if (!user || !['feligrés', 'secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('Inicia sesión con un usuario válido', 401, 'UNAUTHORIZED');
        }
        const parroquiaId = identificador(user.parroquiaId);
        const usuarioId = identificador(user.id);
        return this.#registrar(parroquiaId, usuarioId, body, null);
    }

    async inscribirVisitante(parroquiaId, body) {
        // parroquiaId lo aporta la configuración del servidor, nunca el Body.
        const parroquia = identificador(parroquiaId);
        const correo = validarCorreoContacto(body?.correoContacto);
        return this.#registrar(parroquia, null, body, correo);
    }

    async listarInscripcionesAdministracion(user, filtros = {}) {
        if (!user) throw new AppError('Inicia sesión para consultar inscripciones', 401, 'UNAUTHORIZED');
        if (!['secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('No tienes permiso para consultar inscripciones', 403, 'FORBIDDEN');
        }
        const parroquiaId = identificador(user.parroquiaId);
        if (!filtros || typeof filtros !== 'object' || Array.isArray(filtros)) {
            throw new AppError('Filtros inválidos', 400, 'VALIDATION_ERROR');
        }
        const entero = (valor, nombre, minimo, maximo = Number.MAX_SAFE_INTEGER) => {
            const numero = typeof valor === 'number'
                || (typeof valor === 'string' && /^\d+$/.test(valor)) ? Number(valor) : NaN;
            if (!Number.isSafeInteger(numero) || numero < minimo || numero > maximo) {
                throw new AppError(`${nombre} inválido`, 400, 'VALIDATION_ERROR');
            }
            return numero;
        };
        const grupoId = filtros.grupoId == null || filtros.grupoId === ''
            ? null : entero(filtros.grupoId, 'Grupo', 1);
        let estado = null;
        if (filtros.estado != null && filtros.estado !== '') {
            if (typeof filtros.estado !== 'string') {
                throw new AppError('Estado inválido', 400, 'VALIDATION_ERROR');
            }
            estado = filtros.estado.trim().toUpperCase();
            if (![...ESTADOS_OCUPADOS, 'RECHAZADA', 'CANCELADA'].includes(estado)) {
                throw new AppError('Estado inválido', 400, 'VALIDATION_ERROR');
            }
        }
        const limite = entero(filtros.limite ?? 50, 'Límite', 1, 100);
        const offset = entero(filtros.offset ?? 0, 'Desplazamiento', 0);
        return this.bautismo.listarInscripcionesAdministracion(parroquiaId, { grupoId, estado, limite, offset });
    }

    async obtenerInscripcionAdministracion(user, inscripcionId) {
        if (!user) throw new AppError('Inicia sesión para consultar inscripciones', 401, 'UNAUTHORIZED');
        if (!['secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('No tienes permiso para consultar inscripciones', 403, 'FORBIDDEN');
        }
        const parroquiaId = identificador(user.parroquiaId);
        // Los identificadores de URL inválidos son errores de entrada, no de sesión.
        const tipoValido = typeof inscripcionId === 'number'
            || (typeof inscripcionId === 'string' && /^\d+$/.test(inscripcionId));
        const id = tipoValido ? Number(inscripcionId) : NaN;
        if (!Number.isSafeInteger(id) || id < 1) {
            throw new AppError('Identificador de inscripción inválido', 400, 'VALIDATION_ERROR');
        }

        let detalle;
        try {
            detalle = await this.bautismo.obtenerInscripcionAdministracion(parroquiaId, id);
        } catch {
            throw new AppError('No se pudo consultar el detalle de la inscripción', 500, 'ENROLLMENT_DETAIL_FAILED');
        }
        // Mismo resultado para una inscripción inexistente o de otra parroquia.
        if (!detalle) throw new AppError('Inscripción no encontrada', 404, 'NOT_FOUND');
        if (!this.crypto || typeof this.crypto.descifrar !== 'function') {
            throw new AppError('La consulta del formulario no está configurada', 503, 'BAUTISMO_NOT_CONFIGURED');
        }
        try {
            const contexto = `bautismo:parroquia:${parroquiaId}:inscripcion:${id}`;
            const descifrar = (sobre, campo, version) => this.crypto.descifrar(sobre, `${contexto}:${campo}`, version);
            // Selección explícita: no propagar sobres, HMAC ni versiones de claves.
            return {
                id: detalle.id, radicado: detalle.radicado, estado: detalle.estado,
                grupoId: detalle.grupo_id, grupoNombre: detalle.grupo_nombre,
                correoContacto: detalle.correo_contacto,
                creadoEn: detalle.creado_en, actualizadoEn: detalle.actualizado_en,
                nombreNino: detalle.nombre_nino, sexo: detalle.sexo,
                nuip: descifrar(detalle.nuip_cifrado, 'nuip', detalle.version_clave),
                fechaNacimiento: descifrar(detalle.fecha_nacimiento_cifrada, 'fechaNacimiento', detalle.version_clave),
                familiares: detalle.familiares.map(familiar => ({
                    rol: familiar.rol, nombreCompleto: familiar.nombre_completo,
                    cedula: descifrar(familiar.cedula_cifrada, `${familiar.rol}:cedula`, familiar.version_clave),
                    ciudadExpedicion: familiar.ciudad_expedicion,
                    celular: familiar.celular, estadoCivil: familiar.estado_civil
                }))
            };
        } catch {
            // No devolver datos parciales ni registrar el contenido del formulario.
            throw new AppError('No se pudo recuperar el formulario de la inscripción', 500, 'ENROLLMENT_DETAIL_FAILED');
        }
    }

    async aprobarInscripcion(user, inscripcionId) {
        if (!user) throw new AppError('Inicia sesión para aprobar inscripciones', 401, 'UNAUTHORIZED');
        if (!['secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('No tienes permiso para aprobar inscripciones', 403, 'FORBIDDEN');
        }
        const parroquiaId = identificador(user.parroquiaId);
        const aprobadoPor = identificador(user.id);
        const tipoValido = typeof inscripcionId === 'number'
            || (typeof inscripcionId === 'string' && /^\d+$/.test(inscripcionId));
        const id = tipoValido ? Number(inscripcionId) : NaN;
        if (!Number.isSafeInteger(id) || id < 1) {
            throw new AppError('Identificador de inscripción inválido', 400, 'VALIDATION_ERROR');
        }

        let resultado;
        try {
            resultado = await this.inscripciones.enTransaccion(async client => {
                // Serializar aprobaciones de la misma solicitud sin cargar datos personales.
                const actual = await this.bautismo.bloquearInscripcionParaAprobacion(client, parroquiaId, id);
                if (!actual) throw new AppError('Inscripción no encontrada', 404, 'NOT_FOUND');
                const yaAprobada = actual.estado === 'APROBADA';
                if (!yaAprobada && actual.estado !== 'PENDIENTE_APROBACION') {
                    throw new AppError('La inscripción no está pendiente de aprobación', 409, 'ENROLLMENT_NOT_APPROVABLE');
                }
                // Repetir la petición devuelve la aprobación original sin volver a escribir.
                const aprobada = yaAprobada ? actual
                    : await this.bautismo.aprobarInscripcion(client, parroquiaId, id, aprobadoPor);
                if (!aprobada) {
                    throw new AppError('No se pudo aprobar la inscripción. Actualiza la consulta antes de reintentar',
                        409, 'APPROVAL_CONFLICT');
                }
                // Registrar una sola confirmación junto con la aprobación nueva.
                // Las aprobaciones históricas no generan envíos retrospectivos.
                if (!yaAprobada && this.confirmaciones) {
                    await this.confirmaciones.registrar(client, parroquiaId, id);
                }
                // Ambos estados ya ocupan cupo: no insertar ni contar un cupo nuevo.
                return {
                    id: aprobada.id, grupoId: aprobada.grupo_id,
                    radicado: aprobada.radicado, estado: aprobada.estado,
                    aprobadoPor: aprobada.aprobado_por, aprobadoEn: aprobada.aprobado_en,
                    yaAprobada
                };
            });
        } catch (error) {
            if (error instanceof AppError) throw error;
            // Incluye errores de COMMIT: no afirmar éxito ni registrar datos SQL.
            throw new AppError('No se pudo confirmar la aprobación. Consulta la inscripción antes de reintentar',
                500, 'ENROLLMENT_APPROVAL_FAILED');
        }
        // La transacción ya confirmó. El fallo de correo no revierte la aprobación.
        if (this.confirmaciones) {
            resultado.correo = await this.confirmaciones.enviarPendiente(parroquiaId, id);
        }
        return resultado;
    }

    async #registrar(parroquiaId, usuarioId, body, correoContacto) {
        const ahora = this.reloj();
        const datos = validarInscripcionBautismo(body, { ahora });

        try {
            return await this.inscripciones.enTransaccion(async client => {
                const grupo = await this.inscripciones.bloquearGrupo(client, parroquiaId, datos.grupoId, 'BAUTISMO');
                if (!grupo) throw new AppError('Grupo no encontrado', 404, 'NOT_FOUND');
                if (grupo.estado !== 'ABIERTO' || !grupo.cursillo_activo) {
                    throw new AppError('El grupo no está disponible para inscripciones', 409, 'GROUP_UNAVAILABLE');
                }

                // HMAC estable por parroquia para buscar duplicados del niño.
                const nuipHmac = this.crypto.huellaNuip(datos.nuip, `bautismo:parroquia:${parroquiaId}:nuip`);
                if (await this.bautismo.existeInscripcionActiva(
                    client, parroquiaId, datos.grupoId, nuipHmac, ESTADOS_OCUPADOS
                )) {
                    throw new AppError('El participante ya tiene una inscripción activa en este grupo', 409, 'DUPLICATE_ENROLLMENT');
                }

                // Política inicial: una solicitud/niño ocupa un cupo, sin sumar
                // progenitores o padrinos. No equivale a contar asistentes.
                const ocupados = await this.inscripciones.contarInscripciones(
                    client, parroquiaId, datos.grupoId, ESTADOS_OCUPADOS
                );
                if (ocupados >= grupo.cupo_maximo) {
                    throw new AppError('El grupo no tiene cupos disponibles', 409, 'CAPACITY_FULL');
                }

                const id = await this.inscripciones.reservarIdentificador(client);
                const anio = new Intl.DateTimeFormat('en', {
                    timeZone: 'America/Bogota', year: 'numeric'
                }).format(ahora);
                // Consecutivo global de la secuencia: no reinicia por año.
                const radicado = `CUR-BAU-${anio}-${String(id).padStart(5, '0')}`;
                const inscripcion = await this.inscripciones.crearInscripcion(client, {
                    id, parroquiaId, grupoId: datos.grupoId, usuarioId, radicado, correoContacto
                });

                // Contexto autenticado incluye inscripción y campo para impedir
                // intercambiar sobres cifrados entre personas o columnas.
                const contexto = `bautismo:parroquia:${parroquiaId}:inscripcion:${id}`;
                const cifrar = (valor, campo) => this.crypto.cifrar(valor, `${contexto}:${campo}`);
                await this.bautismo.crearDetalle(client, parroquiaId, id, {
                    nombreNino: datos.nombreNino, sexo: datos.sexo,
                    nuipCifrado: cifrar(datos.nuip, 'nuip'),
                    fechaNacimientoCifrada: cifrar(datos.fechaNacimiento, 'fechaNacimiento'),
                    nuipHmac, versionClave: this.crypto.versionClave
                });
                const familiares = datos.familiares.map(f => ({
                    rol: f.rol, nombreCompleto: f.nombreCompleto,
                    cedulaCifrada: cifrar(f.cedula, `${f.rol}:cedula`),
                    versionClave: this.crypto.versionClave,
                    ciudadExpedicion: f.ciudadExpedicion,
                    celular: f.celular, estadoCivil: f.estadoCivil
                }));
                await this.bautismo.crearFamiliares(client, parroquiaId, id, familiares);

                // Respuesta mínima, sin datos del niño ni familiares.
                // enTransaccion solo la devuelve tras COMMIT exitoso.
                return {
                    id: inscripcion.id, grupoId: inscripcion.grupo_id,
                    radicado: inscripcion.radicado, estado: inscripcion.estado
                };
            });
        } catch (error) {
            if (error instanceof AppError) throw error;
            // Los errores SQL pueden incluir valores personales en detail.
            // No propagarlos al logger genérico ni adjuntarlos como cause.
            throw new AppError('No se pudo confirmar la inscripción. Consulta su estado antes de reenviarla',
                500, 'ENROLLMENT_FAILED');
        }
    }
}
