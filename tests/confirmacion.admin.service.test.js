import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { ConfirmacionService } from '../src/modules/cursillos/confirmacion/confirmacion.service.js';
import { ConfirmacionCrypto } from '../src/modules/cursillos/confirmacion/confirmacion.crypto.js';

const user = { id: '3', parroquiaId: '1', role: 'secretaria' };
function escenario(rol = 'MADRINA') {
    const llamadas = [];
    const crypto = new ConfirmacionCrypto({ claveCifrado: randomBytes(32).toString('hex'),
        claveHmac: randomBytes(32).toString('hex'), versionClave: 'TEST' });
    const cifrar = (dato,campo) => crypto.cifrar(dato,`parroquia:1:inscripcion:9:${campo}`);
    const detalle = { id:'9',grupo_id:'10',grupo_nombre:'Grupo ficticio',radicado:'TEST',estado:'PENDIENTE_APROBACION',
        nombre_confirmando:'Participante Prueba',tipo_documento:'TI',edad_declarada:15,version_clave:'TEST',
        numero_documento_cifrado:cifrar('0012345678','numeroDocumento'),fecha_bautismo_cifrada:cifrar('2012-02-29','fechaBautismo'),
        parroquia_bautismo:'Parroquia ficticia',celular_contacto:'3000000000',
        padrino:{rol,nombre_completo:'Familiar Prueba',cedula_cifrada:cifrar('00123456',`${rol}:cedula`),
            version_clave:'TEST',ciudad_expedicion:'Ciudad ficticia'} };
    const filas = [{id:'9',nombre_confirmando:'Participante Prueba'}];
    const repo = {
        listarInscripcionesAdministracion:async(...args)=>{llamadas.push(args);return filas;},
        obtenerInscripcionAdministracion:async(...args)=>{llamadas.push(args);return detalle;}
    };
    return {service:new ConfirmacionService(null,repo,crypto),repo,llamadas,detalle,filas};
}

test('listado de Confirmación normaliza filtros y pagina únicamente dentro de la parroquia de sesión', async()=>{
    const {service,llamadas,filas}=escenario();
    assert.equal(await service.listarInscripcionesAdministracion(user,{parroquiaId:999}),filas);
    assert.deepEqual(llamadas[0],[1,{grupoId:null,estado:null,limite:50,offset:0}]);
    await service.listarInscripcionesAdministracion({...user,role:'parroco'},
        {grupoId:'10',estado:' pendiente_aprobacion ',limite:'20',offset:'40'});
    assert.deepEqual(llamadas[1],[1,{grupoId:10,estado:'PENDIENTE_APROBACION',limite:20,offset:40}]);
    for(const estado of ['PENDIENTE_DOCUMENTOS','EN_REVISION','APROBADA','RECHAZADA','CANCELADA']){
        await service.listarInscripcionesAdministracion(user,{estado});
        assert.equal(llamadas.at(-1)[1].estado,estado);
    }
});

test('sesión o rol inválidos se rechazan en ambas consultas antes del Repository',async()=>{
    const {service,llamadas}=escenario();
    for(const [usuario,status] of [[null,401],[{...user,role:'feligrés'},403],[{...user,parroquiaId:0},401]]){
        await assert.rejects(service.listarInscripcionesAdministracion(usuario),e=>e.status===status);
        await assert.rejects(service.obtenerInscripcionAdministracion(usuario,9),e=>e.status===status);
    }
    assert.deepEqual(llamadas,[]);
});

test('filtros, identificadores y paginación inválidos se rechazan sin consultar',async()=>{
    const {service,llamadas}=escenario();
    for(const filtros of [null,[],{grupoId:true},{grupoId:'1e2'},{grupoId:0},{estado:[]},{estado:'ABIERTO'},
        {limite:0},{limite:101},{offset:-1},{offset:0.5}]){
        await assert.rejects(service.listarInscripcionesAdministracion(user,filtros),e=>e.status===400);
    }
    for(const id of [null,undefined,true,[],{},0,-1,0.5,'9x',Number.MAX_SAFE_INTEGER+1]){
        await assert.rejects(service.obtenerInscripcionAdministracion(user,id),e=>e.status===400);
    }
    assert.deepEqual(llamadas,[]);
});

test('detalle descifra confirmando y único padrino o madrina con el contexto del alta',async()=>{
    for(const rol of ['PADRINO','MADRINA']){
        const {service,llamadas}=escenario(rol);
        for(const role of ['secretaria','parroco']){
            const resultado=await service.obtenerInscripcionAdministracion({...user,role},'009');
            assert.equal(resultado.numeroDocumento,'0012345678');
            assert.equal(resultado.fechaBautismo,'2012-02-29');
            assert.equal(resultado.edadDeclarada,15);
            assert.equal(resultado.padrino.rol,rol);
            assert.equal(resultado.padrino.cedula,'00123456');
            assert.doesNotMatch(JSON.stringify(resultado),/cifrad|hmac|version_clave|Buffer/);
        }
        assert.deepEqual(llamadas,[[1,9],[1,9]]);
    }
});

test('inscripción inexistente devuelve 404 y claves ausentes producen 503',async()=>{
    const {service,repo}=escenario();service.crypto=null;
    await assert.rejects(service.obtenerInscripcionAdministracion(user,9),e=>e.status===503);
    repo.obtenerInscripcionAdministracion=async()=>null;
    await assert.rejects(service.obtenerInscripcionAdministracion(user,9),e=>e.status===404);
});

test('errores de consulta, versión o formulario incompleto no devuelven información parcial',async()=>{
    for(const tipo of ['consulta','version','contexto','cedula','sinPadrino','rol']){
        const {service,repo,detalle}=escenario();
        if(tipo==='consulta')repo.obtenerInscripcionAdministracion=async()=>{throw new Error('SQL privado');};
        if(tipo==='version')detalle.version_clave='OTRA';
        if(tipo==='contexto')detalle.numero_documento_cifrado=detalle.fecha_bautismo_cifrada;
        if(tipo==='cedula')detalle.padrino.cedula_cifrada[20]^=1;
        if(tipo==='sinPadrino')detalle.padrino=null;
        if(tipo==='rol')detalle.padrino.rol='PADRE';
        await assert.rejects(service.obtenerInscripcionAdministracion(user,9),e=>
            e.status===500&&e.code==='ENROLLMENT_DETAIL_FAILED'&&!e.cause&&!e.message.includes('privado'));
    }
    const {service,repo}=escenario();
    repo.listarInscripcionesAdministracion=async()=>{throw new Error('SQL privado');};
    await assert.rejects(service.listarInscripcionesAdministracion(user),e=>e.code==='ENROLLMENT_LIST_FAILED');
});
