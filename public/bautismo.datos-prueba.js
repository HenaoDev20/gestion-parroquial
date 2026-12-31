// Generador del navegador: no hace peticiones ni utiliza datos personales reales.
const usados = new Set();
let ejecucion = 0;

function aleatorio(maximo) {
    const numero = new Uint32Array(1);
    crypto.getRandomValues(numero);
    return numero[0] % maximo;
}

export function generarDatosBautismo() {
    let nuip;
    do { nuip = '99' + String(aleatorio(1_000_000_000)).padStart(9, '0'); } while (usados.has(nuip));
    usados.add(nuip);
    const etiqueta = Array.from({ length: 8 }, () => String.fromCharCode(65 + aleatorio(26))).join('');
    const indice = ejecucion++;
    const datos = {
        nombreNino: `Prueba Bautismo ${etiqueta}`, nuip, sexo: indice % 2 ? 'F' : 'M',
        fechaNacimiento: `${2015 + aleatorio(9)}-${String(1 + aleatorio(12)).padStart(2, '0')}-${String(1 + aleatorio(28)).padStart(2, '0')}`
    };
    const roles = indice % 3 === 0 ? ['madre', 'padrino']
        : indice % 3 === 1 ? ['padre', 'madrina'] : ['padre', 'madre', 'padrino', 'madrina'];
    for (const rol of roles) {
        datos[rol + 'Nombre'] = `Prueba ${rol} ${etiqueta}`;
        datos[rol + 'Cedula'] = '99' + String(aleatorio(1_000_000)).padStart(6, '0');
        datos[rol + 'EstadoCivil'] = ['madre', 'madrina'].includes(rol) ? 'Soltera' : 'Soltero';
        if (rol === 'padre' || rol === 'madre') {
            datos[rol + 'Ciudad'] = 'Ciudad de prueba';
            datos[rol + 'Celular'] = '3000000000';
        }
    }
    return datos;
}
