import test from 'node:test';
import assert from 'node:assert/strict';
import { accionesEstadoGrupo } from '../public/cursillos.admin.js';

test('interfaz ofrece únicamente las transiciones del ciclo de grupos', () => {
    const esperados = {
        BORRADOR: ['ABIERTO'], ABIERTO: ['CERRADO', 'FINALIZADO'],
        CERRADO: ['ABIERTO', 'FINALIZADO'], FINALIZADO: []
    };
    for (const [estado, destinos] of Object.entries(esperados)) {
        assert.deepEqual(accionesEstadoGrupo({ estado, cursillo_activo: true }).map(a => a.destino), destinos);
    }
    assert.deepEqual(accionesEstadoGrupo({ estado: 'OTRO', cursillo_activo: true }), []);
});

test('catálogo inactivo bloquea apertura pero permite cerrar y finalizar', () => {
    for (const estado of ['BORRADOR', 'CERRADO']) {
        const abrir = accionesEstadoGrupo({ estado, cursillo_activo: false }).find(a => a.destino === 'ABIERTO');
        assert.equal(abrir.deshabilitada, true);
    }
    for (const estado of ['ABIERTO', 'CERRADO']) {
        assert.ok(accionesEstadoGrupo({ estado, cursillo_activo: false })
            .filter(a => a.destino !== 'ABIERTO').every(a => !a.deshabilitada));
    }
});
