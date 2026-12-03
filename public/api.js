// Cliente HTTP compartido por reservas y cursillos.
export async function api(url, options = {}) {
    const respuesta = await fetch(url, {
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        ...options
    });

    const json = await respuesta.json();

    if (!respuesta.ok) {
        const error = new Error(json.message || `HTTP ${respuesta.status}`);
        error.status = respuesta.status;
        throw error;
    }

    return json.data;
}
