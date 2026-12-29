const ExcelJS = require('exceljs');
const { getConnection, sql } = require('../config/database');
const altas = require('../repositories/altas.repository');
const altasService = require('./altas.service');
const pedidosService = require('./pedidos.service');

const columnas = [
  ['MODELO', 'modelo', 42], ['COD_MOD', 'codigoModelo', 14],
  ['CODIGO INTERNO MODULO', 'internoModulo', 25], ['CODIGO ALFA MODULO', 'alfaModulo', 24],
  ['CODIGO INTERNO UNIDADES', 'internoUnidad', 27], ['CODIGO ALFA UNIDADES', 'alfaUnidad', 24],
  ['AÑO', 'ano', 9], ['TEMPORADA', 'temporada', 14],
  ['CODIGO_COLOR', 'codigoColor', 16], ['COLOR', 'color', 24],
  ['GRUPO_GENERO', 'grupoGenero', 18], ['GENERO', 'genero', 13],
  ['CLASIFICACION', 'clasificacion', 19], ['TALLE', 'talle', 22],
  ['TOTAL MODULOS', 'modulos', 18], ['TOTAL UNIDADES APP', 'unidades', 23],
  ['COMPRA ORIGINAL', 'compra', 19], ['CONTRATO', 'contrato', 15], ['TIENDA', 'tienda', 15],
  ['UNIDADES RETAIL', 'retail', 19], ['UNIDADES MAYORISTAS', 'mayoristas', 24],
];
const tipos = { modulos: 'MODULOS', mixto: 'MODULOS_Y_PARES', sueltos: 'UNIDADES_SUELTAS' };
const clave = (alta, alfa) => String(alta) + '|' + String(alfa ?? '').trim().toUpperCase();

async function obtenerCantidades(idEmpresa, idsAltas, acceso) {
  const pedidos = await pedidosService.listarPedidos(idEmpresa, acceso);
  const permitidos = pedidos.filter(pedido => pedido.ESTADO !== 'ANULADO').map(pedido => pedido.ID_PEDIDO);
  if (!permitidos.length) return new Map();
  const db = await getConnection();
  const datos = await db.request().input('empresa', sql.Int, idEmpresa)
    .input('altas', sql.NVarChar(sql.MAX), JSON.stringify(idsAltas))
    .input('pedidos', sql.NVarChar(sql.MAX), JSON.stringify(permitidos)).query(`
      SELECT COALESCE(D.ID_ALTA, P.ID_ALTA) AS ID_ALTA, D.CODIGO_ALFA,
        SUM(CONVERT(bigint, COALESCE(D.CANTIDAD_MODULOS, 0))) AS MODULOS,
        SUM(CONVERT(bigint, COALESCE(D.CANTIDAD_PARES, 0))) AS UNIDADES
      FROM dbo.PEDIDOS_DETALLE D
      INNER JOIN dbo.PEDIDOS P ON P.ID_EMPRESA=D.ID_EMPRESA AND P.ID_PEDIDO=D.ID_PEDIDO
      WHERE D.ID_EMPRESA=@empresa AND P.ESTADO<>'ANULADO'
        AND P.ID_PEDIDO IN (SELECT value FROM OPENJSON(@pedidos))
        AND COALESCE(D.ID_ALTA, P.ID_ALTA) IN (SELECT value FROM OPENJSON(@altas))
      GROUP BY COALESCE(D.ID_ALTA, P.ID_ALTA), D.CODIGO_ALFA;
    `);
  return new Map(datos.recordset.map(fila => [clave(fila.ID_ALTA, fila.CODIGO_ALFA), fila]));
}

