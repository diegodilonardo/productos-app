const fs = require('fs/promises');
const path = require('path');
const os = require('node:os');
const XLSX = require('xlsx');
const { getConnection, sql } = require('../config/database');
const { descargarArchivos } = require('./ftp.service');

const ARCHIVO_RELACIONES = 'TBL_RELACION.TXT';
const MAX_ARCHIVO_BYTES = 8 * 1024 * 1024;

function generarTemplateReorden() {
  const libro = XLSX.utils.book_new();
  const hojaCarga = XLSX.utils.aoa_to_sheet([
    ['COD_ALFA', 'PROVEEDOR', 'CODIGO_DEPORTE']
  ]);
  hojaCarga['!cols'] = [{ wch: 24 }, { wch: 34 }, { wch: 22 }];
  hojaCarga['!autofilter'] = { ref: 'A1:B1' };
  hojaCarga['!freeze'] = { xSplit: 0, ySplit: 1 };

  const hojaInstrucciones = XLSX.utils.aoa_to_sheet([
    ['TEMPLATE DE IMPORTACIÓN DE REORDER'],
    ['Campo', 'Qué cargar', 'Ejemplo'],
    ['COD_ALFA', 'Código alfa del módulo histórico o de la primera suelta. Mantenerlo como texto y conservar los espacios internos.', '27110MOD01101A'],
    ['PROVEEDOR', 'Código o razón social del proveedor reconocido por la aplicación.', 'PB0001'],
    ['CODIGO_DEPORTE (opcional)', 'Agregá esta columna al Excel si el maestro del producto no informa el deporte.', 'TRN'],
    [],
    ['Importante'],
    ['Cargar un producto por fila y elegir Módulos o Sueltos en la app. Conservar los encabezados.']
  ]);
  hojaInstrucciones['!cols'] = [{ wch: 24 }, { wch: 78 }, { wch: 24 }];

  XLSX.utils.book_append_sheet(libro, hojaCarga, 'REORDER');
  XLSX.utils.book_append_sheet(libro, hojaInstrucciones, 'INSTRUCCIONES');
  return XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
}

function texto(valor) {
  return String(valor ?? '').trim();
}

function normalizar(valor) {
  return texto(valor).toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]/g, '');
}

function decodificarArchivo(archivoBase64) {
  const limpio = texto(archivoBase64).replace(/^data:[^;]+;base64,/, '');
  if (!limpio) throw new Error('Seleccioná un archivo para simular el reorden.');
  const buffer = Buffer.from(limpio, 'base64');
  if (!buffer.length) throw new Error('El archivo está vacío.');
  if (buffer.length > MAX_ARCHIVO_BYTES) throw new Error('El archivo supera el máximo permitido de 8 MB.');
  return buffer;
}

function filasDesdeArchivo(nombreArchivo, buffer) {
  const extension = path.extname(texto(nombreArchivo)).toLowerCase();
  if (extension === '.xlsx' || extension === '.xls') {
    const libro = XLSX.read(buffer, { type: 'buffer', raw: false });
    const hoja = libro.Sheets[libro.SheetNames[0]];
    if (!hoja) return [];
    const matriz = XLSX.utils.sheet_to_json(hoja, { header: 1, defval: '', raw: false });
    const primera = matriz[0] || [];
    const tieneCabecera = primera.some(celda => /COD.?ALFA|PROVEEDOR/i.test(texto(celda)));
    let indiceCodigo = 0;
    let indiceProveedor = 4;
    let indiceDeporte = -1;
    if (tieneCabecera) {
      indiceCodigo = primera.findIndex(celda => /COD.?ALFA|CODIGO/i.test(texto(celda)));
      indiceProveedor = primera.findIndex(celda => /PROVEEDOR/i.test(texto(celda)));
      indiceDeporte = primera.findIndex(celda => ['CODIGODEPORTE', 'DEPORTE'].includes(normalizar(celda)));
    }
    return matriz.slice(tieneCabecera ? 1 : 0).map((fila, indice) => ({
      numeroFila: indice + (tieneCabecera ? 2 : 1),
      codigoAlfa: texto(fila[indiceCodigo >= 0 ? indiceCodigo : 0]).toUpperCase(),
      proveedor: texto(fila[indiceProveedor >= 0 ? indiceProveedor : 4]),
      ...(indiceDeporte >= 0 && { codigoDeporte: texto(fila[indiceDeporte]).toUpperCase() }),
    })).filter(fila => fila.codigoAlfa);
  }

  if (!['.txt', '.csv', '.dbi'].includes(extension)) {
    throw new Error('Formato no admitido. Usá un archivo Excel (.xlsx/.xls) o texto (.txt/.csv).');
  }
  return buffer.toString('utf8').replace(/^\uFEFF/, '').split(/\r?\n/).map((linea, indice) => {
    const partes = linea.split(/[|;\t]/);
    return { numeroFila: indice + 1, codigoAlfa: texto(partes[0]).toUpperCase(), proveedor: texto(partes[1]) };
  }).filter(fila => fila.codigoAlfa && !/COD.?ALFA/i.test(fila.codigoAlfa));
}

