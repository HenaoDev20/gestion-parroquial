import { DatosCursillosCrypto } from '../shared/datos.crypto.js';

export class PrimeraComunionCrypto {
    #datos;

    constructor({
        claveCifrado = process.env.PRIMERA_COMUNION_CIFRADO_CLAVE,
        claveHmac = process.env.PRIMERA_COMUNION_HMAC_CLAVE,
        versionClave = process.env.PRIMERA_COMUNION_CLAVE_VERSION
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

    huellaDocumento(documento, contexto) {
        // El Validator ya normaliza a mayúsculas; rechazar entradas no canónicas.
        if (typeof documento !== 'string' || !/^[A-Z0-9]{8,12}$/.test(documento)) {
            throw new Error('Documento inválido para generar huella');
        }
        return this.#datos.huella(documento, this.#contexto(contexto));
    }

    #contexto(contexto) {
        if (typeof contexto !== 'string' || !contexto.length) throw new Error('Contexto obligatorio');
        // Separación obligatoria del submódulo aun si se reutilizara una clave.
        return JSON.stringify(['PRIMERA_COMUNION', contexto]);
    }
}
