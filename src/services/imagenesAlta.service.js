const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const altasRepository = require('../repositories/altas.repository');
const imagenesAltaRepository = require('../repositories/imagenesAlta.repository');

const EXTENSIONES = ['.jpg', '.jpeg', '.png'];
const ESTADOS_HABILITADOS = new Set([
  'BORRADOR',
  'VALIDADO',
  'EXPORTADO',
  'PARCIAL_ERP',
  'GENERADO_OK_EN_ERP',
  'SIN_NOVEDADES_ERP'
]);
const ESTADOS_ENVIO_ERP = new Set(['GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP']);
const estadoEnviosFotos = new Map();

function texto(valor) {
  return String(valor ?? '').trim();
}

function esVerdadero(valor) {
  return valor === true || valor === 1 || texto(valor).toUpperCase() === 'TRUE';
}

function nombreSeguro(valor, respaldo = 'imagen') {
  return texto(valor).replace(/[^A-Za-z0-9._-]/g, '_') || respaldo;
}

function carpetaImagenes() {
  const configurada = texto(process.env.IMAGENES_PRODUCTOS_PATH);
  return configurada
    ? path.resolve(configurada)
    : path.resolve(process.cwd(), 'storage', 'imagenes-productos');
}

function segmentoCarpeta(valor, respaldo) {
  const normalizado = texto(valor)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '');
  return normalizado || respaldo;
}

function carpetaFotosErpBase() {
  return texto(process.env.FOTOS_ERP_BASE_PATH) || '\\\\172.24.0.175\\Vicbor2\\FOTOS';
}

function nombreEmpresaFotosErp(alta) {
  const empresa = texto(alta.RAZON_SOCIAL).toUpperCase();
  if (empresa === 'INDUSTRIAS GYD') return 'GYD';
  return segmentoCarpeta(alta.RAZON_SOCIAL, `EMPRESA_${alta.ID_EMPRESA}`);
}

function rutaFotosErp(alta) {
  return path.join(
    carpetaFotosErpBase(),
    nombreEmpresaFotosErp(alta),
    segmentoCarpeta(alta.DETALLE_MARCA || alta.CODIGO_MARCA, 'SIN_MARCA')
  );
}

async function buscarImagenHistoricaMaestro(acceso, producto) {
  const segmentos = [producto.CODIGO_ANO, producto.CODIGO_TEMPORADA, producto.CODIGO_MODELO, producto.CODIGO_COLOR].map(texto);
  if (!texto(acceso?.empresa) || !texto(producto.DETALLE_MARCA) ||
      !segmentos.every(segmento => /^[A-Z0-9]+$/i.test(segmento))) return null;
  const [ano, temporada, modelo, color] = segmentos;
  const carpeta = rutaFotosErp({ ID_EMPRESA: acceso.idEmpresa, RAZON_SOCIAL: acceso.empresa, DETALLE_MARCA: producto.DETALLE_MARCA });
  for (const clave of [ano + temporada + modelo + color, ano + modelo + color, modelo + color]) {
    for (const extension of EXTENSIONES) {
      const archivo = path.join(carpeta, clave + extension);
      try {
        if ((await fs.promises.stat(archivo)).isFile()) return archivo;
      } catch (error) {
        if (!['ENOENT', 'ENOTDIR'].includes(error.code)) throw error;
      }
    }
  }
  return null;
}

async function hashArchivo(ruta) {
  const contenido = await fs.promises.readFile(ruta);
  return crypto.createHash('sha256').update(contenido).digest('hex');
}

function carpetaOrganizada(alta, producto) {
  const licencia = texto(producto.LICENCIA) || texto(producto.LICENCIA_ALTA);
  return path.join(
    carpetaImagenes(),
    segmentoCarpeta(alta.RAZON_SOCIAL || alta.CODIGO_EMPRESA, `EMPRESA_${alta.ID_EMPRESA}`),
    segmentoCarpeta(alta.DETALLE_MARCA || alta.CODIGO_MARCA, 'SIN_MARCA'),
    segmentoCarpeta(alta.DETALLE_RUBRO || alta.CODIGO_RUBRO, 'SIN_RUBRO'),
    segmentoCarpeta(licencia || 'SIN_LICENCIA', 'SIN_LICENCIA')
  );
}