function relacionesDesdeTexto(contenido) {
  const mapa = new Map();
  for (const linea of String(contenido || '').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const [moduloRaw, relacionadoRaw] = linea.split('|');
    const modulo = texto(moduloRaw).toUpperCase();
    const relacionado = texto(relacionadoRaw).toUpperCase();
    if (!modulo || !relacionado) continue;
    if (!mapa.has(modulo)) mapa.set(modulo, new Set());
    mapa.get(modulo).add(relacionado);
  }
  return new Map([...mapa].map(([codigo, relacionados]) => [codigo, [...relacionados]]));
}

function deducirSegunda(codigoPrimera) {
  const codigo = texto(codigoPrimera).toUpperCase();
  const posicion = datosCodigoAlfa(codigo).historico ? 9 : 10;
  return codigo[posicion] === '1'
    ? `${codigo.slice(0, posicion)}2${codigo.slice(posicion + 1)}`
    : null;
}

function candidatosSegunda(codigoPrimera) {
  const codigo = texto(codigoPrimera).toUpperCase();
  const candidatos = [];
  /* Algunos productos históricos de modelos MONTAGNE de cinco posiciones
   * reemplazaron el cero de relleno por un espacio en las SEGUNDAS:
   * 26110MT53611040 -> 2611MT536 21040. */
  if (codigo.length === 15 && codigo[4] === '0' && codigo[10] === '1') {
    candidatos.push(`${codigo.slice(0, 4)}${codigo.slice(5, 10)} 2${codigo.slice(11)}`);
  }
  const deducida = deducirSegunda(codigo);
  if (deducida) candidatos.push(deducida);
  return [...new Set(candidatos)];
}

function resolverSegunda(codigoPrimera, existentes = new Set()) {
  const candidatos = candidatosSegunda(codigoPrimera);
  return candidatos.find(codigo => existentes.has(codigo)) || candidatos[0] || null;
}

function datosCodigoAlfa(codigoAlfa) {
  const codigo = texto(codigoAlfa).toUpperCase();
  const historico = /^\d{4}MT\d{3}\d[A-Z0-9]{4}$/.test(codigo);
  const posicionClasificacion = historico ? 9 : 10;
  const modeloCrudo = codigo.slice(4, posicionClasificacion);
  return {
    ano: codigo.slice(0, 2),
    temporada: codigo.slice(2, 3),
    rubro: codigo.slice(3, 4),
    modeloCrudo,
    modeloAlternativo: modeloCrudo.replace(/^0/, ''),
    clasificacion: codigo[posicionClasificacion] || '',
    color: codigo.slice(posicionClasificacion + 1, posicionClasificacion + 3),
    curva: codigo.slice(posicionClasificacion + 3, posicionClasificacion + 5),
    historico
  };
}

async function obtenerRutaRelaciones(idEmpresa, { sinFallback = false } = {}) {
  const pool = await getConnection();
  const resultado = await pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`
    SELECT TOP 1 FTP_RUTA_MAESTROS
    FROM dbo.EMPRESAS_CONFIG
    WHERE ID_EMPRESA = @ID_EMPRESA AND ACTIVA = 1;
  `);
  const configurada = texto(resultado.recordset[0]?.FTP_RUTA_MAESTROS);
  if (sinFallback) {
    if (!configurada) throw new Error('La empresa no tiene configurada la carpeta FTP de maestros.');
    return configurada;
  }
  return texto(process.env.REORDEN_RELACION_FTP_PATH) || configurada || '/PRODUCTOS/MAESTROS_MIDING';
}

async function cargarRelaciones(idEmpresa, { sinFallback = false } = {}) {
  const rutaFTP = await obtenerRutaRelaciones(idEmpresa, { sinFallback });
  if (sinFallback) {
    const carpetaTemporal = await fs.mkdtemp(path.join(os.tmpdir(), 'relaciones-maestro-'));
    try {
      await descargarArchivos(rutaFTP, [ARCHIVO_RELACIONES], carpetaTemporal);
      return relacionesDesdeTexto(await fs.readFile(path.join(carpetaTemporal, ARCHIVO_RELACIONES), 'utf8'));
    } finally {
      await fs.rm(carpetaTemporal, { recursive: true, force: true });
    }
  }
  const carpeta = path.join(process.cwd(), 'tmp', 'reorden', String(idEmpresa));
  const cacheEmpresa = path.join(carpeta, ARCHIVO_RELACIONES);
  const cacheHistorica = path.join(process.cwd(), 'tmp', ARCHIVO_RELACIONES);
  try {
    await descargarArchivos(rutaFTP, [ARCHIVO_RELACIONES], carpeta);
  } catch (error) {
    const cacheDisponible = await fs.access(cacheEmpresa).then(() => cacheEmpresa).catch(() =>
      fs.access(cacheHistorica).then(() => cacheHistorica).catch(() => null)
    );
    if (!cacheDisponible) throw error;
    console.warn(`[REORDEN] FTP no disponible; se utiliza la última copia local de ${ARCHIVO_RELACIONES}.`);
    const contenido = await fs.readFile(cacheDisponible, 'utf8');
    return relacionesDesdeTexto(contenido);
  }
  const contenido = await fs.readFile(cacheEmpresa, 'utf8');
  return relacionesDesdeTexto(contenido);
}

