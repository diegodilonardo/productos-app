const repository = require('../repositories/altasMaestros.repository');
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');
const ExcelJS = require('exceljs');
const maestrosRepository = require('../repositories/maestros.repository');
const { escribirDBFGenerico } = require('./dbfWriterGenerico.service');
const ftpService = require('./ftp.service');
const { accesoPermiteAlta } = require('../middlewares/auth.middleware');

function resolverRutaDestinoMaestros(rutaConfigurada) {
  const ruta = String(rutaConfigurada || '').trim().replaceAll('/', '\\');
  if (!ruta) return null;
  const sinServidor = ruta.replace(/^\\\\[^\\]+\\[^\\]+\\/i, '').replace(/^\\+/, '');
  if (/^ALTAS_MAESTROS\\/i.test(sinServidor)) return `/${sinServidor.replaceAll('\\', '/')}`;
  throw Object.assign(new Error('La ruta de Altas de Maestros debe comenzar con ALTAS_MAESTROS.'), { status: 409 });
}

const largos = { COLOR: 2, MODELO: 6, MODULO: 2 };
const tallesModuloIndumentaria = ['T_XS','T_S','T_M','T_L','T_XL','T_2XL','T_3XL'];
const tallesModuloAccesorios = ['T01','T02','T03','T04','T05','T06','T07'];
const tallesModuloCalzado = [
  'T15','T16','T17','T18','T19','T20','T21','T22','T23','T24','T25','T26','T27','T28','T29','T30',
  'T31','T32','T33','T34','T35','T36','T37','T38','T385','T39','T395','T40','T405','T41','T415','T42',
  'T425','T43','T435','T44','T445','T45','T455','T46','T47','T48','T49','T50'
];
const etiquetasTallesModulo = Object.fromEntries([
  ...tallesModuloAccesorios.map(campo => [campo, campo.slice(1)]),
  ...tallesModuloCalzado.map(campo => [campo, campo.length === 4 && campo.endsWith('5') ? `${campo.slice(1, -1)}.5` : campo.slice(1)]),
  ['T_XS','XS'],['T_S','S'],['T_M','M'],['T_L','L'],['T_XL','XL'],['T_2XL','2XL'],['T_3XL','3XL']
]);
const seriesModeloSinLicencia = {
  'INDUMENTARIA|SIN DISCIPLINA': { prefijo: 'I', largoCorrelativo: 5, ultimoConfirmado: 326 },
  'INDUMENTARIA|FUTBOL': { prefijo: 'AF', largoCorrelativo: 4, ultimoConfirmado: 0 },
  'CALZADO|SIN DISCIPLINA': { prefijo: '135', largoCorrelativo: 3, ultimoConfirmado: 183 },
  'ACCESORIOS|SIN DISCIPLINA': { prefijo: '135', largoCorrelativo: 3, ultimoConfirmado: 183 },
  'ACCESORIOS|COLEGIAL': { prefijo: 'A', largoCorrelativo: 5, ultimoConfirmado: 1 },
  'POP|SIN DISCIPLINA': { prefijo: 'P', largoCorrelativo: 5, ultimoConfirmado: 1 }
};
const seriesModeloLicencia = [
  { aliases: ['SL', 'SAN LORENZO'], prefijo: 'SL', largoCorrelativo: 4, ultimoConfirmado: 189 },
  { aliases: ['TA', 'TALLERES'], prefijo: 'CAT', largoCorrelativo: 3, ultimoConfirmado: 76 },
  { aliases: ['VS', 'VELEZ', 'VELEZ SARSFIELD', 'VÉLEZ', 'VÉLEZ SARSFIELD'], prefijo: 'VS', largoCorrelativo: 4, ultimoConfirmado: 93 }
];
const seriesModeloPorMarca = {
  VANTEK: { prefijo: 'VK', largoCorrelativo: 4, ultimoConfirmado: 0 }
};
function serieLicenciaParaRubro(marca, rubro, licencia) {
  if (marca !== 'ATOMIK') return null;
  if (licencia === 'GIMNASIA ESGRIMA LP') {
    if (rubro === 'CALZADO') return { prefijo: 'GLP', largoCorrelativo: 3, ultimoConfirmado: -1 };
    if (['ACCESORIOS', 'INDUMENTARIA'].includes(rubro)) return { prefijo: 'GE', largoCorrelativo: 4, ultimoConfirmado: -1 };
    return null;
  }
  return seriesModeloLicencia.find(serie => serie.aliases.includes(licencia));
}
function normalizar(v) { return String(v ?? '').trim().toUpperCase(); }
function normalizarNombre(v) { return normalizar(v).replace(/\s+/g, ' '); }
function mensajeNombreDuplicado(tipo, nombre, duplicado, marca = '', rubro = '') {
  const entidad = tipo === 'COLOR' ? 'color' : 'modelo';
  const alcance = tipo === 'MODELO' ? ` para ${marca} / ${rubro}` : '';
  const origen = duplicado.ORIGEN === 'SOLICITUD' ? 'en un Alta de Maestros' : 'en el maestro sincronizado de Presea';
  return `El ${entidad} "${nombre}"${alcance} ya existe ${origen} con el código ${duplicado.CODIGO}.`;
}
function normalizarLicencia(v) {
  const valor = normalizar(v).replaceAll('_', ' ').replace(/\s+/g, ' ').trim();
  return !valor || valor === 'SIN LICENCIA' ? 'SIN LICENCIA' : valor;
}
function normalizarDisciplina(v) { const valor = normalizar(v); return !valor || valor === '__SIN_DISCIPLINA__' ? 'SIN DISCIPLINA' : valor; }
function validarCodigoProveedor(valor) {
  const codigo = normalizar(valor);
  if (!/^PB[A-Z0-9]{4}$/.test(codigo)) throw Object.assign(new Error('El proveedor debe tener un código con formato PBXXXX.'), { status: 400 });
  return codigo;
}
function codigoBase36(n, largo) { return n.toString(36).toUpperCase().padStart(largo, '0'); }

function sugerirPorMarcaYRubro(modelos, ocupados, marca, rubro) {
  const modelosMarca = modelos
    .filter(x => normalizar(x.MARCA) === marca);
  const modelosMarcaRubro = modelosMarca
    .filter(x => normalizar(x.RUBRO) === rubro);
  /* Algunas marcas comparten una única numeración entre rubros. Cuando el
   * rubro todavía no tiene modelos, continuamos la serie comprobable de la
   * marca en lugar de impedir su primera alta. */
  const referencias = (modelosMarcaRubro.length ? modelosMarcaRubro : modelosMarca)
    .map(x => normalizar(x.CODIGO))
    .map(codigo => ({ codigo, partes: codigo.match(/^([A-Z]*)(\d+)$/) }))
    .filter(x => x.partes && x.codigo.length <= largos.MODELO);
  if (!referencias.length) throw Object.assign(new Error('No hay una numeración existente para esa marca.'), { status: 409 });

  const grupos = new Map();
  for (const referencia of referencias) {
    const prefijo = referencia.partes[1];
    const sufijo = referencia.partes[2];
    const grupo = grupos.get(prefijo) || { prefijo, cantidad: 0, mayor: -1, ancho: sufijo.length };
    grupo.cantidad += 1;
    grupo.mayor = Math.max(grupo.mayor, Number(sufijo));
    grupo.ancho = Math.max(grupo.ancho, sufijo.length);
    grupos.set(prefijo, grupo);
  }
  const serie = [...grupos.values()].sort((a, b) => b.cantidad - a.cantidad || b.mayor - a.mayor)[0];
  for (let numero = serie.mayor + 1; numero < 10 ** serie.ancho; numero += 1) {
    const codigo = serie.prefijo + String(numero).padStart(serie.ancho, '0');
    if (codigo.length <= largos.MODELO && !ocupados.has(codigo)) return codigo;
  }
  throw Object.assign(new Error('No quedan códigos disponibles para esa marca y rubro.'), { status: 409 });
}

