const test = require('node:test');
const assert = require('node:assert/strict');
const { consolidar } = require('../src/services/exportacionLote.service');
const { publicarLote } = require('../src/services/ftpAltasLote');

function alta(...registros) {
  return { definiciones: [{ clave: 'PRODUCTOS', nombreFTP: 'PRODUCTOS.DBI', registros }] };
}

test('el lote agrupa productos por alta, conserva el orden y omite repeticiones', () => {
  const a = { COD_ALFA: 'A' };
  const b = { COD_ALFA: 'B' };
  const [archivo] = consolidar([alta(a), alta(a, b)]);
  assert.deepEqual(archivo.registros, [a, b]);
  assert.throws(() => consolidar([alta(a), alta({ ...a, COLORC: '10' })]), /datos distintos/);
});

test('la relación de un mismo suelto en dos módulos se conserva', () => {
  const altas = ['M1', 'M2'].map(CA_ARTICUL => ({ definiciones: [{
    nombreFTP: 'RELACION.DBI', clave: 'RELACION', registros: [{ CA_ARTICUL, CA_INSUMO: 'S1' }]
  }] }));
  assert.equal(consolidar(altas)[0].registros.length, 2);
});

const archivos = [
  { nombreFTP: 'PRODUCTOS.DBI', rutaDBI: 'productos', principal: true },
  { nombreFTP: 'MODELOS.DBI', rutaDBI: 'modelos', principal: false }
];

test('un DBI pendiente bloquea el lote antes de la primera subida', async () => {
  await assert.rejects(publicarLote({ list: async () => [{ name: 'productos.dbi' }] }, archivos), /pendientes/);
});

test('si aparece un DBI tras preparar el lote solo se retiran los temporales propios', async () => {
  let listas = 0;
  const temporales = [];
  const retirados = [];
  await assert.rejects(publicarLote({
    list: async () => ++listas === 1 ? [] : [{ name: 'MODELOS.DBI' }],
    uploadFrom: async (_, nombre) => temporales.push(nombre),
    remove: async nombre => retirados.push(nombre)
  }, archivos), /pendientes/);
  assert.deepEqual(retirados, temporales);
  assert.equal(retirados.length, 2);
});

test('se publican los auxiliares antes de PRODUCTOS y no se limpia la carpeta', async () => {
  const publicados = [];
  await publicarLote({
    list: async () => [{ name: 'ejemplo.txt' }],
    uploadFrom: async () => {},
    rename: async (_, nombre) => publicados.push(nombre)
  }, archivos);
  assert.deepEqual(publicados, ['MODELOS.DBI', 'PRODUCTOS.DBI']);
});

test('dos altas en una carpeta generan un solo DBI y se registran juntas solo al completar el envío', async t => {
  const fs = require('node:fs');
  const path = require('node:path');
  const db = require('../src/config/database');
  const carpeta = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'prueba-lote-'));
  t.after(() => fs.rmSync(carpeta, { recursive: true, force: true }));
  const eventos = [];
  t.mock.method(db, 'getConnection', async () => ({}));
  for (const metodo of ['begin', 'commit', 'rollback']) {
    t.mock.method(db.sql.Transaction.prototype, metodo, async () => eventos.push(metodo));
  }
  t.mock.method(require('../src/services/controlExportacionAlta.service'), 'ejecutar', (_, operacion) => operacion());
  t.mock.method(require('../src/services/exportacion.service'), 'prepararDbiAlta', async id => {
    const registros = [{ COD_ALFA: 'CAT' + id }];
    return { alta: { ID_ALTA: id, CODIGO_ALTA: 'ALT-' + id }, registros, carpeta,
      rutaFTP: '/ATOMIK', definiciones: [{ clave: 'PRODUCTOS', principal: true, nombreFTP: 'ALTAS.DBI', registros }] };
  });
  t.mock.method(require('../src/repositories/exportacion.repository'), 'registrarExportacion', async id => eventos.push(id));
  let bloquear = true;
  t.mock.method(require('../src/services/ftp.service'), 'enviarLoteAltas', async (destino, archivos) => {
    assert.equal(destino, '/ATOMIK');
    assert.equal(archivos.length, 1);
    assert.equal(fs.readFileSync(archivos[0].rutaDBI).readUInt32LE(4), 2);
    eventos.push('ftp');
    if (bloquear) throw new Error('DBI pendiente');
  });
  const ruta = require.resolve('../src/services/exportacionLote.service');
  delete require.cache[ruta];
  const { procesarLote } = require(ruta);
  const preview = await procesarLote([1, 2], 'PRUEBA');
  assert.equal(preview.resumen[0].archivos[0].cantidad, 2);
  assert.deepEqual(eventos, []);
  await assert.rejects(procesarLote([1, 2], 'PRUEBA', 'firma-anterior'), /Cambió/);
  const intento = await procesarLote([1, 2], 'PRUEBA', preview.firma);
  assert.match(intento.resumen[0].error, /DBI pendiente/);
  assert.deepEqual(eventos, ['begin', 1, 2, 'ftp', 'rollback']);
  eventos.length = 0;
  bloquear = false;
  const resultado = await procesarLote([1, 2], 'PRUEBA', preview.firma);
  assert.equal(resultado.resumen[0].enviado, true);
  assert.deepEqual(eventos, ['begin', 1, 2, 'ftp', 'commit']);
});
