import { DatosCursillosCrypto } from '../shared/datos.crypto.js';

export class ConfirmacionCrypto {
    #datos;

    constructor({
        claveCifrado = process.env.CONFIRMACION_CIFRADO_CLAVE,
        claveHmac = process.env.CONFIRMACION_HMAC_CLAVE,
        versionClave = process.env.CONFIRMACION_CLAVE_VERSION
    } = {}) {
        this.#datos = new DatosCursillosCrypto({ claveCifrado, claveHmac, versionClave });
    }

    get versionClave() { return this.#datos.versionClave; }

    cifrar(valor, contexto) {
        return this.#datos.cifrar(valor, this.#contexto(contexto));
    }

    descifrar(sobre, contexto, versionClave) {
        return this.#datos.descifrar(sobre, this.#contexto(contexto), versionClave);
    }

    huellaDocumento(numeroDocumento, contexto) {
        // Recibe el documento ya validado como texto: no convertir a número.
        if (typeof numeroDocumento !== 'string' || !/^[0-9]{7,10}$/.test(numeroDocumento)) {
            throw new Error('Documento inválido para generar huella');
        }
        return this.#datos.huella(numeroDocumento, this.#contexto(contexto));
    }

    #contexto(contexto) {
        if (typeof contexto !== 'string' || !contexto.length) throw new Error('Contexto obligatorio');
        // El Service añadirá parroquia, inscripción y campo/rol. Este prefijo
        // separa siempre los datos de Confirmación de los de otros cursillos.
        return JSON.stringify(['CONFIRMACION', contexto]);
    }
}
