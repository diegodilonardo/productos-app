const test = require('node:test');
const assert = require('node:assert/strict');
const { generarDbiDesactivacion } = require('../src/services/desactivacionProductosDbi.service');
const precio = { COD_MODELO: '134466', COD_CURVA: '2F', COD_ANO: '26', DCOD_TEM: 'VE', COLOR: 'TOPO' };

test('la activación escribe STOCK vacío y PRODBASE falso, conservando el formato de baja', () => {
  for (const activar of [true, false]) {
    const archivos = generarDbiDesactivacion({
      productos: [{ CODIGO: '123' }, { CODIGO: '124' }], precios: [precio, precio], activar
    });
    const prefijo = activar ? 'PRODS_ACT_' : 'PRODS_DESAC_';
    assert.deepEqual(archivos.map(item => item.nombre), [prefijo + 'STOCK.DBI', prefijo + 'PRODBASE.DBI']);
    const [stock, base] = archivos.map(item => item.contenido);
    assert.equal(stock.readUInt32LE(4), 2);
    assert.equal(base.readUInt32LE(4), 1);
    for (const buffer of [stock, base]) {
      const fin = buffer.readUInt16LE(8) + buffer.readUInt16LE(10);
      const valor = buffer.toString('ascii', fin - 1, fin);
      if (buffer === stock) assert.equal(valor, activar ? ' ' : '9');
      else assert.equal(valor, activar ? 'F' : 'T');
    }
  }
});

test('la activación exige ambos maestros y que se hayan retirado los archivos', async t => {
  const repo = require('../src/repositories/desactivacionProductos.repository');
  const ftp = require('../src/services/ftp.service');
  const { leerEstadosProdbase } = require('../src/services/prodbasePresea.service');
  const producto = { CODIGO_ALFA: 'ABC', C_ESTADIO: '9', DETALLE_MARCA: 'ATOMIK' };
  const envios = [{ ID_ENVIO: 'uno', PRODUCTOS: '["ABC"]',
    PRODBASE: JSON.stringify([{ ...precio, ACTIVACION: true }]) }];
  const confirmados = [];
  let quedan = true;
  t.mock.method(repo, 'listarEnviosParaConciliar', async () => envios);
  t.mock.method(repo, 'liberarBajaConfirmada', async (...args) => confirmados.push(args));
  t.mock.method(ftp, 'existeArchivo', async (_, nombre) => quedan && nombre === 'PRODS_ACT_PRODBASE.DBI');
  const { conciliarBajasProductos } = require('../src/services/conciliacionBajasProductos.service');
  const verificar = valor => conciliarBajasProductos(1, [producto],
    leerEstadosProdbase(['26','2F','134466','','VE','ATOMIK','',valor,'','','','','','TOPO'].join('|')));
  await verificar('N');
  producto.C_ESTADIO = '';
  await verificar('N');
  quedan = false;
  await verificar('S');
  await verificar('?');
  assert.deepEqual(confirmados, []);
  await verificar('N');
  assert.deepEqual(confirmados, [['uno', true]]);
});

test('un módulo inactivo permite elegir los sueltos de baja y avisa sobre otras curvas', async t => {
  const maestros = require('../src/services/maestros.service');
  const repo = require('../src/repositories/desactivacionProductos.repository');
  const base = require('../src/services/prodbasePresea.service');
  const producto = { CODIGO_MARCA: '1', DETALLE_MARCA: 'ATOMIK', CODIGO_MODELO: '134466',
    CODIGO_ANO: '26', DETALLE_TEMPORADA: 'VE', DETALLE_COLOR: 'TOPO', C_ESTADIO: '9' };
  const datos = [
    { ...producto, CODIGO_ALFA: 'MOD', TIPO_PRODUCTO: 'MODULO', CODIGO_ERP: '123', CODIGO_MODULO: '2F' },
    { ...producto, CODIGO_ALFA: 'SUELTO', TIPO_PRODUCTO: 'PAR_SUELTO', CODIGO_ERP: '124', CODIGO_TALLE: '38' },
    { ...producto, CODIGO_ALFA: 'OTRO', TIPO_PRODUCTO: 'MODULO', CODIGO_ERP: '125', CODIGO_MODULO: 'FZ', C_ESTADIO: '' }
  ];
  t.mock.method(maestros, 'consultarProductos', async () => datos);
  t.mock.method(require('../src/repositories/maestros.repository'), 'consultarProductos', async () => datos);
  t.mock.method(require('../src/services/reordenAlta.service'), 'cargarRelaciones',
    async () => new Map([['MOD', ['SUELTO']], ['OTRO', ['SUELTO']]]));
  t.mock.method(base, 'obtenerEstadosProdbase', async () => new Map([['referencia', true]]));
  t.mock.method(require('../src/repositories/exportacion.repository'), 'obtenerConfiguracionExportacion',
    async () => ({ FTP_RUTA_EXPORTACION: '/PRUEBA' }));
  t.mock.method(repo, 'obtenerBaja', async () => null);
  const reservas = [];
  t.mock.method(repo, 'reservarBaja', async datos => reservas.push(datos));
  t.mock.method(repo, 'actualizarReserva', async () => {});
  t.mock.method(require('../src/services/ftp.service'), 'enviarDbiBaja', async (_, archivos) => archivos.map(a => a.nombre));
  const servicio = require('../src/services/desactivacionProductos.service');
  const contexto = { idEmpresa: 1, acceso: {} };
  const vista = await servicio.vistaBajaMultiple(contexto, ['MOD'], true);
  assert.equal(vista.sueltos[0].curvasActivas, 1);
  await assert.rejects(servicio.vistaBajaMultiple(contexto, ['OTRO'], true), /baja verificable/);
  await servicio.enviarBajaMultiple(contexto, ['MOD'], [], true);
  await servicio.enviarBajaMultiple(contexto, ['MOD'], ['SUELTO'], true);
  assert.deepEqual(reservas.map(item => item.productos), [['MOD'], ['MOD', 'SUELTO']]);
  assert.ok(reservas.every(item => item.precios.every(p => p.ACTIVACION)));
});
