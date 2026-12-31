// Presentación de catálogo y grupos. Las reglas de negocio permanecen en backend.
export function iniciarCursillos(api) {
    const selector = document.getElementById('cursilloSelector');
    const descripcion = document.getElementById('cursilloDescripcion');
    const estado = document.getElementById('cursillosEstado');
    const grupos = document.getElementById('cursilloGrupos');
    const actualizar = document.getElementById('cursillosActualizar');
    const reintentar = document.getElementById('cursillosReintentar');
    const bautismo = document.getElementById('bautismoAcceso');
    let catalogo = [];
    let consulta = 0;
    let repetir = null;

    function mensaje(texto, error = false) {
        estado.textContent = texto;
        estado.classList.toggle('cursillos-error', error);
        reintentar.hidden = !error;
    }

    // DATE se presenta sin convertirlo a la zona horaria del navegador.
    function fecha(valor) {
        const [anio, mes, dia] = valor.slice(0, 10).split('-');
        return `${dia}/${mes}/${anio}`;
    }

    function mostrarGrupo(grupo) {
        const tarjeta = document.createElement('article');
        tarjeta.className = 'cursillo-grupo';
        const titulo = document.createElement('h3');
        titulo.textContent = grupo.nombre;
        tarjeta.append(titulo);

        const detalles = [
            grupo.descripcion,
            `Fechas: ${fecha(grupo.fecha_inicio)} al ${fecha(grupo.fecha_fin)}`,
            grupo.hora_inicio && grupo.hora_fin
                ? `Horario: ${grupo.hora_inicio.slice(0, 5)} a ${grupo.hora_fin.slice(0, 5)}`
                : 'Horario por confirmar',
            grupo.dias_semana && `Días: ${grupo.dias_semana}`,
            grupo.aula ? `Lugar: ${grupo.aula}` : 'Lugar por confirmar',
            grupo.responsable_nombre && `Responsable: ${grupo.responsable_nombre}`,
            `Capacidad del grupo: ${grupo.cupo_maximo}`,
            'Estado: Abierto'
        ];

        for (const detalle of detalles.filter(Boolean)) {
            const parrafo = document.createElement('p');
            // Los datos de la API siempre se insertan como texto, nunca HTML.
            parrafo.textContent = detalle;
            tarjeta.append(parrafo);
        }

        return tarjeta;
    }

    async function cargarGrupos() {
        const codigo = selector.value;
        bautismo.hidden = codigo !== 'BAUTISMO';
        const turno = ++consulta;
        grupos.replaceChildren();
        grupos.setAttribute('aria-busy', codigo ? 'true' : 'false');
        descripcion.textContent = catalogo.find(c => c.codigo === codigo)?.descripcion || '';
        repetir = cargarGrupos;

        if (!codigo) {
            mensaje('Selecciona un cursillo para consultar sus grupos abiertos.');
            return;
        }

        mensaje('Consultando grupos…');
        try {
            const datos = await api(`/api/cursillos/${encodeURIComponent(codigo)}/grupos`);
            // Una respuesta anterior no debe reemplazar la selección más reciente.
            if (turno !== consulta) return;
            grupos.replaceChildren(...datos.map(mostrarGrupo));
            mensaje(datos.length
                ? `${datos.length} grupo(s) abierto(s). La capacidad indicada no representa cupos libres.`
                : 'Este cursillo no tiene grupos abiertos en este momento.');
        } catch (error) {
            if (turno === consulta) mensaje(`No se pudieron consultar los grupos: ${error.message}`, true);
        } finally {
            if (turno === consulta) grupos.setAttribute('aria-busy', 'false');
        }
    }

    async function cargarCatalogo() {
        const turno = ++consulta;
        repetir = cargarCatalogo;
        selector.disabled = true;
        bautismo.hidden = true;
        actualizar.disabled = true;
        selector.replaceChildren(new Option('Selecciona un cursillo', ''));
        descripcion.textContent = '';
        grupos.replaceChildren();
        grupos.setAttribute('aria-busy', 'true');
        mensaje('Consultando catálogo…');

        try {
            const datos = await api('/api/cursillos');
            if (turno !== consulta) return;
            catalogo = datos;
            selector.append(...datos.map(c => new Option(c.nombre, c.codigo)));
            selector.disabled = datos.length === 0;
            mensaje(datos.length
                ? 'Selecciona un cursillo para consultar sus grupos abiertos.'
                : 'No hay cursillos activos en tu parroquia.');
        } catch (error) {
            if (turno === consulta) mensaje(`No se pudo consultar el catálogo: ${error.message}`, true);
        } finally {
            if (turno === consulta) {
                actualizar.disabled = false;
                grupos.setAttribute('aria-busy', 'false');
            }
        }
    }

    selector.addEventListener('change', cargarGrupos);
    actualizar.addEventListener('click', cargarCatalogo);
    reintentar.addEventListener('click', () => repetir?.());
    return cargarCatalogo;
}
