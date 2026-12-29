import test from 'node:test';
import assert from 'node:assert/strict';
import { PrimeraComunionPublicService } from '../src/modules/cursillos/primera-comunion/primera-comunion.public.service.js';

test('oferta pública de Primera Comunión usa parroquia configurada y filtra el tipo de cursillo', async () => {
    const service = new PrimeraComunionPublicService({
        listarCatalogo: async id => { assert.equal(id,1); return [{ codigo:'BAUTISMO' },{ codigo:'PRIMERA_COMUNION' }]; },
        listarGruposAbiertos: async (id,codigo) => { assert.deepEqual([id,codigo],[1,'PRIMERA_COMUNION']); return []; }
    }, () => '1');
    assert.deepEqual(await service.oferta(),{codigo:'PRIMERA_COMUNION'});
    assert.deepEqual(await service.grupos(),[]);
    const ausente = new PrimeraComunionPublicService({listarCatalogo:async()=>[]},()=> '1');
    await assert.rejects(ausente.oferta(),e=>e.status===404);
    for (const valor of [undefined,'','0','1e2','9007199254740993']) {
        const invalido = new PrimeraComunionPublicService({},()=>valor);
        await assert.rejects(invalido.oferta(),e=>e.status===503);
        await assert.rejects(invalido.grupos(),e=>e.status===503);
    }
});

test('GET públicos no requieren sesión ni claves y no exponen consultas administrativas', async () => {
    process.env.PUBLIC_PARROQUIA_ID='1';
    process.env.PRIMERA_COMUNION_CIFRADO_CLAVE='';
    process.env.PRIMERA_COMUNION_HMAC_CLAVE='';
    const {default:app}=await import('../src/app.js');
    const {pool}=await import('../src/database/pool.js');
    const original=pool.query;
    pool.query=async(sql,params)=>{
        assert.match(sql.trim(),/^SELECT/);
        if(sql.includes('FROM cursillos')) {
            assert.deepEqual(params,[1]);assert.match(sql,/activo = TRUE/);
            return {rows:[{codigo:'BAUTISMO'},{codigo:'PRIMERA_COMUNION',nombre:'Primera Comunión'}]};
        }
        assert.ok(sql.includes('FROM cursillo_grupos'));
        assert.deepEqual(params,[1,'PRIMERA_COMUNION']);
        assert.match(sql,/g\.estado = 'ABIERTO'/);
        assert.match(sql,/c\.activo = TRUE/);
        return {rows:[{id:'8',nombre:'Grupo ficticio',estado:'ABIERTO'}]};
    };
    const server=app.listen(0,'127.0.0.1');
    try {
        await new Promise((resolve,reject)=>{server.once('listening',resolve);server.once('error',reject);});
        const base=`http://127.0.0.1:${server.address().port}`;
        const ruta='/api/public/cursillos/primera-comunion';
        const oferta=await fetch(base+ruta+'?parroquiaId=999');
        assert.equal(oferta.status,200);
        assert.equal((await oferta.json()).data.codigo,'PRIMERA_COMUNION');
        const grupos=await fetch(base+ruta+'/grupos?parroquiaId=999&codigo=BAUTISMO');
        assert.equal(grupos.status,200);
        assert.equal((await grupos.json()).data[0].id,'8');
        assert.equal((await fetch(base+ruta+'/admin/inscripciones')).status,404);
        assert.equal((await fetch(base+'/api/cursillos/primera-comunion/admin/inscripciones')).status,401);
        process.env.PUBLIC_PARROQUIA_ID='';
        assert.equal((await fetch(base+ruta)).status,503);
    }finally{await new Promise(resolve=>server.close(resolve));pool.query=original;}
});
