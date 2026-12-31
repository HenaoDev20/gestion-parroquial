import { api } from './api.js';
import { etiquetaEstadoInscripcion } from './cursillos.estados.js';
import { generarDatosPrimeraComunion } from './primera-comunion.datos-prueba.js';

const $ = nombre => document.getElementById(`primeraComunion${nombre}`);
const formulario = $('Formulario');
const correoForm = $('CorreoForm');
const selector = $('Grupo');
const confirmar = $('Confirmar');
let correo = '';
let datosFormulario = null;
let grupos = [];
let consulta = 0;
let enviando = false;
let registrada = false;

function paso(nombre) {
    for (const seccion of ['AccesoCorreo', 'FormularioPaso', 'GruposPaso', 'Confirmacion']) {
        $(seccion).hidden = seccion !== nombre;
    }
}

function progenitores() {
    for (const rol of ['Padre', 'Madre']) {
        const incluido = $(`Incluir${rol}`).checked;
        $(`Datos${rol}`).hidden = !incluido;
        $(`Datos${rol}`).disabled = !incluido;
    }
}
for (const rol of ['Padre', 'Madre']) {
    $(`Incluir${rol}`).addEventListener('change', () => {
        progenitores();
        $('FormularioMensaje').textContent = '';
    });
}

// Igual que en Bautismo, la herramienta solo aparece en el entorno local.
if (['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) {
    $('HerramientasPrueba').hidden = false;
    $('LlenarPrueba').addEventListener('click', () => {
        if (enviando || registrada || $('FormularioCampos').disabled) return;
        const datos = generarDatosPrimeraComunion();
        formulario.reset();
        for (const campo of formulario.elements) campo.setCustomValidity?.('');
        for (const rol of ['Padre', 'Madre']) {
            $(`Incluir${rol}`).checked = Object.hasOwn(datos, rol.toLowerCase() + 'Nombre');
        }
        progenitores();
        for (const [nombre, valor] of Object.entries(datos)) {
            formulario.elements.namedItem(nombre).value = valor;
        }
        datosFormulario = null;
        selector.value = '';
        confirmar.disabled = true;
        $('FormularioMensaje').textContent = 'Datos ficticios cargados. Puedes modificarlos y continuar a grupos. No se ha enviado ninguna solicitud.';
    });
}

correoForm.addEventListener('submit', evento => {
    evento.preventDefault();
    if (enviando || registrada || $('CorreoCampos').disabled) return;
    $('Correo').value = $('Correo').value.trim();
    if (!correoForm.reportValidity()) return;
    correo = $('Correo').value;
    $('CorreoActual').textContent = `Correo de contacto: ${correo}`;
    paso('FormularioPaso');
    $('FormularioTitulo').focus();
});
$('CambiarCorreo').addEventListener('click', () => {
    if (enviando || registrada) return;
    datosFormulario = null;
    paso('AccesoCorreo');
    $('Correo').focus();
});

function mostrarGrupo() {
    const panel = $('GrupoDetalle');
    panel.replaceChildren();
    const grupo = grupos.find(g => String(g.id) === selector.value);
    confirmar.disabled = enviando || registrada || selector.disabled || !grupo || !datosFormulario;
    if (!grupo) return;
    const fecha = valor => valor ? valor.slice(0, 10).split('-').reverse().join('/') : 'Por confirmar';
    for (const texto of [
        `Fechas: ${fecha(grupo.fecha_inicio)} al ${fecha(grupo.fecha_fin)}`,
        grupo.hora_inicio && grupo.hora_fin
            ? `Horario: ${grupo.hora_inicio.slice(0, 5)} a ${grupo.hora_fin.slice(0, 5)}` : 'Horario por confirmar',
        `Lugar: ${grupo.aula || 'Por confirmar'}`,
        `Responsable: ${grupo.responsable_nombre || 'Por asignar'}`,
        `Capacidad del grupo: ${grupo.cupo_maximo}`
    ]) {
        const parrafo = document.createElement('p');
        parrafo.textContent = texto;
        panel.append(parrafo);
    }
}

async function cargarGrupos() {
    if (enviando || registrada || !datosFormulario) return;
    const turno = ++consulta;
    const seleccionado = selector.value;
    selector.disabled = true;
    confirmar.disabled = true;
    selector.replaceChildren(new Option('Selecciona un grupo', ''));
    $('GrupoDetalle').replaceChildren();
    $('GruposActualizar').disabled = true;
    $('GruposMensaje').textContent = 'Consultando grupos abiertos…';
    try {
        const datos = await api('/api/public/cursillos/primera-comunion/grupos');
        if (turno !== consulta) return;
        grupos = datos;
        selector.append(...grupos.map(g => new Option(g.nombre, String(g.id))));
        selector.disabled = grupos.length === 0;
        if (grupos.some(g => String(g.id) === seleccionado)) selector.value = seleccionado;
        mostrarGrupo();
        $('GruposMensaje').textContent = grupos.length ? 'Selecciona el grupo al que deseas asistir.'
            : 'No hay grupos abiertos. Puedes volver al formulario sin perder los datos.';
    } catch (error) {
        if (turno !== consulta) return;
        grupos = [];
        $('GruposMensaje').textContent = `No se pudieron consultar los grupos: ${error.message}. Puedes actualizar o volver al formulario.`;
    } finally {
        if (turno === consulta) $('GruposActualizar').disabled = false;
    }
}

formulario.addEventListener('input', evento => {
    evento.target.setCustomValidity?.('');
});
formulario.addEventListener('submit', async evento => {
    evento.preventDefault();
    if (enviando || registrada || !correo || $('FormularioCampos').disabled) return;
    for (const campo of formulario.elements) {
        if (campo.tagName === 'INPUT' && !campo.disabled && campo.type !== 'checkbox') campo.value = campo.value.trim();
    }
    formulario.elements.namedItem('documentoNino').value = formulario.elements.namedItem('documentoNino').value.toUpperCase();
    const partes = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota',
        year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
    const parte = tipo => partes.find(p => p.type === tipo).value;
    const hoy = `${parte('year')}-${parte('month')}-${parte('day')}`;
    const nacimiento = formulario.elements.namedItem('fechaNacimiento');
    nacimiento.setCustomValidity(nacimiento.value >= hoy ? 'La fecha de nacimiento debe ser anterior a hoy.' : '');
    if (!formulario.reportValidity()) return;
    if (!$('IncluirPadre').checked && !$('IncluirMadre').checked) {
        $('FormularioMensaje').textContent = 'Registra los datos de al menos un padre o madre.';
        $('IncluirPadre').focus();
        return;
    }
    // FormData excluye los bloques deshabilitados. Solo conservar en memoria.
    datosFormulario = Object.fromEntries(new FormData(formulario));
    $('FormularioMensaje').textContent = '';
    $('ConfirmarMensaje').textContent = '';
    paso('GruposPaso');
    $('GruposTitulo').focus();
    await cargarGrupos();
});

$('VolverFormulario').addEventListener('click', () => {
    if (enviando || registrada) return;
    ++consulta;
    datosFormulario = null;
    confirmar.disabled = true;
    paso('FormularioPaso');
    $('FormularioTitulo').focus();
});
selector.addEventListener('change', mostrarGrupo);
$('GruposActualizar').addEventListener('click', cargarGrupos);

confirmar.addEventListener('click', async () => {
    if (enviando || registrada || !datosFormulario || !correo || selector.disabled) return;
    const grupo = grupos.find(g => String(g.id) === selector.value);
    if (!grupo) return;
    enviando = true;
    selector.disabled = true;
    confirmar.disabled = true;
    $('GruposActualizar').disabled = true;
    $('VolverFormulario').disabled = true;
    $('ConfirmarMensaje').textContent = 'Registrando solicitud…';
    try {
        const resultado = await api('/api/public/cursillos/primera-comunion/inscripciones', {
            method: 'POST', body: JSON.stringify({ ...datosFormulario, grupoId: String(grupo.id), correoContacto: correo })
        });
        registrada = true;
        ++consulta;
        $('Radicado').textContent = resultado.radicado;
        $('EstadoInscripcion').textContent = etiquetaEstadoInscripcion(resultado.estado);
        $('GrupoConfirmado').textContent = `Grupo: ${grupo.nombre} (ID ${resultado.grupoId})`;
        paso('Confirmacion');
        $('ConfirmacionTitulo').focus();
        datosFormulario = null;
        correo = '';
        correoForm.reset();
        formulario.reset();
        $('CorreoActual').textContent = '';
        $('FormularioCampos').disabled = true;
        $('CorreoCampos').disabled = true;
        progenitores();
    } catch (error) {
        $('ConfirmarMensaje').textContent = error.status === 409
            ? `${error.message}. Conservamos el formulario: puedes actualizar los grupos o volver a corregirlo. No dupliques una solicitud ya registrada.`
            : !error.status || error.status >= 500
                ? 'No se pudo confirmar el resultado. No se reenviará automáticamente. Comprueba con la parroquia si quedó registrada antes de repetir el envío.'
                : `${error.message}. Conservamos los datos para que puedas revisarlos.`;
    } finally {
        enviando = false;
        if (!registrada) {
            selector.disabled = grupos.length === 0;
            confirmar.disabled = !selector.value;
            $('GruposActualizar').disabled = false;
            $('VolverFormulario').disabled = false;
        }
    }
});

async function iniciar() {
    $('AccesoReintentar').hidden = true;
    $('CorreoCampos').disabled = true;
    $('AccesoMensaje').textContent = 'Consultando el cursillo…';
    paso('AccesoCorreo');
    try {
        await api('/api/public/cursillos/primera-comunion');
        $('AccesoMensaje').textContent = 'Cursillo de Primera Comunión · Acceso sin contraseña';
        $('CorreoCampos').disabled = false;
        $('FormularioCampos').disabled = false;
        $('CambiarCorreo').disabled = false;
        $('VolverFormulario').disabled = false;
        progenitores();
    } catch (error) {
        $('AccesoMensaje').textContent = `No se pudo cargar el cursillo: ${error.message}`;
        $('AccesoReintentar').hidden = false;
    }
}
$('AccesoReintentar').addEventListener('click', iniciar);
void iniciar();
