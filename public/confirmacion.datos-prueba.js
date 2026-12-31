// Información ficticia para pruebas locales; no envía solicitudes.
const usados = new Set();
let ejecucion = 0;
function aleatorio(maximo) {
    const numero = new Uint32Array(1);
    crypto.getRandomValues(numero);
    return numero[0] % maximo;
}

export function generarDatosConfirmacion() {
    let documento;
    do {
        documento = String(aleatorio(1_000_000_000)).padStart(10, '0');
    } while (usados.has(documento));
    usados.add(documento);
    const etiqueta = Array.from({ length: 8 }, () => String.fromCharCode(65 + aleatorio(26))).join('');
    const indice = ejecucion++;
    const anio = Number(new Intl.DateTimeFormat('en', { timeZone: 'America/Bogota', year: 'numeric' }).format(new Date()));
    return {
        nombreConfirmando: `Prueba Confirmacion ${etiqueta}`,
        tipoDocumento: ['TI', 'CC', 'NUIP'][indice % 3],
        numeroDocumento: documento,
        edadDeclarada: String(15 + aleatorio(20)),
        fechaBautismo: `${anio - 14}-${String(1 + aleatorio(12)).padStart(2, '0')}-${String(1 + aleatorio(28)).padStart(2, '0')}`,
        parroquiaBautismo: `Parroquia ficticia ${etiqueta}`,
        celularContacto: '3000000000',
        rolPadrino: indice % 2 ? 'PADRINO' : 'MADRINA',
        nombrePadrino: `Familiar Prueba ${etiqueta}`,
        cedulaPadrino: '99' + String(aleatorio(1_000_000)).padStart(6, '0'),
        ciudadExpedicion: 'Ciudad de prueba'
    };
}
