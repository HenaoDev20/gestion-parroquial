import { api } from './api.js';

// Inicio: autenticación y enlaces. Cada módulo carga sus propios datos.
const login = document.getElementById('login');
const formulario = document.getElementById('loginForm');
const menu = document.getElementById('app');
const sesion = document.getElementById('session');
const mensaje = document.getElementById('message');
const salir = document.getElementById('logout');

function mostrarMenu(usuario) {
    login.hidden = true;
    menu.hidden = false;
    sesion.textContent = `Sesión: ${usuario.nombre || usuario.role} (${usuario.role})`;
}

formulario.onsubmit = async evento => {
    evento.preventDefault();
    const boton = formulario.querySelector('button');
    boton.disabled = true;
    mensaje.textContent = 'Iniciando sesión…';
    try {
        const datos = Object.fromEntries(new FormData(formulario));
        const usuario = await api('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify(datos)
        });
        formulario.reset();
        mostrarMenu(usuario);
        mensaje.textContent = 'Selecciona el módulo al que deseas entrar.';
    } catch (error) {
        mensaje.textContent = error.message;
    } finally {
        boton.disabled = false;
    }
};

salir.onclick = async () => {
    salir.disabled = true;
    try {
        await api('/api/auth/logout', { method: 'POST' });
        menu.hidden = true;
        login.hidden = false;
        sesion.textContent = '';
        mensaje.textContent = 'Sesión finalizada';
    } catch (error) {
        mensaje.textContent = error.message;
    } finally {
        salir.disabled = false;
    }
};

// Volver desde un módulo conserva la sesión existente.
api('/api/auth/me')
    .then(mostrarMenu)
    .catch(error => {
        if (error.status !== 401) {
            mensaje.textContent = `No se pudo verificar la sesión: ${error.message}`;
        }
    });
