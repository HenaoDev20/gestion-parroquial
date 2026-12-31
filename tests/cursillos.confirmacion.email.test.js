import test from 'node:test';
import assert from 'node:assert/strict';
import { ConfirmacionCursillosEmail } from '../src/modules/cursillos/shared/confirmacion.email.js';

const datos = { correo: 'prueba@example.com', radicado: 'CUR-BAU-2026-00009', cursillo_codigo: 'BAUTISMO',
    cursillo_nombre: 'Bautismo', grupo_nombre: 'Grupo ficticio', fecha_inicio: '2026-12-20', fecha_fin: '2026-12-20',
    hora_inicio: '09:00:00', hora_fin: '11:00:00', aula: 'Salón parroquial' };
const config = { SMTP_HOST: 'smtp.example.com', SMTP_FROM: 'Parroquia <parroquia@example.com>', SMTP_PORT: '587',
    SMTP_USER: 'usuario-ficticio', SMTP_PASSWORD: 'clave-ficticia' };

test('correo de Confirmación usa el destinatario de la inscripción y sus datos de grupo sin documentos de otros cursillos', async () => {
    let mensaje;
    const servicio = new ConfirmacionCursillosEmail({ configuracion: () => config,
        crearTransporte: async () => ({ sendMail: async recibido => {
            mensaje = recibido; return { accepted: [recibido.to], messageId: 'TEST-CONF' };
        } }) });
    assert.deepEqual(await servicio.enviarConfirmacion({ ...datos, correo: 'confirmacion@example.com',
        cursillo_codigo: 'CONFIRMACION', cursillo_nombre: 'Confirmación', radicado: 'CUR-CONF-2026-00009',
        numeroDocumento: 'NO-INCLUIR', padrino: { cedula: 'NO-INCLUIR' } }),
    { estado: 'ENVIADA', mensajeId: 'TEST-CONF' });
    assert.equal(mensaje.to, 'confirmacion@example.com');
    assert.match(mensaje.text, /Confirmación ha sido aprobada/);
    for (const valor of ['CUR-CONF-2026-00009', datos.grupo_nombre, datos.fecha_inicio,
        datos.fecha_fin, datos.hora_inicio, datos.hora_fin, datos.aula]) {
        assert.ok(mensaje.text.includes(valor));
    }
    assert.match(mensaje.text, /Documentos que debes llevar presencialmente al curso/);
    assert.ok(mensaje.text.includes('Partida de bautismo del candidato.'));
    assert.ok(mensaje.text.includes('Partida de confirmación del padrino o madrina.'));
    assert.doesNotMatch(mensaje.text, /Partida de matrimonio|niño o niña|Partidas de bautismo de los padres/);
    assert.doesNotMatch(JSON.stringify(mensaje), /NO-INCLUIR|clave-ficticia|usuario-ficticio/);
});

test('correo de Primera Comunión identifica su cursillo sin incluir documentos propios de Bautismo', async () => {
    let mensaje;
    const servicio = new ConfirmacionCursillosEmail({ configuracion: () => config,
        crearTransporte: async () => ({ sendMail: async recibido => {
            mensaje = recibido; return { accepted: [datos.correo], messageId: 'TEST-PC' };
        } }) });
    const resultado = await servicio.enviarConfirmacion({ ...datos, cursillo_codigo: 'PRIMERA_COMUNION',
        cursillo_nombre: 'Primera Comunión', radicado: 'CUR-PC-2026-00009' });
    assert.equal(resultado.estado, 'ENVIADA');
    assert.match(mensaje.text, /Primera Comunión ha sido aprobada/);
    assert.match(mensaje.text, /CUR-PC-2026-00009/);
    assert.ok(mensaje.text.includes(datos.grupo_nombre));
    for (const documento of ['Partida de bautismo del niño o niña.',
        'Registro civil de nacimiento o tarjeta de identidad del niño o niña.',
        'Partidas de bautismo de los padres.']) {
        assert.ok(mensaje.text.includes(documento));
    }
    assert.match(mensaje.text, /Documentos que debes llevar presencialmente/);
    assert.doesNotMatch(mensaje.text, /Partida de matrimonio|padrinos/);
});

test('correo incluye aprobación, grupo y documentos físicos sin datos protegidos ni credenciales', async () => {
    let mensaje; let opciones; let creaciones = 0;
    const servicio = new ConfirmacionCursillosEmail({ configuracion: () => config,
        crearTransporte: async opcionesRecibidas => {
            creaciones++; opciones = opcionesRecibidas;
            return { sendMail: async recibido => { mensaje = recibido;
                return { accepted: [datos.correo], messageId: 'mensaje-ficticio' }; } };
        } });
    assert.deepEqual(await servicio.enviarConfirmacion({ ...datos, nuip: 'NO-INCLUIR', cedula: 'NO-INCLUIR' }),
        { estado: 'ENVIADA', mensajeId: 'mensaje-ficticio' });
    assert.equal(mensaje.to, datos.correo);
    for (const valor of [datos.radicado, datos.grupo_nombre, datos.fecha_inicio, datos.hora_inicio, datos.aula,
        'Partida de matrimonio', 'partidas de bautismo', 'Registro civil', 'Partida de confirmación']) {
        assert.ok(mensaje.text.includes(valor));
    }
    assert.doesNotMatch(JSON.stringify(mensaje), /NO-INCLUIR|clave-ficticia|usuario-ficticio/);
    assert.equal(opciones.disableFileAccess, true);
    await servicio.enviarConfirmacion(datos);
    assert.equal(creaciones, 1);
});

