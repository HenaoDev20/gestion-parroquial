import test from 'node:test';
import assert from 'node:assert/strict';
import { validarInscripcionMatrimonio as validar } from '../src/modules/cursillos/matrimonio/matrimonio.validators.js';

const formulario = () => ({ grupoId: '7', fechaProbableBoda: '2028-02-29', parroquiaBoda: ' Parroquia Prueba, Bogotá ',
    contrayentes: [
        { nombreCompleto: ' Ana María Prueba ', cedula: '00123456', celular: '3000000000', correo: ' ana@example.com ' },
        { nombreCompleto: "Luis O'Neill", cedula: '00123457', celular: '3110000000', correo: 'luis@example.com' }
    ] });
const invalido = fn => assert.throws(fn, e => e.status === 400 && e.code === 'VALIDATION_ERROR'
    && !/00123456|ana@example.com/.test(e.message));

test('Matrimonio normaliza sin mutar el formulario y asigna posiciones sin aceptar identidades ni estados', () => {
    const body = { ...formulario(), parroquiaId: 999, usuarioId: 999, estado: 'APROBADA', radicado: 'inventado' };
    body.contrayentes[0].posicion = 99;
    body.contrayentes[0].versionClave = 'inventada';
    const original = structuredClone(body);
    const datos = validar(body);
    assert.deepEqual(body, original);
    assert.deepEqual(Object.keys(datos), ['grupoId', 'fechaProbableBoda', 'parroquiaBoda', 'contrayentes']);
    assert.equal(datos.grupoId, 7);
    assert.equal(datos.parroquiaBoda, 'Parroquia Prueba, Bogotá');
    assert.deepEqual(datos.contrayentes[0], { posicion: 1, nombreCompleto: 'Ana María Prueba',
        cedula: '00123456', celular: '3000000000', correo: 'ana@example.com' });
    assert.equal(datos.contrayentes[1].posicion, 2);
});

test('exige exactamente dos personas completas y documentos distintos tras normalizar', () => {
    for (const contrayentes of [undefined, null, {}, [], [formulario().contrayentes[0]],
        [...formulario().contrayentes, formulario().contrayentes[0]], [null, {}], new Array(2)]) {
        invalido(() => validar({ ...formulario(), contrayentes }));
    }
    for (const indice of [0, 1]) {
        for (const campo of ['nombreCompleto', 'cedula', 'celular', 'correo']) {
            const body = formulario(); delete body.contrayentes[indice][campo];
            invalido(() => validar(body));
        }
    }
    const body = formulario(); body.contrayentes[1].cedula = ' 00123456 ';
    invalido(() => validar(body));
});

test('valida formatos de ambos contrayentes sin revelar datos personales en errores', () => {
    for (const indice of [0, 1]) {
        for (const cambio of [{ nombreCompleto: '<script>' }, { nombreCompleto: 'A'.repeat(101) },
            { cedula: 123456 }, { cedula: '12345' }, { cedula: '12345678901' }, { cedula: '123.456' },
            { celular: '2000000000' }, { celular: '300000000' }, { celular: 3000000000 },
            { correo: 'sin-correo' }, { correo: 'a@example.com,b@example.com' },
            { correo: 'a@example.com\r\nBcc: otro@example.com' }, { correo: 'a'.repeat(255) + '@example.com' }]) {
            const body = formulario(); Object.assign(body.contrayentes[indice], cambio);
            invalido(() => validar(body));
        }
    }
});

test('valida fechas reales, parroquia y grupo; comparación con final del curso queda para el Service', () => {
    for (const fechaProbableBoda of ['2027-02-29', '2028-04-31', '0000-01-01', '2028-2-01', null]) {
        invalido(() => validar({ ...formulario(), fechaProbableBoda }));
    }
    for (const cambio of [{ grupoId: true }, { grupoId: 0 }, { grupoId: '1e2' },
        { grupoId: Number.MAX_SAFE_INTEGER + 1 }, { parroquiaBoda: ' ' },
        { parroquiaBoda: 'x'.repeat(151) }, { parroquiaBoda: 'Parroquia\nOtra' }]) {
        invalido(() => validar({ ...formulario(), ...cambio }));
    }
    for (const body of [null, undefined, [], false, 'texto']) invalido(() => validar(body));
    assert.equal(validar({ ...formulario(), fechaProbableBoda: '2020-01-01' }).fechaProbableBoda, '2020-01-01');
});

test('no exige campos opcionales ni correos o celulares diferentes', () => {
    const body = formulario();
    body.contrayentes[1].correo = body.contrayentes[0].correo;
    body.contrayentes[1].celular = body.contrayentes[0].celular;
    assert.equal(validar(body).contrayentes.length, 2);
});
