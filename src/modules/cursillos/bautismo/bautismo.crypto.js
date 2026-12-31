import { randomBytes, createCipheriv, createDecipheriv, createHmac, timingSafeEqual } from 'node:crypto';

// Formato binario: versión de formato (1 byte), nonce (12), tag (16), ciphertext.
// La versión de CLAVE se guarda aparte en las tablas. No confundir ambas.
const FORMATO = 1;
const NONCE_BYTES = 12;
const TAG_BYTES = 16;
const CABECERA_BYTES = 1 + NONCE_BYTES + TAG_BYTES;

function leerClave(valor, nombre) {
    if (typeof valor !== 'string' || !/^[a-fA-F0-9]{64}$/.test(valor)) {
        throw new Error(`${nombre} debe contener 64 caracteres hexadecimales (32 bytes)`);
    }
    return Buffer.from(valor, 'hex');
}

function validarTexto(valor, nombre) {
    if (typeof valor !== 'string' || !valor.length) throw new Error(`${nombre} es obligatorio`);
}

// Se construirá al preparar BautismoService, no al importar rutas existentes.
// No cifra dentro del Repository ni registra documentos o claves en logs.
export class BautismoCrypto {
    #claveCifrado;
    #claveHmac;
    #versionClave;

    constructor({
        claveCifrado = process.env.BAUTISMO_CIFRADO_CLAVE,
        claveHmac = process.env.BAUTISMO_HMAC_CLAVE,
        versionClave = process.env.BAUTISMO_CLAVE_VERSION
    } = {}) {
        if (typeof versionClave !== 'string' || !/^[A-Za-z0-9_-]{1,30}$/.test(versionClave)) {
            throw new Error('BAUTISMO_CLAVE_VERSION debe identificar la versión de claves (1 a 30 caracteres)');
        }
        this.#claveCifrado = leerClave(claveCifrado, 'BAUTISMO_CIFRADO_CLAVE');
        this.#claveHmac = leerClave(claveHmac, 'BAUTISMO_HMAC_CLAVE');
        if (timingSafeEqual(this.#claveCifrado, this.#claveHmac)) {
            throw new Error('Las claves de cifrado y HMAC deben ser diferentes');
        }
        this.#versionClave = versionClave;
    }

    get versionClave() {
        return this.#versionClave;
    }

    // contexto identifica parroquia y campo; el Service debe construirlo desde
    // valores fiables. Descifrar requiere exactamente el mismo contexto.
    cifrar(valor, contexto) {
        validarTexto(valor, 'Valor a cifrar');
        validarTexto(contexto, 'Contexto');
        const nonce = randomBytes(NONCE_BYTES);
        const cipher = createCipheriv('aes-256-gcm', this.#claveCifrado, nonce);
        cipher.setAAD(Buffer.from(JSON.stringify([this.#versionClave, contexto]), 'utf8'));
        const cifrado = Buffer.concat([cipher.update(valor, 'utf8'), cipher.final()]);
        return Buffer.concat([Buffer.from([FORMATO]), nonce, cipher.getAuthTag(), cifrado]);
    }

    descifrar(sobre, contexto, versionClave) {
        validarTexto(contexto, 'Contexto');
        // Esta primera implementación solo usa la versión configurada.
        // La rotación requerirá conservar y resolver las versiones anteriores.
        if (versionClave !== this.#versionClave) {
            throw new Error('Versión de clave no disponible para descifrar');
        }
        if (!Buffer.isBuffer(sobre) || sobre.length <= CABECERA_BYTES || sobre[0] !== FORMATO) {
            throw new Error('Formato de dato cifrado inválido');
        }
        try {
            const nonce = sobre.subarray(1, 1 + NONCE_BYTES);
            const tag = sobre.subarray(1 + NONCE_BYTES, CABECERA_BYTES);
            const decipher = createDecipheriv('aes-256-gcm', this.#claveCifrado, nonce);
            decipher.setAAD(Buffer.from(JSON.stringify([versionClave, contexto]), 'utf8'));
            decipher.setAuthTag(tag);
            return Buffer.concat([decipher.update(sobre.subarray(CABECERA_BYTES)), decipher.final()]).toString('utf8');
        } catch {
            throw new Error('No se pudo autenticar el dato cifrado');
        }
    }

    huellaNuip(nuip, contexto) {
        if (typeof nuip !== 'string' || !/^[0-9]{10,11}$/.test(nuip)) {
            throw new Error('NUIP inválido para generar huella');
        }
        validarTexto(contexto, 'Contexto');
        // JSON delimita los componentes sin concatenaciones ambiguas.
        return createHmac('sha256', this.#claveHmac)
            .update(JSON.stringify([contexto, nuip]), 'utf8').digest();
    }
}