const atributosComerciales = [
  ['CODIGO_GRUPO', 'buscarGrupo'],
  ['CODIGO_SUBGRUPO', 'buscarSubgrupo'],
  ['CODIGO_LINEA', 'buscarLinea']
];

function erroresAtributos(atributos, activos) {
  return atributosComerciales.flatMap(([campo]) => {
    const codigo = texto(atributos?.[campo]);
    if (!codigo) return [`${campo} faltante`];
    if (activos && !activos.get(campo).has(codigo)) {
      return [`${campo} ${codigo} inexistente o inactivo`];
    }
    return [];
  });
}

async function cargarCatalogos(idEmpresa, codigos) {
  const pool = await getConnection();
  const request = pool.request()
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .input('CODIGOS_JSON', sql.NVarChar(sql.MAX), JSON.stringify(codigos));
  const [modelos, marcas, rubros, temporadas, anos, proveedores, productos] = await Promise.all([
    pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`SELECT CODIGO_MODELO, DETALLE_MODELO, MARCA_MODELO, RUBRO_MODELO, LICENCIA FROM dbo.MAESTRO_MODELOS WHERE ID_EMPRESA=@ID_EMPRESA AND ACTIVO=1;`),
    pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`SELECT CODIGO_MARCA, DETALLE_MARCA FROM dbo.MAESTRO_MARCAS WHERE ID_EMPRESA=@ID_EMPRESA AND ACTIVO=1;`),
    pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`SELECT CODIGO_RUBRO, DETALLE_RUBRO FROM dbo.MAESTRO_RUBROS WHERE ID_EMPRESA=@ID_EMPRESA AND ACTIVO=1;`),
    pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`SELECT CODIGO_TEMPORADA, DETALLE_TEMPORADA FROM dbo.MAESTRO_TEMPORADAS WHERE ID_EMPRESA=@ID_EMPRESA AND ACTIVO=1;`),
    pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`SELECT CODIGO_ANO, DETALLE_ANO FROM dbo.MAESTRO_ANOS WHERE ID_EMPRESA=@ID_EMPRESA AND ACTIVO=1;`),
    pool.request().query(`SELECT CODIGO, NVA_RAZON_SOCIAL FROM dbo.MAESTRO_PROVEEDORES WHERE ACTIVO=1;`),
    request.query(`SELECT UPPER(LTRIM(RTRIM(P.CODIGO_ALFA))) CODIGO_ALFA, MAX(CONVERT(VARCHAR(30), P.CODIGO)) CODIGO_ERP, MAX(P.CODIGO_GRUPO) CODIGO_GRUPO, MAX(P.CODIGO_SUBGRUPO) CODIGO_SUBGRUPO, MAX(P.CODIGO_LINEA) CODIGO_LINEA FROM dbo.PRODUCTOS P INNER JOIN OPENJSON(@CODIGOS_JSON) J ON UPPER(LTRIM(RTRIM(P.CODIGO_ALFA)))=UPPER(J.[value]) WHERE P.ID_EMPRESA=@ID_EMPRESA GROUP BY UPPER(LTRIM(RTRIM(P.CODIGO_ALFA)));`)
  ]);
  const repositorio = require('../repositories/altas.repository');
  const atributosActivos = new Map();
  for (const [campo, consulta] of atributosComerciales) {
    const codigosDistintos = new Set(productos.recordset.map(fila => texto(fila[campo])).filter(Boolean));
    const activos = new Set();
    for (const codigo of codigosDistintos) {
      if (await repositorio[consulta](codigo, idEmpresa)) activos.add(codigo);
    }
    atributosActivos.set(campo, activos);
  }
  return {
    atributosActivos,
    modelos: modelos.recordset, marcas: marcas.recordset, rubros: rubros.recordset,
    temporadas: temporadas.recordset, anos: anos.recordset, proveedores: proveedores.recordset,
    existentes: new Set(productos.recordset.map(fila => texto(fila.CODIGO_ALFA).toUpperCase())),
    atributosProductos: new Map(productos.recordset.map(fila => [texto(fila.CODIGO_ALFA).toUpperCase(), fila]))
  };
}