function sugerirPorSerieConfigurada(ocupados, serie) {
  const patron = new RegExp(`^${serie.prefijo}(\\d{${serie.largoCorrelativo}})$`);
  const mayor = [...ocupados]
    .map(codigo => normalizar(codigo).match(patron)?.[1])
    .filter(Boolean)
    .reduce((maximo, sufijo) => Math.max(maximo, Number(sufijo)), serie.ultimoConfirmado);
  for (let numero = mayor + 1; numero < 10 ** serie.largoCorrelativo; numero += 1) {
    const codigo = serie.prefijo + String(numero).padStart(serie.largoCorrelativo, '0');
    if (!ocupados.has(codigo)) return codigo;
  }
  throw Object.assign(new Error('No quedan códigos disponibles para esa marca.'), { status: 409 });
}

async function sugerirCodigo(idEmpresa, tipoEntrada) {
  const tipo = normalizar(tipoEntrada);
  const largo = largos[tipo];
  if (!largo) throw Object.assign(new Error('Tipo de maestro inválido.'), { status: 400 });
  const ocupados = new Set(await repository.codigosOcupados(idEmpresa, tipo));
  const limite = 36 ** largo;
  const inicio = tipo === 'MODULO' ? Number.parseInt('A0', 36) : 0;
  for (let i = inicio; i < limite; i += 1) {
    const codigo = codigoBase36(i, largo);
    if (!ocupados.has(codigo)) return codigo;
  }
  throw Object.assign(new Error(`No quedan códigos disponibles para ${tipo}.`), { status: 409 });
}

async function listar(idEmpresa, usuario = 'SISTEMA', acceso) {
  await repository.conciliarModelosRegistrados(idEmpresa, usuario);
  const registros = await repository.listar(idEmpresa);
  // Las solicitudes de maestros guardan descripciones; los permisos usan códigos.
  const catalogo = (items, codigo, detalle) => new Map(
    (items || []).flatMap(item => [item[codigo], item[detalle]]
      .filter(Boolean).map(valor => [normalizar(valor), item[codigo]]))
  );
  const marcas = catalogo(acceso?.marcas, 'codigoMarca', 'detalleMarca');
  const rubros = catalogo(acceso?.rubros, 'codigoRubro', 'detalleRubro');
  return registros.filter(registro => accesoPermiteAlta(acceso, {
    CODIGO_MARCA: marcas.get(normalizar(registro.MARCA)),
    CODIGO_RUBRO: rubros.get(normalizar(registro.RUBRO)),
    // El color es un atributo compartido. Marca y rubro identifican su destino de exportación.
    LICENCIA_ALTA: normalizar(registro.TIPO) === 'COLOR' ? null : normalizarLicencia(registro.LICENCIA)
  }));
}

async function eliminarPendiente({ idEmpresa, idAltaMaestro, usuario }) {
  const id = Number(idAltaMaestro);
  if (!Number.isInteger(id) || id <= 0) throw Object.assign(new Error('La solicitud indicada no es válida.'), { status: 400 });
  const registro = await repository.anularPendiente(idEmpresa, id, usuario || 'SISTEMA');
  if (!registro) throw Object.assign(new Error('La solicitud no existe o ya no está pendiente de envío.'), { status: 409 });
  return registro;
}

