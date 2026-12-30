import test from 'node:test';
import assert from 'node:assert/strict';
import { iniciarDetalleConfirmacion } from '../public/confirmacion.detalle.admin.js';
import { iniciarInscripcionesConfirmacion } from '../public/confirmacion.inscripciones.admin.js';

class Elemento {
    constructor() {
        this.children = []; this.hidden = false; this.disabled = false; this.value = ''; this.textContent = '';
        this.listeners = {}; this.attributes = {}; this.classList = { add() {}, remove() {} };
    }
    append(...hijos) { this.children.push(...hijos); }
    replaceChildren(...hijos) { this.children = hijos; }
    setAttribute(nombre, valor) { this.attributes[nombre] = valor; }
    addEventListener(tipo, fn) { this.listeners[tipo] = fn; }
    focus() { this.enfocado = true; }
    querySelectorAll() { return []; }
}
function entorno() {
    const nodos = new Map();
    const documento = {
        getElementById: id => { if (!nodos.has(id)) nodos.set(id, new Elemento()); return nodos.get(id); },
        createElement: () => new Elemento()
    };
    return { documento, nodo: id => documento.getElementById(id) };
}
const textos = nodo => [nodo.textContent, ...nodo.children.map(textos)].join(' ');
const datos = { radicado: 'CUR-CONF-TEST', estado: 'PENDIENTE_APROBACION', grupoId: '10', grupoNombre: 'Grupo ficticio',
    nombreConfirmando: '<b>Texto literal</b>', tipoDocumento: 'TI', numeroDocumento: '0012345678', edadDeclarada: 15,
    fechaBautismo: '2012-02-29', parroquiaBautismo: 'Parroquia ficticia', celularContacto: '3000000000',
    padrino: { rol: 'MADRINA', nombreCompleto: 'Familiar Prueba', cedula: '00123456', ciudadExpedicion: 'Ciudad' } };

test('aprobación desde interfaz confirma, evita duplicados y actualiza el listado', async () => {
    const anterior = globalThis.document; const ventana = globalThis.window;
    const { documento, nodo } = entorno(); globalThis.document = documento;
    let aceptar = false; globalThis.window = { confirm: () => aceptar };
    try {
        let resolver; let aprobada = false; const escrituras = [];
        const cargar = iniciarInscripcionesConfirmacion(async (ruta, opciones) => {
            if (opciones) {
                escrituras.push([ruta, opciones]);
                await new Promise(resolve => { resolver = resolve; });
                aprobada = true;
                return { radicado: 'TEST-9', yaAprobada: false };
            }
            if (ruta.endsWith('/admin/grupos')) return [];
            return [{ id: '9', radicado: 'TEST-9', nombre_confirmando: 'Prueba',
                estado: aprobada ? 'APROBADA' : 'PENDIENTE_APROBACION' }];
        });
        await cargar();
        const boton = nodo('confirmacionInscripcionesFilas').children[0].children.at(-1).children[1];
        await boton.listeners.click();
        assert.equal(escrituras.length, 0);
        aceptar = true;
        const pendiente = boton.listeners.click();
        await boton.listeners.click();
        assert.equal(escrituras.length, 1);
        assert.equal(nodo('confirmacionInscripcionesCampos').disabled, true);
        assert.deepEqual(escrituras[0], ['/api/cursillos/confirmacion/admin/inscripciones/9/aprobar', { method: 'PATCH' }]);
        resolver(); await pendiente;
        const fila = nodo('confirmacionInscripcionesFilas').children[0];
        assert.equal(fila.children.at(-1).children.length, 1);
        assert.match(nodo('confirmacionInscripcionesAprobacionMensaje').textContent, /aprobada correctamente/);
        assert.equal(nodo('confirmacionInscripcionesCampos').disabled, false);
    } finally { globalThis.document = anterior; globalThis.window = ventana; }
});

test('fallo de aprobación informa sin reenvío automático ni éxito aparente', async () => {
    const anterior = globalThis.document; const ventana = globalThis.window;
    const { documento, nodo } = entorno(); globalThis.document = documento;
    globalThis.window = { confirm: () => true };
    try {
        let escrituras = 0;
        const cargar = iniciarInscripcionesConfirmacion(async (ruta, opciones) => {
            if (opciones) { escrituras++; throw new Error('Conexión interrumpida'); }
            if (ruta.endsWith('/admin/grupos')) return [];
            return [{ id: '9', radicado: 'TEST-9', nombre_confirmando: 'Prueba', estado: 'PENDIENTE_APROBACION' }];
        });
        await cargar();
        await nodo('confirmacionInscripcionesFilas').children[0].children.at(-1).children[1].listeners.click();
        assert.equal(escrituras, 1);
        assert.match(nodo('confirmacionInscripcionesAprobacionMensaje').textContent, /No se pudo confirmar/);
        assert.equal(nodo('confirmacionInscripcionesTabla').hidden, true);
        assert.equal(nodo('confirmacionInscripcionesReintentar').hidden, false);
        assert.equal(nodo('confirmacionInscripcionesCampos').disabled, false);
    } finally { globalThis.document = anterior; globalThis.window = ventana; }
});

