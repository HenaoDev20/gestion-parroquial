import { api } from './api.js';
import { etiquetaEstadoInscripcion } from './cursillos.estados.js';
import { generarDatosBautismo } from './bautismo.datos-prueba.js';

// Formulario -> grupo -> confirmación real mediante el backend.
const $ = id => document.getElementById(id);
const formulario = $('bautismoFormulario');
const pasoFormulario = $('bautismoFormularioPaso');
const pasoGrupos = $('bautismoGruposPaso');
const selector = $('bautismoGrupo');
const nacimiento = formulario.elements.namedItem('fechaNacimiento');
const roles = ['padre', 'madre', 'padrino', 'madrina'];
let grupos = [];
let consulta = 0;
let datosFormulario = null;
let enviando = false;
let confirmada = false;
const confirmar = $('bautismoConfirmar');
let correoVisitante = '';
const accesoCorreo = $('bautismoAccesoCorreo');
const correoForm = $('bautismoCorreoForm');
correoForm.addEventListener('submit', evento => {
    evento.preventDefault();
    if (!correoForm.reportValidity()) return;
    correoVisitante = $('bautismoCorreo').value.trim();
    $('bautismoCorreoActual').textContent = `Correo de contacto: ${correoVisitante}`;
    accesoCorreo.hidden = true;
    pasoFormulario.hidden = false;
    $('bautismoFormularioTitulo').focus();
});
$('bautismoCambiarCorreo').addEventListener('click', () => {
    if (enviando || confirmada) return;
    pasoFormulario.hidden = true;
    accesoCorreo.hidden = false;
    $('bautismoCorreo').focus();
});

// Ayuda de desarrollo visible únicamente al abrir la aplicación localmente.
// El botón rellena controles; el usuario sigue el recorrido normal de envío.
if (['localhost', '127.0.0.1', '[::1]'].includes(window.location.hostname)) {
    $('bautismoHerramientasPrueba').hidden = false;
    $('bautismoLlenarPrueba').addEventListener('click', () => {
        if (enviando || confirmada) return;
        const datos = generarDatosBautismo();
        formulario.reset();
        for (const campo of formulario.elements) {
            if (typeof campo.setCustomValidity === 'function') campo.setCustomValidity('');
        }
        for (const rol of roles) {
            const incluido = Object.hasOwn(datos, rol + 'Nombre');
            $(`incluir-${rol}`).checked = incluido;
            $(`datos-${rol}`).disabled = !incluido;
            $(`datos-${rol}`).hidden = !incluido;
        }
        for (const [campo, valor] of Object.entries(datos)) {
            formulario.elements.namedItem(campo).value = valor;
        }
        datosFormulario = null;
        selector.value = '';
        confirmar.disabled = true;
        $('bautismoFormularioMensaje').textContent = 'Datos ficticios cargados. Puedes modificarlos y continuar a los grupos. No se ha enviado ninguna inscripción.';
    });
}

// La fecha de referencia es la de la parroquia, no la zona del navegador.
const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota', year: 'numeric', month: '2-digit', day: '2-digit'
}).formatToParts(new Date());
const parte = tipo => partes.find(p => p.type === tipo).value;
const hoy = `${parte('year')}-${parte('month')}-${parte('day')}`;

for (const rol of roles) {
    $(`incluir-${rol}`).addEventListener('change', () => {
        const incluido = $(`incluir-${rol}`).checked;
        $(`datos-${rol}`).disabled = !incluido;
        $(`datos-${rol}`).hidden = !incluido;
        $('bautismoFormularioMensaje').textContent = '';
    });
}

async function cargarGrupos() {
    if (enviando || confirmada) return;
    const turno = ++consulta;
    const anterior = selector.value;
    selector.disabled = true;
    confirmar.disabled = true;
    selector.replaceChildren(new Option('Selecciona un grupo', ''));
    $('bautismoGrupoDetalle').replaceChildren();
    $('bautismoGruposActualizar').disabled = true;
    $('bautismoGruposMensaje').textContent = 'Consultando grupos abiertos…';
    try {
        const datos = await api('/api/public/cursillos/bautismo/grupos');
        if (turno !== consulta) return;
        grupos = datos;
        selector.append(...grupos.map(g => new Option(g.nombre, String(g.id))));
        selector.disabled = grupos.length === 0;
        if (grupos.some(g => String(g.id) === anterior)) selector.value = anterior;
        mostrarGrupo();
        $('bautismoGruposMensaje').textContent = grupos.length
            ? 'Selecciona el grupo al que deseas asistir.'
            : 'No hay grupos abiertos. Puedes volver al formulario sin perder los datos.';
    } catch (error) {
        if (turno === consulta) {
            grupos = [];
            $('bautismoGruposMensaje').textContent = `No se pudieron consultar los grupos: ${error.message}. Puedes reintentar o volver al formulario.`;
        }
    } finally {
        if (turno === consulta) $('bautismoGruposActualizar').disabled = false;
    }
}

