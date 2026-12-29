import { randomBytes, createCipheriv, createDecipheriv, createHmac, timingSafeEqual } from 'node:crypto';

// Auxiliar reutilizable para los nuevos cursillos. No carga configuración
// al importar ni modifica el formato o las claves existentes de Bautismo.
export class DatosCursillosCrypto {
    #cifrado;
    #hmac;
    #version;

    constructor({ claveCifrado, claveHmac, versionClave }) {
        if (typeof versionClave !== 'string' || !/^[A-Za-z0-9_-]{1,30}$/.test(versionClave)) {
            throw new Error('Versión de clave inválida');
        }
        const leer = valor => {
            if (typeof valor !== 'string' || !/^[a-fA-F0-9]{64}$/.test(valor)) {
                throw new Error('Cada clave debe contener 64 caracteres hexadecimales');
            }
            return Buffer.from(valor, 'hex');
        };
        this.#cifrado = leer(claveCifrado);
        this.#hmac = leer(claveHmac);
        if (timingSafeEqual(this.#cifrado, this.#hmac)) throw new Error('Las claves deben ser diferentes');
        this.#version = versionClave;
    }

    get versionClave() { return this.#version; }

    cifrar(valor, contexto) {
        this.#texto(valor); this.#texto(contexto);
        const nonce = randomBytes(12);
        const cipher = createCipheriv('aes-256-gcm', this.#cifrado, nonce);
        cipher.setAAD(Buffer.from(JSON.stringify([this.#version, contexto]), 'utf8'));
        const datos = Buffer.concat([cipher.update(valor, 'utf8'), cipher.final()]);
        // Formato 1: cabecera de 29 bytes (formato, nonce y tag) más contenido.
        return Buffer.concat([Buffer.from([1]), nonce, cipher.getAuthTag(), datos]);
    }

    descifrar(sobre, contexto, versionClave) {
        this.#texto(contexto);
        // Solo se resuelve la versión configurada; la rotación requiere diseño adicional.
        if (versionClave !== this.#version) throw new Error('Versión de clave no disponible');
        if (!Buffer.isBuffer(sobre) || sobre.length <= 29 || sobre[0] !== 1) {
            throw new Error('Formato de dato cifrado inválido');
        }
        try {
            const decipher = createDecipheriv('aes-256-gcm', this.#cifrado, sobre.subarray(1, 13));
            decipher.setAAD(Buffer.from(JSON.stringify([versionClave, contexto]), 'utf8'));
            decipher.setAuthTag(sobre.subarray(13, 29));
            return Buffer.concat([decipher.update(sobre.subarray(29)), decipher.final()]).toString('utf8');
        } catch {
            throw new Error('No se pudo autenticar el dato cifrado');
        }
    }

    huella(valor, contexto) {
        this.#texto(valor); this.#texto(contexto);
        return createHmac('sha256', this.#hmac)
            .update(JSON.stringify([contexto, valor]), 'utf8').digest();
    }

    #texto(valor) {
        if (typeof valor !== 'string' || !valor.length) throw new Error('Texto y contexto son obligatorios');
    }
}