function buscarImagen(clave, carpeta = carpetaImagenes()) {
  if (!fs.existsSync(carpeta)) return null;

  for (const extension of EXTENSIONES) {
    const archivo = path.join(carpeta, `${clave}${extension}`);
    if (fs.existsSync(archivo)) {
      return {
        archivo,
        nombre: path.basename(archivo),
        extension
      };
    }
  }

  const objetivo = clave.toLowerCase();
  const nombre = fs.readdirSync(carpeta).find(item => {
    const parsed = path.parse(item);
    return parsed.name.toLowerCase() === objetivo && EXTENSIONES.includes(parsed.ext.toLowerCase());
  });

  return nombre
    ? {
        archivo: path.join(carpeta, nombre),
        nombre,
        extension: path.extname(nombre).toLowerCase()
      }
    : null;
}

function buscarImagenPorClaves(claves, carpeta) {
  for (const clave of claves.map(texto).filter(Boolean)) {
    const encontrada = buscarImagen(clave, carpeta);
    if (encontrada) return { ...encontrada, clave };
  }
  return null;
}

function csvValor(valor) {
  const dato = texto(valor).replaceAll('"', '""');
  return `"${dato}"`;
}

async function prepararDescargaImagenesAlta(idAlta) {
  const id = Number(idAlta);
  if (!Number.isInteger(id) || id <= 0) throw new Error('ID_ALTA inválido.');

  const alta = await altasRepository.obtenerAltaPorId(id);
  if (!alta) throw new Error('Alta no encontrada.');

  const estado = texto(alta.ESTADO).toUpperCase();
  if (!ESTADOS_HABILITADOS.has(estado)) {
    throw new Error('Las imágenes no están disponibles para el estado actual del Alta.');
  }

  const detalle = await altasRepository.obtenerDetalleAlta(id);
  const principales = detalle.filter(item => !esVerdadero(item.GENERADO_AUTOMATICO));
  const imagenPorPadre = new Map();
  const archivos = [];
  const archivoPorClave = new Map();

  for (const producto of principales) {
    const clave = [
      alta.CODIGO_ANO,
      alta.CODIGO_TEMPORADA,
      producto.CODIGO_MODELO,
      producto.CODIGO_COLOR
    ].map(texto).join('');
    const claveNormalizada = clave.toLowerCase();
    let imagen = archivoPorClave.get(claveNormalizada);

    if (!imagen) {
      const encontrada =
        buscarImagen(clave, carpetaOrganizada(alta, producto)) ||
        buscarImagen(clave);
      if (!encontrada) continue;

      imagen = {
        ...encontrada,
        nombre: encontrada.nombre,
        clave
      };
      archivoPorClave.set(claveNormalizada, imagen);
      archivos.push(imagen);
    }

    imagenPorPadre.set(Number(producto.ID_DETALLE), imagen.nombre);
  }

  if (!archivos.length) {
    throw new Error('El Alta no tiene imágenes cargadas para descargar.');
  }

  const filas = [
    ['CODIGO_ALFA', 'ARCHIVO_IMAGEN', 'MODELO', 'COLOR', 'TIPO', 'ORIGEN']
  ];

  for (const producto of detalle) {
    const automatico = esVerdadero(producto.GENERADO_AUTOMATICO);
    const padres = automatico
      ? (Array.isArray(producto.FAMILIAS_PADRE) ? producto.FAMILIAS_PADRE : [producto.ID_DETALLE_PADRE])
      : [producto.ID_DETALLE];

    for (const idPadre of padres.filter(Boolean)) {
      const nombreImagen = imagenPorPadre.get(Number(idPadre));
      if (!nombreImagen) continue;
      filas.push([
        producto.CODIGO_ALFA,
        nombreImagen,
        producto.CODIGO_MODELO,
        producto.CODIGO_COLOR,
        producto.TIPO_PRODUCTO_DETALLE || producto.TIPO_PRODUCTO,
        automatico ? 'AUTOMATICO' : 'PRINCIPAL'
      ]);
    }
  }

  const csv = '\uFEFF' + filas.map(fila => fila.map(csvValor).join(';')).join('\r\n');
  const codigoAlta = nombreSeguro(alta.CODIGO_ALTA || `ALTA_${id}`, `ALTA_${id}`);

  return {
    archivos,
    csv,
    nombreArchivo: `IMAGENES_${codigoAlta}.zip`
  };
}