function mostrarGrupo() {
    const detalle = $('bautismoGrupoDetalle');
    detalle.replaceChildren();
    const grupo = grupos.find(g => String(g.id) === selector.value);
    confirmar.disabled = enviando || confirmada || !grupo || !datosFormulario;
    if (!grupo) return;
    const fecha = valor => valor.slice(0, 10).split('-').reverse().join('/');
    for (const texto of [
        `Fechas: ${fecha(grupo.fecha_inicio)} al ${fecha(grupo.fecha_fin)}`,
        grupo.hora_inicio && grupo.hora_fin
            ? `Horario: ${grupo.hora_inicio.slice(0, 5)} a ${grupo.hora_fin.slice(0, 5)}` : 'Horario por confirmar',
        `Lugar: ${grupo.aula || 'Por confirmar'}`,
        `Responsable: ${grupo.responsable_nombre || 'Por asignar'}`,
        `Capacidad del grupo: ${grupo.cupo_maximo}`
    ]) {
        const p = document.createElement('p');
        p.textContent = texto;
        detalle.append(p);
    }
}

formulario.addEventListener('input', () => nacimiento.setCustomValidity(''));
formulario.addEventListener('submit', async evento => {
    evento.preventDefault();
    if (enviando || confirmada) return;
    if (!correoVisitante) return;
    nacimiento.setCustomValidity(nacimiento.value >= hoy
        ? 'La fecha de nacimiento debe ser anterior a hoy.' : '');
    if (!formulario.reportValidity()) return;
    const incluye = rol => $(`incluir-${rol}`).checked;
    const mensaje = $('bautismoFormularioMensaje');
    if (!incluye('padre') && !incluye('madre')) {
        mensaje.textContent = 'Registra los datos de al menos un padre o madre.';
        $('incluir-padre').focus();
        return;
    }
    if (!incluye('padrino') && !incluye('madrina')) {
        mensaje.textContent = 'Registra los datos de al menos un padrino o madrina.';
        $('incluir-padrino').focus();
        return;
    }
    mensaje.textContent = '';
    // Solo en memoria: FormData omite los fieldsets familiares deshabilitados.
    datosFormulario = Object.fromEntries(new FormData(formulario));
    $('bautismoConfirmarMensaje').textContent = '';
    pasoFormulario.hidden = true;
    pasoGrupos.hidden = false;
    $('bautismoGruposTitulo').focus();
    await cargarGrupos();
});

$('bautismoVolverFormulario').addEventListener('click', () => {
    if (enviando || confirmada) return;
    ++consulta;
    datosFormulario = null;
    confirmar.disabled = true;
    pasoGrupos.hidden = true;
    pasoFormulario.hidden = false;
    $('bautismoFormularioTitulo').focus();
});
selector.addEventListener('change', mostrarGrupo);
$('bautismoGruposActualizar').addEventListener('click', cargarGrupos);

confirmar.addEventListener('click', async () => {
    if (enviando || confirmada || !datosFormulario) return;
    const grupo = grupos.find(g => String(g.id) === selector.value);
    if (!grupo) return;
    enviando = true;
    confirmar.disabled = true;
    selector.disabled = true;
    $('bautismoGruposActualizar').disabled = true;
    $('bautismoVolverFormulario').disabled = true;
    const mensaje = $('bautismoConfirmarMensaje');
    mensaje.textContent = 'Confirmando inscripción…';
    try {
        const resultado = await api('/api/public/cursillos/bautismo/inscripciones', {
            method: 'POST',
            body: JSON.stringify({ ...datosFormulario, grupoId: String(grupo.id), correoContacto: correoVisitante })
        });
        confirmada = true;
        ++consulta;
        $('bautismoRadicado').textContent = resultado.radicado;
        $('bautismoEstadoInscripcion').textContent = etiquetaEstadoInscripcion(resultado.estado);
        $('bautismoGrupoConfirmado').textContent = `Grupo: ${grupo.nombre} (ID ${resultado.grupoId})`;
        pasoGrupos.hidden = true;
        $('bautismoConfirmacion').hidden = false;
        $('bautismoConfirmacionTitulo').focus();
        // Limpiar datos personales una vez guardados; no conservar copias locales.
        datosFormulario = null;
        correoVisitante = '';
        correoForm.reset();
        formulario.reset();
        for (const rol of roles) {
            $(`datos-${rol}`).disabled = true;
            $(`datos-${rol}`).hidden = true;
        }
    } catch (error) {
        mensaje.textContent = error.status === 401
            ? 'La sesión venció. Inicia sesión en otra pestaña y vuelve aquí; no recargues para conservar el formulario.'
            : error.status === 409
                ? `${error.message}. Conservamos el formulario: puedes actualizar los grupos o volver a corregirlo. Si ya enviaste esta solicitud, no la dupliques.`
                : !error.status || error.status >= 500
                    ? 'No se pudo confirmar el resultado. No se reenviará automáticamente. Comprueba con la parroquia si quedó registrada antes de repetir el envío.'
                    : `${error.message}. Vuelve al formulario para revisar los datos.`;
    } finally {
        enviando = false;
        if (!confirmada) {
            selector.disabled = grupos.length === 0;
            confirmar.disabled = !selector.value;
            $('bautismoGruposActualizar').disabled = false;
            $('bautismoVolverFormulario').disabled = false;
        }
    }
});

async function iniciar() {
    $('bautismoSesionReintentar').hidden = true;
    try {
        await api('/api/public/cursillos/bautismo');
        $('bautismoSesion').textContent = 'Cursillo de Bautismo · Acceso sin contraseña';
        accesoCorreo.hidden = false;
    } catch (error) {
        $('bautismoSesion').textContent = `No se pudo cargar el cursillo: ${error.message}`;
        $('bautismoSesionReintentar').hidden = false;
    }
}
$('bautismoSesionReintentar').addEventListener('click', iniciar);
void iniciar();
