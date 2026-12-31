import { etiquetaEstadoInscripcion } from './cursillos.estados.js';

export function iniciarDetalleConfirmacion(api) {
    const elemento = nombre => document.getElementById(`confirmacionDetalle${nombre}`);
    const panel = elemento('');
    const titulo = elemento('Titulo');
    const mensaje = elemento('Mensaje');
    const contenido = elemento('Contenido');
    const reintentar = elemento('Reintentar');
    let consulta = 0;
    let seleccion = null;

    function limpiar() {
        consulta++;
        seleccion = null;
        contenido.replaceChildren();
        mensaje.textContent = '';
        reintentar.hidden = true;
        panel.hidden = true;
        panel.setAttribute('aria-busy', 'false');
    }

    function bloque(nombre, pares) {
        const seccion = document.createElement('section');
        const encabezado = document.createElement('h4');
        encabezado.textContent = nombre;
        const lista = document.createElement('dl');
        for (const [etiqueta, valor] of pares) {
            const termino = document.createElement('dt');
            termino.textContent = etiqueta;
            const dato = document.createElement('dd');
            dato.textContent = valor == null || valor === '' ? 'Sin registrar' : valor;
            lista.append(termino, dato);
        }
        seccion.append(encabezado, lista);
        contenido.append(seccion);
    }

    async function mostrar(id, origen) {
        const actual = ++consulta;
        seleccion = { id, origen };
        contenido.replaceChildren();
        panel.hidden = false;
        panel.setAttribute('aria-busy', 'true');
        reintentar.hidden = true;
        titulo.textContent = `Detalle de Confirmación #${id}`;
        mensaje.classList.remove('cursillos-error');
        mensaje.textContent = 'Consultando formulario…';
        titulo.focus();
        try {
            const datos = await api(`/api/cursillos/confirmacion/admin/inscripciones/${encodeURIComponent(id)}`);
            if (actual !== consulta) return;
            bloque('Inscripción', [['Radicado', datos.radicado], ['Estado', etiquetaEstadoInscripcion(datos.estado)],
                ['Grupo', `#${datos.grupoId} — ${datos.grupoNombre}`], ['Correo de contacto', datos.correoContacto]]);
            bloque('Confirmando', [['Nombre completo', datos.nombreConfirmando], ['Tipo de documento', datos.tipoDocumento],
                ['Número de documento', datos.numeroDocumento], ['Edad declarada al inscribirse', datos.edadDeclarada],
                ['Celular de contacto', datos.celularContacto]]);
            // Fecha calendario: no convertirla a otra zona horaria.
            bloque('Información del Bautismo', [['Fecha', datos.fechaBautismo], ['Parroquia', datos.parroquiaBautismo]]);
            const padrino = datos.padrino;
            bloque(padrino.rol === 'PADRINO' ? 'Padrino' : 'Madrina', [['Nombre completo', padrino.nombreCompleto],
                ['Cédula', padrino.cedula], ['Ciudad de expedición', padrino.ciudadExpedicion]]);
            mensaje.textContent = 'Formulario de inscripción. Vista de consulta.';
        } catch (error) {
            if (actual !== consulta) return;
            contenido.replaceChildren();
            mensaje.classList.add('cursillos-error');
            mensaje.textContent = error.status === 401 ? 'La sesión venció. Vuelve al inicio para iniciar sesión.'
                : error.status === 403 ? 'No tienes permiso para consultar este formulario.'
                    : error.status === 404 ? 'La inscripción no está disponible en tu parroquia.'
                        : `No se pudo cargar el detalle: ${error.message}`;
            reintentar.hidden = [401, 403, 404].includes(error.status);
        } finally {
            if (actual === consulta) panel.setAttribute('aria-busy', 'false');
        }
    }
    elemento('Cerrar').addEventListener('click', () => {
        const origen = seleccion?.origen;
        limpiar();
        if (origen?.isConnected) origen.focus();
    });
    reintentar.addEventListener('click', () => {
        if (seleccion) void mostrar(seleccion.id, seleccion.origen);
    });
    return { mostrar, limpiar };
}
