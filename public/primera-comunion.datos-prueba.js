// Datos ficticios para pruebas locales. No envía solicitudes ni cambia el correo.
const usados = new Set();
let ejecucion = 0;

function aleatorio(maximo) {
    const numero = new Uint32Array(1);
    crypto.getRandomValues(numero);
    return numero[0] % maximo;
}

export function generarDatosPrimeraComunion() {
    let documento;
    do {
        documento = 'PC' + String(aleatorio(1_000_000_000)).padStart(9, '0');
    } while (usados.has(documento));
    usados.add(documento);
    const etiqueta = Array.from({ length: 8 }, () => String.fromCharCode(65 + aleatorio(26))).join('');
    const indice = ejecucion++;
    const anio = Number(new Intl.DateTimeFormat('en', { timeZone: 'America/Bogota', year: 'numeric' }).format(new Date()));
    const datos = {
        primerNombreNino: 'Prueba', segundoNombreNino: ['Ana', 'Luis', 'Maria', 'Juan'][aleatorio(4)],
        primerApellidoNino: 'Comunion', segundoApellidoNino: etiqueta,
        documentoNino: documento, sexoNino: indice % 2 ? 'F' : 'M',
        fechaNacimiento: `${anio - 9 - aleatorio(4)}-${String(1 + aleatorio(12)).padStart(2, '0')}-${String(1 + aleatorio(28)).padStart(2, '0')}`,
        parroquiaBautismo: `Parroquia ficticia ${etiqueta}`,
        ciudadDeptoBautismo: 'Ciudad y departamento de prueba', telefonoContacto: '3000000000'
    };
    const roles = indice % 3 === 0 ? ['madre'] : indice % 3 === 1 ? ['padre'] : ['padre', 'madre'];
    for (const rol of roles) {
        datos[rol + 'Nombre'] = `Prueba ${rol} ${etiqueta}`;
        datos[rol + 'Documento'] = '99' + String(aleatorio(1_000_000)).padStart(6, '0');
        datos[rol + 'ExpedicionDocumento'] = 'Ciudad de prueba';
    }
    return datos;
}