async function buscarImagenProducto(idAlta, producto) {
  const id = Number(idAlta);
  if (!Number.isInteger(id) || id <= 0) throw new Error('ID_ALTA inválido.');
  const alta = await altasRepository.obtenerAltaPorId(id);
  if (!alta) return null;

  if (id === 152 && alta.CODIGO_ALTA === 'ALT-20261127-1DF13A38' &&
      texto(producto.CODIGO_MODELO) === '470543' && texto(producto.CODIGO_COLOR) !== '00') {
    const detalle = await altasRepository.obtenerDetalleAlta(id);
    const hijos = detalle.filter(item =>
      esVerdadero(item.GENERADO_AUTOMATICO) &&
      texto(item.CODIGO_MODELO) === texto(producto.CODIGO_MODELO) &&
      texto(item.CODIGO_COLOR) === texto(producto.CODIGO_COLOR)
    );
    const moduloMixed = detalle.find(item =>
      texto(item.CODIGO_MODELO) === '470543' && texto(item.CODIGO_COLOR) === '00' &&
      texto(item.DETALLE_COLOR).toUpperCase() === 'MIXED' &&
      hijos.some(hijo => hijo.FAMILIAS_PADRE?.includes(Number(item.ID_DETALLE)))
    );
    if (moduloMixed) {
      const imagenMixed = await buscarImagenProducto(id, moduloMixed);
      if (imagenMixed) return imagenMixed;
    }
  }

  /* La tabla conserva la ubicación elegida al subir la foto. Esa ruta es
   * la fuente principal, especialmente cuando la app corre en el servidor
   * con un almacenamiento compartido configurado. */
  const registros = await imagenesAltaRepository.listarImagenesAlta(
    Number(alta.ID_EMPRESA),
    id
  );
  const registro = registros.find(item =>
    texto(item.CODIGO_MODELO).toUpperCase() === texto(producto.CODIGO_MODELO).toUpperCase() &&
    texto(item.CODIGO_COLOR).toUpperCase() === texto(producto.CODIGO_COLOR).toUpperCase()
  );
  if (registro?.RUTA_RELATIVA) {
    const raiz = path.resolve(carpetaImagenes());
    const archivoRegistrado = path.resolve(raiz, texto(registro.RUTA_RELATIVA));
    const dentroDeRaiz = archivoRegistrado === raiz || archivoRegistrado.startsWith(`${raiz}${path.sep}`);
    if (dentroDeRaiz && fs.existsSync(archivoRegistrado)) {
      return {
        archivo: archivoRegistrado,
        nombre: path.basename(archivoRegistrado),
        extension: path.extname(archivoRegistrado).toLowerCase(),
        clave: path.parse(archivoRegistrado).name
      };
    }
  }

  const clave = [
    alta.CODIGO_ANO,
    alta.CODIGO_TEMPORADA,
    producto.CODIGO_MODELO,
    producto.CODIGO_COLOR
  ].map(texto).join('');
  const encontrada =
    buscarImagen(clave, carpetaOrganizada(alta, producto)) ||
    buscarImagen(clave);
  return encontrada ? { ...encontrada, clave } : null;
}

async function registrarImagenFamilia(alta, producto, imagen, datos = {}) {
  return imagenesAltaRepository.guardarImagenFamilia({
    idEmpresa: Number(alta.ID_EMPRESA),
    idAlta: Number(alta.ID_ALTA),
    codigoModelo: texto(producto.CODIGO_MODELO),
    codigoColor: texto(producto.CODIGO_COLOR),
    nombreArchivo: imagen.nombre,
    nombreOriginal: texto(datos.nombreOriginal).slice(0, 260) || null,
    extension: imagen.extension,
    rutaRelativa: path.relative(carpetaImagenes(), imagen.archivo).replaceAll('\\', '/'),
    usuario: texto(datos.usuario) || 'SISTEMA',
  });
}