function agregarFilas(hoja, alta, productos, cantidades, tipo) {
  const modulos = productos.filter(p => p.TIPO_PRODUCTO_DETALLE === 'MODULO');
  const pares = productos.filter(p => p.CODIGO_CLASIFICACION === '1' || p.DETALLE_CLASIFICACION === 'PRIMERA');
  const cantidad = p => cantidades.get(clave(alta.ID_ALTA, p.CODIGO_ALFA)) || {};
  function fila(producto, modulo, totalModulos, unidades) {
    const suelto = producto !== modulo ? producto : null;
    hoja.addRow({
      modelo: producto.DETALLE_MODELO, codigoModelo: producto.CODIGO_MODELO,
      internoModulo: modulo?.CODIGO_PRESEA, alfaModulo: modulo?.CODIGO_ALFA,
      internoUnidad: suelto?.CODIGO_PRESEA, alfaUnidad: suelto?.CODIGO_ALFA,
      ano: alta.CODIGO_ANO, temporada: alta.DETALLE_TEMPORADA || alta.CODIGO_TEMPORADA,
      codigoColor: producto.CODIGO_COLOR, color: producto.DETALLE_COLOR,
      grupoGenero: producto.DETALLE_EDAD, genero: producto.SEXO,
      clasificacion: producto.DETALLE_CLASIFICACION,
      talle: suelto ? suelto.DETALLE_TALLE || suelto.CODIGO_TALLE : modulo.DETALLE_MODULO || modulo.CODIGO_MODULO,
      modulos: totalModulos, unidades, compra: 0,
    });
  }
  if (tipo !== 'sueltos') {
    for (const modulo of modulos) {
      const compra = cantidad(modulo);
      const total = Number(compra.MODULOS || 0);
      if (tipo === 'modulos') {
        fila(modulo, modulo, total, Number(compra.UNIDADES || 0));
        continue;
      }
      const hijos = pares.filter(p => p.FAMILIAS_PADRE?.includes(Number(modulo.ID_DETALLE)));
      if (!hijos.length) {
        fila(modulo, modulo, total, Number(compra.UNIDADES || 0));
        continue;
      }
      const distribucion = new Map(String(modulo.DISTRIBUCION_CURVA || '').split(' · ').map(entrada => {
        const [talle, cantidad] = entrada.split(': ');
        return [talle, Number(cantidad) || 0];
      }));
      const unidadesDistribuidas = hijos.reduce((suma, hijo) =>
        suma + (distribucion.get(hijo.DETALLE_TALLE || hijo.CODIGO_TALLE) || 0) * total, 0);
      if (unidadesDistribuidas !== Number(compra.UNIDADES || 0)) {
        fila(modulo, modulo, total, Number(compra.UNIDADES || 0));
        continue;
      }
      hijos.forEach((hijo, indice) => {
        const porTalle = distribucion.get(hijo.DETALLE_TALLE || hijo.CODIGO_TALLE) || 0;
        fila(hijo, modulo, indice === 0 ? total : null, total * porTalle);
      });
    }
  }
  if (tipo !== 'modulos') {
    for (const par of pares) {
      const compraDirecta = Number(cantidad(par).UNIDADES || 0);
      if (!par.FAMILIAS_PADRE?.length || compraDirecta > 0) fila(par, null, null, compraDirecta);
    }
  }
}

async function generarReporteAltasCompra({ idEmpresa, acceso, ids, tipo }) {
  if (!Object.hasOwn(tipos, tipo)) throw new Error('Seleccione un tipo de reporte válido.');
  if (!Array.isArray(ids) || !ids.length || ids.some(id => !Number.isSafeInteger(id) || id <= 0)) {
    throw new Error('Seleccione altas para generar el reporte.');
  }
  const catalogo = await altasService.listarAltas(idEmpresa, acceso);
  const autorizadas = new Map(catalogo.map(alta => [Number(alta.ID_ALTA), alta]));
  const idsAltas = [...new Set(ids)];
  if (idsAltas.some(id => !autorizadas.has(id))) {
    throw Object.assign(new Error('Una de las altas está fuera del alcance de su usuario.'), { status: 403 });
  }
  const cantidades = await obtenerCantidades(idEmpresa, idsAltas, acceso);
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet('Productos', { views: [{ state: 'frozen', ySplit: 1 }] });
  const columnasModulo = new Set(['internoModulo', 'alfaModulo', 'modulos']);
  hoja.columns = columnas.filter(([, key]) => tipo !== 'sueltos' || !columnasModulo.has(key))
    .map(([header, key, width]) => ({ header, key, width }));
  hoja.getRow(1).font = { bold: true };
  hoja.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: hoja.columns.length } };
  for (const id of idsAltas) agregarFilas(hoja, autorizadas.get(id), await altas.obtenerDetalleAlta(id), cantidades, tipo);
  return { buffer: Buffer.from(await libro.xlsx.writeBuffer()), nombre: 'REPORTE_ALTAS_' + tipos[tipo] + '.xlsx' };
}

module.exports = { generarReporteAltasCompra };