function buscarProveedor(alias, proveedores) {
  const buscado = normalizar(alias);
  if (!buscado) return null;
  const equivalencias = { LINKHO: 'PB0001', MARYCHEN: 'PB0041', IAN: 'PB0064' };
  const codigoPreferido = equivalencias[buscado];
  return proveedores.find(item => normalizar(item.CODIGO) === normalizar(codigoPreferido || buscado))
    || proveedores.find(item => normalizar(item.NVA_RAZON_SOCIAL).includes(buscado) || buscado.includes(normalizar(item.NVA_RAZON_SOCIAL)));
}

function licenciaReorden(valor) {
  return normalizar(valor) === 'SINLICENCIA' ? '' : normalizar(valor);
}

function resolverModeloReorden(datos, ficha, catalogos, rubro) {
  const marcaOrigen = normalizar(ficha?.CODIGO_MARCA);
  const marca = catalogos.marcas.find(item =>
    [item.CODIGO_MARCA, item.DETALLE_MARCA].some(valor => normalizar(valor) === marcaOrigen)
  );
  const codigos = texto(ficha?.CODIGO_MODELO)
    ? [ficha.CODIGO_MODELO]
    : [datos.modeloCrudo, datos.modeloAlternativo];
  const candidatos = catalogos.modelos.filter(item =>
    codigos.some(codigo => normalizar(codigo) === normalizar(item.CODIGO_MODELO)) &&
    (!rubro || normalizar(item.RUBRO_MODELO) === normalizar(rubro.DETALLE_RUBRO)) &&
    (!marcaOrigen || (marca && normalizar(item.MARCA_MODELO) === normalizar(marca.DETALLE_MARCA)))
  );
  if (candidatos.length !== 1) {
    return { sinModelo: candidatos.length === 0, error: candidatos.length ? 'Modelo ambiguo en el maestro. Verificá la marca y el rubro de origen.' : 'Modelo no encontrado para la marca y el rubro de origen.' };
  }

  const modelo = candidatos[0];
  if (ficha?.LICENCIA != null && licenciaReorden(ficha.LICENCIA) !== licenciaReorden(modelo.LICENCIA)) {
    return { error: `La licencia de origen (${texto(ficha.LICENCIA) || 'SIN LICENCIA'}) difiere de la del maestro (${texto(modelo.LICENCIA) || 'SIN LICENCIA'}).` };
  }
  return { modelo };
}

