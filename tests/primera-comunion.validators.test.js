import test from 'node:test';
import assert from 'node:assert/strict';
import { validarInscripcionPrimeraComunion as validar } from '../src/modules/cursillos/primera-comunion/primera-comunion.validators.js';

const reloj = { ahora: new Date('2026-12-17T02:00:00Z') }; // En Bogotá aún es 16.
const formulario = () => ({ grupoId: '7', primerNombreNino: ' Ana ', primerApellidoNino: "O'Neill",
    documentoNino: '00ab123456', sexoNino: 'F', fechaNacimiento: '2016-02-29',
    parroquiaBautismo: 'Parroquia ficticia', ciudadDeptoBautismo: 'Ciudad ficticia',
    telefonoContacto: '3000000000', madreNombre: 'María Prueba', madreDocumento: '00123456',
    madreExpedicionDocumento: 'Bogotá' });

test('Primera Comunión normaliza datos, conserva ceros, admite madre sin padrinos y excluye identidad del cliente', () => {
    const body = { ...formulario(), parroquiaId: 999, usuarioId: 999, estado: 'APROBADA', edadNino: 99,
        padrinoNombre: 'No corresponde', progenitores: [{ rol: 'OTRO' }] };
    const original = structuredClone(body);
    const datos = validar(body, reloj);
    assert.equal(datos.primerNombreNino, 'Ana');
    assert.equal(datos.documentoNino, '00AB123456');
    assert.equal(datos.segundoNombreNino, null);
    assert.equal(datos.segundoApellidoNino, null);
    assert.deepEqual(datos.progenitores, [{ rol: 'MADRE', nombreCompleto: 'María Prueba',
        documento: '00123456', expedicionDocumento: 'Bogotá' }]);
    for (const campo of ['parroquiaId', 'usuarioId', 'estado', 'edadNino', 'padrinoNombre']) {
        assert.equal(Object.hasOwn(datos, campo), false);
    }
    assert.deepEqual(body, original);
});

test('admite padre o ambos progenitores, nombres opcionales y fijo del diccionario', () => {
    const base = formulario();
    delete base.madreNombre; delete base.madreDocumento; delete base.madreExpedicionDocumento;
    const padre = { padreNombre: 'José Prueba', padreDocumento: '00012345678', padreExpedicionDocumento: 'Ciudad' };
    const datos = validar({ ...base, ...padre, segundoNombreNino: 'María', segundoApellidoNino: 'Prueba',
        telefonoContacto: '1234567' }, reloj);
    assert.deepEqual(datos.progenitores.map(p => p.rol), ['PADRE']);
    assert.equal(datos.segundoNombreNino, 'María');
    assert.deepEqual(validar({ ...formulario(), ...padre }, reloj).progenitores.map(p => p.rol), ['PADRE', 'MADRE']);
});

test('rechaza formatos inválidos y no revela valores personales en errores', () => {
    const casos = [{ grupoId: true }, { grupoId: '1e2' }, { grupoId: 0 }, { grupoId: Number.MAX_SAFE_INTEGER + 1 },
        { documentoNino: 12345678 }, { documentoNino: 'AB-123456' }, { documentoNino: '1234567' },
        { documentoNino: '1234567890123' }, { primerNombreNino: '<script>' }, { segundoNombreNino: false },
        { primerApellidoNino: 'A'.repeat(41) }, { sexoNino: 'X' }, { parroquiaBautismo: '' },
        { ciudadDeptoBautismo: 'x'.repeat(121) }, { telefonoContacto: '2000000000' },
        { telefonoContacto: '12345678' }, { telefonoContacto: true }, { madreDocumento: '12345' },
        { madreNombre: '' }, { madreExpedicionDocumento: 'ab' }, { madreDocumento: '123.456' }];
    for (const cambio of casos) {
        assert.throws(() => validar({ ...formulario(), ...cambio }, reloj), e =>
            e.status === 400 && e.code === 'VALIDATION_ERROR' && !e.message.includes('00123456'));
    }
    for (const body of [null, [], 'texto', false]) assert.throws(() => validar(body, reloj), e => e.status === 400);
});

test('exige progenitor completo y no ignora bloques parciales', () => {
    const base = formulario();
    delete base.madreNombre; delete base.madreDocumento; delete base.madreExpedicionDocumento;
    for (const parcial of [{}, { padreDocumento: '00123456' }, { madreExpedicionDocumento: 'Ciudad' }]) {
        assert.throws(() => validar({ ...base, ...parcial }, reloj), e => e.status === 400);
    }
    assert.throws(() => validar({ ...formulario(), padreNombre: 'Padre incompleto' }, reloj), e => e.status === 400);
});

test('valida fecha real anterior al día de Bogotá sin imponer rango de edad no acordado', () => {
    for (const fechaNacimiento of ['2015-02-29', '2016-04-31', '0000-01-01', '2016-2-01',
        '2026-12-16', '2026-12-17', '2999-01-01']) {
        assert.throws(() => validar({ ...formulario(), fechaNacimiento }, reloj), e => e.status === 400);
    }
    for (const fechaNacimiento of ['2016-02-29', '2026-12-15', '2000-01-01']) {
        assert.equal(validar({ ...formulario(), fechaNacimiento }, reloj).fechaNacimiento, fechaNacimiento);
    }
});
