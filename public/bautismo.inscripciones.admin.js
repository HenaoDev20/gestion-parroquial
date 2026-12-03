import { iniciarDetalleBautismo } from './bautismo.detalle.admin.js';
import { etiquetaEstadoInscripcion } from './cursillos.estados.js';

// Consulta y aprobación administrativa. Las reglas definitivas están en el servidor.
export function iniciarInscripcionesBautismo(api) {
    const detalle = iniciarDetalleBautismo(api);
    const elemento = nombre => document.getElementById(`bautismoInscripciones${nombre}`);
    const formulario = elemento('Filtros');
    const campos = elemento('Campos');
    const grupo = elemento('Grupo');
    const estado = elemento('Estado');
    const mensaje = elemento('Mensaje');
    const resultados = elemento('Resultados');
    const tabla = elemento('Tabla');
    const filas = elemento('Filas');
    const anterior = elemento('Anterior');
    const siguiente = elemento('Siguiente');
    const pagina = elemento('Pagina');
    const reintentar = elemento('Reintentar');
    const mensajeAprobacion = elemento('AprobacionMensaje');
    const limite = 20;
    let offset = 0;
    let ocupado = false;
    let haySiguiente = false;
    let filtros = { grupoId: '', estado: '' };

    function controles(cargando) {
        ocupado = cargando;
        campos.disabled = cargando;
        resultados.setAttribute('aria-busy', String(cargando));
        anterior.disabled = cargando || offset === 0;
        siguiente.disabled = cargando || !haySiguiente;
        for (const boton of filas.querySelectorAll('button')) boton.disabled = cargando;
    }

    async function aprobar(item) {
        if (ocupado) return;
        if (!window.confirm(`¿Aprobar la inscripción ${item.radicado} de ${item.nombre_nino}?`)) return;
        controles(true);
        detalle.limpiar();
        reintentar.hidden = true;
        mensajeAprobacion.classList.remove('cursillos-error');
        mensajeAprobacion.textContent = `Aprobando inscripción ${item.radicado}…`;
        let confirmada = false;
        try {
            const resultado = await api(`/api/cursillos/bautismo/admin/inscripciones/${encodeURIComponent(item.id)}/aprobar`, {
                method: 'PATCH'
            });
            confirmada = true;
            mensajeAprobacion.textContent = resultado.yaAprobada
                ? `La inscripción ${resultado.radicado} ya estaba aprobada. Se conserva la aprobación original.`
                : `Inscripción ${resultado.radicado} aprobada correctamente.`;
        } catch (error) {
            mensajeAprobacion.classList.add('cursillos-error');
            mensajeAprobacion.textContent = error.status === 401
                ? 'La sesión venció. Vuelve al inicio para iniciar sesión.'
                : error.status === 403
                    ? 'Tu usuario no tiene permiso para aprobar inscripciones.'
                    : !error.status || error.status >= 500
                        ? 'No se pudo confirmar la aprobación. Consulta de nuevo el listado antes de reintentar; la solicitud no se reenviará automáticamente.'
                        : `No se pudo aprobar: ${error.message}. Consulta de nuevo el listado.`;
            // Retirar acciones basadas en datos anteriores o un resultado incierto.
            tabla.hidden = true;
            reintentar.hidden = [401, 403].includes(error.status);
        } finally {
            controles(false);
        }
        if (confirmada) {
            // La escritura ya terminó: un fallo de esta lectura no revierte la aprobación.
            // Volver a la primera página evita páginas vacías al filtrar pendientes.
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
        reintentar.hidden = true;
        haySiguiente = false;
        mensaje.classList.remove('cursillos-error');
        mensaje.textContent = 'Consultando inscripciones de Bautismo…';
        pagina.textContent = 'Consultando…';
        try {
            if (recargarGrupos) {
                const grupos = await api('/api/cursillos/bautismo/admin/grupos');
                const seleccionado = grupo.value;
                const todos = document.createElement('option');
                todos.value = '';
                todos.textContent = 'Todos los grupos';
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
            // Un registro adicional permite saber si existe otra página.
            const parametros = new URLSearchParams({ limite: String(limite + 1), offset: String(offset) });
            if (filtros.grupoId) parametros.set('grupoId', filtros.grupoId);
            if (filtros.estado) parametros.set('estado', filtros.estado);
            const inscripciones = await api(`/api/cursillos/bautismo/admin/inscripciones?${parametros}`);
            haySiguiente = inscripciones.length > limite;
            const visibles = inscripciones.slice(0, limite);
            const fecha = new Intl.DateTimeFormat('es-CO', { dateStyle: 'medium', timeZone: 'America/Bogota' });
            for (const item of visibles) {
                const fila = document.createElement('tr');
                const registro = new Date(item.creado_en);
                const valores = [item.id, item.radicado, item.nombre_nino,
                    `#${item.grupo_id} — ${item.grupo_nombre}`, etiquetaEstadoInscripcion(item.estado),
                    item.correo_contacto || 'Sin correo registrado',
                    Number.isNaN(registro.getTime()) ? 'Sin fecha' : fecha.format(registro)];
                for (const valor of valores) {
                    const celda = document.createElement('td');
                    celda.textContent = valor ?? '';
                    fila.append(celda);
                }
                const acciones = document.createElement('td');
                const ver = document.createElement('button');
                ver.type = 'button';
                ver.textContent = 'Ver detalle';
                ver.setAttribute('aria-label', `Ver detalle de inscripción ${item.radicado}`);
                ver.addEventListener('click', () => { if (!ocupado) void detalle.mostrar(item.id, ver); });
                acciones.append(ver);
                if (item.estado === 'PENDIENTE_APROBACION') {
                    const botonAprobar = document.createElement('button');
                    botonAprobar.type = 'button';
                    botonAprobar.textContent = 'Aprobar inscripción';
                    botonAprobar.setAttribute('aria-label', `Aprobar inscripción ${item.radicado}`);
                    botonAprobar.addEventListener('click', () => { void aprobar(item); });
                    acciones.append(botonAprobar);
                }
                fila.append(acciones);
                filas.append(fila);
            }
            tabla.hidden = visibles.length === 0;
            mensaje.textContent = visibles.length
                ? `Mostrando inscripciones ${offset + 1} a ${offset + visibles.length}.`
                : 'No hay inscripciones para los filtros y la página seleccionados.';
            pagina.textContent = `Página ${offset / limite + 1}`;
        } catch (error) {
            mensaje.classList.add('cursillos-error');
            mensaje.textContent = error.status === 401
                ? 'La sesión venció. Vuelve al inicio para iniciar sesión.'
                : error.status === 403
                    ? 'Tu usuario no tiene permiso para consultar inscripciones.'
                    : `No se pudieron consultar las inscripciones: ${error.message}`;
            pagina.textContent = 'Consulta no disponible';
            reintentar.hidden = [401, 403].includes(error.status);
        } finally {
            controles(false);
        }
    }

    formulario.addEventListener('submit', event => {
        event.preventDefault();
        if (ocupado) return;
        filtros = { grupoId: grupo.value, estado: estado.value };
        offset = 0;
        void consultar();
    });
    anterior.addEventListener('click', () => {
        if (ocupado || offset === 0) return;
        offset -= limite;
        void consultar();
    });
    siguiente.addEventListener('click', () => {
        if (ocupado || !haySiguiente) return;
        offset += limite;
        void consultar();
    });
    reintentar.addEventListener('click', () => { void consultar(true); });
    return () => consultar(true);
}