test('configuración o destinatario inválidos no construyen transporte ni intentan envío', async () => {
    for (const configuracion of [{}, { ...config, SMTP_PORT: 'incorrecto' }, { ...config, SMTP_PASSWORD: '' }]) {
        const servicio = new ConfirmacionCursillosEmail({ configuracion: () => configuracion,
            crearTransporte: () => assert.fail('No debe construir transporte') });
        assert.equal((await servicio.enviarConfirmacion(datos)).errorCodigo, 'SMTP_NOT_CONFIGURED');
    }
    const servicio = new ConfirmacionCursillosEmail({ crearTransporte: () => assert.fail('No enviar') });
    for (const correo of ['', 'sin-correo', 'uno@example.com,dos@example.com', 'prueba@example.com\r\nBcc: otro@example.com']) {
        assert.equal((await servicio.enviarConfirmacion({ ...datos, correo })).errorCodigo, 'INVALID_RECIPIENT');
    }
    assert.equal((await servicio.enviarConfirmacion({ ...datos, cursillo_codigo: 'DESCONOCIDO' })).errorCodigo,
        'INVALID_CONFIRMATION_DATA');
});

test('correo matrimonial incluye sus seis requisitos sin exigir el certificado para inscribirse', async () => {
    let mensaje;
    const servicio = new ConfirmacionCursillosEmail({ configuracion: () => config,
        crearTransporte: async () => ({ sendMail: async recibido => {
            mensaje = recibido; return { accepted: [recibido.to] };
        } }) });
    assert.equal((await servicio.enviarConfirmacion({ ...datos, cursillo_codigo: 'MATRIMONIO',
        cursillo_nombre: 'Matrimonio', radicado: 'CUR-MAT-TEST' })).estado, 'ENVIADA');
    assert.match(mensaje.text, /Matrimonio ha sido aprobada/);
    for (const valor of ['fecha reciente', 'Registros civiles', 'Fotocopias de las cédulas de ambos',
        'Una foto tamaño documento', 'Certificado de cursillo prematrimonial', 'testigos del matrimonio (padrinos)']) {
        assert.ok(mensaje.text.includes(valor));
    }
    assert.match(mensaje.text, /no se exige para inscribirse/);
    assert.equal(mensaje.text.split('\n').filter(linea => linea.startsWith('- ')).length, 6);
});

test('rechazo confirmado permite reintento y fallo incierto no simula aceptación', async () => {
    for (const [error, estado] of [[{ responseCode: 550 }, 'FALLIDA'], [{ code: 'EAUTH' }, 'FALLIDA'],
        [{ code: 'ECONNREFUSED' }, 'FALLIDA'], [{ code: 'ETIMEDOUT' }, 'INCIERTA'],
        [{ code: 'ESOCKET' }, 'INCIERTA'], [{}, 'INCIERTA']]) {
        let envios = 0;
        const servicio = new ConfirmacionCursillosEmail({ configuracion: () => config,
            crearTransporte: async () => ({ sendMail: async () => {
                envios++; throw Object.assign(new Error('credenciales privadas'), error);
            } }) });
        const resultado = await servicio.enviarConfirmacion(datos);
        assert.equal(resultado.estado, estado);
        assert.equal(envios, 1);
        assert.doesNotMatch(JSON.stringify(resultado), /credenciales privadas|prueba@example/);
    }
});

test('respuestas SMTP incompletas o rechazadas se clasifican sin prometer entrega', async () => {
    for (const [respuesta, estado] of [[{ rejected: [datos.correo], accepted: [] }, 'FALLIDA'], [{}, 'INCIERTA']]) {
        const servicio = new ConfirmacionCursillosEmail({ configuracion: () => config,
            crearTransporte: async () => ({ sendMail: async () => respuesta }) });
        assert.equal((await servicio.enviarConfirmacion(datos)).estado, estado);
    }
});

test('fallo al preparar transporte es seguro y permite un intento posterior', async () => {
    let intentos = 0;
    const servicio = new ConfirmacionCursillosEmail({ configuracion: () => config,
        crearTransporte: async () => {
            if (++intentos === 1) throw new Error('configuración privada');
            return { sendMail: async () => ({ accepted: [datos.correo] }) };
        } });
    assert.deepEqual(await servicio.enviarConfirmacion(datos), { estado: 'FALLIDA', errorCodigo: 'SMTP_SETUP_FAILED' });
    assert.equal((await servicio.enviarConfirmacion(datos)).estado, 'ENVIADA');
});
