import test from 'node:test';
import assert from 'node:assert/strict';
import { validarInscripcionConfirmacion as validar } from '../src/modules/cursillos/confirmacion/confirmacion.validators.js';

const reloj = { ahora: new Date('2026-12-29T02:00:00Z') }; // Bogotá: aún es 28.
const formulario = () => ({ grupoId: '7', nombreConfirmando: ' Ana María Prueba ', tipoDocumento: 'TI',
    numeroDocumento: '0012345678', edadDeclarada: '15', fechaBautismo: '2012-02-29',
    parroquiaBautismo: 'Parroquia ficticia, Ciudad', celularContacto: '3000000000',
    rolPadrino: 'MADRINA', nombrePadrino: "María O'Neill", cedulaPadrino: '00123456', ciudadExpedicion: 'Bogotá' });

test('Confirmación normaliza campos y devuelve una madrina sin aceptar identidad ni modificar el Body', () => {
    const body = { ...formulario(), parroquiaId: 999, usuarioId: 999, estado: 'APROBADA',
        radicado: 'inventado', padrinos: [{ rol: 'OTRO' }] };
    const original = structuredClone(body);
    const datos = validar(body, reloj);
    assert.equal(datos.grupoId, 7);
    assert.equal(datos.nombreConfirmando, 'Ana María Prueba');
    assert.equal(datos.numeroDocumento, '0012345678');
    assert.equal(datos.edadDeclarada, 15);
    assert.deepEqual(datos.padrino, { rol: 'MADRINA', nombreCompleto: "María O'Neill",
        cedula: '00123456', ciudadExpedicion: 'Bogotá' });
    for (const campo of ['parroquiaId', 'usuarioId', 'estado', 'radicado', 'padrinos']) {
        assert.equal(Object.hasOwn(datos, campo), false);
    }
    assert.deepEqual(body, original);
});

test('admite padrino o madrina, tipos documentales y límites del diccionario sin exigir padres', () => {
    for (const tipoDocumento of ['TI', 'CC', 'NUIP']) {
        for (const rolPadrino of ['PADRINO', 'MADRINA']) {
            for (const edadDeclarada of [10, 99]) {
                const datos = validar({ ...formulario(), tipoDocumento, rolPadrino, edadDeclarada }, reloj);
                assert.equal(datos.padrino.rol, rolPadrino);
                assert.equal(datos.edadDeclarada, edadDeclarada);
            }
        }
    }
    assert.equal(validar({ ...formulario(), numeroDocumento: '0012345', cedulaPadrino: '001234' }, reloj).numeroDocumento, '0012345');
});

test('rechaza formatos, tipos, edad y grupos inválidos sin exponer documentos en el error', () => {
    for (const cambio of [{ grupoId: true }, { grupoId: '1e2' }, { grupoId: 0 }, { grupoId: Number.MAX_SAFE_INTEGER + 1 },
        { nombreConfirmando: '<script>' }, { nombreConfirmando: 'A'.repeat(101) }, { tipoDocumento: 'OTRO' },
        { numeroDocumento: 12345678 }, { numeroDocumento: '123456' }, { numeroDocumento: '12345678901' },
        { numeroDocumento: '123.4567' }, { edadDeclarada: 9 }, { edadDeclarada: 100 }, { edadDeclarada: true },
        { edadDeclarada: 15.5 }, { edadDeclarada: '1e1' }, { parroquiaBautismo: ' ' },
        { parroquiaBautismo: 'x'.repeat(151) }, { parroquiaBautismo: 'Ciudad\nOtra' },
        { celularContacto: '2000000000' }, { celularContacto: '300000000' }, { celularContacto: 3000000000 }]) {
        assert.throws(() => validar({ ...formulario(), ...cambio }, reloj), e =>
            e.status === 400 && e.code === 'VALIDATION_ERROR' && !e.message.includes('0012345678'));
    }
    for (const valor of [null, [], false, 'texto']) {
        assert.throws(() => validar(valor, reloj), e => e.status === 400);
    }
});

test('exige bloque completo y un rol único de padrino o madrina', () => {
    const base = formulario();
    for (const campo of ['rolPadrino', 'nombrePadrino', 'cedulaPadrino', 'ciudadExpedicion']) {
        const incompleto = { ...base }; delete incompleto[campo];
        assert.throws(() => validar(incompleto, reloj), e => e.status === 400);
    }
    for (const cambio of [{ rolPadrino: ['PADRINO', 'MADRINA'] }, { rolPadrino: 'PADRE' },
        { nombrePadrino: ' ' }, { cedulaPadrino: '12345' }, { cedulaPadrino: '12345678901' },
        { ciudadExpedicion: 'A' }, { ciudadExpedicion: 'x'.repeat(101) }]) {
        assert.throws(() => validar({ ...base, ...cambio }, reloj), e => e.status === 400);
    }
});

test('fecha de Bautismo debe existir y ser anterior al día de Bogotá', () => {
    for (const fechaBautismo of ['2011-02-29', '2012-04-31', '0000-01-01', '2012-2-01',
        '2026-12-28', '2026-12-29', '2999-01-01']) {
        assert.throws(() => validar({ ...formulario(), fechaBautismo }, reloj), e => e.status === 400);
    }
    for (const fechaBautismo of ['2012-02-29', '2026-12-27']) {
        assert.equal(validar({ ...formulario(), fechaBautismo }, reloj).fechaBautismo, fechaBautismo);
    }
});
