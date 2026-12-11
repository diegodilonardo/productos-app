const test = require('node:test');
const assert = require('node:assert/strict');
const { resolverRubroFact, marcaFacturacion } = require('../src/services/altas.service')._internals;

test('ENZO factura por empresa sin depender de la marca comercial ni del ID interno', async () => {
  for (const marca of ['CROMIC', 'OTRA']) {
    assert.equal(marcaFacturacion('12000', marca), 'ENZO');
    for (const [rubro, modulo, suelto] of [
      ['CALZADO', 'MOD_CALZ_ENZ', 'CALZ_ENZ'],
      ['ACCESORIOS', 'MOD_ACCE_ENZ', 'ACCE_ENZ'],
      ['INDUMENTARIA', 'INDU_ENZ', 'INDU_ENZ'],
      ['POP', 'POP_ENZ', 'POP_ENZ'],
      ['PROMOCIONES Y AFINES', 'PROM_ENZ', 'PROM_ENZ']
    ]) {
      assert.equal(await resolverRubroFact(99, marca, rubro, null, 'MODULO', 12000), modulo);
      assert.equal(await resolverRubroFact(99, marca, rubro, '1', 'PAR_SUELTO', '12000'), suelto);
    }
  }
  assert.equal(marcaFacturacion('3000', 'CROMIC'), 'CROMIC');
  await assert.rejects(resolverRubroFact(99, 'ATOMIK', 'OTRO', '1', null, '12000'), /sin definir/);
});