async function cargarFichasReorden(idEmpresa) {
  return require('./productosErpSync.service').cargarFichasVariantes(idEmpresa).catch(error => {
    console.warn(`[REORDEN] No se pudo leer la ficha de productos ERP: ${error.message}`);
    return new Map();
  });
}
function construirPreview(filas, relaciones, catalogos, tipoProducto = 'MODULO') {
  const sueltos = tipoProducto === 'PAR_SUELTO';
  const unicos = new Map();
  for (const fila of filas) if (!unicos.has(fila.codigoAlfa)) unicos.set(fila.codigoAlfa, fila);
  const errores = [];
  const advertencias = [];
  const grupos = new Map();
  const todosCodigos = new Set();
  const primerasUnicas = new Set();
  const segundasUnicas = new Set();
  let excepciones = 0;

  const marcas = new Map(catalogos.marcas.map(item => [normalizar(item.DETALLE_MARCA), item]));
  const rubros = new Map(catalogos.rubros.map(item => [texto(item.CODIGO_RUBRO), item]));
  const temporadas = new Map(catalogos.temporadas.map(item => [texto(item.CODIGO_TEMPORADA), item]));
  const anos = new Map(catalogos.anos.map(item => [texto(item.CODIGO_ANO), item]));

  for (const fila of unicos.values()) {
    const relacionados = relaciones.get(fila.codigoAlfa) || [];
    const error = motivoCodigoReorden(fila.codigoAlfa, relacionados, catalogos, sueltos);
    if (error) {
      errores.push({ fila: fila.numeroFila, codigoAlfa: fila.codigoAlfa, mensaje: error });
      continue;
    }
    const datos = datosCodigoAlfa(fila.codigoAlfa);
    const rubro = rubros.get(datos.rubro);
    const fichaErp = catalogos.fichasErp?.get(fila.codigoAlfa);
    const { modelo, error: errorModelo, sinModelo } = resolverModeloReorden(datos, fichaErp, catalogos, rubro);
    if (errorModelo && (!sinModelo || fichaErp)) {
      errores.push({ fila: fila.numeroFila, codigoAlfa: fila.codigoAlfa, mensaje: errorModelo });
      continue;
    }
    const proveedor = buscarProveedor(fila.proveedor, catalogos.proveedores);
    if (errorModelo) advertencias.push(`${fila.codigoAlfa}: ${errorModelo}`);
    if (!proveedor) advertencias.push(`${fila.codigoAlfa}: proveedor "${fila.proveedor || 'sin informar'}" no reconocido.`);
    const marca = marcas.get(normalizar(modelo?.MARCA_MODELO));
    const temporada = temporadas.get(datos.temporada);
    const ano = anos.get(datos.ano);
    const licencia = texto(modelo?.LICENCIA) || 'SIN LICENCIA';
    const clave = [datos.ano, datos.temporada, datos.rubro, marca?.CODIGO_MARCA || modelo?.MARCA_MODELO || '?', licenciaReorden(licencia)].join('|');
    if (!grupos.has(clave)) grupos.set(clave, {
      clave, codigoAno: datos.ano, ano: ano?.DETALLE_ANO || (/^\d{2}$/.test(datos.ano) ? `20${datos.ano}` : datos.ano),
      codigoTemporada: datos.temporada, temporada: temporada?.DETALLE_TEMPORADA || datos.temporada,
      codigoRubro: datos.rubro, rubro: rubro?.DETALLE_RUBRO || modelo?.RUBRO_MODELO || datos.rubro,
      codigoMarca: marca?.CODIGO_MARCA || null, marca: marca?.DETALLE_MARCA || modelo?.MARCA_MODELO || 'SIN IDENTIFICAR',
      licencia, tipoProducto, cantidadModulos: 0, cantidadPrimeras: 0,
      cantidadSegundas: 0, excepciones: 0, proveedores: new Map(), codigos: new Set(), primerasCodigos: new Set(), segundasCodigos: new Set(), modulosSinAtributos: [], detalleAtributosFaltantes: []
    });
    const grupo = grupos.get(clave);
    const atributosModulo = catalogos.atributosProductos?.get(fila.codigoAlfa);
    const camposFaltantes = erroresAtributos(atributosModulo, catalogos.atributosActivos);
    if (camposFaltantes.length) {
      grupo.modulosSinAtributos.push(fila.codigoAlfa);
      grupo.detalleAtributosFaltantes.push({
        codigoAlfa: fila.codigoAlfa, fila: fila.numeroFila, camposFaltantes,
        productoEnMaestro: Boolean(atributosModulo),
      });
    }
    grupo.cantidadModulos += 1;
    grupo.codigos.add(fila.codigoAlfa);
    todosCodigos.add(fila.codigoAlfa);
    if (sueltos) {
      primerasUnicas.add(fila.codigoAlfa);
      grupo.primerasCodigos.add(fila.codigoAlfa);
      const segunda = resolverSegunda(fila.codigoAlfa, catalogos.existentes);
      if (segunda) {
        segundasUnicas.add(segunda);
        grupo.segundasCodigos.add(segunda);
        grupo.codigos.add(segunda);
        todosCodigos.add(segunda);
      }
    }
    const proveedorClave = proveedor?.CODIGO || `SIN_MAPEAR:${fila.proveedor || ''}`;
    if (!grupo.proveedores.has(proveedorClave)) grupo.proveedores.set(proveedorClave, { codigo: proveedor?.CODIGO || null, detalle: proveedor?.NVA_RAZON_SOCIAL || fila.proveedor || 'Sin informar', modulos: 0 });
    grupo.proveedores.get(proveedorClave).modulos += 1;
    for (const relacionado of relacionados) {
      todosCodigos.add(relacionado);
      if (relacionado.length >= 11 && relacionado[10] === '1') {
        primerasUnicas.add(relacionado); grupo.primerasCodigos.add(relacionado);
        const segunda = resolverSegunda(relacionado, catalogos.existentes);
        if (segunda) { todosCodigos.add(segunda); segundasUnicas.add(segunda); grupo.segundasCodigos.add(segunda); grupo.codigos.add(segunda); }
      } else {
        excepciones += 1; grupo.excepciones += 1;
      }
      grupo.codigos.add(relacionado);
    }
  }

  const altas = [...grupos.values()].map(grupo => {
    const codigos = [...grupo.codigos];
    const existentes = codigos.filter(codigo => catalogos.existentes.has(codigo)).length;
    return { ...grupo, cantidadPrimeras: grupo.primerasCodigos.size, cantidadSegundas: grupo.segundasCodigos.size, proveedores: [...grupo.proveedores.values()], codigos: undefined, primerasCodigos: undefined, segundasCodigos: undefined, cantidadModulosSinAtributos: grupo.modulosSinAtributos.length, productosTotales: codigos.length, productosExistentes: existentes, productosAReemitir: codigos.length - existentes };
  }).sort((a, b) => `${a.codigoAno}${a.codigoTemporada}`.localeCompare(`${b.codigoAno}${b.codigoTemporada}`));

  const existentes = [...todosCodigos].filter(codigo => catalogos.existentes.has(codigo)).length;
  return {
    simulacion: true,
    tipoProducto,
    resumen: { filasArchivo: filas.length, modulosUnicos: unicos.size, filasDuplicadas: filas.length - unicos.size, modulosEncontrados: unicos.size - errores.length, modulosSinRelacion: errores.length, modulosSinAtributos: altas.reduce((total, alta) => total + alta.cantidadModulosSinAtributos, 0), primeras: primerasUnicas.size, segundasDeducidas: segundasUnicas.size, relacionesExcepcionales: excepciones, productosUnicos: todosCodigos.size, productosExistentes: existentes, productosAReemitir: todosCodigos.size - existentes, altasPropuestas: altas.length },
    altas, errores, advertencias: [...new Set(advertencias)]
  };
}