async function sugerirCodigoModelo(idEmpresa, filtros, { continuarSerie = false } = {}) {
  const marca = normalizar(filtros.marca);
  const rubro = normalizar(filtros.rubro);
  const licencia = normalizarLicencia(filtros.licencia);
  const disciplina = licencia === 'SIN LICENCIA' ? normalizarDisciplina(filtros.disciplina) : 'SIN DISCIPLINA';
  const nuevaLicencia = filtros.nuevaLicencia === true || normalizar(filtros.nuevaLicencia) === 'TRUE';
  const prefijoNuevo = normalizar(filtros.prefijo);
  if (nuevaLicencia && !/^[A-Z0-9]{2,3}$/.test(prefijoNuevo)) {
    throw Object.assign(new Error('Para una licencia nueva indique un prefijo de 2 o 3 caracteres.'), { status: 400 });
  }
  const prefijoDisciplina = normalizar(filtros.prefijoDisciplina);
  if (!marca || !rubro) throw Object.assign(new Error('Seleccione marca y rubro antes de sugerir el modelo.'), { status: 400 });
  if (['ENZO', 'CROMIC'].includes(marca)) {
    const ocupadosEnzo = await repository.codigosOcupados(idEmpresa, 'MODELO', { incluirHistoricoEnzo: true });
    const ocupados = new Set([...ocupadosEnzo, ...(filtros.ocupadosAdicionales || [])].map(normalizar));
    const ultimo = [...ocupados].reduce((maximo, codigo) => {
      const numero = /^EN(\d{4})$/.exec(codigo)?.[1];
      return numero ? Math.max(maximo, Number(numero)) : maximo;
    }, 0);
    for (let numero = continuarSerie ? ultimo + 1 : 1; numero <= 9999; numero += 1) {
      const codigo = 'EN' + String(numero).padStart(4, '0');
      if (!ocupados.has(codigo)) return codigo;
    }
    throw Object.assign(new Error('Se agotó la serie EN0001 a EN9999.'), { status: 409 });
  }
  const modelos = await repository.listarModelosParaSugerencia(idEmpresa);
  const modelosVigentes = modelos.filter(x => x.REUTILIZABLE !== true && x.REUTILIZABLE !== 1);
  const anuladosDisponibles = modelos.filter(x => x.REUTILIZABLE === true || x.REUTILIZABLE === 1);
  const ocupados = new Set([...modelosVigentes.map(x => normalizar(x.CODIGO)), ...(filtros.ocupadosAdicionales || []).map(normalizar)]);
  const serieLicenciada = serieLicenciaParaRubro(marca, rubro, licencia);
  const referenciasLicencia = modelosVigentes.filter(x =>
    normalizar(x.MARCA) === marca && normalizarLicencia(x.LICENCIA) === licencia
  );
  const referenciasRubro = referenciasLicencia.filter(x => normalizar(x.RUBRO) === rubro);
  const referencias = referenciasRubro.length ? referenciasRubro : referenciasLicencia;
  const patronSerieLicencia = /^([A-Z][A-Z0-9]{1,2}?)(\d{3,4})$/;
  const prefijosVigentes = referencias.map(item => normalizar(item.CODIGO))
    .filter(codigo => codigo.length === largos.MODELO)
    .map(codigo => codigo.match(patronSerieLicencia)?.[1]).filter(Boolean);
  const prefijoHistorico = prefijosVigentes.sort((a, b) =>
    prefijosVigentes.filter(x => x === b).length - prefijosVigentes.filter(x => x === a).length
  )[0];
  const codigoAnulado = anuladosDisponibles.find(item => {
    if (normalizar(item.MARCA) !== marca || normalizar(item.RUBRO) !== rubro) return false;
    if (normalizarLicencia(item.LICENCIA) !== licencia || ocupados.has(normalizar(item.CODIGO))) return false;
    if (licencia !== 'SIN LICENCIA') {
      const codigoAnuladoNormalizado = normalizar(item.CODIGO);
      if (nuevaLicencia) return new RegExp(`^${prefijoNuevo}\\d{${largos.MODELO - prefijoNuevo.length}}$`).test(codigoAnuladoNormalizado);
      const serieConfirmada = serieLicenciada;
      if (serieConfirmada) {
        return new RegExp(`^${serieConfirmada.prefijo}\\d{${serieConfirmada.largoCorrelativo}}$`).test(codigoAnuladoNormalizado);
      }
      const prefijoAnulado = codigoAnuladoNormalizado.match(patronSerieLicencia)?.[1];
      return codigoAnuladoNormalizado.length === largos.MODELO && Boolean(prefijoAnulado) &&
        (!prefijoHistorico || prefijoAnulado === prefijoHistorico);
    }
    try {
      const datos = JSON.parse(item.DATOS_JSON || '{}');
      return normalizarDisciplina(datos.disciplina) === disciplina;
    } catch (_) {
      return disciplina === 'SIN DISCIPLINA';
    }
  });
  if (!continuarSerie && codigoAnulado) return normalizar(codigoAnulado.CODIGO);
  if (marca !== 'ATOMIK' && licencia === 'SIN LICENCIA' && !nuevaLicencia) {
    const serieConfigurada = seriesModeloPorMarca[marca];
    if (serieConfigurada) return sugerirPorSerieConfigurada(ocupados, serieConfigurada);
    return sugerirPorMarcaYRubro(modelosVigentes, ocupados, marca, rubro);
  }
  let prefijo;
  let largoCorrelativo = 4;
  let ultimoConfirmado = -1;
  let codigosParaCorrelativo = [...ocupados];
  if (nuevaLicencia) {
    if (modelosVigentes.some(x => normalizar(x.CODIGO).startsWith(prefijoNuevo))) throw Object.assign(new Error(`Los primeros caracteres ${prefijoNuevo} ya están utilizados por otra licencia.`), { status: 409 });
    prefijo = prefijoNuevo;
    largoCorrelativo = largos.MODELO - prefijo.length;
  } else {
    const mismaLicencia = modelosVigentes.filter(x => normalizarLicencia(x.LICENCIA) === licencia);
    if (licencia === 'SIN LICENCIA') {
      const serieConfirmada = marca === 'ATOMIK' ? seriesModeloSinLicencia[`${rubro}|${disciplina}`] : null;
      if (serieConfirmada) { ({ prefijo, largoCorrelativo, ultimoConfirmado } = serieConfirmada); }
      else if (marca === 'ATOMIK' && rubro === 'INDUMENTARIA' && disciplina !== 'SIN DISCIPLINA') {
        if (!/^[A-Z0-9]{2}$/.test(prefijoDisciplina)) throw Object.assign(new Error('Para esa disciplina indique los 2 caracteres de su numeración.'), { status: 400 });
        prefijo = prefijoDisciplina;
        largoCorrelativo = 4;
      }
      else {
        const referenciaRubro = mismaLicencia.filter(x => normalizar(x.MARCA) === marca && normalizar(x.RUBRO) === rubro);
        const series = referenciaRubro.map(x => normalizar(x.CODIGO).match(/^([A-Z])\d{5}$/)?.[1]).filter(Boolean);
        const codigosNumericos = referenciaRubro.map(x => normalizar(x.CODIGO)).filter(x => /^\d{6}$/.test(x));
        prefijo = [...new Set(series)].sort((a, b) => series.filter(x => x === b).length - series.filter(x => x === a).length)[0];
        if (prefijo && series.length >= codigosNumericos.length) largoCorrelativo = 5;
        else if (codigosNumericos.length) {
          const mayorNumerico = codigosNumericos.reduce((maximo, codigo) => Math.max(maximo, Number(codigo)), 0);
          for (let numero = mayorNumerico + 1; numero <= 999999; numero += 1) {
            const codigo = String(numero).padStart(6, '0');
            if (!ocupados.has(codigo)) return codigo;
          }
          throw Object.assign(new Error('No quedan códigos disponibles para esa marca y rubro sin licencia.'), { status: 409 });
        } else throw Object.assign(new Error('No hay una numeración habilitada para esa marca y rubro sin licencia.'), { status: 409 });
      }
    } else {
      const serieConfirmada = serieLicenciada;
      if (serieConfirmada) { ({ prefijo, largoCorrelativo, ultimoConfirmado } = serieConfirmada); }
      else {
        const referencia = referencias;
        codigosParaCorrelativo = referencia.map(x => normalizar(x.CODIGO));
        prefijo = prefijoHistorico;
        if (!prefijo) throw Object.assign(new Error('No se encontró una serie con correlativo numérico para esa licencia.'), { status: 409 });
        largoCorrelativo = largos.MODELO - prefijo.length;
      }
    }
  }
  const patron = new RegExp(`^${prefijo}(\\d{${largoCorrelativo}})$`);
  const sufijos = codigosParaCorrelativo.map(codigo => codigo.match(patron)?.[1]).filter(Boolean);
  const mayor = sufijos.reduce((maximo, sufijo) => Math.max(maximo, Number(sufijo)), ultimoConfirmado);
  for (let numero = Math.max(0, mayor + 1); numero < 10 ** largoCorrelativo; numero += 1) {
    const sufijo = String(numero).padStart(largoCorrelativo, '0');
    const codigo = prefijo + sufijo;
    if (!ocupados.has(codigo)) return codigo;
  }
  throw Object.assign(new Error('No quedan códigos disponibles para esa licencia.'), { status: 409 });
}

