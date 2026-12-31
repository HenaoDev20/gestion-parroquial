// Inicia controles administrativos solo después de verificar sesión y rol.
export function iniciarSesionAdministracion(api, {
    iniciarGrupos, iniciarInscripciones = null, documento = document
}) {
    const sesion = documento.getElementById('cursillosSesion');
    const acceso = documento.getElementById('cursillosAcceso');
    const reintentar = documento.getElementById('cursillosSesionReintentar');
    const administracion = documento.getElementById('cursillosAdmin');
    let cargarGrupos;
    let cargarInscripciones;
    let verificando = false;

    async function verificarSesion() {
        if (verificando) return;
        verificando = true;
        administracion.hidden = true;
        acceso.hidden = true;
        reintentar.hidden = true;
        sesion.textContent = 'Verificando sesión…';
        try {
            const usuario = await api('/api/auth/me');
            if (!['secretaria', 'parroco'].includes(usuario.role)) {
                sesion.textContent = 'Esta página requiere acceso de secretaría o párroco.';
                acceso.hidden = false;
                return;
            }
            if (!cargarGrupos) {
                cargarInscripciones = iniciarInscripciones?.(api);
                cargarGrupos = iniciarGrupos(api, {
                    alCambiar: async () => { if (cargarInscripciones) await cargarInscripciones(); }
                });
            }
            sesion.textContent = `Sesión: ${usuario.nombre || usuario.role} (${usuario.role})`;
            administracion.hidden = false;
            await Promise.all([cargarGrupos(), ...(cargarInscripciones ? [cargarInscripciones()] : [])]);
        } catch (error) {
            administracion.hidden = true;
            sesion.textContent = error.status === 401
                ? 'Inicia sesión desde la pantalla principal para administrar este cursillo.'
                : `No se pudo cargar la administración: ${error.message}`;
            acceso.hidden = error.status !== 401;
            reintentar.hidden = error.status === 401;
        } finally { verificando = false; }
    }
    reintentar.addEventListener('click', verificarSesion);
    return verificarSesion;
}
