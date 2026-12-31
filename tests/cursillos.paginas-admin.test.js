import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { iniciarSesionAdministracion } from '../public/cursillo.admin.sesion.js';

function entorno() {
    const nodos = new Map(['cursillosSesion', 'cursillosAcceso', 'cursillosSesionReintentar', 'cursillosAdmin']
        .map(id => [id, { hidden: true, textContent: '', addEventListener() {} }]));
    return { documento: { getElementById: id => nodos.get(id) }, nodos };
}

test('páginas administrativas verifican sesión y rol antes de inicializar controles o consultar inscripciones', async () => {
    for (const estado of ['sinSesion', 'feligrés']) {
        const { documento, nodos } = entorno();
        const verificar = iniciarSesionAdministracion(async ruta => {
            assert.equal(ruta, '/api/auth/me');
            if (estado === 'sinSesion') throw Object.assign(new Error('Sesión'), { status: 401 });
            return { role: estado };
        }, { documento, iniciarGrupos: () => assert.fail('No cargar administración'),
            iniciarInscripciones: () => assert.fail('No consultar inscripciones') });
        await verificar();
        assert.equal(nodos.get('cursillosAdmin').hidden, true);
        assert.equal(nodos.get('cursillosAcceso').hidden, false);
    }
});

test('cada administración inicializa solo sus controles y actualiza su listado al cambiar grupos', async () => {
    for (const role of ['secretaria', 'parroco']) {
        const { documento, nodos } = entorno();
        let grupos = 0; let inscripciones = 0; let inicializaciones = 0; let opciones;
        const verificar = iniciarSesionAdministracion(async () => ({ role }), {
            documento,
            iniciarGrupos: (_api, recibido) => {
                inicializaciones++; opciones = recibido; return async () => { grupos++; };
            },
            iniciarInscripciones: () => async () => { inscripciones++; }
        });
        await verificar();
        assert.equal(nodos.get('cursillosAdmin').hidden, false);
        assert.deepEqual([grupos, inscripciones], [1, 1]);
        await opciones.alCambiar();
        assert.deepEqual([grupos, inscripciones], [1, 2]);
        await verificar();
        assert.equal(inicializaciones, 1);
    }
});

test('grupos de cursillos pendientes funcionan sin un módulo de inscripciones', async () => {
    const { documento } = entorno();
    let cargadas = 0;
    const verificar = iniciarSesionAdministracion(async () => ({ role: 'secretaria' }), {
        documento, iniciarGrupos: () => async () => { cargadas++; }
    });
    await verificar();
    assert.equal(cargadas, 1);
});

test('fallo de verificación permite reintentar y oculta la administración', async () => {
    const { documento, nodos } = entorno();
    const verificar = iniciarSesionAdministracion(async () => { throw new Error('Sin conexión'); }, {
        documento, iniciarGrupos: () => assert.fail('No cargar grupos')
    });
    await verificar();
    assert.equal(nodos.get('cursillosAdmin').hidden, true);
    assert.equal(nodos.get('cursillosSesionReintentar').hidden, false);
});

test('HTML separa grupos e inscripciones por cursillo y el inicio enlaza las páginas nuevas', async () => {
    const hub = await readFile(new URL('../public/cursillos.html', import.meta.url), 'utf8');
    assert.doesNotMatch(hub, /id="(?:bautismoInscripcionesAdmin|primeraComunionInscripcionesAdmin|cursillosGrupoForm)"/);
    for (const [archivo, codigo, propio, ajeno] of [
        ['bautismo.admin.html', 'BAUTISMO', 'bautismoInscripcionesAdmin', 'primeraComunionInscripcionesAdmin'],
        ['primera-comunion.admin.html', 'PRIMERA_COMUNION', 'primeraComunionInscripcionesAdmin', 'bautismoInscripcionesAdmin'],
        ['confirmacion.admin.html', 'CONFIRMACION', 'confirmacionInscripcionesAdmin', 'bautismoInscripcionesAdmin'],
        ['matrimonio.admin.html', 'MATRIMONIO', 'matrimonioInscripcionesAdmin', 'primeraComunionInscripcionesAdmin']
    ]) {
        assert.ok(hub.includes(`href="/${archivo}"`));
        const html = await readFile(new URL(`../public/${archivo}`, import.meta.url), 'utf8');
        assert.ok(html.includes(`data-cursillo="${codigo}"`));
        const selector = html.match(/<select id="cursillosAdminCodigo"[^>]*>([\s\S]*?)<\/select>/)[1];
        assert.equal((selector.match(/<option /g) || []).length, 1);
        assert.ok(selector.includes(`value="${codigo}"`));
        assert.ok(html.includes('id="cursillosGrupoForm"'));
        assert.ok(html.includes('src="/cursillo.admin.page.js"'));
        if (propio) assert.ok(html.includes(`id="${propio}"`));
        assert.ok(!html.includes(`id="${ajeno}"`));
    }
});
