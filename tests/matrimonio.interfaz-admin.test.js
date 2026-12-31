import test from 'node:test';
import assert from 'node:assert/strict';
import { iniciarInscripcionesMatrimonio } from '../public/matrimonio.inscripciones.admin.js';
import { iniciarDetalleMatrimonio } from '../public/matrimonio.detalle.admin.js';

function entorno() {
    const nodos = new Map();
    function elemento() {
        return { children: [], value: '', hidden: false, disabled: false, textContent: '', listeners: {},
            classList: { add() {}, remove() {} }, focus() { this.enfocado = true; }, append(...hijos) { this.children.push(...hijos); },
            replaceChildren(...hijos) { this.children = hijos; }, setAttribute() {}, querySelectorAll() { return []; },
            addEventListener(tipo, fn) { this.listeners[tipo] = fn; } };
    }
    const nodo = id => { if (!nodos.has(id)) nodos.set(id, elemento()); return nodos.get(id); };
    return { nodo, documento: { getElementById: nodo, createElement: elemento } };
}

test('aprobar pareja desde interfaz confirma, bloquea duplicados y actualiza su estado', async () => {
    const anterior = globalThis.document; const ventana = globalThis.window;
    const { nodo, documento } = entorno(); globalThis.document = documento;
    let aceptar = false; globalThis.window = { confirm: () => aceptar };
    try {
        let resolver; let aprobada = false; const escrituras = [];
        const cargar = iniciarInscripcionesMatrimonio(async (ruta, opciones) => {
            if (opciones) {
                escrituras.push([ruta, opciones]);
                await new Promise(resolve => { resolver = resolve; });
                aprobada = true; return { radicado: 'TEST', yaAprobada: false };
            }
            if (ruta.endsWith('/admin/grupos')) return [];
            return [{ id: 9, radicado: 'TEST', nombre_contrayente_1: 'Ana Prueba', nombre_contrayente_2: 'Luis Prueba',
                estado: aprobada ? 'APROBADA' : 'PENDIENTE_APROBACION' }];
        });
        await cargar();
        const boton = nodo('matrimonioInscripcionesFilas').children[0].children.at(-1).children[1];
        await boton.listeners.click(); assert.equal(escrituras.length, 0);
        aceptar = true;
        const pendiente = boton.listeners.click();
        await boton.listeners.click();
        assert.equal(escrituras.length, 1);
        assert.equal(nodo('matrimonioInscripcionesCampos').disabled, true);
        assert.deepEqual(escrituras[0], ['/api/cursillos/matrimonio/admin/inscripciones/9/aprobar', { method: 'PATCH' }]);
        resolver(); await pendiente;
        assert.equal(nodo('matrimonioInscripcionesFilas').children[0].children.at(-1).children.length, 1);
        assert.match(nodo('matrimonioInscripcionesAprobacionMensaje').textContent, /aprobada correctamente/);
        assert.equal(nodo('matrimonioInscripcionesCampos').disabled, false);
    } finally { globalThis.document = anterior; globalThis.window = ventana; }
});

test('fallo de aprobación informa sin anunciar éxito ni reintentar automáticamente', async () => {
    const anterior = globalThis.document; const ventana = globalThis.window;
    const { nodo, documento } = entorno(); globalThis.document = documento;
    globalThis.window = { confirm: () => true };
    try {
        let escrituras = 0;
        const cargar = iniciarInscripcionesMatrimonio(async (ruta, opciones) => {
            if (opciones) { escrituras++; throw new Error('Conexión interrumpida'); }
            return ruta.endsWith('/admin/grupos') ? [] : [{ id: 9, radicado: 'TEST', estado: 'PENDIENTE_APROBACION' }];
        });
        await cargar();
        await nodo('matrimonioInscripcionesFilas').children[0].children.at(-1).children[1].listeners.click();
        assert.equal(escrituras, 1);
        assert.match(nodo('matrimonioInscripcionesAprobacionMensaje').textContent, /No se pudo confirmar/);
        assert.equal(nodo('matrimonioInscripcionesTabla').hidden, true);
        assert.equal(nodo('matrimonioInscripcionesReintentar').hidden, false);
        assert.equal(nodo('matrimonioInscripcionesCampos').disabled, false);
    } finally { globalThis.document = anterior; globalThis.window = ventana; }
});

