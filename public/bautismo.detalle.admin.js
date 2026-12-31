import { etiquetaEstadoInscripcion } from './cursillos.estados.js';

export function iniciarDetalleBautismo(api) {
    const panel = document.getElementById('bautismoDetalle');
    const titulo = document.getElementById('bautismoDetalleTitulo');
    const mensaje = document.getElementById('bautismoDetalleMensaje');
    const contenido = document.getElementById('bautismoDetalleContenido');
    const cerrar = document.getElementById('bautismoDetalleCerrar');
    const reintentar = document.getElementById('bautismoDetalleReintentar');
    let consulta = 0;
    let seleccion = null;

    function limpiar() {
        consulta++;
        seleccion = null;
        contenido.replaceChildren();
        mensaje.textContent = '';
        reintentar.hidden = true;
        panel.setAttribute('aria-busy', 'false');
        panel.hidden = true;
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
        reintentar.hidden = true;
        panel.hidden = false;
        panel.setAttribute('aria-busy', 'true');
        titulo.textContent = `Detalle de inscripción #${id}`;
        mensaje.textContent = 'Consultando formulario…';
        mensaje.classList.remove('cursillos-error');
        titulo.focus();
        try {
            const detalle = await api(`/api/cursillos/bautismo/admin/inscripciones/${encodeURIComponent(id)}`);
            // Ignorar respuestas anteriores o recibidas después de cerrar.
            if (actual !== consulta) return;
            bloque('Inscripción', [['Radicado', detalle.radicado], ['Estado', etiquetaEstadoInscripcion(detalle.estado)],
                ['Grupo', `#${detalle.grupoId} — ${detalle.grupoNombre}`],
                ['Correo de contacto', detalle.correoContacto]]);
            // La fecha de nacimiento es una fecha calendario, sin conversión horaria.
            bloque('Niño o niña', [['Nombre completo', detalle.nombreNino], ['Registro Civil (NUIP)', detalle.nuip],
                ['Sexo', detalle.sexo === 'F' ? 'Femenino' : detalle.sexo === 'M' ? 'Masculino' : detalle.sexo],
                ['Fecha de nacimiento', detalle.fechaNacimiento]]);
            const roles = { PADRE: 'Padre', MADRE: 'Madre', PADRINO: 'Padrino', MADRINA: 'Madrina' };
            for (const familiar of detalle.familiares) {
                bloque(roles[familiar.rol] || familiar.rol, [['Nombre completo', familiar.nombreCompleto],
                    ['Cédula', familiar.cedula], ['Ciudad de expedición', familiar.ciudadExpedicion],
                    ['Celular', familiar.celular], ['Estado civil', familiar.estadoCivil]]);
            }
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

    cerrar.addEventListener('click', () => {
        const origen = seleccion?.origen;
        limpiar();
        if (origen?.isConnected) origen.focus();
    });
    reintentar.addEventListener('click', () => {
        if (seleccion) void mostrar(seleccion.id, seleccion.origen);
    });
    return { mostrar, limpiar };
}
