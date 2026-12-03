import 'dotenv/config';
import { randomBytes, randomInt } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function generarFormulario(grupoId, indice = 0, usados = new Set()) {
    let nuip;
    do { nuip = '99' + String(randomInt(1_000_000_000)).padStart(9, '0'); } while (usados.has(nuip));
    usados.add(nuip);
    const etiqueta = [...randomBytes(8)].map(b => String.fromCharCode(65 + b % 26)).join('');
    const cedula = () => '99' + String(randomInt(1_000_000)).padStart(6, '0');
    const datos = {
        grupoId, nombreNino: `Prueba Bautismo ${etiqueta}`, nuip,
        sexo: indice % 2 ? 'F' : 'M',
        fechaNacimiento: `${randomInt(2015, 2024)}-${String(randomInt(1, 13)).padStart(2, '0')}-${String(randomInt(1, 29)).padStart(2, '0')}`
    };
    const roles = indice % 3 === 0 ? ['madre', 'padrino']
        : indice % 3 === 1 ? ['padre', 'madrina'] : ['padre', 'madre', 'padrino', 'madrina'];
    for (const rol of roles) {
        datos[rol + 'Nombre'] = `Prueba ${rol} ${etiqueta}`;
        datos[rol + 'Cedula'] = cedula();
        datos[rol + 'EstadoCivil'] = 'Soltero';
        if (rol === 'padre' || rol === 'madre') {
            datos[rol + 'Ciudad'] = 'Ciudad de prueba';
            datos[rol + 'Celular'] = '3000000000';
        }
    }
    return datos;
}

export function opciones(args) {
    const resultado = { cantidad: 1, grupo: null, simular: false };
    const vistos = new Set();
    for (let i = 0; i < args.length; i++) {
        const arg = args[i];
        if (vistos.has(arg)) throw new Error(`Opción repetida: ${arg}`);
        vistos.add(arg);
        if (arg === '--simular') resultado.simular = true;
        else if (arg === '--grupo' || arg === '--cantidad') {
            const valor = args[++i];
            if (!valor || !/^\d+$/.test(valor) || !Number.isSafeInteger(Number(valor)) || Number(valor) < 1) {
                throw new Error(`${arg} requiere un entero positivo`);
            }
            resultado[arg === '--grupo' ? 'grupo' : 'cantidad'] = Number(valor);
        } else throw new Error(`Opción no reconocida: ${arg}`);
    }
    if (resultado.cantidad > 100) throw new Error('El máximo es 100 solicitudes por ejecución');
    if (resultado.simular && !resultado.grupo) throw new Error('Para simular indica --grupo ID');
    return resultado;
}

// fetch y log se inyectan para probar el script sin usar la base del proyecto.
export async function ejecutar(args, { env = process.env, fetchApi = fetch, log = console.log } = {}) {
    const config = opciones(args);
    const usados = new Set();
    if (config.simular) {
        const datos = Array.from({ length: config.cantidad }, (_, i) => generarFormulario(config.grupo, i, usados));
        log(JSON.stringify(datos, null, 2));
        log('SIMULACIÓN: no se inició sesión ni se enviaron solicitudes.');
        return;
    }

    const url = new URL(env.TEST_BAUTISMO_URL || `http://localhost:${env.PORT || 3000}`);
    if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
        || !['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
        throw new Error('Este script de pruebas admite únicamente un servidor local sin credenciales en la URL');
    }
    const base = url.origin;
    const origin = env.PUBLIC_ORIGIN || base;
    let cookie;
    async function request(ruta, body) {
        let respuesta;
        try {
            respuesta = await fetchApi(base + ruta, {
                method: body === undefined ? 'GET' : 'POST', redirect: 'error',
                headers: { 'Content-Type': 'application/json', Origin: origin, ...(cookie ? { Cookie: cookie } : {}) },
                ...(body === undefined ? {} : { body: JSON.stringify(body) }),
                signal: AbortSignal.timeout(15000)
            });
        } catch {
            throw new Error('No se pudo confirmar el resultado de la petición. No se reintenta automáticamente; revisa los registros antes de repetir.');
        }
        let json;
        try { json = await respuesta.json(); } catch {
            throw new Error('Respuesta inválida. Comprueba el estado antes de repetir la ejecución.');
        }
        if (!respuesta.ok) {
            // No imprimir cuerpos, contraseñas, cookies ni errores SQL.
            const codigo = String(json.errors?.[0]?.code || 'REQUEST_FAILED').replace(/[^A-Z0-9_]/g, '');
            throw new Error(`HTTP ${respuesta.status}: ${codigo}. Ejecución detenida, sin reintentar.`);
        }
        return { respuesta, datos: json.data };
    }

    if (!env.TEST_BAUTISMO_CORREO || !env.TEST_BAUTISMO_PASSWORD) {
        throw new Error('Configura TEST_BAUTISMO_CORREO y TEST_BAUTISMO_PASSWORD en la terminal, o utiliza --simular');
    }
    const parroquiaId = env.TEST_BAUTISMO_PARROQUIA || '1';
    if (!/^\d+$/.test(parroquiaId) || !Number.isSafeInteger(Number(parroquiaId)) || Number(parroquiaId) < 1) {
        throw new Error('TEST_BAUTISMO_PARROQUIA debe ser un entero positivo');
    }
    const login = await request('/api/auth/login', {
        correo: env.TEST_BAUTISMO_CORREO, password: env.TEST_BAUTISMO_PASSWORD, parroquiaId: Number(parroquiaId)
    });
    const cookies = login.respuesta.headers.getSetCookie();
    cookie = cookies.find(c => c.startsWith('parroquia_session='))?.split(';')[0];
    if (!cookie) throw new Error('El servidor no devolvió la cookie de sesión');

    const { datos: grupos } = await request('/api/cursillos/bautismo/grupos');
    const grupo = config.grupo
        ? grupos.find(g => String(g.id) === String(config.grupo)) : grupos[0];
    if (!grupo) throw new Error('No se encontró un grupo abierto de Bautismo para esta sesión');
    log(`Grupo elegido: ${grupo.id}. Solicitudes previstas: ${config.cantidad}.`);
    log('Los registros son ficticios, consumen cupo y no se eliminarán automáticamente.');

    // Secuencial y sin reintentos: el backend valida cupo y duplicados.
    for (let i = 0; i < config.cantidad; i++) {
        const formulario = generarFormulario(grupo.id, i, usados);
        const { datos } = await request('/api/cursillos/bautismo/inscripciones', formulario);
        log(`${i + 1}/${config.cantidad}: ${formulario.nombreNino} | ID ${datos.id} | ${datos.radicado} | ${datos.estado}`);
    }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    ejecutar(process.argv.slice(2)).catch(error => {
        console.error(error.message);
        process.exitCode = 1;
    });
}