async function crear({ idEmpresa, usuario, cuerpo }) {
  const tipo = normalizar(cuerpo.tipo);
  let nombre = normalizarNombre(cuerpo.nombre);
  const licenciaModelo = normalizarLicencia(cuerpo.licencia);
  const disciplinaModelo = licenciaModelo === 'SIN LICENCIA' ? normalizarDisciplina(cuerpo.disciplina) : 'SIN DISCIPLINA';
  const codigo = normalizar(cuerpo.codigo) || await (tipo === 'MODELO' && ['ENZO', 'CROMIC'].includes(normalizar(cuerpo.marca))
    ? sugerirCodigoModelo(idEmpresa, cuerpo)
    : sugerirCodigo(idEmpresa, tipo));
  if (!largos[tipo]) throw Object.assign(new Error('Debe indicar un tipo de maestro válido.'), { status: 400 });
  const largoValido = tipo === 'MODELO' ? codigo.length >= 1 && codigo.length <= largos[tipo] : codigo.length === largos[tipo];
  if (!/^[A-Z0-9]+$/.test(codigo) || !largoValido) {
    throw Object.assign(new Error(`El código de ${tipo} debe tener hasta ${largos[tipo]} caracteres alfanuméricos.`), { status: 400 });
  }
  const codigoExistente = await repository.buscarCodigoEnMaestro(idEmpresa, tipo, codigo);
  if (codigoExistente) {
    const estado = codigoExistente.ACTIVO ? 'activo' : 'inactivo';
    throw Object.assign(new Error(
      `El código ${codigo} ya existe en el maestro de Presea (${estado}). No puede reutilizarse porque sobrescribiría el registro existente.`
    ), { status: 409 });
  }
  if (tipo === 'MODELO' && (!normalizar(cuerpo.marca) || !normalizar(cuerpo.rubro) || !licenciaModelo || !disciplinaModelo || !normalizar(cuerpo.cProveedor))) {
    throw Object.assign(new Error('Para un modelo debe indicar marca, rubro, licencia, disciplina y proveedor.'), { status: 400 });
  }
  if (tipo === 'COLOR' && (!normalizar(cuerpo.marca) || !normalizar(cuerpo.rubro))) {
    throw Object.assign(new Error('Para exportar un color debe indicar la marca y el rubro de destino.'), { status: 400 });
  }
  let datosModulo = null;
  if (tipo === 'MODULO') {
    const rubroModulo = normalizar(cuerpo.rubro);
    const permitidos = {
      CALZADO: tallesModuloCalzado,
      INDUMENTARIA: tallesModuloIndumentaria,
      ACCESORIOS: tallesModuloAccesorios
    }[rubroModulo];
    if (!Array.isArray(permitidos)) throw Object.assign(new Error('El módulo debe corresponder a Calzado, Indumentaria o Accesorios.'), { status: 400 });
    const distribucionEntrada = cuerpo.datos?.distribucion && typeof cuerpo.datos.distribucion === 'object' ? cuerpo.datos.distribucion : {};
    const distribucion = {};
    for (const [campo, valor] of Object.entries(distribucionEntrada)) {
      if (!permitidos.includes(campo)) throw Object.assign(new Error(`El talle ${campo} no corresponde a ${rubroModulo}.`), { status: 400 });
      const cantidad = Number(valor);
      if (!Number.isInteger(cantidad) || cantidad < 0 || cantidad > 99) throw Object.assign(new Error(`La cantidad de ${etiquetasTallesModulo[campo] || campo} debe ser un entero entre 0 y 99.`), { status: 400 });
      if (cantidad > 0) distribucion[campo] = cantidad;
    }
    const camposActivos = permitidos.filter(campo => distribucion[campo] > 0);
    const pares = camposActivos.reduce((total, campo) => total + distribucion[campo], 0);
    if (!camposActivos.length || pares <= 0) throw Object.assign(new Error('Ingrese al menos un talle con cantidad mayor a cero.'), { status: 400 });
    const cantidades = camposActivos.map(campo => distribucion[campo]).join(',');
    const primerTalle = etiquetasTallesModulo[camposActivos[0]];
    const ultimoTalle = etiquetasTallesModulo[camposActivos[camposActivos.length - 1]];
    nombre = camposActivos.length === 1
      ? `${primerTalle} X ${pares} (${cantidades})`
      : `${primerTalle} AL ${ultimoTalle} X ${pares} (${cantidades})`;
    datosModulo = { rubro: rubroModulo, distribucion, pares };

    const existentes = await repository.listarModulosMaestroCompartido(idEmpresa);
    const solicitudesVigentes = await repository.listarSolicitudesModulosCompartidas(idEmpresa);
    const firma = permitidos.map(campo => Number(distribucion[campo] || 0)).join('|');
    const repetidoMaestro = existentes.find(item => permitidos.map(campo => Number(item[campo] || 0)).join('|') === firma);
    const repetidoSolicitud = solicitudesVigentes.find(item => {
      try { const datos = JSON.parse(item.DATOS_JSON || '{}'); return permitidos.map(campo => Number(datos.distribucion?.[campo] || 0)).join('|') === firma; }
      catch { return false; }
    });
    const repetido = repetidoMaestro || repetidoSolicitud;
    if (repetido) {
      const codigoExistente = normalizar(repetido.CODIGO_MODULO || repetido.CODIGO) || 'SIN CÓDIGO';
      const detalleExistente = String(
        repetido.DETALLE_MODULO || repetido.DESCRIPCION_CURVA || repetido.NOMBRE || nombre
      ).trim();
      const origen = repetidoMaestro ? 'en el maestro sincronizado de Presea' : 'en un Alta de Maestros vigente';
      throw Object.assign(new Error(
        `Ya existe ${origen} un módulo con la misma distribución de talles y cantidades: ` +
        `código ${codigoExistente}${detalleExistente ? ` — ${detalleExistente}` : ''}.`
      ), { status: 409 });
    }
  }
  if (!nombre) throw Object.assign(new Error('Debe indicar el nombre o la distribución del módulo.'), { status: 400 });
  if (['COLOR', 'MODELO'].includes(tipo)) {
    const marca = normalizar(cuerpo.marca);
    const rubro = normalizar(cuerpo.rubro);
    const duplicado = await repository.buscarNombreDuplicado({ idEmpresa, tipo, nombre, codigoExcluir: codigo, marca, rubro });
    if (duplicado) {
      throw Object.assign(new Error(mensajeNombreDuplicado(tipo, nombre, duplicado, marca, rubro)), { status: 409 });
    }
  }
  const cProveedor = tipo === 'MODELO' ? validarCodigoProveedor(cuerpo.cProveedor) : normalizar(cuerpo.cProveedor);
  const datos = tipo === 'MODELO' ? { ...(cuerpo.datos || {}), disciplina: disciplinaModelo, prefijoDisciplina: normalizar(cuerpo.prefijoDisciplina) || null } : (datosModulo || cuerpo.datos);
  if (tipo === 'MODELO') delete datos.actualizarNombre;
  return repository.crear({ idEmpresa, tipo, codigo, nombre, cProveedor, licencia: licenciaModelo, marca: normalizar(cuerpo.marca), rubro: normalizar(cuerpo.rubro), datosJson: datos ? JSON.stringify(datos) : null, usuario: usuario || 'SISTEMA' });
}

function claveColumna(valor) { return normalizar(valor).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, ''); }
function valorFila(fila, nombres) { const entradas = Object.entries(fila || {}).map(([k, v]) => [claveColumna(k), v]); for (const nombre of nombres) { const encontrado = entradas.find(([k]) => k === nombre); if (encontrado) return normalizar(encontrado[1]); } return ''; }

async function validarCodigoModeloInformado(idEmpresa, codigo) {
  if (!/^[A-Z0-9]{1,6}$/.test(codigo)) {
    throw Object.assign(new Error('El código informado debe contener de 1 a 6 caracteres alfanuméricos.'), { status: 400 });
  }
  if (await repository.buscarCodigoEnMaestro(idEmpresa, 'MODELO', codigo)) {
    throw Object.assign(new Error('El código ' + codigo + ' ya existe en el maestro de modelos.'), { status: 409 });
  }
  if ((await repository.codigosOcupados(idEmpresa, 'MODELO')).some(ocupado => normalizar(ocupado) === codigo)) {
    throw Object.assign(new Error('El código ' + codigo + ' ya está reservado.'), { status: 409 });
  }
}

