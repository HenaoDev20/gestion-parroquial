import { AppError } from '../../shared/errors/AppError.js';

// Los mismos códigos definidos en la migración del catálogo.
const CODIGOS_CURSILLO = new Set([
    'BAUTISMO',
    'PRIMERA_COMUNION',
    'CONFIRMACION',
    'MATRIMONIO'
]);

// Política inicial de estados de GRUPOS, separada de las inscripciones.
// No se retrocede a borrador ni se reabre un grupo finalizado.
const TRANSICIONES_GRUPO = {
    BORRADOR: ['ABIERTO'],
    ABIERTO: ['CERRADO', 'FINALIZADO'],
    CERRADO: ['ABIERTO', 'FINALIZADO'],
    FINALIZADO: []
};

export class CursillosService {

    // ============================================================
    // 1. RECIBIR EL REPOSITORIO MEDIANTE INYECCIÓN DE DEPENDENCIAS
    // ============================================================

    constructor(repository) {
        this.repository = repository;
    }


    // ============================================================
    // 2. VALIDAR EL IDENTIFICADOR DE PARROQUIA
    // ============================================================

    // El futuro Controller lo obtendrá de req.user, no del formulario.
    // Esta validación comprueba formato; no sustituye la autenticación
    // ni verifica por sí misma la pertenencia del usuario a la parroquia.
    validarParroquiaId(parroquiaId) {

        // PostgreSQL puede devolver BIGINT como texto. Se admite texto
        // decimal, pero no booleanos, arreglos ni conversiones implícitas.
        const tipoValido = typeof parroquiaId === 'number'
            || (typeof parroquiaId === 'string' && /^\d+$/.test(parroquiaId));

        if (!tipoValido) {
            throw new AppError('Identificador de parroquia inválido');
        }

        const id = Number(parroquiaId);

        if (!Number.isSafeInteger(id) || id < 1) {
            throw new AppError('Identificador de parroquia inválido');
        }

        return id;
    }


    // ============================================================
    // 3. VALIDAR Y NORMALIZAR EL CÓDIGO DEL CURSILLO
    // ============================================================

    validarCodigo(codigo) {

        if (typeof codigo !== 'string') {
            throw new AppError('Código de cursillo inválido');
        }

        // Permite recibir "bautismo" desde la URL y consultar "BAUTISMO".
        const codigoNormalizado = codigo.trim().toUpperCase();

        if (!CODIGOS_CURSILLO.has(codigoNormalizado)) {
            throw new AppError('Código de cursillo inválido');
        }

        return codigoNormalizado;
    }


    // ============================================================
    // 4. CONSULTAR EL CATÁLOGO ACTIVO
    // ============================================================

    async listarCatalogo(parroquiaId) {

        const id = this.validarParroquiaId(parroquiaId);

        return this.repository.listarCatalogo(id);
    }


    // ============================================================
    // 5. CONSULTAR LOS GRUPOS ABIERTOS DE UN CURSILLO
    // ============================================================

    async listarGruposAbiertos(parroquiaId, codigo) {

        const id = this.validarParroquiaId(parroquiaId);
        const codigoValidado = this.validarCodigo(codigo);

        // Un catálogo sin grupos abiertos devuelve [], sin convertirlo
        // en un error. No se calculan cupos libres en esta etapa.
        return this.repository.listarGruposAbiertos(id, codigoValidado);
    }

    // ============================================================
    // 6. VALIDAR LOS DATOS PARA CREAR UN GRUPO
    // ============================================================

    validarDatosGrupo(body) {
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            throw new AppError('Los datos del grupo deben ser un objeto');
        }

        // Límites de texto coherentes con la migración 003.
        const texto = (valor, campo, limite, obligatorio = false) => {
            if (valor == null && !obligatorio) return null;
            if (typeof valor !== 'string') {
                throw new AppError(`Campo inválido: ${campo}`);
            }
            const limpio = valor.trim();
            if (!limpio && obligatorio) {
                throw new AppError(`Campo obligatorio: ${campo}`);
            }
            if (limite && [...limpio].length > limite) {
                throw new AppError(`${campo} admite máximo ${limite} caracteres`);
            }
            return limpio || null;
        };