function validarTipoReorden(tipo) {
  if (!['MODULO', 'PAR_SUELTO'].includes(tipo)) throw new Error('Seleccioná Módulos o Sueltos.');
}

function motivoCodigoReorden(codigoAlfa, relacionados, catalogos, sueltos) {
  if (!sueltos) return relacionados.length ? '' : 'No existe en TBL_RELACION.TXT.';
  const ficha = catalogos.atributosProductos.get(codigoAlfa);
  if (!ficha) return 'El código no existe en el maestro de productos.';
  if (datosCodigoAlfa(codigoAlfa).clasificacion !== '1' ||
      catalogos.modulosStock?.has(`${codigoAlfa}|${texto(ficha.CODIGO_ERP)}`)) {
    return 'Ingresá el COD_ALFA de una primera suelta. La segunda se incorpora automáticamente.';
  }
  return '';
}

async function simularReorden({ idEmpresa, nombreArchivo, archivoBase64, tipoProducto = 'MODULO' }) {
  validarTipoReorden(tipoProducto);
  const sueltos = tipoProducto === 'PAR_SUELTO';
  const buffer = decodificarArchivo(archivoBase64);
  const filas = filasDesdeArchivo(nombreArchivo, buffer);
  if (!filas.length) throw new Error('No se encontraron códigos alfa en el archivo.');
  const relaciones = sueltos ? new Map() : await cargarRelaciones(idEmpresa);
  const codigosPrevios = new Set();
  for (const fila of filas) {
    codigosPrevios.add(fila.codigoAlfa);
    if (sueltos) for (const segunda of candidatosSegunda(fila.codigoAlfa)) codigosPrevios.add(segunda);
    for (const relacionado of relaciones.get(fila.codigoAlfa) || []) {
      codigosPrevios.add(relacionado);
      for (const segunda of candidatosSegunda(relacionado)) codigosPrevios.add(segunda);
    }
  }
  const catalogos = await cargarCatalogos(idEmpresa, [...codigosPrevios]);
  catalogos.fichasErp = await cargarFichasReorden(idEmpresa);
  if (sueltos && Number(idEmpresa) === 1) catalogos.modulosStock = await require('./productosErpSync.service').obtenerModulosStockVicbor();
  return construirPreview(filas, relaciones, catalogos, tipoProducto);
}

