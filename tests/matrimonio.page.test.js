import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import { generarDatosMatrimonio } from '../public/matrimonio.datos-prueba.js';
import { validarInscripcionMatrimonio } from '../src/modules/cursillos/matrimonio/matrimonio.validators.js';

const codigo = (await readFile(new URL('../public/matrimonio.page.js', import.meta.url), 'utf8'))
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
    const valores = { contrayente1NombreCompleto: 'Ana Prueba', contrayente1Cedula: '00123456',
        contrayente1Celular: '3000000000', contrayente2NombreCompleto: 'Luis Prueba', contrayente2Cedula: '00123457',
        contrayente2Celular: '3110000000', contrayente2Correo: 'luis@example.com',
        fechaProbableBoda: '2027-03-01', parroquiaBoda: 'Parroquia ficticia' };
    const campos = Object.entries(valores).map(([name, value]) => Object.assign(elemento(), { name, value, tagName: 'INPUT' }));
    campos.namedItem = nombre => campos.find(c => c.name === nombre);
    nodo('Formulario').elements = campos;
    runInNewContext(codigo, { api, etiquetaEstadoInscripcion: valor => valor, generarDatosMatrimonio,
        window: { location: { hostname: 'localhost' } },
        document: { getElementById: id => nodo(id.replace(/^matrimonio/, '')), createElement: elemento },
        Option: function(text, value) { this.textContent = text; this.value = value; },
        FormData: class { constructor(form) { this.campos = form.elements; } *[Symbol.iterator]() {
            for (const campo of this.campos) yield [campo.name, campo.value];
        } }
    });
    return { nodo, campos, valores };
}

test('botón genera parejas válidas con cédulas diferentes, conserva correo inicial y no envía solicitudes', async () => {
    let envios = 0;
    const { nodo, campos } = entorno(async (_ruta, opciones) => { if (opciones) envios++; return {}; });
    await esperar();
    nodo('Correo').value = 'ana@example.com'; nodo('CorreoForm').listeners.submit(evento);
    const documentos = new Set();
    for (let i = 0; i < 30; i++) {
        nodo('LlenarPrueba').listeners.click();
        const valor = nombre => campos.namedItem(nombre).value;
        const datos = { grupoId: 7, fechaProbableBoda: valor('fechaProbableBoda'), parroquiaBoda: valor('parroquiaBoda'),
            contrayentes: [1, 2].map(p => ({ nombreCompleto: valor(`contrayente${p}NombreCompleto`),
                cedula: valor(`contrayente${p}Cedula`), celular: valor(`contrayente${p}Celular`),
                correo: p === 1 ? nodo('Correo').value : valor('contrayente2Correo') })) };
        validarInscripcionMatrimonio(datos);
        datos.contrayentes.forEach(p => documentos.add(p.cedula));
        assert.equal(nodo('Correo').value, 'ana@example.com');
        assert.equal(nodo('Confirmar').disabled, true);
    }
    assert.equal(documentos.size, 60);
    assert.equal(envios, 0);
});

test('flujo matrimonial registra pareja con ambos correos, evita envío simultáneo y limpia datos al terminar', async () => {
    let resolver; const escrituras = [];
    const { nodo } = entorno(async (ruta, opciones) => {
        if (opciones) { escrituras.push([ruta, opciones]); return new Promise(resolve => { resolver = resolve; }); }
        return ruta.endsWith('/grupos') ? [{ id: 7, nombre: 'Grupo', fecha_fin: '2027-02-20' }] : {};
    });
    await esperar();
    nodo('Correo').value = ' ana@example.com '; nodo('CorreoForm').listeners.submit(evento);
    await nodo('Formulario').listeners.submit(evento);
    nodo('Grupo').value = '7'; nodo('Grupo').listeners.change();
    const pendiente = nodo('Confirmar').listeners.click();
    await nodo('Confirmar').listeners.click();
    assert.equal(escrituras.length, 1);
    assert.equal(escrituras[0][0], '/api/public/cursillos/matrimonio/inscripciones');
    const datos = JSON.parse(escrituras[0][1].body);
    assert.deepEqual(datos.contrayentes.map(p => p.correo), ['ana@example.com', 'luis@example.com']);
    assert.equal(datos.contrayentes[0].cedula, '00123456');
    resolver({ radicado: 'CUR-MAT-TEST', estado: 'PENDIENTE_APROBACION', grupoId: 7 });
    await pendiente;
    assert.equal(nodo('Confirmacion').hidden, false);
    assert.equal(nodo('Radicado').textContent, 'CUR-MAT-TEST');
    assert.equal(nodo('Formulario').elements.namedItem('contrayente1Cedula').value, '');
});

test('documentos repetidos y fecha de boda incompatible impiden registrar', async () => {
    let envios = 0; let grupos = 0;
    const { nodo, campos } = entorno(async (ruta, opciones) => {
        if (opciones) envios++;
        if (ruta.endsWith('/grupos')) { grupos++; return [{ id: 7, nombre: 'Grupo', fecha_fin: '2027-03-01' }]; }
        return {};
    });
    await esperar();
    nodo('Correo').value = 'ana@example.com'; nodo('CorreoForm').listeners.submit(evento);
    campos.namedItem('contrayente2Cedula').value = '00123456';
    await nodo('Formulario').listeners.submit(evento); assert.equal(grupos, 0);
    campos.namedItem('contrayente2Cedula').value = '00123457';
    await nodo('Formulario').listeners.submit(evento);
    nodo('Grupo').value = '7'; nodo('Grupo').listeners.change();
    await nodo('Confirmar').listeners.click();
    assert.equal(envios, 0);
    assert.match(nodo('ConfirmarMensaje').textContent, /posterior/);
});

test('registro fallido conserva formulario y no reenvía automáticamente', async () => {
    for (const status of [409, 500, undefined]) {
        let envios = 0;
        const { nodo } = entorno(async (ruta, opciones) => {
            if (opciones) { envios++; throw Object.assign(new Error('No disponible'), { status }); }
            return ruta.endsWith('/grupos') ? [{ id: 7, nombre: 'Grupo', fecha_fin: '2027-02-20' }] : {};
        });
        await esperar();
        nodo('Correo').value = 'ana@example.com'; nodo('CorreoForm').listeners.submit(evento);
        await nodo('Formulario').listeners.submit(evento);
        nodo('Grupo').value = '7'; nodo('Grupo').listeners.change();
        await nodo('Confirmar').listeners.click();
        assert.equal(envios, 1);
        assert.equal(nodo('Formulario').elements.namedItem('contrayente1Cedula').value, '00123456');
        assert.match(nodo('ConfirmarMensaje').textContent, status === 409 ? /Conservamos/ : /No se reenviará automáticamente/);
        nodo('VolverFormulario').listeners.click(); assert.equal(nodo('FormularioPaso').hidden, false);
    }
});