test('interfaz distingue aprobación y estado del correo sin reenviar ni anunciar entrega', async () => {
    const anterior = globalThis.document; const ventana = globalThis.window;
    globalThis.window = { confirm: () => true };
    try {
        for (const [estado, esperado] of [
            ['ENVIADA', /servidor de correo aceptó/], ['FALLIDA', /No se pudo enviar/],
            ['INCIERTA', /No se pudo confirmar el resultado/], ['PENDIENTE', /pendiente de envío/],
            ['ENVIANDO', /está en proceso/], ['NO_PROGRAMADA', /no tiene una notificación/],
            ['CONSULTAR', /No se pudo consultar/], [undefined, /estado del correo no está disponible/]
        ]) {
            const { documento, nodo } = entorno(); globalThis.document = documento;
            let escrituras = 0;
            const cargar = iniciarInscripcionesConfirmacion(async (ruta, opciones) => {
                if (opciones) {
                    escrituras++;
                    return { radicado: 'TEST-9', yaAprobada: false, correo: estado ? { estado } : undefined };
                }
                if (ruta.endsWith('/admin/grupos')) return [];
                return escrituras ? [] : [{ id: '9', radicado: 'TEST-9', nombre_confirmando: 'Prueba',
                    estado: 'PENDIENTE_APROBACION' }];
            });
            await cargar();
            await nodo('confirmacionInscripcionesFilas').children[0].children.at(-1).children[1].listeners.click();
            const mensaje = nodo('confirmacionInscripcionesAprobacionMensaje').textContent;
            assert.match(mensaje, /aprobada correctamente/);
            assert.match(mensaje, esperado);
            assert.doesNotMatch(mensaje, /correo entregado|correo leído/i);
            assert.equal(escrituras, 1);
        }
    } finally { globalThis.document = anterior; globalThis.window = ventana; }
});

test('detalle de Confirmación presenta datos como texto y se limpia al cerrar', async () => {
    const anterior = globalThis.document; const { documento, nodo } = entorno(); globalThis.document = documento;
    try {
        const detalle = iniciarDetalleConfirmacion(async ruta => {
            assert.equal(ruta, '/api/cursillos/confirmacion/admin/inscripciones/9'); return datos;
        });
        const origen = new Elemento(); origen.isConnected = true;
        await detalle.mostrar('9', origen);
        const contenido = nodo('confirmacionDetalleContenido');
        assert.ok(textos(contenido).includes('<b>Texto literal</b>'));
        assert.ok(textos(contenido).includes('00123456'));
        assert.ok(textos(contenido).includes('Madrina'));
        nodo('confirmacionDetalleCerrar').listeners.click();
        assert.equal(contenido.children.length, 0);
        assert.equal(nodo('confirmacionDetalle').hidden, true);
        assert.equal(origen.enfocado, true);
    } finally { globalThis.document = anterior; }
});

test('cerrar mientras carga el detalle descarta una respuesta tardía', async () => {
    const anterior = globalThis.document; const { documento, nodo } = entorno(); globalThis.document = documento;
    try {
        let resolver;
        const detalle = iniciarDetalleConfirmacion(() => new Promise(resolve => { resolver = resolve; }));
        const pendiente = detalle.mostrar('9');
        detalle.limpiar(); resolver(datos); await pendiente;
        assert.equal(nodo('confirmacionDetalle').hidden, true);
        assert.equal(nodo('confirmacionDetalleContenido').children.length, 0);
    } finally { globalThis.document = anterior; }
});

test('listado consulta solo Confirmación, muestra 20 filas y conserva filtros al paginar', async () => {
    const anterior = globalThis.document; const { documento, nodo } = entorno(); globalThis.document = documento;
    try {
        const consultas = [];
        const cargar = iniciarInscripcionesConfirmacion(async ruta => {
            consultas.push(ruta);
            if (ruta.endsWith('/admin/grupos')) return [{ id: '10', nombre: 'Grupo ficticio', estado: 'ABIERTO' }];
            return Array.from({ length: 21 }, (_, i) => ({ id: String(i + 1), radicado: `TEST-${i}`,
                nombre_confirmando: 'Participante Prueba', grupo_id: '10', grupo_nombre: 'Grupo ficticio',
                estado: 'PENDIENTE_APROBACION', creado_en: '2026-12-29T12:00:00Z' }));
        });
        await cargar();
        assert.equal(consultas[0], '/api/cursillos/CONFIRMACION/admin/grupos');
        assert.equal(nodo('confirmacionInscripcionesFilas').children.length, 20);
        assert.equal(nodo('confirmacionInscripcionesSiguiente').disabled, false);
        nodo('confirmacionInscripcionesGrupo').value = '10';
        nodo('confirmacionInscripcionesEstado').value = 'PENDIENTE_APROBACION';
        nodo('confirmacionInscripcionesFiltros').listeners.submit({ preventDefault() {} });
        await new Promise(setImmediate);
        nodo('confirmacionInscripcionesSiguiente').listeners.click();
        await new Promise(setImmediate);
        const url = new URL(consultas.at(-1), 'http://localhost');
        assert.equal(url.searchParams.get('offset'), '20');
        assert.equal(url.searchParams.get('limite'), '21');
        assert.equal(url.searchParams.get('grupoId'), '10');
        assert.equal(url.searchParams.get('estado'), 'PENDIENTE_APROBACION');
    } finally { globalThis.document = anterior; }
});