async function previsualizarModelos({ idEmpresa, buffer, contexto = {}, proveedores = null }) {
  let libro;
  try { libro = XLSX.read(buffer, { type: 'buffer' }); }
  catch { throw Object.assign(new Error('El archivo no es un Excel válido.'), { status: 400 }); }
  const hoja = libro.Sheets[libro.SheetNames[0]];
  const origen = hoja ? XLSX.utils.sheet_to_json(hoja, { defval: '', raw: false }) : [];
  if (!origen.length) throw Object.assign(new Error('El template no contiene modelos para procesar.'), { status: 400 });
  if (origen.length > 500) throw Object.assign(new Error('El template admite hasta 500 modelos por carga.'), { status: 400 });
  const ocupadosLote = [];
  const nombresLote = new Set();
  const filas = [];
  const catalogoProveedores = proveedores || await maestrosRepository.buscarProveedores({ idEmpresa });
  const proveedoresPorNombre = new Map();
  for (const proveedor of catalogoProveedores) {
    const codigo = normalizar(proveedor.CODIGO);
    const nombre = normalizar(proveedor.NVA_RAZON_SOCIAL);
    if (!nombre || !/^PB[A-Z0-9]{4}$/.test(codigo)) continue;
    const coincidencias = proveedoresPorNombre.get(nombre) || [];
    coincidencias.push({ codigo, nombre: String(proveedor.NVA_RAZON_SOCIAL).trim() });
    proveedoresPorNombre.set(nombre, coincidencias);
  }
  const datosComunes = {
    marca: normalizar(contexto.marca),
    rubro: normalizar(contexto.rubro),
    licencia: normalizarLicencia(contexto.licencia) || 'SIN LICENCIA',
    prefijo: normalizar(contexto.prefijo),
    disciplina: normalizarLicencia(contexto.licencia) === 'SIN LICENCIA' ? normalizarDisciplina(contexto.disciplina) : 'SIN DISCIPLINA',
    prefijoDisciplina: normalizar(contexto.prefijoDisciplina)
  };
  if (!datosComunes.marca || !datosComunes.rubro || !datosComunes.licencia || !datosComunes.disciplina) throw Object.assign(new Error('Seleccione marca, rubro, licencia y disciplina antes de procesar el template.'), { status: 400 });
  for (let indice = 0; indice < origen.length; indice += 1) {
    const fila = origen[indice];
    const datos = {
      fila: indice + 2,
      nombre: valorFila(fila, ['NOMBRE_MODELO', 'NOMBRE', 'DESCRIPCION', 'MODELO']),
      proveedorNombre: valorFila(fila, ['PROVEEDOR', 'NOMBRE_PROVEEDOR']),
      codigoSugerido: valorFila(fila, ['CODIGO_MODELO_SUGERIDO', 'CODIGO_SUGERIDO', 'CODIGO_MODELO']),
      ...datosComunes
    };
    try {
      if (!datos.nombre) throw Object.assign(new Error('Complete el nombre del modelo.'), { status: 400 });
      datos.nombre = normalizarNombre(datos.nombre);
      const claveNombre = `${datos.marca}|${datos.rubro}|${datos.nombre}`;
      if (nombresLote.has(claveNombre)) throw Object.assign(new Error('El nombre del modelo está repetido dentro del archivo.'), { status: 409 });
      const duplicado = await repository.buscarNombreDuplicado({ idEmpresa, tipo: 'MODELO', nombre: datos.nombre, marca: datos.marca, rubro: datos.rubro });
      if (duplicado) throw Object.assign(new Error(mensajeNombreDuplicado('MODELO', datos.nombre, duplicado, datos.marca, datos.rubro)), { status: 409 });
      if (!datos.proveedorNombre) throw Object.assign(new Error('Seleccione el proveedor de la fila.'), { status: 400 });
      const coincidenciasProveedor = proveedoresPorNombre.get(datos.proveedorNombre) || [];
      if (!coincidenciasProveedor.length) throw Object.assign(new Error('El proveedor no coincide con el nombre exacto del maestro.'), { status: 400 });
      if (coincidenciasProveedor.length > 1) throw Object.assign(new Error('El nombre del proveedor está duplicado en el maestro y no permite determinar su código.'), { status: 409 });
      datos.proveedorNombre = coincidenciasProveedor[0].nombre;
      datos.cProveedor = validarCodigoProveedor(coincidenciasProveedor[0].codigo);
      const nuevaLicencia = Boolean(datos.prefijo);
      if (datos.codigoSugerido) {
        await validarCodigoModeloInformado(idEmpresa, datos.codigoSugerido);
      }
      datos.codigo = datos.codigoSugerido || await sugerirCodigoModelo(
        idEmpresa, { ...datos, nuevaLicencia, ocupadosAdicionales: ocupadosLote }, { continuarSerie: true }
      );
      if (ocupadosLote.includes(datos.codigo)) {
        throw Object.assign(new Error('El código ' + datos.codigo + ' está repetido dentro del archivo.'), { status: 409 });
      }
      datos.estado = 'LISTO';
      datos.error = '';
      ocupadosLote.push(datos.codigo);
      nombresLote.add(claveNombre);
    } catch (e) {
      datos.codigo = '';
      datos.estado = 'REVISAR';
      datos.error = e.message;
    }
    filas.push(datos);
  }
  return { filas, total: filas.length, listos: filas.filter(x => x.estado === 'LISTO').length };
}

async function generarTemplateModelos(idEmpresa) {
  const proveedores = (await maestrosRepository.buscarProveedores({ idEmpresa }))
    .map(x => ({ codigo: normalizar(x.CODIGO), nombre: String(x.NVA_RAZON_SOCIAL || '').trim() }))
    .filter(x => x.nombre && /^PB[A-Z0-9]{4}$/.test(x.codigo));
  if (!proveedores.length) throw Object.assign(new Error('No hay proveedores con código PBXXXX disponibles para generar el template.'), { status: 409 });
  const libro = new ExcelJS.Workbook();
  libro.creator = 'Productos App';
  const hoja = libro.addWorksheet('Modelos');
  hoja.columns = [
    { header: 'NOMBRE_MODELO', key: 'nombre', width: 42 },
    { header: 'PROVEEDOR', key: 'proveedor', width: 18 },
    { header: 'CODIGO_MODELO_SUGERIDO', key: 'codigoSugerido', width: 28, style: { numFmt: '@' } },
  ];
  hoja.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  hoja.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } };
  hoja.views = [{ state: 'frozen', ySplit: 1 }];
  const catalogo = libro.addWorksheet('Proveedores');
  catalogo.columns = [{ header: 'NOMBRE', key: 'nombre', width: 48 }, { header: 'CODIGO', key: 'codigo', width: 14 }];
  proveedores.forEach(x => catalogo.addRow(x));
  catalogo.state = 'veryHidden';
  const ultimaFila = proveedores.length + 1;
  for (let fila = 2; fila <= 501; fila += 1) {
    hoja.getCell(`B${fila}`).dataValidation = { type: 'list', allowBlank: false, formulae: [`Proveedores!$A$2:$A$${ultimaFila}`], showErrorMessage: true, errorTitle: 'Proveedor inválido', error: 'Seleccione el nombre exacto del proveedor.' };
  }
  return libro.xlsx.writeBuffer();
}