        // Son fechas de calendario, no instantes con zona horaria.
        // La comparación ISO evita convertirlas a la hora local del navegador.
        const fecha = (valor, campo) => {
            if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)
                || valor.startsWith('0000-')) {
                throw new AppError(`${campo} debe ser una fecha válida YYYY-MM-DD`);
            }
            const parsed = new Date(`${valor}T00:00:00.000Z`);
            if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== valor) {
                throw new AppError(`${campo} debe ser una fecha válida YYYY-MM-DD`);
            }
            return valor;
        };

        const hora = (valor, campo) => {
            if (valor == null || valor === '') return null;
            if (typeof valor !== 'string'
                || !/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(valor)) {
                throw new AppError(`${campo} debe tener formato HH:mm o HH:mm:ss`);
            }
            return valor.length === 5 ? `${valor}:00` : valor;
        };

        const nombre = texto(body.nombre, 'nombre', 100, true);
        const fechaInicio = fecha(body.fechaInicio, 'fechaInicio');
        const fechaFin = fecha(body.fechaFin, 'fechaFin');
        if (fechaFin < fechaInicio) {
            throw new AppError('fechaFin debe ser igual o posterior a fechaInicio');
        }

        const horaInicio = hora(body.horaInicio, 'horaInicio');
        const horaFin = hora(body.horaFin, 'horaFin');
        if ((horaInicio === null) !== (horaFin === null)) {
            throw new AppError('Debe indicar horaInicio y horaFin, o dejar ambas vacías');
        }
        if (horaInicio !== null && horaFin <= horaInicio) {
            throw new AppError('horaFin debe ser posterior a horaInicio en la misma jornada');
        }

        // JSON debe enviar un número entero compatible con INTEGER de PostgreSQL.
        if (!Number.isInteger(body.cupoMaximo) || body.cupoMaximo < 1
            || body.cupoMaximo > 2147483647) {
            throw new AppError('cupoMaximo debe ser un entero positivo de hasta 2147483647');
        }

        // Lista explícita: no copiar estado, parroquiaId, cursilloId ni timestamps
        // desde el cliente. El estado inicial lo asigna la base como BORRADOR.
        return {
            nombre,
            descripcion: texto(body.descripcion, 'descripcion'),
            fechaInicio,
            fechaFin,
            horaInicio,
            horaFin,
            diasSemana: texto(body.diasSemana, 'diasSemana', 70),
            aula: texto(body.aula, 'aula', 100),
            responsableNombre: texto(body.responsableNombre, 'responsableNombre', 120),
            cupoMaximo: body.cupoMaximo
        };
    }


    // ============================================================
    // 7. CREAR UN GRUPO PARA LA PARROQUIA DEL USUARIO AUTENTICADO
    // ============================================================

    async crearGrupo(user, codigo, body) {
        if (!user) {
            throw new AppError('Inicia sesión', 401, 'UNAUTHORIZED');
        }
        // Se mantienen los roles administrativos utilizados en reservas.
        // La futura ruta también aplicará requireAuth y requireRole.
        if (!['secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('Acceso denegado', 403, 'FORBIDDEN');
        }

        const parroquiaId = this.validarParroquiaId(user.parroquiaId);
        const codigoValidado = this.validarCodigo(codigo);
        const datos = this.validarDatosGrupo(body);
        const grupo = await this.repository.crearGrupo(parroquiaId, codigoValidado, datos);

        if (grupo === null) {
            throw new AppError('Cursillo no disponible en tu parroquia', 404, 'NOT_FOUND');
        }

        return grupo;
    }

    // ============================================================
    // 8. CONSULTAR GRUPOS PARA ADMINISTRACIÓN
    // ============================================================

    async listarGruposAdministracion(user, codigo) {
        if (!user) {
            throw new AppError('Inicia sesión', 401, 'UNAUTHORIZED');
        }
        if (!['secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('Acceso denegado', 403, 'FORBIDDEN');
        }

        // La parroquia siempre proviene de la identidad verificada.
        const parroquiaId = this.validarParroquiaId(user.parroquiaId);
        const codigoValidado = this.validarCodigo(codigo);

        // Administración puede ver todos los estados y catálogos inactivos.
        // Sin resultados devuelve []; no se considera un error de consulta.
        return this.repository.listarGruposAdministracion(parroquiaId, codigoValidado);
    }

    // ============================================================
    // 9. CAMBIAR EL ESTADO DE UN GRUPO
    // ============================================================

    async cambiarEstadoGrupo(user, codigo, grupoId, estado) {
        if (!user) {
            throw new AppError('Inicia sesión', 401, 'UNAUTHORIZED');
        }
        if (!['secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('Acceso denegado', 403, 'FORBIDDEN');
        }

        const parroquiaId = this.validarParroquiaId(user.parroquiaId);
        const codigoValidado = this.validarCodigo(codigo);

        const tipoIdValido = typeof grupoId === 'number'
            || (typeof grupoId === 'string' && /^\d+$/.test(grupoId));
        const id = tipoIdValido ? Number(grupoId) : NaN;
        if (!Number.isSafeInteger(id) || id < 1) {
            throw new AppError('Identificador de grupo inválido');
        }

        const nuevoEstado = typeof estado === 'string' ? estado.trim().toUpperCase() : '';
        if (!Object.hasOwn(TRANSICIONES_GRUPO, nuevoEstado)) {
            throw new AppError('Estado de grupo inválido');
        }

        const grupo = await this.repository.buscarGrupoAdministracion(parroquiaId, codigoValidado, id);
        if (grupo === null) {
            throw new AppError('Grupo no encontrado', 404, 'NOT_FOUND');
        }

        const permitidos = Object.hasOwn(TRANSICIONES_GRUPO, grupo.estado)
            ? TRANSICIONES_GRUPO[grupo.estado] : [];
        if (!permitidos.includes(nuevoEstado)) {
            throw new AppError('Transición de estado de grupo no permitida', 409, 'INVALID_STATE');
        }
        if (nuevoEstado === 'ABIERTO' && !grupo.cursillo_activo) {
            throw new AppError('No se puede abrir un grupo de un cursillo inactivo', 409, 'CURSILLO_INACTIVO');
        }

        // El estado esperado se toma de la base, nunca del formulario.
        const actualizado = await this.repository.actualizarEstadoGrupo(
            parroquiaId, codigoValidado, id, grupo.estado, nuevoEstado
        );

        if (actualizado === null) {
            throw new AppError(
                'El grupo o su catálogo cambió durante la operación. Actualiza la consulta antes de reintentar',
                409,
                'GROUP_STATE_CONFLICT'
            );
        }

        return actualizado;
    }

    // ============================================================
    // 10. EDITAR LOS DATOS DE UN GRUPO
    // ============================================================

    async editarGrupo(user, codigo, grupoId, body) {
        if (!user) {
            throw new AppError('Inicia sesión', 401, 'UNAUTHORIZED');
        }
        if (!['secretaria', 'parroco'].includes(user.role)) {
            throw new AppError('Acceso denegado', 403, 'FORBIDDEN');
        }

        const parroquiaId = this.validarParroquiaId(user.parroquiaId);
        const codigoValidado = this.validarCodigo(codigo);
        const tipoIdValido = typeof grupoId === 'number'
            || (typeof grupoId === 'string' && /^\d+$/.test(grupoId));
        const id = tipoIdValido ? Number(grupoId) : NaN;
        if (!Number.isSafeInteger(id) || id < 1) {
            throw new AppError('Identificador de grupo inválido');
        }

        // Edición completa: exige los mismos datos obligatorios que crear.
        // Los opcionales omitidos se eliminan (NULL). La lista explícita de
        // validarDatosGrupo impide cambiar estado, identidad o timestamps.
        const datos = this.validarDatosGrupo(body);
        const grupo = await this.repository.buscarGrupoAdministracion(parroquiaId, codigoValidado, id);
        if (grupo === null) {
            throw new AppError('Grupo no encontrado', 404, 'NOT_FOUND');
        }

        // Regla inicial: conservar los datos de grupos finalizados.
        // Se permite editar BORRADOR, ABIERTO y CERRADO sin alterar su estado.
        if (!['BORRADOR', 'ABIERTO', 'CERRADO'].includes(grupo.estado)) {
            throw new AppError('El estado del grupo no permite editar sus datos', 409, 'INVALID_STATE');
        }

        const actualizado = await this.repository.actualizarGrupo(
            parroquiaId, codigoValidado, id, grupo.estado, datos
        );
        if (actualizado === null) {
            throw new AppError(
                'El grupo cambió durante la operación. Actualiza la consulta antes de reintentar',
                409,
                'GROUP_EDIT_CONFLICT'
            );
        }

        // La capacidad solo se valida como entero positivo en esta etapa.
        // Antes de implementar inscripciones habrá que impedir reducciones
        // por debajo de la ocupación real y coordinar el bloqueo del grupo.
        return actualizado;
    }

}
