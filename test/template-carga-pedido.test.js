const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const pedidosService = require('../src/services/pedidos.service');

const {
  crearPlantillaCargaPedido,
  leerPlantillaCargaPedido,
  COLUMNAS_TEMPLATE_CARGA_PEDIDO,
} = pedidosService._internals;

const productos = [
  {
    ID_PRODUCTO: 101,
    CODIGO_ALFA: 'ALFA-MOD-1',
    DETALLE_MODELO: 'MODELO UNO',
    DETALLE_COLOR: 'AZUL',
    TALLE_CURVA: '35 AL 40',
    PARES: 12,
    TIPO_PRODUCTO_DETALLE: 'MODULO',
  },
  {
    ID_PRODUCTO: 102,
    CODIGO_ALFA: 'ALFA-SUELTO-1',
    DETALLE_MODELO: 'MODELO DOS',
    DETALLE_COLOR: 'NEGRO',
    TALLE_CURVA: '40',
    PARES: 1,
    TIPO_PRODUCTO_DETALLE: 'PAR_SUELTO',
  },
];

test('el template de carga contiene referencias y únicamente cuatro campos editables', async () => {
  const buffer = await crearPlantillaCargaPedido(productos, 'PED-PRUEBA');
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(buffer);
  const hoja = libro.worksheets[0];

  assert.deepEqual(hoja.getRow(1).values.slice(1), COLUMNAS_TEMPLATE_CARGA_PEDIDO);
  assert.equal(hoja.getCell('A2').value, 'ALFA-MOD-1');
  assert.equal(hoja.getCell('B2').value, 'MODELO UNO');
  assert.equal(hoja.getCell('C2').value, 'AZUL');
  assert.equal(hoja.getCell('D2').value, '35 AL 40');
  assert.equal(hoja.getCell('E2').value, 12);
  assert.equal(hoja.getCell('F2').value, '');
  assert.equal(hoja.getCell('F2').dataValidation.operator, 'greaterThanOrEqual');
  assert.deepEqual(hoja.getCell('F2').dataValidation.formulae, [0]);
  assert.equal(hoja.getCell('G2').value, '');
  assert.equal(hoja.sheetProtection.sheet, true);
  for (const celda of ['A2', 'B2', 'C2', 'D2', 'E2']) assert.notEqual(hoja.getCell(celda).protection?.locked, false);
  for (const celda of ['F2', 'G2', 'H2', 'I2']) assert.equal(hoja.getCell(celda).protection.locked, false);
});

test('la importación prepara cantidades, FOB, adicional y observaciones por COD_ALFA', async () => {
  const buffer = await crearPlantillaCargaPedido(productos, 'PED-PRUEBA');
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(buffer);
  const hoja = libro.worksheets[0];
  hoja.getCell('F2').value = 24;
  hoja.getCell('G2').value = 10.5;
  hoja.getCell('H2').value = 1.25;
  hoja.getCell('I2').value = 'Entrega especial';
  hoja.getCell('F3').value = 0;
  const importado = await leerPlantillaCargaPedido(
    Buffer.from(await libro.xlsx.writeBuffer()), productos
  );

  assert.deepEqual(importado, [{
    idProducto: 101,
    codigoAlfa: 'ALFA-MOD-1',
    cantidadPares: 24,
    precioFobPar: 10.5,
    adicional: 1.25,
    observaciones: 'Entrega especial',
  }]);
});

test('la importación rechaza cantidades incompatibles con los pares del módulo', async () => {
  const buffer = await crearPlantillaCargaPedido(productos, 'PED-PRUEBA');
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(buffer);
  const hoja = libro.worksheets[0];
  hoja.getCell('F2').value = 13;
  hoja.getCell('G2').value = 10;

  await assert.rejects(
    leerPlantillaCargaPedido(Buffer.from(await libro.xlsx.writeBuffer()), productos),
    /debe ser múltiplo de 12/
  );
});
