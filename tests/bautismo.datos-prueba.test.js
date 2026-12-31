import test from 'node:test';
import assert from 'node:assert/strict';
import { generarDatosBautismo } from '../public/bautismo.datos-prueba.js';
import { validarInscripcionBautismo } from '../src/modules/cursillos/bautismo/bautismo.validators.js';

test('autollenado genera formularios válidos con NUIP distintos y las tres variantes familiares', () => {
    const nuips = new Set();
    const variantes = new Set();
    for (let i = 0; i < 60; i++) {
        const datos = generarDatosBautismo();
        assert.ok(datos.nombreNino.startsWith('Prueba Bautismo '));
        assert.ok(!nuips.has(datos.nuip)); nuips.add(datos.nuip);
        const validado = validarInscripcionBautismo({ ...datos, grupoId: 7 });
        variantes.add(validado.familiares.map(f => f.rol).join(','));
        assert.ok(!Object.hasOwn(datos, 'estado'));
    }
    assert.equal(variantes.size, 3);
});
