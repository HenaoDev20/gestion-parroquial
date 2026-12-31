import { DatosCursillosCrypto } from '../shared/datos.crypto.js';

export class MatrimonioCrypto {
    #datos;

    constructor({
        claveCifrado = process.env.MATRIMONIO_CIFRADO_CLAVE,
        claveHmac = process.env.MATRIMONIO_HMAC_CLAVE,
        versionClave = process.env.MATRIMONIO_CLAVE_VERSION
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

    huellaDocumento(cedula, contexto) {
        // Recibir texto validado y conservar los ceros iniciales.
        if (typeof cedula !== 'string' || !/^[0-9]{6,10}$/.test(cedula)) {
            throw new Error('Documento inválido para generar huella');
        }
        return this.#datos.huella(cedula, this.#contexto(contexto));
    }

    #contexto(contexto) {
        if (typeof contexto !== 'string' || !contexto.length) throw new Error('Contexto obligatorio');
        // El Service incluirá parroquia, inscripción, posición y campo al cifrar.
        // Para HMAC usará un contexto común por parroquia, sin posición ni
        // inscripción: permite detectar una cédula en cualquiera de las dos.
        return JSON.stringify(['MATRIMONIO', contexto]);
    }
}