test('interfaz matrimonial presenta parejas como texto, pagina y conserva filtros', async () => {
    const anterior = globalThis.document; const { nodo, documento } = entorno(); globalThis.document = documento;
    try {
        const consultas = [];
        const cargar = iniciarInscripcionesMatrimonio(async ruta => {
            consultas.push(ruta);
            if (ruta.endsWith('/admin/grupos')) return [{ id: 7, nombre: 'Grupo', estado: 'ABIERTO' }];
            return Array.from({ length: 21 }, (_, i) => ({ id: i + 1, radicado: 'TEST',
                nombre_contrayente_1: '<b>Ana Prueba</b>', nombre_contrayente_2: 'Luis Prueba',
                estado: 'PENDIENTE_APROBACION', fecha_probable_boda: '2027-03-01' }));
        });
        await cargar();
        assert.equal(consultas[0], '/api/cursillos/MATRIMONIO/admin/grupos');
        const filas = nodo('matrimonioInscripcionesFilas').children;
        assert.equal(filas.length, 20);
        assert.equal(filas[0].children[2].textContent, '<b>Ana Prueba</b>');
        assert.equal(filas[0].children[3].textContent, 'Luis Prueba');
        assert.equal(filas[0].children[8].textContent, '01/03/2027');
        nodo('matrimonioInscripcionesGrupo').value = '7';
        nodo('matrimonioInscripcionesEstado').value = 'PENDIENTE_APROBACION';
        nodo('matrimonioInscripcionesFiltros').listeners.submit({ preventDefault() {} });
        await new Promise(setImmediate);
        nodo('matrimonioInscripcionesSiguiente').listeners.click();
        await new Promise(setImmediate);
        const url = new URL(consultas.at(-1), 'http://localhost');
        assert.equal(url.searchParams.get('grupoId'), '7');
        assert.equal(url.searchParams.get('estado'), 'PENDIENTE_APROBACION');
        assert.equal(url.searchParams.get('offset'), '20');
        assert.equal(url.searchParams.get('limite'), '21');
    } finally { globalThis.document = anterior; }
});

test('detalle matrimonial presenta ambos contrayentes como texto y limpia al cerrar', async () => {
    const anterior = globalThis.document; const { nodo, documento } = entorno(); globalThis.document = documento;
    try {
        const detalle = iniciarDetalleMatrimonio(async ruta => {
            assert.equal(ruta, '/api/cursillos/matrimonio/admin/inscripciones/9');
            return { radicado: 'TEST', estado: 'PENDIENTE_APROBACION', fechaProbableBoda: '2027-03-01',
                contrayentes: [1, 2].map(posicion => ({ posicion, nombreCompleto: '<b>Persona Prueba</b>',
                    cedula: `0012345${posicion}`, celular: '3000000000', correo: `${posicion}@example.com` })) };
        });
        const origen = { isConnected: true, focus() { this.enfocado = true; } };
        await detalle.mostrar('9', origen);
        const textos = elemento => [elemento.textContent, ...elemento.children.map(textos)].join(' ');
        const contenido = nodo('matrimonioDetalleContenido');
        for (const valor of ['<b>Persona Prueba</b>', '00123451', '00123452', 'Contrayente 1', 'Contrayente 2']) {
            assert.ok(textos(contenido).includes(valor));
        }
        nodo('matrimonioDetalleCerrar').listeners.click();
        assert.equal(contenido.children.length, 0);
        assert.equal(nodo('matrimonioDetalle').hidden, true);
        assert.equal(origen.enfocado, true);
    } finally { globalThis.document = anterior; }
});

test('cerrar detalle mientras carga descarta la respuesta tardía y errores de permisos no muestran datos', async () => {
    const anterior = globalThis.document; const { nodo, documento } = entorno(); globalThis.document = documento;
    try {
        let resolver;
        const detalle = iniciarDetalleMatrimonio(() => new Promise(resolve => { resolver = resolve; }));
        const pendiente = detalle.mostrar('9');
        detalle.limpiar(); resolver({}); await pendiente;
        assert.equal(nodo('matrimonioDetalle').hidden, true);
        assert.equal(nodo('matrimonioDetalleContenido').children.length, 0);
        const sinPermiso = iniciarDetalleMatrimonio(async () => { throw Object.assign(new Error('Permiso'), { status: 403 }); });
        await sinPermiso.mostrar('9');
        assert.match(nodo('matrimonioDetalleMensaje').textContent, /No tienes permiso/);
        assert.equal(nodo('matrimonioDetalleReintentar').hidden, true);
        assert.equal(nodo('matrimonioDetalleContenido').children.length, 0);
    } finally { globalThis.document = anterior; }
});

test('listado vacío y errores de sesión se muestran sin dejar registros anteriores visibles', async () => {
    const anterior = globalThis.document; const { nodo, documento } = entorno(); globalThis.document = documento;
    try {
        let fallo = false;
        const cargar = iniciarInscripcionesMatrimonio(async () => {
            if (fallo) throw Object.assign(new Error('Sesión vencida'), { status: 401 });
            return [];
        });
        await cargar();
        assert.equal(nodo('matrimonioInscripcionesTabla').hidden, true);
        assert.match(nodo('matrimonioInscripcionesMensaje').textContent, /No hay inscripciones/);
        fallo = true; await cargar();
        assert.match(nodo('matrimonioInscripcionesMensaje').textContent, /sesión venció/);
        assert.equal(nodo('matrimonioInscripcionesReintentar').hidden, true);
        assert.equal(nodo('matrimonioInscripcionesCampos').disabled, false);
    } finally { globalThis.document = anterior; }
});