async function crearModelosMasivos({ idEmpresa, usuario, filas }) {
  if (!Array.isArray(filas) || !filas.length) throw Object.assign(new Error('No hay modelos para guardar.'), { status: 400 });
  if (filas.some(x => x.estado !== 'LISTO' || !x.codigo)) throw Object.assign(new Error('Hay filas pendientes de revisión.'), { status: 400 });
  const nombresLote = new Set();
  for (const fila of filas) {
    const nombre = normalizarNombre(fila.nombre);
    const marca = normalizar(fila.marca);
    const rubro = normalizar(fila.rubro);
    const claveNombre = `${marca}|${rubro}|${nombre}`;
    if (nombresLote.has(claveNombre)) throw Object.assign(new Error(`El nombre del modelo de la fila ${fila.fila || '-'} está repetido dentro del archivo.`), { status: 409 });
    nombresLote.add(claveNombre);
    const duplicado = await repository.buscarNombreDuplicado({ idEmpresa, tipo: 'MODELO', nombre, codigoExcluir: normalizar(fila.codigo), marca, rubro });
    if (duplicado) throw Object.assign(new Error(`Fila ${fila.fila || '-'}: ${mensajeNombreDuplicado('MODELO', nombre, duplicado, marca, rubro)}`), { status: 409 });
  }
  const catalogoProveedores = await maestrosRepository.buscarProveedores({ idEmpresa });
  for (const fila of filas) {
    const coincide = catalogoProveedores.some(proveedor =>
      normalizar(proveedor.NVA_RAZON_SOCIAL) === normalizar(fila.proveedorNombre) &&
      normalizar(proveedor.CODIGO) === normalizar(fila.cProveedor) &&
      /^PB[A-Z0-9]{4}$/.test(normalizar(proveedor.CODIGO))
    );
    if (!coincide) throw Object.assign(new Error(`El proveedor de la fila ${fila.fila || '-'} cambió o ya no coincide con el maestro.`), { status: 409 });
  }
  const ocupadosLote = [];
  for (const fila of filas) {
    const codigo = normalizar(fila.codigo);
    const informado = normalizar(fila.codigoSugerido);
    if (ocupadosLote.includes(codigo)) {
      throw Object.assign(new Error('El código ' + codigo + ' está repetido dentro del archivo.'), { status: 409 });
    }
    if (informado) {
      if (codigo !== informado) throw Object.assign(new Error('El código informado cambió. Procese nuevamente el template.'), { status: 409 });
      await validarCodigoModeloInformado(idEmpresa, codigo);
    } else {
      const esperado = await sugerirCodigoModelo(idEmpresa, { ...fila, nuevaLicencia: Boolean(fila.prefijo), ocupadosAdicionales: ocupadosLote }, { continuarSerie: true });
      if (codigo !== esperado) throw Object.assign(new Error('El código de la fila ' + (fila.fila || '-') + ' cambió. Procese nuevamente el template.'), { status: 409 });
      if (await repository.buscarCodigoEnMaestro(idEmpresa, 'MODELO', codigo)) {
        throw Object.assign(new Error('El código ' + codigo + ' ya existe en el maestro de modelos.'), { status: 409 });
      }
    }
    ocupadosLote.push(codigo);
  }
  const registros = [];
  for (const fila of filas) registros.push(await crear({ idEmpresa, usuario, cuerpo: { tipo: 'MODELO', codigo: fila.codigo, nombre: fila.nombre, cProveedor: fila.cProveedor, licencia: fila.licencia, marca: fila.marca, rubro: fila.rubro, disciplina: fila.disciplina, prefijoDisciplina: fila.prefijoDisciplina } }));
  return registros;
}

function generarExcelVistaPreviaModelos(filas) {
  if (!Array.isArray(filas) || !filas.length) throw Object.assign(new Error('No hay una vista previa para descargar.'), { status: 400 });
  const datos = filas.map(fila => ({
    FILA_ORIGINAL: fila.fila || '',
    CODIGO_ASIGNADO: normalizar(fila.codigo),
    NOMBRE_MODELO: normalizar(fila.nombre),
    MARCA: normalizar(fila.marca),
    RUBRO: normalizar(fila.rubro),
    LICENCIA: normalizarLicencia(fila.licencia),
    DISCIPLINA: normalizarDisciplina(fila.disciplina),
    PROVEEDOR: String(fila.proveedorNombre || '').trim(),
    CODIGO_PROVEEDOR: normalizar(fila.cProveedor),
    ESTADO: normalizar(fila.estado),
    OBSERVACION: String(fila.error || '').trim()
  }));
  const hoja = XLSX.utils.json_to_sheet(datos);
  hoja['!cols'] = [
    { wch: 14 }, { wch: 18 }, { wch: 42 }, { wch: 18 }, { wch: 18 },
    { wch: 24 }, { wch: 38 }, { wch: 18 }, { wch: 12 }, { wch: 48 }
  ];
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, 'Modelos asignados');
  return XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
}

const definicionesDbi = {
  COLOR: { archivo: 'TBL_COLORES.DBI', campos: [{ nombre: 'CODIGO', tipo: 'C', largo: 2 }, { nombre: 'DET_COLOR', tipo: 'C', largo: 30 }], map: x => ({ CODIGO: x.CODIGO, DET_COLOR: x.NOMBRE }) },
  MODELO: {
    archivo: 'TBL_MODELOS.DBI',
    campos: [
      { nombre: 'COD_MODELO', tipo: 'C', largo: 6 },
      { nombre: 'MODELO', tipo: 'C', largo: 50 },
      { nombre: 'C_PROVEEDO', tipo: 'C', largo: 6 },
      { nombre: 'LICENCIA', tipo: 'C', largo: 20 },
      { nombre: 'MARCA', tipo: 'C', largo: 20 },
      { nombre: 'RUBRO', tipo: 'C', largo: 20 }
    ],
    map: x => ({
      COD_MODELO: x.CODIGO,
      MODELO: x.NOMBRE,
      C_PROVEEDO: validarCodigoProveedor(x.C_PROVEEDO),
      LICENCIA: normalizarLicencia(x.LICENCIA) === 'SIN LICENCIA' ? '' : normalizar(x.LICENCIA),
      MARCA: x.MARCA,
      RUBRO: x.RUBRO
    })
  },
  MODULO: {
    archivo: 'TALLES_MODULOS.DBI',
    campos: [
      { nombre: 'CODIGO', tipo: 'C', largo: 2 }, { nombre: 'NOMBRE', tipo: 'C', largo: 50 },
      ...['_3M','_6M','_9M','_12M','T17','T18','T19','T20','T21','T22','T23','T24','T25','T26','T27','T28','T29','T30','T31','T32','T33','T34','T35','T36','T37','T38','T39','T40','T41','T42','T43','T44','T45'].map(nombre => ({ nombre, tipo: 'N', largo: 2 })),
      { nombre: 'PARES', tipo: 'N', largo: 2 },
      ...['T46','T47','T48','T49','T50','T16','T15'].map(nombre => ({ nombre, tipo: 'N', largo: 2 })),
      ...['T100','T105','T110','T90','T95'].map(nombre => ({ nombre, tipo: 'N', largo: 3 })),
      ...['USAH10','USAH105','USAH11','USAH115','USAH12','USAH125','USAH13','USAH135','USAH14','USAH145','USAH15','USAM5','USAM55','USAM6','USAM65','USAM7','USAM75','USAM8','USAM85','USAM9','USAM95','USAH155','USAM4','USAM45','USAM10','T01','T02','T03','T04','T05','T06','T07','T08','T85','T10','T12','T14','T_2XL','T_3XL','T_L','T_M','T_S','T_XL','T_XS','T385','T395','T405','T415','T425','T435','T445','T455'].map(nombre => ({ nombre, tipo: 'N', largo: 2 })),
      { nombre: 'TALLE_COMP', tipo: 'L', largo: 1 }
    ],
    map: x => {
      const datos = JSON.parse(x.DATOS_JSON || '{}');
      const cantidadesVacias = Object.fromEntries(definicionesDbi.MODULO.campos.filter(campo => campo.tipo === 'N').map(campo => [campo.nombre, 0]));
      return { CODIGO: x.CODIGO, NOMBRE: x.NOMBRE, ...cantidadesVacias, ...Object.fromEntries([...tallesModuloCalzado, ...tallesModuloIndumentaria, ...tallesModuloAccesorios].map(campo => [campo, Number(datos.distribucion?.[campo] || 0)])), PARES: Number(datos.pares || 0), TALLE_COMP: false };
    }
  }
};

