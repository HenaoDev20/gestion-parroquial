import test from 'node:test';
import assert from 'node:assert/strict';
import { validarInscripcionBautismo } from '../src/modules/cursillos/bautismo/bautismo.validators.js';

const reloj = { ahora: new Date('2026-11-18T02:00:00Z') }; // En Bogotá aún es 17.
const formulario = () => ({
    grupoId: '7', nombreNino: '  Ana María  ', nuip: '00123456789', sexo: 'F',
    fechaNacimiento: '2020-02-29',
    madreNombre: 'María Pérez', madreCedula: '00123456', madreCiudad: 'Bogotá',
    madreCelular: '3000000000', madreEstadoCivil: 'Soltera',
    padrinoNombre: "Juan O'Neill", padrinoCedula: '12345678', padrinoEstadoCivil: 'Soltero'
});

test('bautismo acepta madre y padrino, conserva ceros y no admite identidad del cliente', () => {
    const body = { ...formulario(), parroquiaId: 999, usuarioId: 999, estado: 'APROBADA' };
    const original = structuredClone(body);
    const datos = validarInscripcionBautismo(body, reloj);
    assert.equal(datos.grupoId, 7);
    assert.equal(datos.nombreNino, 'Ana María');
    assert.equal(datos.nuip, '00123456789');
    assert.equal(datos.familiares[0].cedula, '00123456');
    assert.deepEqual(datos.familiares.map(f => f.rol), ['MADRE', 'PADRINO']);
    assert.ok(!('parroquiaId' in datos) && !('usuarioId' in datos) && !('estado' in datos));
    assert.deepEqual(body, original);
});

test('bautismo admite padre y madrina sin exigir personas ausentes', () => {
    const base = formulario();
    for (const clave of Object.keys(base)) {
        if (clave.startsWith('madre') || clave.startsWith('padrino')) delete base[clave];
    }
    const datos = validarInscripcionBautismo({ ...base,
        padreNombre: 'José Pérez', padreCedula: '123456', padreCiudad: 'Ciudad',
        padreCelular: '3110000000', padreEstadoCivil: 'Soltero',
        madrinaNombre: 'Ana Gómez', madrinaCedula: '1234567', madrinaEstadoCivil: 'Soltera'
    }, reloj);
    assert.deepEqual(datos.familiares.map(f => f.rol), ['PADRE', 'MADRINA']);
    assert.equal(datos.familiares[1].celular, null);
});

test('bautismo rechaza formatos, fechas imposibles y grupo inválido sin exponer valores', () => {
    const casos = [
        { grupoId: true }, { grupoId: '1e0' }, { grupoId: 0 }, { grupoId: '9007199254740993' },
        { nuip: '123' }, { nuip: 1234567890 }, { sexo: 'X' },
        { nombreNino: ' ' }, { nombreNino: '<script>' },
        { fechaNacimiento: '2025-02-29' }, { fechaNacimiento: '2020-04-31' },
        { fechaNacimiento: '0000-01-01' }, { fechaNacimiento: '2020-2-01' },
        { madreCedula: '123' }, { madreCelular: '2000000000' },
        { madreCiudad: '' }, { madreEstadoCivil: '' }, { padrinoNombre: '' }
    ];
    for (const cambio of casos) {
        assert.throws(() => validarInscripcionBautismo({ ...formulario(), ...cambio }, reloj),
            error => error.status === 400 && error.code === 'VALIDATION_ERROR');
    }
});

test('bautismo compara nacimiento con el día de Bogotá y rechaza hoy y futuro', () => {
    for (const fechaNacimiento of ['2026-11-17', '2026-11-18', '2999-01-01']) {
        assert.throws(() => validarInscripcionBautismo({ ...formulario(), fechaNacimiento }, reloj),
            error => error.code === 'VALIDATION_ERROR');
    }
    assert.equal(validarInscripcionBautismo({ ...formulario(), fechaNacimiento: '2026-11-16' }, reloj)
        .fechaNacimiento, '2026-11-16');
});

test('bautismo rechaza ausencia de bloques o familiares parcialmente diligenciados', () => {
    for (const prefijos of [['madre'], ['padrino'], ['madre', 'padrino']]) {
        const body = formulario();
        for (const clave of Object.keys(body)) {
            if (prefijos.some(prefijo => clave.startsWith(prefijo))) delete body[clave];
        }
        assert.throws(() => validarInscripcionBautismo(body, reloj), e => e.status === 400);
    }
    assert.throws(() => validarInscripcionBautismo({ ...formulario(), padreCedula: '123456' }, reloj),
        e => e.status === 400);
    for (const body of [null, undefined, [], 'texto']) {
        assert.throws(() => validarInscripcionBautismo(body, reloj), e => e.status === 400);
    }
});
