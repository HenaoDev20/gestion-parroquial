import test from 'node:test';
import assert from 'node:assert/strict';
import { ejecutar, generarFormulario, opciones } from '../scripts/probar-bautismo.js';
import { validarInscripcionBautismo } from '../src/modules/cursillos/bautismo/bautismo.validators.js';

const env = { TEST_BAUTISMO_CORREO: 'prueba@example.com', TEST_BAUTISMO_PASSWORD: 'secreto-ficticio',
    TEST_BAUTISMO_URL: 'http://localhost:3000', PUBLIC_ORIGIN: 'http://localhost:3000' };
const respuesta = (datos, status = 200, headers = {}) => new Response(JSON.stringify({
    data: datos, errors: status >= 400 ? [{ code: 'CAPACITY_FULL' }] : []
}), { status, headers: { 'Content-Type': 'application/json', ...headers } });

test('generador produce variantes válidas, marcadas como prueba, sin NUIP repetido en el lote', () => {
    const usados = new Set();
    for (let i = 0; i < 100; i++) {
        const datos = generarFormulario(7, i, usados);
        assert.ok(datos.nombreNino.startsWith('Prueba Bautismo '));
        assert.ok(validarInscripcionBautismo(datos));
        assert.equal(usados.size, i + 1);
    }
});

test('CLI valida argumentos y la simulación no usa red ni credenciales', async () => {
    assert.deepEqual(opciones([]), { grupo: null, cantidad: 1, simular: false });
    for (const args of [['--cantidad', '0'], ['--cantidad', '101'], ['--grupo', 'true'],
        ['--grupo'], ['--simular'], ['--otro'], ['--cantidad', '1', '--cantidad', '2']]) {
        assert.throws(() => opciones(args));
    }
    const logs = [];
    await ejecutar(['--simular', '--grupo', '7', '--cantidad', '2'], {
        env: {}, log: value => logs.push(value), fetchApi: () => assert.fail('No debe acceder a red')
    });
    assert.equal(JSON.parse(logs[0]).length, 2);
});

test('script autentica, envía cookie y Origin, y registra la cantidad solicitada sin filtrar secretos', async () => {
    const posts = []; const logs = []; const usados = new Set();
    const fetchApi = async (url, options) => {
        assert.equal(options.headers.Origin, env.PUBLIC_ORIGIN);
        assert.equal(options.redirect, 'error');
        if (url.endsWith('/login')) {
            assert.equal(JSON.parse(options.body).password, env.TEST_BAUTISMO_PASSWORD);
            return respuesta({}, 200, { 'Set-Cookie': 'parroquia_session=cookie-ficticia; HttpOnly; Path=/' });
        }
        assert.equal(options.headers.Cookie, 'parroquia_session=cookie-ficticia');
        if (url.endsWith('/grupos')) return respuesta([{ id: '7' }]);
        assert.equal(options.method, 'POST');
        const datos = JSON.parse(options.body);
        validarInscripcionBautismo(datos);
        assert.ok(!usados.has(datos.nuip)); usados.add(datos.nuip); posts.push(datos);
        return respuesta({ id: String(posts.length), radicado: 'CUR-TEST-' + posts.length, estado: 'PENDIENTE_DOCUMENTOS' }, 201);
    };
    await ejecutar(['--grupo', '7', '--cantidad', '3'], { env, fetchApi, log: value => logs.push(value) });
    assert.equal(posts.length, 3);
    assert.ok(!logs.join().includes(env.TEST_BAUTISMO_PASSWORD));
    assert.ok(!logs.join().includes('cookie-ficticia'));
});

test('script se detiene ante falta de cupo sin enviar el resto del lote', async () => {
    let posts = 0;
    const fetchApi = async url => {
        if (url.endsWith('/login')) return respuesta({}, 200, { 'Set-Cookie': 'parroquia_session=prueba; Path=/' });
        if (url.endsWith('/grupos')) return respuesta([{ id: '7' }]);
        posts++;
        return respuesta(null, 409);
    };
    await assert.rejects(ejecutar(['--cantidad', '3'], { env, fetchApi, log: () => {} }), /409: CAPACITY_FULL/);
    assert.equal(posts, 1);
});

test('script no reintenta POST con respuesta incierta y no escribe sin grupo abierto', async () => {
    for (const grupos of [[], [{ id: '7' }]]) {
        let posts = 0;
        const fetchApi = async url => {
            if (url.endsWith('/login')) return respuesta({}, 200, { 'Set-Cookie': 'parroquia_session=prueba' });
            if (url.endsWith('/grupos')) return respuesta(grupos);
            posts++; throw new Error('Sin red');
        };
        await assert.rejects(ejecutar([], { env, fetchApi, log: () => {} }),
            grupos.length ? /No se reintenta/ : /grupo abierto/);
        assert.equal(posts, grupos.length ? 1 : 0);
    }
});

test('script no envía credenciales a destinos remotos ni funciona sin credenciales', async () => {
    const fetchApi = () => assert.fail('No debe enviar ninguna petición');
    await assert.rejects(ejecutar([], { env: { ...env, TEST_BAUTISMO_URL: 'https://example.com' }, fetchApi }), /local/);
    await assert.rejects(ejecutar([], { env: {}, fetchApi }), /CORREO/);
});