function segmentoRutaMaestro(valor, campo) {
  const segmento = normalizar(valor).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '_');
  if (!/^[A-Z0-9_]+$/.test(segmento)) throw Object.assign(new Error(`El ${campo} no permite resolver una carpeta FTP segura.`), { status: 409 });
  return segmento;
}

function claveDestinoMaestro(marca, licencia, rubro) {
  const licenciaNormalizada = normalizarLicencia(licencia);
  const aliases = { SL: 'SAN_LORENZO', 'SAN LORENZO': 'SAN_LORENZO', VS: 'VELEZ_SARSFIELD', VELEZ: 'VELEZ_SARSFIELD', 'VELEZ SARSFIELD': 'VELEZ_SARSFIELD', 'VÉLEZ': 'VELEZ_SARSFIELD', 'VÉLEZ SARSFIELD': 'VELEZ_SARSFIELD', TA: 'TALLERES' };
  const claveLicencia = licenciaNormalizada === 'SIN LICENCIA' ? 'SIN_LICENCIA' : (aliases[licenciaNormalizada] || segmentoRutaMaestro(licenciaNormalizada, 'licencia'));
  return `${segmentoRutaMaestro(marca, 'marca')}|${claveLicencia}|${segmentoRutaMaestro(rubro, 'rubro')}`;
}

function errorDestinoFaltante(registro, licencia) {
  const destino = { marca: normalizar(registro.MARCA), rubro: normalizar(registro.RUBRO), licencia };
  return Object.assign(new Error(`Exportación bloqueada: no existe una ruta FTP activa para marca ${destino.marca}, rubro ${destino.rubro} y licencia ${licencia}.`), { status: 409, destino });
}

function agruparArchivosMaestros(registros, rutaEmpresa, destinosConfigurados = null) {
  const grupos = new Map();
  const destinos = destinosConfigurados === null ? null : new Map(destinosConfigurados.map(destino => [
    claveDestinoMaestro(destino.MARCA, destino.LICENCIA, destino.RUBRO), resolverRutaDestinoMaestros(destino.RUTA_DESTINO)
  ]));
  for (const registro of registros) {
    const tipo = normalizar(registro.TIPO);
    if (!definicionesDbi[tipo]) throw new Error(`Tipo de maestro no admitido: ${tipo}.`);
    let ruta = rutaEmpresa;
    if (tipo === 'COLOR') {
      const marca = segmentoRutaMaestro(registro.MARCA, 'marca');
      const rubro = segmentoRutaMaestro(registro.RUBRO, 'rubro');
      if (destinos) {
        const clave = claveDestinoMaestro(marca, 'SIN LICENCIA', rubro);
        ruta = destinos.get(clave);
        if (!ruta) throw errorDestinoFaltante(registro, 'SIN LICENCIA');
      } else {
        ruta += `/${marca}/${rubro}`;
      }
    } else if (tipo === 'MODELO' || tipo === 'MODULO') {
      const marca = segmentoRutaMaestro(registro.MARCA, 'marca');
      const rubro = segmentoRutaMaestro(registro.RUBRO, 'rubro');
      const licencia = normalizarLicencia(registro.LICENCIA);
      if (destinos) {
        const clave = claveDestinoMaestro(marca, tipo === 'MODELO' ? licencia : 'SIN LICENCIA', rubro);
        ruta = destinos.get(clave);
        if (!ruta) throw errorDestinoFaltante(registro, tipo === 'MODELO' ? licencia : 'SIN LICENCIA');
      } else {
        const aliases = { SL: 'SAN_LORENZO', VS: 'VELEZ_SARSFIELD', TA: 'TALLERES', VELEZ: 'VELEZ_SARSFIELD' };
        ruta += `/${marca}`;
        if (tipo === 'MODELO' && licencia && licencia !== 'SIN LICENCIA') ruta += `/LICENCIAS/${aliases[licencia] || segmentoRutaMaestro(licencia, 'licencia')}`;
        ruta += `/${rubro}`;
      }
    }
    const clave = `${tipo}|${ruta}`;
    if (!grupos.has(clave)) grupos.set(clave, { tipo, ruta, filas: [] });
    grupos.get(clave).filas.push(registro);
  }
  const orden = { COLOR: 0, MODULO: 1, MODELO: 2 };
  return [...grupos.values()].sort((a, b) => orden[a.tipo] - orden[b.tipo] || a.ruta.localeCompare(b.ruta));
}

const enviosMaestrosEnCurso = new Set();

async function enviarPresea({ idEmpresa, usuario, idActualizacion }) {
  const empresa = String(idEmpresa);
  if (enviosMaestrosEnCurso.has(empresa)) {
    throw Object.assign(new Error('Ya hay un envío de maestros en curso para esta empresa.'), { status: 409 });
  }
  enviosMaestrosEnCurso.add(empresa);
  try {
    return await enviarPendientesMaestros({ idEmpresa, usuario, idActualizacion });
  } finally {
    enviosMaestrosEnCurso.delete(empresa);
  }
}

function esActualizacionNombre(registro) {
  if (registro.TIPO !== 'MODELO') return false;
  try { return JSON.parse(registro.DATOS_JSON || '{}')?.actualizarNombre === true; }
  catch { return false; }
}

async function editarNombreModelo({ idEmpresa, id, nombre, rubro, cProveedor, usuario, acceso }) {
  const nuevo = normalizarNombre(nombre);
  if (!nuevo || nuevo.length > 50) throw Object.assign(new Error('Ingresá un nombre de hasta 50 caracteres para el DBI de Presea.'), { status: 400 });
  const registro = (await listar(idEmpresa, usuario, acceso)).find(r => Number(r.ID_ALTA_MAESTRO) === id && r.TIPO === 'MODELO');
  if (!registro) throw Object.assign(new Error('La solicitud no está disponible.'), { status: 404 });
  const nuevoRubro = normalizar(rubro ?? registro.RUBRO);
  const proveedor = validarCodigoProveedor(cProveedor ?? registro.C_PROVEEDO);
  const proveedores = await maestrosRepository.buscarProveedores({ idEmpresa });
  if (!proveedores.some(p => normalizar(p.CODIGO) === proveedor)) {
    throw Object.assign(new Error('Seleccioná un proveedor activo del maestro.'), { status: 400 });
  }
  const rubrosPermitidos = await require('./maestros.service').obtenerRubros({ idEmpresa, acceso });
  if (!rubrosPermitidos.some(r => normalizar(r.DETALLE_RUBRO) === nuevoRubro)) {
    throw Object.assign(new Error('Seleccioná un rubro activo habilitado para tu usuario.'), { status: 403 });
  }
  const duplicado = await repository.buscarNombreDuplicado({ idEmpresa, tipo: 'MODELO', nombre: nuevo,
    codigoExcluir: registro.CODIGO, marca: registro.MARCA, rubro: nuevoRubro });
  if (duplicado) throw Object.assign(new Error('Ya existe otro modelo con ese nombre en la marca y rubro.'), { status: 409 });
  const empresa = String(idEmpresa);
  if (enviosMaestrosEnCurso.has(empresa)) {
    throw Object.assign(new Error('Ya hay un envío de maestros en curso para esta empresa.'), { status: 409 });
  }
  enviosMaestrosEnCurso.add(empresa);
  try {
    if (!await repository.editarNombreModelo(idEmpresa, id, nuevo, nuevoRubro, proveedor, usuario)) {
      throw Object.assign(new Error('El modelo tiene productos asociados o su estado no admite cambios.'), { status: 409 });
    }
  } finally {
    enviosMaestrosEnCurso.delete(empresa);
  }
}

