import { iniciarDetalleConfirmacion } from './confirmacion.detalle.admin.js';
import { etiquetaEstadoInscripcion } from './cursillos.estados.js';

export function iniciarInscripcionesConfirmacion(api) {
    const detalle = iniciarDetalleConfirmacion(api);
    const elemento = nombre => document.getElementById(`confirmacionInscripciones${nombre}`);
    const grupo = elemento('Grupo'); const estado = elemento('Estado');
    const campos = elemento('Campos'); const mensaje = elemento('Mensaje');
    const tabla = elemento('Tabla'); const filas = elemento('Filas');
    const anterior = elemento('Anterior'); const siguiente = elemento('Siguiente');
    const pagina = elemento('Pagina'); const reintentar = elemento('Reintentar');
    const mensajeAprobacion = elemento('AprobacionMensaje');
    const limite = 20;
    let offset = 0; let ocupado = false; let haySiguiente = false;
    let filtros = { grupoId: '', estado: '' };

    function controles(cargando) {
        ocupado = cargando;
        campos.disabled = cargando;
        elemento('Resultados').setAttribute('aria-busy', String(cargando));
        anterior.disabled = cargando || offset === 0;
        siguiente.disabled = cargando || !haySiguiente;
        for (const boton of filas.querySelectorAll('button')) boton.disabled = cargando;
    }

    async function aprobar(item) {
        if (ocupado) return;
        if (!window.confirm(`¿Aprobar la inscripción ${item.radicado} de ${item.nombre_confirmando}?`)) return;
        controles(true);
        detalle.limpiar();
        reintentar.hidden = true;
        mensajeAprobacion.classList.remove('cursillos-error');
        mensajeAprobacion.textContent = `Aprobando inscripción ${item.radicado}…`;
        let confirmada = false;
        try {
            const resultado = await api(`/api/cursillos/confirmacion/admin/inscripciones/${encodeURIComponent(item.id)}/aprobar`, {
                method: 'PATCH'
            });
            confirmada = true;
            mensajeAprobacion.textContent = resultado.yaAprobada
                ? `La inscripción ${resultado.radicado} ya estaba aprobada. Se conserva la aprobación original.`
                : `Inscripción ${resultado.radicado} aprobada correctamente.`;
            const mensajesCorreo = {
                ENVIADA: 'El servidor de correo aceptó la confirmación. Esto no confirma su entrega ni lectura.',
                FALLIDA: 'No se pudo enviar el correo. La inscripción permanece aprobada.',
                INCIERTA: 'No se pudo confirmar el resultado del envío. La inscripción permanece aprobada.',
                PENDIENTE: 'El correo está pendiente de envío.',
                ENVIANDO: 'El envío del correo está en proceso.',
                NO_PROGRAMADA: 'Esta inscripción no tiene una notificación de correo programada.',
                CONSULTAR: 'No se pudo consultar el estado del correo. La inscripción permanece aprobada.'
            };
            mensajeAprobacion.textContent += ` ${mensajesCorreo[resultado.correo?.estado]
                || 'El estado del correo no está disponible. La inscripción permanece aprobada.'}`;
        } catch (error) {
            mensajeAprobacion.classList.add('cursillos-error');
            mensajeAprobacion.textContent = error.status === 401
                ? 'La sesión venció. Vuelve al inicio para iniciar sesión.'
                : error.status === 403
                    ? 'Tu usuario no tiene permiso para aprobar inscripciones.'
                    : !error.status || error.status >= 500
                        ? 'No se pudo confirmar la aprobación. Consulta de nuevo el listado antes de reintentar; la solicitud no se reenviará automáticamente.'
                        : `No se pudo aprobar: ${error.message}. Consulta de nuevo el listado.`;
            tabla.hidden = true;
            reintentar.hidden = [401, 403].includes(error.status);
        } finally {
            controles(false);
        }
        if (confirmada) {
            offset = 0;
            await consultar();
        }
    }

    async function consultar(recargarGrupos = false) {
        if (ocupado) return;
        detalle.limpiar();
        controles(true);
        tabla.hidden = true;
        filas.replaceChildren();
        haySiguiente = false;
        reintentar.hidden = true;
        mensaje.classList.remove('cursillos-error');
        mensaje.textContent = 'Consultando inscripciones de Confirmación…';
        pagina.textContent = 'Consultando…';
        try {
            if (recargarGrupos) {
                const grupos = await api('/api/cursillos/CONFIRMACION/admin/grupos');
                const seleccionado = grupo.value;
                const todos = document.createElement('option');
                todos.value = ''; todos.textContent = 'Todos los grupos';
                grupo.replaceChildren(todos);
                for (const item of grupos) {
                    const opcion = document.createElement('option');
                    opcion.value = String(item.id);
                    opcion.textContent = `#${item.id} — ${item.nombre} (${item.estado})`;
                    grupo.append(opcion);
                }
                grupo.value = seleccionado;
                if (!grupo.value) grupo.value = '';
                filtros = { grupoId: grupo.value, estado: estado.value };
                offset = 0;
            }
            // Consultar uno adicional permite detectar la página siguiente.
            const parametros = new URLSearchParams({ limite: String(limite + 1), offset: String(offset) });
            if (filtros.grupoId) parametros.set('grupoId', filtros.grupoId);
            if (filtros.estado) parametros.set('estado', filtros.estado);
            const datos = await api(`/api/cursillos/confirmacion/admin/inscripciones?${parametros}`);
            haySiguiente = datos.length > limite;
            const visibles = datos.slice(0, limite);
            const fecha = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeZone: 'America/Bogota' });
            for (const item of visibles) {
                const fila = document.createElement('tr');
                const registro = new Date(item.creado_en);
                for (const valor of [item.id, item.radicado, item.nombre_confirmando,
                    `#${item.grupo_id} — ${item.grupo_nombre}`, etiquetaEstadoInscripcion(item.estado),
                    item.correo_contacto || 'Sin correo registrado',
                    Number.isNaN(registro.getTime()) ? 'Sin fecha' : fecha.format(registro)]) {
                    const celda = document.createElement('td');
                    celda.textContent = valor ?? '';
                    fila.append(celda);
                }
                const acciones = document.createElement('td');
                const ver = document.createElement('button');
                ver.type = 'button'; ver.textContent = 'Ver detalle';
                ver.setAttribute('aria-label', `Ver detalle de inscripción ${item.radicado}`);
                ver.addEventListener('click', () => { if (!ocupado) void detalle.mostrar(item.id, ver); });
                acciones.append(ver);
                if (item.estado === 'PENDIENTE_APROBACION') {
                    const boton = document.createElement('button');
                    boton.type = 'button'; boton.textContent = 'Aprobar inscripción';
                    boton.setAttribute('aria-label', `Aprobar inscripción ${item.radicado}`);
                    boton.addEventListener('click', () => aprobar(item));
                    acciones.append(boton);
                }
                fila.append(acciones); filas.append(fila);
            }
            tabla.hidden = visibles.length === 0;
            mensaje.textContent = visibles.length ? `Mostrando inscripciones ${offset + 1} a ${offset + visibles.length}.`
                : 'No hay inscripciones para los filtros y la página seleccionados.';
            pagina.textContent = `Página ${offset / limite + 1}`;
        } catch (error) {
            mensaje.classList.add('cursillos-error');
            mensaje.textContent = error.status === 401 ? 'La sesión venció. Vuelve al inicio para iniciar sesión.'
                : error.status === 403 ? 'Tu usuario no tiene permiso para consultar inscripciones.'
                    : `No se pudieron consultar las inscripciones: ${error.message}`;
            pagina.textContent = 'Consulta no disponible';
            reintentar.hidden = [401, 403].includes(error.status);
        } finally { controles(false); }
    }

    elemento('Filtros').addEventListener('submit', event => {
        event.preventDefault();
        if (ocupado) return;
        filtros = { grupoId: grupo.value, estado: estado.value };
        offset = 0; void consultar();
    });
    anterior.addEventListener('click', () => {
        if (ocupado || offset === 0) return;
        offset -= limite; void consultar();
    });
    siguiente.addEventListener('click', () => {
        if (ocupado || !haySiguiente) return;
        offset += limite; void consultar();
    });
    reintentar.addEventListener('click', () => { void consultar(true); });
    return () => consultar(true);
}
