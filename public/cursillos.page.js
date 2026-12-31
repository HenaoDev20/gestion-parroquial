import { api } from './api.js';
import { iniciarCursillos } from './cursillos.js';

// Esta página no importa app.js: no necesita los controles de reservas.
const cargarCatalogo = iniciarCursillos(api);
const sesion = document.getElementById('cursillosSesion');
const acceso = document.getElementById('cursillosAcceso');
const reintentar = document.getElementById('cursillosSesionReintentar');
const seccion = document.getElementById('cursillos');
const administracion = document.getElementById('cursillosAdmin');

async function verificarSesion() {
    reintentar.hidden = true;
    acceso.hidden = true;
    seccion.hidden = true;
    administracion.hidden = true;
    sesion.textContent = 'Verificando sesión…';

    try {
        const usuario = await api('/api/auth/me');
        sesion.textContent = `Sesión: ${usuario.nombre || usuario.role} (${usuario.role})`;
        seccion.hidden = false;
        // Las páginas de cada cursillo verifican también sesión y permisos.
        const esAdmin = ['secretaria', 'parroco'].includes(usuario.role);
        administracion.hidden = !esAdmin;
        await cargarCatalogo();
    } catch (error) {
        sesion.textContent = error.status === 401
            ? 'Inicia sesión desde la pantalla principal para consultar los cursillos.'
            : `No se pudo verificar la sesión: ${error.message}`;
        acceso.hidden = error.status !== 401;
        reintentar.hidden = error.status === 401;
    }
}

reintentar.addEventListener('click', verificarSesion);
void verificarSesion();
