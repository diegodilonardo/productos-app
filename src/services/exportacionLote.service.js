const fs = require('node:fs');
const path = require('node:path');
const { randomUUID, createHash } = require('node:crypto');
const { getConnection, sql } = require('../config/database');
const control = require('./controlExportacionAlta.service');
const { prepararDbiAlta } = require('./exportacion.service');
const { registrarExportacion } = require('../repositories/exportacion.repository');
const { escribirDBF } = require('./dbfWriter.service');
const { escribirDBFGenerico } = require('./dbfWriterGenerico.service');
const { enviarLoteAltas } = require('./ftp.service');

const claves = {
  PRODUCTOS: ['COD_ALFA'],
  MODELOS: ['MARCA', 'RUBRO', 'ANO', 'TEMPORADA', 'COD_MODELO', 'COLOR', 'COD_CURVA', 'LICENCIAS'],
  PRIMERAS_SEGUNDAS: ['COD_ALFA'],
  RELFORMU: ['CA_ARTICUL'],
  RELACION: ['CA_ARTICUL', 'CA_INSUMO']
};

function consolidar(altas) {
  const archivos = new Map();
  for (const { definiciones } of altas) {
    for (const def of definiciones) {
      const nombre = def.nombreFTP.toUpperCase();
      if (!/^[^/\\\r\n]+\.DBI$/.test(nombre)) throw new Error('Nombre FTP inválido: ' + nombre);
      if (!archivos.has(nombre)) archivos.set(nombre, { ...def, filas: new Map() });
      const archivo = archivos.get(nombre);
      if (archivo.clave !== def.clave) throw new Error('Dos tipos de DBI tienen el mismo destino: ' + nombre);
      for (const fila of def.registros) {
        const identidad = claves[def.clave].map(campo => String(fila[campo] ?? '').trim().toUpperCase());
        const clave = JSON.stringify(identidad);
        const previa = archivo.filas.get(clave);
        if (previa) {
          const diferencias = Object.keys(fila).filter(campo =>
            campo !== 'FECHA_ALTA' && JSON.stringify(previa[campo]) !== JSON.stringify(fila[campo]));
          if (diferencias.length) {
            throw new Error(nombre + ' contiene datos distintos para ' + identidad.join(' · ') + ' en ' + diferencias.join(', '));
          }
        } else {
          archivo.filas.set(clave, fila);
        }
      }
    }
  }
  return [...archivos.values()].map(({ filas, ...def }) => ({ ...def, registros: [...filas.values()] }));
}

function generarArchivos(grupo) {
  const carpeta = grupo.altas[0].carpeta;
  fs.mkdirSync(carpeta, { recursive: true });
  const lote = randomUUID();
  for (const [indice, archivo] of grupo.archivos.entries()) {
    archivo.archivoDBI = archivo.clave + '_' + lote + '_' + indice + '.DBI';
    archivo.rutaDBI = path.join(carpeta, archivo.archivoDBI);
    if (archivo.principal) escribirDBF(archivo.rutaDBI, archivo.registros);
    else escribirDBFGenerico(archivo.rutaDBI, archivo.registros, archivo.campos, {
      permitirVacio: Boolean(archivo.permitirVacio)
    });
  }
}

async function enviarGrupo(grupo, usuario) {
  generarArchivos(grupo);
  const transaction = new sql.Transaction(await getConnection());
  await transaction.begin();
  let publicado = false;
  try {
    for (const { alta, detalles, registros, definiciones } of grupo.altas) {
      const nombre = definiciones.find(def => def.principal).nombreFTP.toUpperCase();
      const principal = grupo.archivos.find(def => def.nombreFTP.toUpperCase() === nombre);
      await registrarExportacion(alta.ID_ALTA, detalles, registros, principal.archivoDBI, usuario, transaction);
    }
    await enviarLoteAltas(grupo.destino, grupo.archivos);
    publicado = true;
    await transaction.commit();
  } catch (error) {
    try { await transaction.rollback(); } catch (fallo) { console.error(fallo.message); }
    if (publicado) throw new Error('DBI enviados con registro SQL incierto. Verificá Presea antes de reintentar.');
    throw error;
  }
}

async function procesarLote(ids, usuario, firma) {
  return control.ejecutar(ids[0], async () => {
    const destinos = new Map();
    for (const id of ids) {
      try {
        const datos = await prepararDbiAlta(id, { usuario }, { reconciliarERP: Boolean(firma) });
        const destino = datos.rutaFTP.replace(/\\/g, '/').replace(/\/+/g, '/').replace(/\/$/, '');
        if (!destino || destino.split('/').some(segmento => segmento === '..' || segmento === '.')) {
          throw new Error('Ruta FTP inválida.');
        }
        const clave = destino.toUpperCase();
        if (!destinos.has(clave)) destinos.set(clave, { destino, altas: [] });
        destinos.get(clave).altas.push(datos);
      } catch (error) {
        throw new Error('Alta ' + id + ' · ' + error.message);
      }
    }
    const grupos = [...destinos.values()];
    for (const grupo of grupos) grupo.archivos = consolidar(grupo.altas);
    const resumen = grupos.map(grupo => ({
      destino: grupo.destino,
      altas: grupo.altas.map(({ alta }) => ({ id: alta.ID_ALTA, codigo: alta.CODIGO_ALTA })),
      archivos: grupo.archivos.map(def => ({ nombre: def.nombreFTP, cantidad: def.registros.length }))
    }));
    const hash = createHash('sha256').update(JSON.stringify(resumen));
    for (const grupo of grupos) {
      for (const def of grupo.archivos) hash.update(JSON.stringify(def.registros));
    }
    const actual = hash.digest('hex');
    if (!firma) return { resumen, firma: actual };
    if (firma !== actual) throw new Error('Cambió el contenido del lote. Revisá nuevamente el resumen antes de enviar.');
    for (const [indice, grupo] of grupos.entries()) {
      try {
        await enviarGrupo(grupo, usuario);
        resumen[indice].enviado = true;
      } catch (error) {
        resumen[indice].error = error.message;
      }
    }
    return { resumen };
  });
}

module.exports = { consolidar, procesarLote };