async function recuperarImagenesHistoricasAlta(idAlta, datos = {}) {
  const id = Number(idAlta);
  if (!Number.isInteger(id) || id <= 0) throw new Error('ID_ALTA inválido.');
  const alta = await altasRepository.obtenerAltaPorId(id);
  if (!alta) throw new Error('Alta no encontrada.');
  if (texto(alta.ESTADO).toUpperCase() !== 'BORRADOR') {
    throw new Error('Las imágenes históricas solamente pueden recuperarse en Altas BORRADOR.');
  }
  const detalle = await altasRepository.obtenerDetalleAlta(id);
  const familias = new Map();
  for (const producto of detalle) {
    if (esVerdadero(producto.GENERADO_AUTOMATICO)) continue;
    const clave = `${texto(producto.CODIGO_MODELO)}|${texto(producto.CODIGO_COLOR)}`.toUpperCase();
    if (!familias.has(clave)) familias.set(clave, producto);
  }
  const carpetaHistorica = texto(datos.rutaHistorica) || rutaFotosErp(alta);
  const recuperadas = [];
  const faltantes = [];
  for (const producto of familias.values()) {
    const claveActual = [alta.CODIGO_ANO, alta.CODIGO_TEMPORADA, producto.CODIGO_MODELO, producto.CODIGO_COLOR].map(texto).join('');
    const claves = [
      claveActual,
      [alta.CODIGO_ANO, producto.CODIGO_MODELO, producto.CODIGO_COLOR].map(texto).join(''),
      `${texto(producto.CODIGO_MODELO)}${texto(producto.CODIGO_COLOR)}`
    ];
    const existente = buscarImagen(claveActual, carpetaOrganizada(alta, producto)) || buscarImagen(claveActual);
    const historica = existente ? null : buscarImagenPorClaves(claves, carpetaHistorica);
    const origen = existente || historica;
    if (!origen) {
      faltantes.push({ codigoModelo: texto(producto.CODIGO_MODELO), codigoColor: texto(producto.CODIGO_COLOR), clave: claveActual });
      continue;
    }
    let imagen = origen;
    if (historica) {
      const destinoCarpeta = carpetaOrganizada(alta, producto);
      await fs.promises.mkdir(destinoCarpeta, { recursive: true });
      const destino = path.join(destinoCarpeta, `${nombreSeguro(claveActual)}${historica.extension}`);
      try {
        await fs.promises.access(destino, fs.constants.F_OK);
      } catch {
        await fs.promises.copyFile(historica.archivo, destino);
      }
      imagen = { archivo: destino, nombre: path.basename(destino), extension: historica.extension };
    }
    await registrarImagenFamilia(alta, producto, imagen, { usuario: datos.usuario, nombreOriginal: origen.nombre });
    recuperadas.push({ codigoModelo: texto(producto.CODIGO_MODELO), codigoColor: texto(producto.CODIGO_COLOR), archivo: imagen.nombre, origen: historica ? 'HISTORICO' : 'EXISTENTE' });
  }
  return { rutaHistorica: carpetaHistorica, familias: familias.size, recuperadas: recuperadas.length, faltantes: faltantes.length, detalleRecuperadas: recuperadas, detalleFaltantes: faltantes };
}

async function listarFamiliasSinImagen(alta, detalle, datos = {}) {
  const familias = new Map();

  for (const producto of Array.isArray(detalle) ? detalle : []) {
    if (esVerdadero(producto.GENERADO_AUTOMATICO)) continue;
    const modelo = texto(producto.CODIGO_MODELO);
    const color = texto(producto.CODIGO_COLOR);
    const claveFamilia = `${modelo}|${color}`.toUpperCase();
    if (!familias.has(claveFamilia)) familias.set(claveFamilia, producto);
  }

  const registros = await imagenesAltaRepository.listarImagenesAlta(
    Number(alta.ID_EMPRESA),
    Number(alta.ID_ALTA)
  );
  const registrosPorFamilia = new Map(registros.map(item => [
    `${texto(item.CODIGO_MODELO)}|${texto(item.CODIGO_COLOR)}`.toUpperCase(),
    item,
  ]));
  const faltantes = [];
  for (const producto of familias.values()) {
    const clave = [
      alta.CODIGO_ANO,
      alta.CODIGO_TEMPORADA,
      producto.CODIGO_MODELO,
      producto.CODIGO_COLOR
    ].map(texto).join('');
    const encontrada =
      buscarImagen(clave, carpetaOrganizada(alta, producto)) ||
      buscarImagen(clave);
    if (!encontrada) {
      faltantes.push({
        codigoModelo: texto(producto.CODIGO_MODELO),
        detalleModelo: texto(producto.DETALLE_MODELO),
        codigoColor: texto(producto.CODIGO_COLOR),
        detalleColor: texto(producto.DETALLE_COLOR),
      });
    } else if (!registrosPorFamilia.has(
      `${texto(producto.CODIGO_MODELO)}|${texto(producto.CODIGO_COLOR)}`.toUpperCase()
    )) {
      await registrarImagenFamilia(alta, producto, encontrada, datos);
    }
  }

  return faltantes;
}

