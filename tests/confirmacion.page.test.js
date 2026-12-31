import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { generarDatosConfirmacion } from '../public/confirmacion.datos-prueba.js';
import { validarInscripcionConfirmacion } from '../src/modules/cursillos/confirmacion/confirmacion.validators.js';

const codigo = (await readFile(new URL('../public/confirmacion.page.js', import.meta.url), 'utf8'))
    .replace(/^import .*;\r?\n/gm, '');
const esperar = () => new Promise(setImmediate);
const evento = { preventDefault() {} };
function entorno(api) {
    const nodos = new Map();
    function elemento() {
        return { value: '', hidden: false, disabled: false, textContent: '', children: [], listeners: {},
            addEventListener(tipo, fn) { this.listeners[tipo] = fn; },
            replaceChildren(...hijos) { this.children = hijos; this.value = ''; },
            append(...hijos) { this.children.push(...hijos); }, focus() {},
            setCustomValidity(texto) { this.invalido = texto; },
            reportValidity() { return !this.elements?.some(c => c.invalido); },
            reset() { for (const campo of this.elements || []) campo.value = ''; }
        };
    }
    const nodo = nombre => {
        if (!nodos.has(nombre)) nodos.set(nombre, elemento());
        return nodos.get(nombre);
    };
    const valores = { nombreConfirmando: 'Participante Prueba', tipoDocumento: 'TI', numeroDocumento: '0012345678',
        edadDeclarada: '15', fechaBautismo: '2012-02-29', parroquiaBautismo: 'Parroquia ficticia',
        celularContacto: '3000000000', rolPadrino: 'MADRINA', nombrePadrino: 'Familiar Prueba',
        cedulaPadrino: '00123456', ciudadExpedicion: 'Ciudad ficticia' };
    const campos = Object.entries(valores).map(([name, value]) => Object.assign(elemento(), { name, value, tagName: 'INPUT' }));
    campos.namedItem = nombre => campos.find(c => c.name === nombre);
    nodo('Formulario').elements = campos;
    runInNewContext(codigo, { api, etiquetaEstadoInscripcion: valor => valor, generarDatosConfirmacion,
        window: { location: { hostname: 'localhost' } },
        document: { getElementById: id => nodo(id.replace(/^confirmacion/, '')), createElement: elemento },
        Option: function(text, value) { this.textContent = text; this.value = value; },
        FormData: class { constructor(form) { this.campos = form.elements; } *[Symbol.iterator]() {
            for (const campo of this.campos) yield [campo.name, campo.value];
        } }
    });
    return { nodo, campos, valores };
}

test('página pública registra una sola solicitud con correo, formulario y grupo; muestra radicado y limpia datos', async () => {
    const llamadas = []; let resolver;
    const { nodo, valores } = entorno(async (ruta, opciones) => {
        llamadas.push([ruta, opciones]);
        if (opciones) return new Promise(resolve => { resolver = resolve; });
        return ruta.endsWith('/grupos') ? [{ id: 10, nombre: 'Grupo de prueba' }] : { codigo: 'CONFIRMACION' };
    });
    await esperar();
    assert.match(nodo('AccesoMensaje').textContent, /Confirmación/);
    nodo('Correo').value = ' prueba@example.com ';
    nodo('CorreoForm').listeners.submit(evento);
    assert.equal(nodo('FormularioPaso').hidden, false);
    await nodo('Formulario').listeners.submit(evento);
    assert.equal(nodo('GruposPaso').hidden, false);
    nodo('Grupo').value = '10'; nodo('Grupo').listeners.change();
    assert.equal(nodo('Confirmar').disabled, false);
    const pendiente = nodo('Confirmar').listeners.click();
    await nodo('Confirmar').listeners.click();
    assert.equal(llamadas.filter(([, opciones]) => opciones).length, 1);
    const [ruta, opciones] = llamadas.at(-1);
    assert.equal(ruta, '/api/public/cursillos/confirmacion/inscripciones');
    assert.deepEqual(JSON.parse(opciones.body), { ...valores, grupoId: '10', correoContacto: 'prueba@example.com' });
    resolver({ radicado: 'CUR-CONF-TEST', estado: 'PENDIENTE_APROBACION', grupoId: 10 });
    await pendiente;
    assert.equal(nodo('Confirmacion').hidden, false);
    assert.equal(nodo('Radicado').textContent, 'CUR-CONF-TEST');
    assert.equal(nodo('Formulario').elements.namedItem('numeroDocumento').value, '');
    await nodo('Confirmar').listeners.click();
    assert.equal(llamadas.filter(([, opciones]) => opciones).length, 1);
});

test('botón de prueba genera datos válidos distintos conservando correo sin registrar solicitudes', async () => {
    let escrituras = 0;
    const { nodo } = entorno(async (_ruta, opciones) => { if (opciones) escrituras++; return {}; });
    await esperar();
    nodo('Correo').value = 'prueba@example.com';
    nodo('CorreoForm').listeners.submit(evento);
    const documentos = new Set();
    for (let i = 0; i < 30; i++) {
        nodo('LlenarPrueba').listeners.click();
        const datos = Object.fromEntries(nodo('Formulario').elements.map(c => [c.name, c.value]));
        validarInscripcionConfirmacion({ ...datos, grupoId: '10' });
        documentos.add(datos.numeroDocumento);
        assert.match(datos.nombreConfirmando, /^Prueba/);
        assert.equal(nodo('Correo').value, 'prueba@example.com');
        assert.equal(nodo('Confirmar').disabled, true);
    }
    assert.equal(documentos.size, 30);
    assert.equal(escrituras, 0);
});

test('rechazo y resultado incierto conservan el formulario sin reenvío automático', async () => {
    for (const status of [409, 500, undefined]) {
        let envios = 0;
        const { nodo } = entorno(async (ruta, opciones) => {
            if (opciones) { envios++; throw Object.assign(new Error('No disponible'), { status }); }
            return ruta.endsWith('/grupos') ? [{ id: 10, nombre: 'Grupo de prueba' }] : {};
        });
        await esperar();
        nodo('Correo').value = 'prueba@example.com'; nodo('CorreoForm').listeners.submit(evento);
        await nodo('Formulario').listeners.submit(evento);
        nodo('Grupo').value = '10'; nodo('Grupo').listeners.change();
        await nodo('Confirmar').listeners.click();
        assert.equal(envios, 1);
        assert.equal(nodo('Formulario').elements.namedItem('numeroDocumento').value, '0012345678');
        assert.match(nodo('ConfirmarMensaje').textContent, status === 409 ? /Conservamos/ : /No se reenviará automáticamente/);
        assert.equal(nodo('GruposPaso').hidden, false);
    }
});