async function confirmarReorden({ idEmpresa, nombreArchivo, archivoBase64, usuario, contextoUsuario, tipoProducto = 'MODULO' }) {
  validarTipoReorden(tipoProducto);
  const sueltos = tipoProducto === 'PAR_SUELTO';
  const buffer = decodificarArchivo(archivoBase64);
  const filas = filasDesdeArchivo(nombreArchivo, buffer);
  if (!filas.length) throw new Error('No se encontraron códigos alfa en el archivo.');
  const relaciones = sueltos ? new Map() : await cargarRelaciones(idEmpresa);
  const codigos = new Set();
  for (const fila of filas) {
    codigos.add(fila.codigoAlfa);
    if (sueltos) for (const segunda of candidatosSegunda(fila.codigoAlfa)) codigos.add(segunda);
    for (const relacionado of relaciones.get(fila.codigoAlfa) || []) {
      codigos.add(relacionado);
      for (const segunda of candidatosSegunda(relacionado)) codigos.add(segunda);
    }
  }
  const catalogos = await cargarCatalogos(idEmpresa, [...codigos]);
  catalogos.fichasErp = await cargarFichasReorden(idEmpresa);
  if (sueltos && Number(idEmpresa) === 1) catalogos.modulosStock = await require('./productosErpSync.service').obtenerModulosStockVicbor();
  const preview = construirPreview(filas, relaciones, catalogos, tipoProducto);
  const marcas = new Map(catalogos.marcas.map(item => [normalizar(item.DETALLE_MARCA), item]));
  const unicos = new Map();
  for (const fila of filas) if (!unicos.has(fila.codigoAlfa)) unicos.set(fila.codigoAlfa, fila);
  const grupos = new Map();
  const rechazados = [];
  const sexoPorClasificacion = { '6': 'FEM', '7': 'MAS', '8': 'UNI' };
  const { buscarDeporte } = require('../repositories/altas.repository');
  const deportes = new Map();
  const talles = new Map();
  const rubros = new Map(catalogos.rubros.map(item => [texto(item.CODIGO_RUBRO), item]));
  let modulosStock;

  for (const fila of unicos.values()) {
    const motivos = [];
    const errorCodigo = motivoCodigoReorden(fila.codigoAlfa, relaciones.get(fila.codigoAlfa) || [], catalogos, sueltos);
    if (errorCodigo) motivos.push(errorCodigo);
    const atributos = catalogos.atributosProductos.get(fila.codigoAlfa);
    motivos.push(...erroresAtributos(atributos, catalogos.atributosActivos));
    const datos = datosCodigoAlfa(fila.codigoAlfa);
    const fichaErp = catalogos.fichasErp.get(fila.codigoAlfa);
    const { modelo, error: errorModelo } = resolverModeloReorden(datos, fichaErp, catalogos, rubros.get(datos.rubro));
    if (errorModelo) motivos.push(errorModelo);
    const proveedor = buscarProveedor(fila.proveedor, catalogos.proveedores);
    if (!proveedor) motivos.push('PROVEEDOR_NO_RECONOCIDO');
    const clasificacionFicha = texto(fichaErp?.CODIGO_CLASIFICACION);
    const moduloFicha = !sueltos && /^[03-9]$/.test(clasificacionFicha);
    let clasificacion = moduloFicha ? clasificacionFicha : datos.clasificacion;
    const sexoFicha = texto(fichaErp?.SEXO).toUpperCase();
    let moduloStock;
    if (!sueltos && !moduloFicha && !sexoPorClasificacion[clasificacion] && Number(idEmpresa) === 1 && atributos?.CODIGO_ERP) {
      modulosStock ||= require('./productosErpSync.service').obtenerModulosStockVicbor();
      moduloStock = (await modulosStock).get(`${fila.codigoAlfa}|${texto(atributos.CODIGO_ERP)}`);
      if (moduloStock?.curva === datos.curva && sexoPorClasificacion[moduloStock.clasificacion]) {
        clasificacion = moduloStock.clasificacion;
      }
    }
    if (!sueltos && !(moduloFicha && sexoFicha) && !sexoPorClasificacion[clasificacion]) motivos.push(`CLASIFICACION_${clasificacion || 'VACIA'}_NO_CONFIGURADA`);
    const marca = marcas.get(normalizar(modelo?.MARCA_MODELO));
    if (!marca) motivos.push('MARCA_NO_ENCONTRADA');
    if (motivos.length) {
      rechazados.push({ numeroFila: fila.numeroFila, codigoAlfa: fila.codigoAlfa, motivos });
      continue;
    }
    const deporteFicha = texto(fichaErp?.CODIGO_DEPORTE).toUpperCase();
    const codigoDeporte = (deporteFicha === 'N/A' ? '' : deporteFicha) || fila.codigoDeporte ||
      (Number(idEmpresa) === 1 && normalizar(modelo.MARCA_MODELO) === 'ATOMIK' &&
        normalizar(modelo.CODIGO_MODELO) === '131584' ? 'TRN' : 'N/A');
    if (!deportes.has(codigoDeporte)) deportes.set(codigoDeporte, buscarDeporte(codigoDeporte, idEmpresa));
    if (!await deportes.get(codigoDeporte)) {
      rechazados.push({
        numeroFila: fila.numeroFila, codigoAlfa: fila.codigoAlfa,
        motivos: [codigoDeporte === 'N/A' ? `Modelo ${modelo.CODIGO_MODELO}: falta CODIGO_DEPORTE. Completalo en el maestro de productos o en la columna CODIGO_DEPORTE del Excel.` : `Modelo ${modelo.CODIGO_MODELO}: deporte ${codigoDeporte} inexistente o inactivo en el maestro`],
      });
      continue;
    }
    let talle;
    if (sueltos) {
      if (!talles.has(datos.curva)) {
        const { buscarTalle } = require('../repositories/altas.repository');
        talles.set(datos.curva, (async () => {
          const equivalencias = { '0S': 'S', '0M': 'M', '0L': 'L', '2X': '2XL', '3X': '3XL' };
          const talleMaestro = equivalencias[datos.curva] || datos.curva;
          const codigos = [`T${talleMaestro}`, `T_${talleMaestro}`, talleMaestro];
          if (talleMaestro !== datos.curva) {
            codigos.push(`T${datos.curva}`, `T_${datos.curva}`, datos.curva);
          }
          for (const codigo of codigos) {
            const encontrado = await buscarTalle(codigo, idEmpresa);
            if (encontrado) return encontrado.CODIGO_TALLE;
          }
          return null;
        })());
      }
      talle = await talles.get(datos.curva);
      if (!talle) {
        rechazados.push({ numeroFila: fila.numeroFila, codigoAlfa: fila.codigoAlfa, motivos: [`Talle ${datos.curva} inexistente o inactivo`] });
        continue;
      }
    }
    const clave = [datos.ano, datos.temporada, datos.rubro, marca.CODIGO_MARCA, licenciaReorden(modelo.LICENCIA)].join('|');
    if (!grupos.has(clave)) grupos.set(clave, {
      cabecera: { codigoMarca: marca.CODIGO_MARCA, codigoRubro: datos.rubro, tipoProducto, codigoTemporada: datos.temporada, codigoAno: datos.ano },
      productos: []
    });
    const producto = {
      codigoModelo: modelo.CODIGO_MODELO,
      licenciaOrigenReorden: modelo.LICENCIA || 'SIN LICENCIA',
      codigoProveedor: proveedor.CODIGO,
      codigoGrupo: atributos.CODIGO_GRUPO,
      codigoSubgrupo: atributos.CODIGO_SUBGRUPO,
      codigoLinea: atributos.CODIGO_LINEA,
      codigoDeporte,
      codigoEdad: texto(fichaErp?.CODIGO_EDAD) || '6',
      sexo: sexoFicha || (sueltos ? 'UNI' : sexoPorClasificacion[clasificacion]),
      codigoPais: texto(fichaErp?.CODIGO_PAIS) || '58',
      codigoClasificacion: clasificacion,
      codigoColor: datos.color,
      codigoModulo: sueltos ? undefined : datos.curva,
      codigoTalle: talle,
      relacionesHistoricas: relaciones.get(fila.codigoAlfa) || [],
      segundasHistoricas: (relaciones.get(fila.codigoAlfa) || [])
        .map(codigo => resolverSegunda(codigo, catalogos.existentes))
        .filter(Boolean),
      usuario
    };
    if (sueltos) {
      const segunda = candidatosSegunda(fila.codigoAlfa).find(codigo => catalogos.existentes.has(codigo));
      require('./altas.service').conservarSueltoHistorico(producto, fila.codigoAlfa, segunda);
    } else if ((datos.historico || clasificacion !== datos.clasificacion) && catalogos.existentes.has(fila.codigoAlfa)) {
      require('./altas.service').conservarModuloHistorico(producto, fila.codigoAlfa);
    }
    grupos.get(clave).productos.push(producto);
  }

  if (!grupos.size) {
    const detalle = rechazados.slice(0, 6).map(fila => `Fila ${fila.numeroFila} · ${fila.codigoAlfa}: ${fila.motivos.join(', ')}`).join(' | ');
    throw new Error(`Ningún módulo posee la información completa para crear un borrador.${detalle ? ` ${detalle}` : ''}`);
  }

  const altasService = require('./altas.service');
  const imagenesAltaService = require('./imagenesAlta.service');
  const creadas = [];
  const fallidas = [];
  for (const grupo of grupos.values()) {
    let alta = null;
    try {
      alta = await altasService.crearAlta({ ...grupo.cabecera, idEmpresa, usuario }, contextoUsuario);
      const detalle = await altasService.agregarDetalle(alta.ID_ALTA, { usuario, productos: grupo.productos }, contextoUsuario);
      let imagenes = { recuperadas: 0, faltantes: grupo.productos.length, error: null };
      try {
        imagenes = await imagenesAltaService.recuperarImagenesHistoricasAlta(alta.ID_ALTA, { usuario });
      } catch (errorImagen) {
        imagenes.error = errorImagen.message;
      }
      creadas.push({ idAlta: alta.ID_ALTA, codigoAlta: alta.CODIGO_ALTA, estado: alta.ESTADO, cantidadModulos: grupo.productos.length, cantidadDetalles: detalle.cantidad, imagenesRecuperadas: imagenes.recuperadas, imagenesPendientes: imagenes.faltantes, errorImagenes: imagenes.error });
    } catch (error) {
      if (alta?.ID_ALTA) {
        try { await altasService.anularAlta(alta.ID_ALTA, { usuario, motivo: `Importación de reorden incompleta: ${error.message}` }); } catch {}
      }
      fallidas.push({
        codigoAno: grupo.cabecera.codigoAno,
        codigoTemporada: grupo.cabecera.codigoTemporada,
        cantidadModulos: grupo.productos.length,
        motivo: error.message
      });
    }
  }

  if (!creadas.length) {
    throw new Error(`No se pudo crear ningún borrador. ${fallidas.map(item => `${item.codigoAno}/${item.codigoTemporada}: ${item.motivo}`).join(' | ')}`);
  }

  return {
    resumen: { altasCreadas: creadas.length, altasFallidas: fallidas.length, modulosIncluidos: creadas.reduce((total, alta) => total + alta.cantidadModulos, 0), modulosRechazados: rechazados.length + fallidas.reduce((total, item) => total + item.cantidadModulos, 0) },
    altas: creadas,
    fallidas,
    rechazados,
    simulacionPrevia: preview.resumen
  };
}

module.exports = { generarTemplateReorden, simularReorden, confirmarReorden, cargarRelaciones, candidatosSegunda, datosCodigoAlfa, _internals: { filasDesdeArchivo, relacionesDesdeTexto, deducirSegunda, candidatosSegunda, resolverSegunda, datosCodigoAlfa, construirPreview, buscarProveedor } };
