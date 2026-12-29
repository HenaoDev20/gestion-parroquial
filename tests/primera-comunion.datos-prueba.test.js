import test from 'node:test';
import assert from 'node:assert/strict';
import { generarDatosPrimeraComunion } from '../public/primera-comunion.datos-prueba.js';
import { validarInscripcionPrimeraComunion } from '../src/modules/cursillos/primera-comunion/primera-comunion.validators.js';

test('autollenado de Primera Comunión produce formularios válidos, documentos distintos y variantes de progenitores', () => {
    const documentos = new Set(); const variantes = new Set();
    for (let i = 0; i < 90; i++) {
        const datos = generarDatosPrimeraComunion();
        assert.equal(datos.primerNombreNino, 'Prueba');
        assert.match(datos.documentoNino, /^PC[0-9]{9}$/);
        assert.equal(documentos.has(datos.documentoNino), false);
        documentos.add(datos.documentoNino);
        const validado = validarInscripcionPrimeraComunion({ ...datos, grupoId: 8 });
        variantes.add(validado.progenitores.map(p => p.rol).join(','));
        for (const campo of ['correoContacto', 'grupoId', 'parroquiaId', 'usuarioId', 'estado']) {
            assert.equal(Object.hasOwn(datos, campo), false);
        }
    }
    assert.deepEqual([...variantes].sort(), ['MADRE', 'PADRE', 'PADRE,MADRE']);
});
