const DOCUMENTOS_BAUTISMO = [
    'Partida de matrimonio de los padres o, como alternativa, partidas de bautismo de los padres.',
    'Registro civil del niño o niña.',
    'Partida de confirmación de los padrinos.'
];
const DOCUMENTOS_PRIMERA_COMUNION = [
    'Partida de bautismo del niño o niña.',
    'Registro civil de nacimiento o tarjeta de identidad del niño o niña.',
    'Partidas de bautismo de los padres.'
];
const DOCUMENTOS_CONFIRMACION = [
    'Partida de bautismo del candidato.',
    'Partida de confirmación del padrino o madrina.'
];
const DOCUMENTOS_MATRIMONIO = [
    'Partidas de bautismo y confirmación de ambos contrayentes, con fecha reciente.',
    'Registros civiles de ambos contrayentes.',
    'Fotocopias de las cédulas de ambos contrayentes.',
    'Una foto tamaño documento de cada contrayente.',
    'Certificado de cursillo prematrimonial.',
    'Fotocopias de las cédulas de los testigos del matrimonio (padrinos).'
];

const texto = valor => typeof valor === 'string' && valor.trim()
    ? valor.replace(/[\r\n]+/g, ' ').trim() : 'Sin registrar';

function correoValido(valor) {
    return typeof valor === 'string' && valor.length <= 254
        && valor === valor.trim() && /^[^\s@<>;,]+@[^\s@<>;,]+\.[^\s@<>;,]+$/.test(valor);
}

// Adaptador de correo de cursillos. No escribe SQL ni cambia la aprobación.
// Inyección de transporte para probar sin SMTP ni mensajes reales.
export class ConfirmacionCursillosEmail {
    #transporte;

    constructor({ configuracion = () => process.env,
        crearTransporte = async opciones => {
            const { default: nodemailer } = await import('nodemailer');
            return nodemailer.createTransport(opciones);
        }
    } = {}) {
        this.configuracion = configuracion;
        this.crearTransporte = crearTransporte;
    }

    async enviarConfirmacion(datos) {
        if (!correoValido(datos?.correo)) {
            return { estado: 'FALLIDA', errorCodigo: 'INVALID_RECIPIENT' };
        }
        const nombres = { BAUTISMO: 'Bautismo', PRIMERA_COMUNION: 'Primera Comunión', CONFIRMACION: 'Confirmación', MATRIMONIO: 'Matrimonio' };
        if (!Object.hasOwn(nombres, datos.cursillo_codigo) || typeof datos.radicado !== 'string' || !datos.radicado.trim()) {
            return { estado: 'FALLIDA', errorCodigo: 'INVALID_CONFIRMATION_DATA' };
        }
        const config = this.configuracion();
        const puerto = Number(config.SMTP_PORT || 587);
        if (!config.SMTP_HOST?.trim() || !config.SMTP_FROM?.trim()
            || /[\r\n]/.test(config.SMTP_FROM)
            || !Number.isInteger(puerto) || puerto < 1 || puerto > 65535
            || Boolean(config.SMTP_USER) !== Boolean(config.SMTP_PASSWORD)) {
            return { estado: 'FALLIDA', errorCodigo: 'SMTP_NOT_CONFIGURED' };
        }

        try {
            this.#transporte ||= await this.crearTransporte({
                host: config.SMTP_HOST, port: puerto, secure: config.SMTP_SECURE === 'true',
                ...(config.SMTP_USER ? { auth: { user: config.SMTP_USER, pass: config.SMTP_PASSWORD } } : {}),
                connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
                disableFileAccess: true, disableUrlAccess: true
            });
        } catch {
            return { estado: 'FALLIDA', errorCodigo: 'SMTP_SETUP_FAILED' };
        }

        const mensaje = {
            from: config.SMTP_FROM,
            to: datos.correo,
            subject: `Parroquia · Inscripción aprobada · ${texto(datos.radicado)}`,
            text: [
                `Tu inscripción al cursillo de ${nombres[datos.cursillo_codigo]} ha sido aprobada.`,
                `Radicado: ${texto(datos.radicado)}`,
                `Cursillo: ${texto(datos.cursillo_nombre)}`,
                `Grupo: ${texto(datos.grupo_nombre)}`,
                `Fecha de inicio: ${texto(datos.fecha_inicio)}`,
                `Fecha de fin: ${texto(datos.fecha_fin)}`,
                `Horario: ${texto(datos.hora_inicio)} a ${texto(datos.hora_fin)}`,
                `Lugar: ${texto(datos.aula)}`,
                '',
                datos.cursillo_codigo === 'MATRIMONIO'
                    ? 'Documentos requeridos para el trámite matrimonial, de presentación presencial:'
                    : 'Documentos que debes llevar presencialmente al curso:',
                ...({ BAUTISMO: DOCUMENTOS_BAUTISMO, PRIMERA_COMUNION: DOCUMENTOS_PRIMERA_COMUNION,
                    CONFIRMACION: DOCUMENTOS_CONFIRMACION, MATRIMONIO: DOCUMENTOS_MATRIMONIO }[datos.cursillo_codigo])
                    .map(documento => `- ${documento}`),
                ...(datos.cursillo_codigo === 'MATRIMONIO' ? [
                    'El certificado de cursillo prematrimonial corresponde al trámite de la boda; no se exige para inscribirse a este cursillo.',
                    'Consulta con la parroquia la vigencia admitida para las partidas y el momento de presentar cada documento.'
                ] : []),
                '', 'Conserva este correo y tu radicado.',
                'Esta confirmación corresponde al cursillo de preparación; no registra la celebración del sacramento.'
            ].join('\n')
        };
        try {
            const resultado = await this.#transporte.sendMail(mensaje);
            if (Array.isArray(resultado.accepted) && resultado.accepted.length > 0) {
                // Aceptación SMTP; no es confirmación de entrega ni de lectura.
                return { estado: 'ENVIADA', mensajeId: resultado.messageId || null };
            }
            if (Array.isArray(resultado.rejected) && resultado.rejected.length > 0) {
                return { estado: 'FALLIDA', errorCodigo: 'SMTP_REJECTED' };
            }
            return { estado: 'INCIERTA', errorCodigo: 'SMTP_UNKNOWN_RESULT' };
        } catch (error) {
            // Un rechazo explícito o un fallo previo al envío permite reintento.
            if (Number.isInteger(error.responseCode) && error.responseCode >= 400 && error.responseCode <= 599) {
                return { estado: 'FALLIDA', errorCodigo: 'SMTP_REJECTED' };
            }
            if (['EAUTH', 'EDNS', 'ECONNECTION', 'ECONNREFUSED', 'EENVELOPE'].includes(error.code)) {
                return { estado: 'FALLIDA', errorCodigo: 'SMTP_PRE_SEND_FAILED' };
            }
            // Timeout/corte puede ocurrir después de que SMTP aceptó el correo.
            // No propagar errores con destinatarios, credenciales o contenido.
            return { estado: 'INCIERTA', errorCodigo: 'SMTP_UNKNOWN_RESULT' };
        }
    }
}