async function enviarPendientesMaestros({ idEmpresa, usuario, idActualizacion }) {
  await repository.conciliarModelosRegistrados(idEmpresa, usuario || 'SISTEMA');
  const datos = await repository.obtenerPendientesYConfiguracion(idEmpresa);
  if (datos.enviadosSinConfirmar?.CANTIDAD > 0) {
    const { CANTIDAD, PRIMER_ID } = datos.enviadosSinConfirmar;
    throw Object.assign(new Error(
      `Hay ${CANTIDAD} solicitud(es) enviadas a Presea sin confirmar (primera: ID ${PRIMER_ID}). Actualizá los maestros y esperá a que figuren registradas antes de exportar otro lote de esta empresa.`
    ), { status: 409 });
  }
  datos.registros = datos.registros.filter(r => idActualizacion
    ? Number(r.ID_ALTA_MAESTRO) === idActualizacion && esActualizacionNombre(r)
    : !esActualizacionNombre(r));
  const rutaDestino = resolverRutaDestinoMaestros(datos.rutaDestino);
  if (!rutaDestino) throw Object.assign(new Error('La empresa no tiene configurada la carpeta FTP de Altas de Maestros.'), { status: 409 });
  if (!datos.registros.length) throw Object.assign(new Error('No hay solicitudes pendientes para enviar.'), { status: 409 });
  for (const registro of datos.registros) {
    const existente = await repository.buscarCodigoEnMaestro(idEmpresa, normalizar(registro.TIPO), normalizar(registro.CODIGO));
    if (idActualizacion) {
      if (!existente?.ACTIVO || !await repository.puedeReenviarNombre(idEmpresa, idActualizacion)) {
        throw Object.assign(new Error('El modelo dejó de estar activo o ya tiene productos asociados.'), { status: 409 });
      }
    } else if (existente) {
      const estado = existente.ACTIVO ? 'activo' : 'inactivo';
      throw Object.assign(new Error(
        `No se enviaron los DBI: el código ${normalizar(registro.CODIGO)} de ${normalizar(registro.TIPO)} ya existe en Presea (${estado}) y podría ser sobrescrito. Genere la solicitud con un código libre.`
      ), { status: 409 });
    }
  }
  const carpetaLocal = path.join(process.env.EXPORT_PATH || path.join(process.cwd(), 'salidas'), 'altas-maestros', String(idEmpresa));
  fs.mkdirSync(carpetaLocal, { recursive: true });
  const archivos = [];
  const grupos = agruparArchivosMaestros(datos.registros, rutaDestino, datos.destinos);
  for (const { tipo, ruta } of grupos) {
    const nombre = definicionesDbi[tipo].archivo;
    if (await ftpService.existeArchivo(ruta, nombre)) {
      throw Object.assign(new Error(`Todavía hay un DBI pendiente en ${ruta}/${nombre}. Esperá a que Presea retire ese archivo antes de volver a exportar.`), { status: 409 });
    }
  }
  for (const { tipo, ruta, filas } of grupos) {
    const def = definicionesDbi[tipo];
    const carpetaGrupo = path.join(carpetaLocal, ...ruta.split('/').filter(Boolean));
    fs.mkdirSync(carpetaGrupo, { recursive: true });
    const destinoLocal = path.join(carpetaGrupo, def.archivo);
    escribirDBFGenerico(destinoLocal, filas.map(def.map), def.campos);
    try {
      const resultadoFTP = await ftpService.subirArchivo(destinoLocal, def.archivo, def.archivo, ruta, { impedirSobrescritura: true });
      const archivo = { nombre: def.archivo, registros: filas.length, ruta: resultadoFTP.rutaRemota || `${ruta}/${def.archivo}` };
      await repository.marcarEnviados(idEmpresa, filas.map(x => x.ID_ALTA_MAESTRO), [archivo], usuario || 'SISTEMA');
      archivos.push(archivo);
    } catch (error) {
      error.message = `No se completó el envío de ${ruta}/${def.archivo}. ${archivos.length} archivo(s) anteriores enviados y registrados. ${error.message}`;
      throw error;
    }
  }
  return { archivos, registros: datos.registros.length, rutaDestino };
}


async function listarReglasEan(idEmpresa) {
  const [reglas, configuracion] = await Promise.all([
    repository.listarReglasEan(idEmpresa),
    repository.obtenerConfiguracionEanEmpresa(idEmpresa),
  ]);
  return { reglas, configuracion };
}
async function guardarConfiguracionEanEmpresa({ idEmpresa, usuario, cuerpo }) {
  if (typeof cuerpo.requiereEan !== 'boolean') throw new Error('Debe indicar si la empresa requiere gestión de EAN.');
  return repository.guardarConfiguracionEanEmpresa({ idEmpresa, requiereEan: cuerpo.requiereEan, usuario: usuario || 'SISTEMA' });
}
async function guardarReglaEan({ idEmpresa, usuario, cuerpo }) {
  const marca = normalizar(cuerpo.marca), rubro = normalizar(cuerpo.rubro);
  const licencia = normalizarLicencia(cuerpo.licencia) === 'SIN LICENCIA' ? '' : normalizar(cuerpo.licencia);
  if (!marca || !rubro) throw new Error('Debe seleccionar marca y rubro.');
  return repository.guardarReglaEan({ idEmpresa, marca, rubro, licencia, requiereEan: cuerpo.requiereEan !== false, usuario: usuario || 'SISTEMA' });
}
async function eliminarReglaEan({ idEmpresa, idRegla, usuario }) {
  const registro = await repository.eliminarReglaEan(idEmpresa, Number(idRegla), usuario || 'SISTEMA');
  if (!registro) throw new Error('La regla no existe o ya fue eliminada.');
  return registro;
}

function etiquetasTallesModuloExport(campo) { return etiquetasTallesModulo[campo] || campo; }

module.exports = { editarNombreModelo, esActualizacionNombre, listar, eliminarPendiente, sugerirCodigo, sugerirCodigoModelo, sugerirPorMarcaYRubro, crear, previsualizarModelos, crearModelosMasivos, generarTemplateModelos, generarExcelVistaPreviaModelos, codigoBase36, enviarPresea, definicionesDbi, resolverRutaDestinoMaestros, tallesModuloCalzado, tallesModuloIndumentaria, etiquetasTallesModuloExport, listarReglasEan, guardarConfiguracionEanEmpresa, guardarReglaEan, eliminarReglaEan, agruparArchivosMaestros, claveDestinoMaestro };
