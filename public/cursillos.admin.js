// Administración de grupos. Permisos y reglas definitivas permanecen en backend.
export function iniciarAdministracionCursillos(api, { alCambiar = async () => {} } = {}) {
    const codigo = document.getElementById('cursillosAdminCodigo');
    const actualizar = document.getElementById('cursillosAdminActualizar');
    const estado = document.getElementById('cursillosAdminEstado');
    const reintentar = document.getElementById('cursillosAdminReintentar');
    const resultados = document.getElementById('cursillosAdminResultados');
    const tabla = document.getElementById('cursillosAdminTabla');
    const filas = document.getElementById('cursillosAdminFilas');
    const formulario = document.getElementById('cursillosGrupoForm');
    const campos = document.getElementById('cursillosGrupoCampos');
    const mensajeGrupo = document.getElementById('cursillosGrupoMensaje');
    const titulo = document.getElementById('cursillosGrupoTitulo');
    const leyenda = document.getElementById('cursillosGrupoLeyenda');
    const ayuda = document.getElementById('cursillosGrupoAyuda');
    const guardar = document.getElementById('cursillosGrupoGuardar');
    const cancelar = document.getElementById('cursillosGrupoCancelar');
    const ayudaCreacion = ayuda.textContent;
    const nombre = formulario.elements.namedItem('nombre');
    const fechaInicio = formulario.elements.namedItem('fechaInicio');
    const fechaFin = formulario.elements.namedItem('fechaFin');
    const horaInicio = formulario.elements.namedItem('horaInicio');
    const horaFin = formulario.elements.namedItem('horaFin');
    let consulta = 0;
    let guardando = false;
    let edicion = null;

    function limpiarValidaciones() {
        for (const campo of [nombre, fechaFin, horaInicio, horaFin]) campo.setCustomValidity('');
    }

    function modoCreacion() {
        edicion = null;
        formulario.reset();
        limpiarValidaciones();
        titulo.textContent = 'Crear grupo';
        leyenda.textContent = 'Datos del nuevo grupo';
        ayuda.textContent = ayudaCreacion;
        guardar.textContent = 'Crear grupo en borrador';
        cancelar.hidden = true;
        codigo.disabled = false;
    }

    function editar(grupo) {
        if (guardando || grupo.estado === 'FINALIZADO') return;
        edicion = { id: grupo.id, codigo: codigo.value };
        limpiarValidaciones();
        const valores = {
            nombre: grupo.nombre, descripcion: grupo.descripcion,
            fechaInicio: grupo.fecha_inicio.slice(0, 10),
            fechaFin: grupo.fecha_fin.slice(0, 10),
            horaInicio: grupo.hora_inicio?.slice(0, 8), horaFin: grupo.hora_fin?.slice(0, 8),
            diasSemana: grupo.dias_semana, aula: grupo.aula,
            responsableNombre: grupo.responsable_nombre, cupoMaximo: grupo.cupo_maximo
        };
        for (const [clave, valor] of Object.entries(valores)) {
            formulario.elements.namedItem(clave).value = valor ?? '';
        }
        titulo.textContent = `Editar grupo #${grupo.id}`;
        leyenda.textContent = 'Datos del grupo seleccionado';
        ayuda.textContent = 'Edita los datos y guarda los cambios. Los campos vacíos opcionales se eliminarán. El estado se conserva. Los campos marcados con * son obligatorios.';
        guardar.textContent = 'Guardar cambios';
        cancelar.hidden = false;
        codigo.disabled = true;
        mensajeGrupo.textContent = '';
        mensajeGrupo.classList.remove('cursillos-error');
        nombre.focus();
    }

    async function cambiarEstado(grupo, destino) {
        if (guardando) return;
        if (edicion) {
            mensajeGrupo.textContent = 'Guarda o cancela la edición antes de cambiar el estado de un grupo.';
            return;
        }
        if (destino === 'FINALIZADO'
            && !window.confirm(`¿Finalizar el grupo "${grupo.nombre}"? Después no podrás editarlo ni reabrirlo.`)) return;
        guardando = true;
        campos.disabled = true;
        codigo.disabled = true;
        mensajeGrupo.classList.remove('cursillos-error');
        mensajeGrupo.textContent = `Actualizando estado del grupo #${grupo.id}…`;
        try {
            const actualizado = await api(`/api/cursillos/${encodeURIComponent(codigo.value)}/admin/grupos/${encodeURIComponent(grupo.id)}/estado`, {
                method: 'PATCH', body: JSON.stringify({ estado: destino })
            });
            mensajeGrupo.textContent = `Grupo #${actualizado.id}: ${actualizado.estado}. Se conserva su registro.`;
            await Promise.all([cargarGrupos(), alCambiar()]);
        } catch (error) {
            mensajeGrupo.classList.add('cursillos-error');
            mensajeGrupo.textContent = `No se pudo confirmar el cambio de estado: ${error.message}. Actualiza el listado antes de reintentar.`;
        } finally {
            guardando = false;
            campos.disabled = false;
            codigo.disabled = false;
        }
    }

    // Presentar DATE como fecha calendario sin desplazarla de zona horaria.
    function fecha(valor) {
        const [anio, mes, dia] = valor.slice(0, 10).split('-');
        return `${dia}/${mes}/${anio}`;
    }

    function crearFila(grupo) {
        const fila = document.createElement('tr');
        const horario = grupo.hora_inicio && grupo.hora_fin
            ? `${grupo.hora_inicio.slice(0, 5)} a ${grupo.hora_fin.slice(0, 5)}`
            : 'Por confirmar';
        const valores = [
            grupo.id,
            grupo.nombre,
            grupo.estado,
            `${fecha(grupo.fecha_inicio)} al ${fecha(grupo.fecha_fin)}`,
            horario,
            grupo.aula || 'Por confirmar',
            grupo.responsable_nombre || 'Sin asignar',
            grupo.cupo_maximo,
            grupo.cursillo_activo ? 'Activo' : 'Inactivo'
        ];

        for (const valor of valores) {
            const celda = document.createElement('td');
            celda.textContent = valor;
            fila.append(celda);
        }
        const acciones = document.createElement('td');
        if (grupo.estado === 'FINALIZADO') {
            const etiqueta = document.createElement('span');
            etiqueta.className = 'cursillo-finalizado';
            etiqueta.textContent = 'Solo consulta';
            acciones.append(etiqueta);
        } else {
            const botonEditar = document.createElement('button');
            botonEditar.type = 'button';
            botonEditar.textContent = 'Editar';
            botonEditar.setAttribute('aria-label', `Editar grupo ${grupo.nombre}`);
            botonEditar.addEventListener('click', () => editar(grupo));
            acciones.append(botonEditar);
        }
        for (const accion of accionesEstadoGrupo(grupo)) {
            const boton = document.createElement('button');
            boton.type = 'button';
            boton.textContent = accion.texto;
            boton.disabled = accion.deshabilitada;
            if (accion.deshabilitada) boton.title = 'El catálogo debe estar activo para abrir el grupo.';
            boton.setAttribute('aria-label', `${accion.texto}: ${grupo.nombre}`);
            boton.addEventListener('click', () => cambiarEstado(grupo, accion.destino));
            acciones.append(boton);
        }
        fila.append(acciones);
        return fila;
    }

    async function cargarGrupos() {
        const turno = ++consulta;
        const seleccionado = codigo.value;
        // Limpiar resultados previos evita mostrar grupos de otra selección.
        filas.replaceChildren();
        tabla.hidden = true;
        resultados.setAttribute('aria-busy', 'true');
        actualizar.disabled = true;
        reintentar.hidden = true;
        estado.classList.remove('cursillos-error');
        estado.textContent = 'Consultando grupos para administración…';

        try {
            const grupos = await api(`/api/cursillos/${encodeURIComponent(seleccionado)}/admin/grupos`);
            // Al cambiar rápido de tipo, solo se presenta la última respuesta.
            if (turno !== consulta) return;
            filas.replaceChildren(...grupos.map(crearFila));
            tabla.hidden = grupos.length === 0;
            estado.textContent = grupos.length
                ? `${grupos.length} grupo(s) registrado(s).`
                : 'No hay grupos registrados para este tipo de cursillo en tu parroquia.';
        } catch (error) {
            if (turno !== consulta) return;
            estado.classList.add('cursillos-error');
            estado.textContent = error.status === 401
                ? 'La sesión venció. Vuelve al inicio para iniciar sesión.'
                : error.status === 403
                    ? 'Tu usuario no tiene permiso para consultar la administración de grupos.'
                    : `No se pudieron consultar los grupos: ${error.message}`;
            reintentar.hidden = error.status === 401 || error.status === 403;
        } finally {
            if (turno === consulta) {
                actualizar.disabled = false;
                resultados.setAttribute('aria-busy', 'false');
            }
        }
    }

    // Validación visual adicional; el servidor vuelve a validar todo.
    // Limpiar mensajes personalizados permite corregir y reenviar el formulario.
    formulario.addEventListener('input', limpiarValidaciones);
    cancelar.addEventListener('click', () => {
        if (guardando) return;
        modoCreacion();
        mensajeGrupo.textContent = 'Edición cancelada. No se guardaron cambios.';
        mensajeGrupo.classList.remove('cursillos-error');
    });

    formulario.addEventListener('submit', async evento => {
        evento.preventDefault();
        if (guardando) return;

        nombre.setCustomValidity(nombre.value.trim() ? '' : 'Ingresa el nombre del grupo.');
        fechaFin.setCustomValidity(fechaFin.value < fechaInicio.value
            ? 'La fecha de fin no puede ser anterior a la fecha de inicio.' : '');
        horaInicio.setCustomValidity(horaFin.value && !horaInicio.value
            ? 'Indica también la hora de inicio.' : '');
        horaFin.setCustomValidity(horaInicio.value && !horaFin.value
            ? 'Indica también la hora de fin.'
            : horaInicio.value && horaFin.value && horaFin.value <= horaInicio.value
                ? 'La hora de fin debe ser posterior a la de inicio.' : '');
        if (!formulario.reportValidity()) return;

        const datos = Object.fromEntries(new FormData(formulario));
        // Los inputs de FormData son texto; la API exige capacidad numérica.
        datos.cupoMaximo = Number(datos.cupoMaximo);
        const seleccionado = codigo.value;
        const editando = edicion;
        guardando = true;
        campos.disabled = true;
        codigo.disabled = true;
        mensajeGrupo.classList.remove('cursillos-error');
        mensajeGrupo.textContent = 'Guardando grupo…';

        try {
            const ruta = editando
                ? `/api/cursillos/${encodeURIComponent(editando.codigo)}/admin/grupos/${encodeURIComponent(editando.id)}`
                : `/api/cursillos/${encodeURIComponent(seleccionado)}/grupos`;
            const grupo = await api(ruta, {
                method: editando ? 'PUT' : 'POST',
                body: JSON.stringify(datos)
            });
            modoCreacion();
            codigo.disabled = true;
            mensajeGrupo.textContent = `Grupo ${editando ? 'actualizado' : 'creado'}. ID: ${grupo.id}. Estado: ${grupo.estado}.`;
            // Una falla de lectura no debe informar que el guardado falló.
            // cargarGrupos presenta por separado errores y opción de reintento.
            await Promise.all([cargarGrupos(), alCambiar()]);
        } catch (error) {
            mensajeGrupo.classList.add('cursillos-error');
            mensajeGrupo.textContent = error.status === 401
                ? 'La sesión venció. Vuelve al inicio para iniciar sesión. Los datos se conservan.'
                : error.status === 403
                    ? 'Tu usuario no tiene permiso para guardar grupos.'
                    : error.status
                        ? `No se pudo guardar el grupo: ${error.message}`
                        : 'No se pudo confirmar el guardado. Actualiza el listado para comprobar el resultado antes de reenviarlo.';
        } finally {
            guardando = false;
            campos.disabled = false;
            codigo.disabled = edicion !== null;
        }
    });

    codigo.addEventListener('change', () => {
        mensajeGrupo.textContent = '';
        mensajeGrupo.classList.remove('cursillos-error');
        return cargarGrupos();
    });
    actualizar.addEventListener('click', cargarGrupos);
    reintentar.addEventListener('click', cargarGrupos);
    return cargarGrupos;
}

// Presentación de las transiciones admitidas por el Service. El servidor
// vuelve a validar permisos, estado real y catálogo en cada operación.
export function accionesEstadoGrupo(grupo) {
    const abrir = { texto: grupo.estado === 'CERRADO' ? 'Reabrir grupo' : 'Abrir grupo',
        destino: 'ABIERTO', deshabilitada: !grupo.cursillo_activo };
    const finalizar = { texto: 'Finalizar grupo', destino: 'FINALIZADO', deshabilitada: false };
    switch (grupo.estado) {
        case 'BORRADOR': return [abrir];
        case 'ABIERTO': return [{ texto: 'Cerrar grupo', destino: 'CERRADO', deshabilitada: false }, finalizar];
        case 'CERRADO': return [abrir, finalizar];
        default: return [];
    }
}
