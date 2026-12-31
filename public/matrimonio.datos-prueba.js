// Datos ficticios para pruebas locales. No envía solicitudes.
const usados = new Set();
function aleatorio(maximo) {
    const valor = new Uint32Array(1);
    crypto.getRandomValues(valor);
    return valor[0] % maximo;
}
function documento() {
    let valor;
    do { valor = String(aleatorio(1_000_000_000)).padStart(10, '0'); } while (usados.has(valor));
    usados.add(valor);
    return valor;
}

export function generarDatosMatrimonio() {
    const etiqueta = Array.from({ length: 8 }, () => String.fromCharCode(65 + aleatorio(26))).join('');
    const anio = Number(new Intl.DateTimeFormat('en', { timeZone: 'America/Bogota', year: 'numeric' }).format(new Date()));
    return {
        contrayente1NombreCompleto: `Ana Prueba ${etiqueta}`,
        contrayente1Cedula: documento(), contrayente1Celular: '3000000000',
        contrayente2NombreCompleto: `Luis Prueba ${etiqueta}`,
        contrayente2Cedula: documento(), contrayente2Celular: '3110000000',
        contrayente2Correo: `pareja.${etiqueta.toLowerCase()}@example.com`,
        fechaProbableBoda: `${anio + 2}-${String(1 + aleatorio(12)).padStart(2, '0')}-${String(1 + aleatorio(28)).padStart(2, '0')}`,
        parroquiaBoda: `Parroquia ficticia ${etiqueta}, Ciudad de prueba`
    };
}