async function enviarFotosAltaErp(idAlta, datos = {}) {
  const id = Number(idAlta);
  if (!Number.isInteger(id) || id <= 0) throw new Error('ID_ALTA inválido.');
  if (estadoEnviosFotos.get(id)?.estado === 'EN_CURSO') {
    throw new Error('Ya hay un envío de fotos en curso para esta Alta.');
  }

  estadoEnviosFotos.set(id, {
    estado: 'EN_CURSO', total: 0, procesadas: 0, copiadas: 0, sinCambios: 0, porcentaje: 0
  });
  try {
    const alta = await altasRepository.obtenerAltaPorId(id);
    if (!alta) throw new Error('Alta no encontrada.');
    const estado = texto(alta.ESTADO).toUpperCase();
    if (!ESTADOS_ENVIO_ERP.has(estado)) {
      throw new Error('Las fotos solamente pueden enviarse cuando el Alta ya está confirmada en ERP.');
    }

    const paquete = await prepararDescargaImagenesAlta(id);
    const imagenes = paquete.archivos.filter(imagen =>
      EXTENSIONES.includes(path.extname(imagen.archivo).toLowerCase())
    );
    estadoEnviosFotos.set(id, {
      estado: 'EN_CURSO', total: imagenes.length, procesadas: 0,
      copiadas: 0, sinCambios: 0, porcentaje: 0
    });
    const destino = rutaFotosErp(alta);
    await fs.promises.mkdir(destino, { recursive: true });
    await fs.promises.access(destino, fs.constants.W_OK);

    let copiadas = 0;
    let sinCambios = 0;
    const archivos = [];
    for (const imagen of imagenes) {
      const extension = path.extname(imagen.archivo).toLowerCase();
      if (!EXTENSIONES.includes(extension)) continue;
      const nombre = nombreSeguro(path.basename(imagen.archivo));
      const archivoDestino = path.join(destino, nombre);
      let igual = false;
      try {
        igual = (await hashArchivo(imagen.archivo)) === (await hashArchivo(archivoDestino));
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
      if (igual) {
        sinCambios++;
        archivos.push({ nombre, estado: 'SIN_CAMBIOS' });
        actualizarProgresoEnvio(id, imagenes.length, archivos.length, copiadas, sinCambios);
        continue;
      }
      await fs.promises.copyFile(imagen.archivo, archivoDestino);
      if ((await hashArchivo(imagen.archivo)) !== (await hashArchivo(archivoDestino))) {
        throw new Error(`No se pudo verificar la copia de ${nombre}.`);
      }
      copiadas++;
      archivos.push({ nombre, estado: 'COPIADA' });
      actualizarProgresoEnvio(id, imagenes.length, archivos.length, copiadas, sinCambios);
    }
    if (!archivos.length) throw new Error('El Alta no tiene fotos JPG o PNG para enviar.');

    await imagenesAltaRepository.registrarEnvioFotosErp({
      idEmpresa: Number(alta.ID_EMPRESA),
      idAlta: id,
      rutaDestino: destino,
      cantidadCopiadas: copiadas,
      cantidadSinCambios: sinCambios,
      usuario: texto(datos.usuario) || 'SISTEMA'
    });
    const resultado = { rutaDestino: destino, cantidad: archivos.length, copiadas, sinCambios, archivos };
    estadoEnviosFotos.set(id, {
      estado: 'COMPLETADO', total: archivos.length, procesadas: archivos.length,
      copiadas, sinCambios, porcentaje: 100
    });
    return resultado;
  } catch (error) {
    estadoEnviosFotos.set(id, {
      ...(estadoEnviosFotos.get(id) || {}), estado: 'ERROR', mensaje: error.message
    });
    if (['EACCES', 'EPERM', 'ENOENT'].includes(error?.code)) {
      throw new Error(`No se pudo acceder a la carpeta de fotos de Presea. Verificá permisos del servicio ProductosApp. Detalle: ${error.message}`);
    }
    throw error;
  } finally {
    const temporizador = setTimeout(() => estadoEnviosFotos.delete(id), 60000);
    temporizador.unref?.();
  }
}

function actualizarProgresoEnvio(idAlta, total, procesadas, copiadas, sinCambios) {
  estadoEnviosFotos.set(Number(idAlta), {
    estado: 'EN_CURSO', total, procesadas, copiadas, sinCambios,
    porcentaje: total > 0 ? Math.round((procesadas * 100) / total) : 0
  });
}

function obtenerEstadoEnvioFotosErp(idAlta) {
  const id = Number(idAlta);
  return estadoEnviosFotos.get(id) || {
    estado: 'SIN_PROCESO', total: 0, procesadas: 0, copiadas: 0, sinCambios: 0, porcentaje: 0
  };
}

module.exports = {
  prepararDescargaImagenesAlta,
  buscarImagenProducto,
  listarFamiliasSinImagen,
  registrarImagenFamilia,
  recuperarImagenesHistoricasAlta,
  enviarFotosAltaErp,
  rutaFotosErp,
  buscarImagenHistoricaMaestro,
  obtenerEstadoEnvioFotosErp
};
