const repository =
  require('../repositories/maestros.repository');
const XLSX = require('xlsx');
const { datosCodigoAlfa } = require('./reordenAlta.service');
const bajas = require('../repositories/desactivacionProductos.repository');
const { obtenerEstadosProdbase, estadoProductoProdbase } = require('./prodbasePresea.service');
const { conciliarBajasProductos } = require('./conciliacionBajasProductos.service');


function codigoPermitido(lista, campo, codigo) {

  return lista.some(
    item =>
      String(item[campo] ?? '').trim() ===
      String(codigo ?? '').trim()
  );
}


function alcancePermiteValor(lista, campos, valor) {

  const objetivo =
    String(valor ?? '')
      .trim()
      .toUpperCase();

  if (!objetivo) {
    return true;
  }

  return (lista || []).some(
    item =>
      campos.some(
        campo =>
          String(item?.[campo] ?? '')
            .trim()
            .toUpperCase() ===
          objetivo
      )
  );
}


function validarMarca(acceso, marca) {

  if (
    !marca ||
    acceso.todasMarcas
  ) {
    return;
  }

  /*
   * El frontend puede enviar CODIGO_MARCA o DETALLE_MARCA.
   * MAESTRO_MODELOS también puede guardar MARCA_MODELO en
   * cualquiera de esos dos formatos. Por eso la autorización
   * debe aceptar ambos valores del alcance del usuario.
   */
  if (
    !alcancePermiteValor(
      acceso.marcas || [],
      [
        'codigoMarca',
        'detalleMarca',
        'CODIGO_MARCA',
        'DETALLE_MARCA'
      ],
      marca
    )
  ) {
    const error =
      new Error(
        'No tiene permisos para utilizar esa marca.'
      );
    error.status = 403;
    throw error;
  }
}


function validarRubro(acceso, rubro) {

  if (
    !rubro ||
    acceso.todosRubros
  ) {
    return;
  }

  /* Mismo criterio: el filtro puede llegar por código o detalle. */
  if (
    !alcancePermiteValor(
      acceso.rubros || [],
      [
        'codigoRubro',
        'detalleRubro',
        'CODIGO_RUBRO',
        'DETALLE_RUBRO'
      ],
      rubro
    )
  ) {
    const error =
      new Error(
        'No tiene permisos para utilizar ese rubro.'
      );
    error.status = 403;
    throw error;
  }
}


function normalizarLicencia(valor) {

  const normalizado =
    String(valor ?? '')
      .trim()
      .toUpperCase();

  /*
   * En el maestro de modelos, una licencia inexistente puede llegar
   * como NULL/'' o mediante el valor técnico __SIN_LICENCIA__.
   * En seguridad, en cambio, el scope se guarda como SIN LICENCIA.
   * Los tres casos representan exactamente el mismo alcance.
   */
  if (
    !normalizado ||
    normalizado === '__SIN_LICENCIA__' ||
    normalizado === 'SIN LICENCIA'
  ) {
    return 'SIN LICENCIA';
  }

  return normalizado;
}


function licenciaPermitida(
  acceso,
  licencia
) {

  if (acceso.todasLicencias) {
    return true;
  }

  const objetivo =
    normalizarLicencia(licencia);

  return (acceso.licencias || [])
    .some(
      item =>
        normalizarLicencia(item) ===
        objetivo
    );
}


function filtrarMarcas(datos, acceso) {

  if (acceso.todasMarcas) {
    return datos;
  }

  const permitidas =
    new Set(
      (acceso.marcas || [])
        .map(
          item =>
            String(item.codigoMarca).trim()
        )
    );

  return datos.filter(
    item =>
      permitidas.has(
        String(item.CODIGO_MARCA).trim()
      )
  );
}


function filtrarRubros(datos, acceso) {

  if (acceso.todosRubros) {
    return datos;
  }

  const permitidos =
    new Set(
      (acceso.rubros || [])
        .map(
          item =>
            String(item.codigoRubro).trim()
        )
    );

  return datos.filter(
    item =>
      permitidos.has(
        String(item.CODIGO_RUBRO).trim()
      )
  );
}


async function simple(
  idEmpresa,
  tabla,
  columnas,
  orden
) {

  return repository.obtenerMaestroSimple({
    tabla,
    columnas,
    orden,
    idEmpresa
  });
}


async function obtenerAnos({ idEmpresa }) {
  return simple(
    idEmpresa,
    'MAESTRO_ANOS',
    ['CODIGO_ANO', 'DETALLE_ANO'],
    'DETALLE_ANO'
  );
}


async function obtenerMarcas({
  idEmpresa,
  acceso
}) {

  const datos =
    await simple(
      idEmpresa,
      'MAESTRO_MARCAS',
      [
        'CODIGO_MARCA',
        'DETALLE_MARCA',
        'OBSERVACION'
      ],
      'DETALLE_MARCA'
    );

  return filtrarMarcas(
    datos,
    acceso
  );
}


async function obtenerRubros({
  idEmpresa,
  acceso
}) {

  const datos =
    await simple(
      idEmpresa,
      'MAESTRO_RUBROS',
      [
        'CODIGO_RUBRO',
        'DETALLE_RUBRO'
      ],
      'DETALLE_RUBRO'
    );

  return filtrarRubros(
    datos,
    acceso
  );
}


async function obtenerTemporadas({ idEmpresa }) {
  return simple(
    idEmpresa,
    'MAESTRO_TEMPORADAS',
    ['CODIGO_TEMPORADA', 'DETALLE_TEMPORADA'],
    'CODIGO_TEMPORADA'
  );
}


async function obtenerColores({ idEmpresa }) {
  const registros = await simple(
    idEmpresa,
    'MAESTRO_COLORES',
    ['CODIGO_COLOR', 'DETALLE_COLOR'],
    'DETALLE_COLOR'
  );
  return require('./maestrosPendientes.service').combinar(registros, idEmpresa, 'COLOR');
}


async function obtenerGrupos({ idEmpresa }) {
  return simple(
    idEmpresa,
    'MAESTRO_GRUPOS',
    ['CODIGO_GRUPO', 'DETALLE_GRUPO'],
    'DETALLE_GRUPO'
  );
}


async function obtenerSubgrupos({ idEmpresa }) {
  return simple(
    idEmpresa,
    'MAESTRO_SUBGRUPOS',
    ['CODIGO_SUBGRUPO', 'DETALLE_SUBGRUPO'],
    'DETALLE_SUBGRUPO'
  );
}


async function obtenerLineas({ idEmpresa }) {
  return simple(
    idEmpresa,
    'MAESTRO_LINEA',
    ['CODIGO_LINEA', 'DETALLE_LINEA'],
    'DETALLE_LINEA'
  );
}


async function obtenerDeportes({ idEmpresa }) {
  return simple(
    idEmpresa,
    'MAESTRO_DEPORTES',
    ['CODIGO_DEPORTE', 'DETALLE_DEPORTE'],
    'DETALLE_DEPORTE'
  );
}


async function obtenerEdades({ idEmpresa }) {
  return simple(
    idEmpresa,
    'MAESTRO_EDADES',
    ['CODIGO_EDAD', 'DETALLE_EDAD'],
    'CODIGO_EDAD'
  );
}


async function obtenerSexo({ idEmpresa }) {
  return simple(
    idEmpresa,
    'MAESTRO_SEXO',
    ['SEXO'],
    'SEXO'
  );
}


async function obtenerClasificaciones({ idEmpresa }) {
  return simple(
    idEmpresa,
    'MAESTRO_CLASIFICACION',
    [
      'CODIGO_CLASIFICACION',
      'DETALLE_CLASIFICACION'
    ],
    'CODIGO_CLASIFICACION'
  );
}


async function obtenerPaises({ idEmpresa }) {
  return simple(
    idEmpresa,
    'MAESTRO_PAISES',
    ['CODIGO_PAIS', 'DETALLE_PAIS', 'PAIS_EAN'],
    'DETALLE_PAIS'
  );
}


async function obtenerOrigenes({ idEmpresa }) {
  return simple(
    idEmpresa,
    'MAESTRO_ORIGENES',
    ['CODIGO_ORIGEN', 'DETALLE_ORIGEN'],
    'CODIGO_ORIGEN'
  );
}


function valorPermitido(
  lista,
  campos,
  valor
) {

  const objetivo =
    String(valor ?? '')
      .trim()
      .toUpperCase();

  return (lista || []).some(
    item =>
      campos.some(
        campo =>
          String(item[campo] ?? '')
            .trim()
            .toUpperCase() ===
          objetivo
      )
  );
}


async function obtenerProveedores({
  idEmpresa,
  acceso,
  rubro = null,
  marca = null
}) {

  /*
   * MAESTRO_PROVEEDORES es GLOBAL.
   *
   * La habilitación real se obtiene desde:
   *
   * EMPRESAS_MARCAS
   *        |
   * EMPRESAS_MARCAS_PROVEEDORES
   *        |
   * MAESTRO_PROVEEDORES
   *
   * Nunca se usa MAESTRO_PROVEEDORES.ID_EMPRESA
   * para autorizar o seleccionar proveedores.
   */

  let codigoMarca =
    marca
      ? String(marca).trim()
      : null;


  if (codigoMarca) {

    if (
      !acceso.todasMarcas &&
      !valorPermitido(
        acceso.marcas,
        [
          'codigoMarca',
          'detalleMarca'
        ],
        codigoMarca
      )
    ) {

      const error =
        new Error(
          'No tiene permisos para consultar proveedores de esa marca.'
        );

      error.status = 403;
      throw error;
    }

  } else if (
    !acceso.todasMarcas &&
    (acceso.marcas || []).length === 1
  ) {

    /*
     * Caso Fabricio:
     * una sola marca habilitada.
     *
     * No hace falta que el frontend envíe marca.
     */

    codigoMarca =
      String(
        acceso.marcas[0].codigoMarca
      ).trim();
  }


  if (
    rubro &&
    !acceso.todosRubros &&
    !valorPermitido(
      acceso.rubros,
      [
        'codigoRubro',
        'detalleRubro'
      ],
      rubro
    )
  ) {

    const error =
      new Error(
        'No tiene permisos para consultar proveedores de ese rubro.'
      );

    error.status = 403;
    throw error;
  }


  /*
   * Si el usuario tiene varias marcas restringidas y no
   * especificó una, consultamos únicamente sus marcas permitidas.
   */

  if (
    !codigoMarca &&
    !acceso.todasMarcas
  ) {

    const codigos =
      [
        ...new Set(
          (acceso.marcas || [])
            .map(
              item =>
                String(
                  item.codigoMarca ?? ''
                ).trim()
            )
            .filter(Boolean)
        )
      ];

    const acumulados = [];

    for (
      const codigoMarcaPermitida
      of codigos
    ) {

      const datos =
        await repository.buscarProveedores({
          idEmpresa,
          rubro,
          codigoMarca:
            codigoMarcaPermitida
        });

      acumulados.push(
        ...datos
      );
    }


    const unicos =
      new Map();

    for (const proveedor of acumulados) {
      unicos.set(
        String(proveedor.CODIGO),
        proveedor
      );
    }

    return [
      ...unicos.values()
    ].sort(
      (a, b) =>
        String(
          a.NVA_RAZON_SOCIAL || ''
        ).localeCompare(
          String(
            b.NVA_RAZON_SOCIAL || ''
          ),
          'es'
        )
    );
  }


  return repository.buscarProveedores({
    idEmpresa,
    rubro,
    codigoMarca
  });
}


async function obtenerTalles({ idEmpresa }) {
  return simple(
    idEmpresa,
    'MAESTRO_TALLES',
    ['CODIGO_TALLE', 'DETALLE_TALLE'],
    'DETALLE_TALLE'
  );
}


async function buscarModelos({
  idEmpresa,
  acceso,
  marca,
  rubro,
  texto,
  licencia,
  sinLimite = false
}) {

  validarMarca(
    acceso,
    marca
  );

  /*
   * En MODELOS, MARCA_MODELO y RUBRO_MODELO pueden contener
   * el detalle en lugar del código. El filtro principal de
   * seguridad sigue siendo ID_EMPRESA; el alcance se vuelve a
   * controlar sobre los resultados.
   */

  const datosSinPendientes =
    await repository.buscarModelos({
      idEmpresa,
      marca,
      rubro,
      texto,
      licencia,
      sinLimite
    });

  const norm = v => String(v ?? '').trim().toUpperCase();
  const datos = await require('./maestrosPendientes.service').combinar(datosSinPendientes, idEmpresa, 'MODELO', s =>
    (!marca || norm(s.MARCA) === norm(marca)) && (!rubro || norm(s.RUBRO) === norm(rubro)) &&
    (!texto || norm(`${s.CODIGO} ${s.NOMBRE}`).includes(norm(texto))) &&
    (!licencia || normalizarLicencia(s.LICENCIA) === normalizarLicencia(licencia)));

  return datos.filter(
    item => {

      if (
        !acceso.todasMarcas &&
        !(acceso.marcas || [])
          .some(
            m =>
              [
                m.codigoMarca,
                m.detalleMarca
              ]
              .map(v => String(v || '').trim().toUpperCase())
              .includes(
                String(item.MARCA_MODELO || '')
                  .trim()
                  .toUpperCase()
              )
          )
      ) {
        return false;
      }

      if (
        !acceso.todosRubros &&
        !(acceso.rubros || [])
          .some(
            r =>
              [
                r.codigoRubro,
                r.detalleRubro
              ]
              .map(v => String(v || '').trim().toUpperCase())
              .includes(
                String(item.RUBRO_MODELO || '')
                  .trim()
                  .toUpperCase()
              )
          )
      ) {
        return false;
      }

      return licenciaPermitida(
        acceso,
        item.LICENCIA
      );
    }
  );
}

async function consultarModelos({ idEmpresa, acceso }) {
  const [modelos, proveedores] = await Promise.all([
    buscarModelos({ idEmpresa, acceso, marca: null, rubro: null, texto: null, licencia: null, sinLimite: true }),
    repository.buscarProveedores({ idEmpresa })
  ]);
  const clave = valor => String(valor ?? '').trim().toUpperCase();
  const porCodigo = new Map(proveedores.map(p => [clave(p.CODIGO), p]));
  const porPresea = new Map();
  for (const p of proveedores) {
    const codigo = clave(p.PRESEA);
    if (codigo) porPresea.set(codigo, porPresea.has(codigo) ? null : p);
  }
  return modelos.map(modelo => {
    const codigo = clave(modelo.C_PROVEEDO);
    const proveedor = porCodigo.get(codigo) || porPresea.get(codigo);
    return { ...modelo, CODIGO_PROVEEDOR: proveedor?.CODIGO || codigo, DETALLE_PROVEEDOR: proveedor?.NVA_RAZON_SOCIAL || '' };
  });
}

async function completarProductosHistoricos(idEmpresa, productos) {
  if (productos.every(item => item.ID_ALTA)) return productos;
  const [modelos, marcas, temporadas, colores, curvas, rubros, modulosStock] = await Promise.all([
    repository.buscarModelos({ idEmpresa, sinLimite: true }),
    simple(idEmpresa, 'MAESTRO_MARCAS', ['CODIGO_MARCA', 'DETALLE_MARCA'], 'CODIGO_MARCA'),
    obtenerTemporadas({ idEmpresa }),
    simple(idEmpresa, 'MAESTRO_COLORES', ['CODIGO_COLOR', 'DETALLE_COLOR'], 'CODIGO_COLOR'),
    repository.obtenerTallesModulosConsulta(idEmpresa),
    simple(idEmpresa, 'MAESTRO_RUBROS', ['CODIGO_RUBRO', 'DETALLE_RUBRO'], 'CODIGO_RUBRO'),
    Number(idEmpresa) === 1
      ? require('./productosErpSync.service').obtenerModulosStockVicbor()
      : new Map(),
  ]);
  const normalizar = valor => String(valor ?? '').trim().toUpperCase();
  const porCodigo = (filas, campo) => new Map(filas.map(fila => [normalizar(fila[campo]), fila]));
  const curvaPorCodigo = porCodigo(curvas, 'CODIGO_MODULO');
  const temporadaPorCodigo = porCodigo(temporadas, 'CODIGO_TEMPORADA');
  const colorPorCodigo = porCodigo(colores, 'CODIGO_COLOR');
  const marcaPorNombre = porCodigo(marcas, 'DETALLE_MARCA');
  const marcaPorCodigo = porCodigo(marcas, 'CODIGO_MARCA');
  const rubroPorCodigo = porCodigo(rubros, 'CODIGO_RUBRO');
  const modelosPorRubro = new Map();
  for (const modelo of modelos) {
    const clave = [normalizar(modelo.CODIGO_MODELO), normalizar(modelo.RUBRO_MODELO)].join('|');
    if (!modelosPorRubro.has(clave)) modelosPorRubro.set(clave, modelo);
    else modelosPorRubro.set(clave, null);
  }
  return productos.map(item => {
    if (item.ID_ALTA) return item;
    const alfa = normalizar(item.CODIGO_ALFA);
    if (!/^(?:\d{4}[A-Z0-9]{11}|\d{4}MT\d{3}\d[A-Z0-9]{4})$/.test(alfa)) return item;
    const datos = datosCodigoAlfa(alfa);
    const curvaStock = modulosStock.get(`${alfa}|${normalizar(item.CODIGO_ERP)}`)?.curva;
    const codigoCurva = normalizar(curvaStock || datos.curva);
    const esModulo = Boolean(curvaStock) || /^[03456789]$/.test(datos.clasificacion);
    const esSuelto = !esModulo && /^[12]$/.test(datos.clasificacion);
    if (!esModulo && !esSuelto) return item;
    const rubroMaestro = rubroPorCodigo.get(datos.rubro);
    const rubro = normalizar(rubroMaestro?.DETALLE_RUBRO || item.DETALLE_RUBRO);
    const modelo = modelosPorRubro.get(`${datos.modeloCrudo}|${rubro}`) ||
      modelosPorRubro.get(`${datos.modeloAlternativo}|${rubro}`);
    const marca = marcaPorNombre.get(normalizar(modelo?.MARCA_MODELO)) ||
      marcaPorCodigo.get(normalizar(modelo?.MARCA_MODELO));
    const curva = esModulo ? curvaPorCodigo.get(codigoCurva) : null;
    const detalleCurva = curva?.DETALLE_MODULO || codigoCurva;
    return {
      ...item,
      TIPO_PRODUCTO: esModulo ? 'MODULO' : 'PAR_SUELTO',
      TIPO_PRODUCTO_DETALLE: esModulo ? 'MODULO' : datos.clasificacion === '1' ? 'PRIMERA' : 'SEGUNDA',
      CODIGO_MODELO: modelo?.CODIGO_MODELO || datos.modeloCrudo,
      DETALLE_MODELO: modelo?.DETALLE_MODELO,
      CODIGO_MARCA: marca?.CODIGO_MARCA,
      DETALLE_MARCA: marca?.DETALLE_MARCA,
      CODIGO_RUBRO: rubroMaestro?.CODIGO_RUBRO || item.CODIGO_RUBRO,
      DETALLE_RUBRO: rubroMaestro?.DETALLE_RUBRO || item.DETALLE_RUBRO,
      LICENCIA: modelo?.LICENCIA,
      CODIGO_COLOR: datos.color,
      DETALLE_COLOR: colorPorCodigo.get(datos.color)?.DETALLE_COLOR,
      CODIGO_ANO: datos.ano,
      CODIGO_TEMPORADA: datos.temporada,
      DETALLE_TEMPORADA: temporadaPorCodigo.get(datos.temporada)?.DETALLE_TEMPORADA,
      CODIGO_MODULO: esModulo ? codigoCurva : null,
      DETALLE_MODULO: esModulo ? detalleCurva : null,
      CODIGO_TALLE: esSuelto ? datos.curva : null,
      TALLE_MODULO: detalleCurva,
    };
  });
}

async function consultarProductos({ idEmpresa, acceso, incluirBajas = false, codigoAlfa = null }) {
  const datos = await completarProductosHistoricos(idEmpresa, await repository.consultarProductos(idEmpresa, codigoAlfa));
  const permitidos = datos.filter(item => {
    const marcaPermitida = acceso.todasMarcas ||
      alcancePermiteValor(acceso.marcas || [], ['codigoMarca', 'detalleMarca', 'CODIGO_MARCA', 'DETALLE_MARCA'], item.CODIGO_MARCA) ||
      alcancePermiteValor(acceso.marcas || [], ['codigoMarca', 'detalleMarca', 'CODIGO_MARCA', 'DETALLE_MARCA'], item.DETALLE_MARCA);
    const rubroPermitido = acceso.todosRubros ||
      alcancePermiteValor(acceso.rubros || [], ['codigoRubro', 'detalleRubro', 'CODIGO_RUBRO', 'DETALLE_RUBRO'], item.CODIGO_RUBRO) ||
      alcancePermiteValor(acceso.rubros || [], ['codigoRubro', 'detalleRubro', 'CODIGO_RUBRO', 'DETALLE_RUBRO'], item.DETALLE_RUBRO);
    return marcaPermitida && rubroPermitido && licenciaPermitida(acceso, item.LICENCIA);
  });

  const estadosProdbase = incluirBajas ? await obtenerEstadosProdbase(acceso) : null;
  if (estadosProdbase) await conciliarBajasProductos(idEmpresa, datos, estadosProdbase);
  const [pendientes, confirmados] = incluirBajas ? await Promise.all([
    bajas.listarProductosConBajaPendiente(idEmpresa),
    bajas.listarProductosConProdbaseConfirmado(idEmpresa),
  ]) : [[], []];
  const pendientesPorCodigo = new Map(pendientes.map(fila => [fila.CODIGO_ALFA, fila.ACTIVACION === 'true']));
  const prodbasePorCodigo = new Map(confirmados.map(fila => [fila.CODIGO_ALFA, fila.FECHA]));
  return permitidos.map(producto => {
    const codigoAlfa = String(producto.CODIGO_ALFA || '').trim().toUpperCase();
    const bajaPendiente = pendientesPorCodigo.get(codigoAlfa) === false;
    const activacionPendiente = pendientesPorCodigo.get(codigoAlfa) === true;
    const item = incluirBajas ? {
      ...producto,
      BAJA_PENDIENTE: bajaPendiente,
      ACTIVACION_PENDIENTE: activacionPendiente,
      PRODBASE_INHABILITADO: estadoProductoProdbase(estadosProdbase, producto),
      PRODBASE_BAJA_CONFIRMADA: bajaPendiente || activacionPendiente ? null : prodbasePorCodigo.get(codigoAlfa) || null,
    } : producto;
    const tieneClaveImagen = item.CODIGO_ANO && item.CODIGO_TEMPORADA && item.CODIGO_MODELO && item.CODIGO_COLOR;
    if (!tieneClaveImagen) return { ...item, URL_IMAGEN: null };
    if (!item.ID_ALTA) {
      const consulta = new URLSearchParams({ idEmpresa: String(idEmpresa), codigoAlfa });
      return { ...item, URL_IMAGEN: item.DETALLE_MARCA ? '/api/maestros/consulta/productos/imagen-historica?' + consulta : null };
    }
    const parametros = new URLSearchParams({
      idAlta: String(item.ID_ALTA),
      ano: String(item.CODIGO_ANO),
      temporada: String(item.CODIGO_TEMPORADA),
      modelo: String(item.CODIGO_MODELO),
      color: String(item.CODIGO_COLOR)
    });
    return { ...item, URL_IMAGEN: `/api/imagenes/archivo?${parametros.toString()}` };
  });
}


async function obtenerLicenciasModelos({
  idEmpresa,
  acceso,
  marca,
  rubro,
  incluirOtrosRubros = false
}) {

  const datos =
    await repository.buscarLicenciasModelos({
      idEmpresa,
      marca,
      rubro,
      incluirOtrosRubros: incluirOtrosRubros && Boolean(marca && rubro)
    });

  const modelosDisponibles = await buscarModelos({ idEmpresa, acceso, marca, rubro, sinLimite: true });
  for (const modelo of modelosDisponibles.filter(m => m.PENDIENTE_MAESTRO)) {
    const licencia = normalizarLicencia(modelo.LICENCIA);
    if (!datos.some(l => normalizarLicencia(l.CODIGO_LICENCIA) === licencia)) datos.push({ CODIGO_LICENCIA: licencia, DETALLE_LICENCIA: licencia });
  }

  if (acceso.todasLicencias) {
    return datos;
  }

  return datos.filter(
    item =>
      licenciaPermitida(
        acceso,
        item.CODIGO_LICENCIA
      )
  );
}


/* ============================================================
   DESCRIPCION VISUAL CURVA
   ============================================================ */

const mapaTalles = {
  T01: '01', T02: '02', T03: '03', T04: '04',
  T05: '05', T06: '06', T07: '07', T08: '08',
  T10: '10', T12: '12', T14: '14', T15: '15',
  T16: '16', T17: '17', T18: '18', T19: '19',
  T20: '20', T21: '21', T22: '22', T23: '23',
  T24: '24', T25: '25', T26: '26', T27: '27',
  T28: '28', T29: '29', T30: '30', T31: '31',
  T32: '32', T33: '33', T34: '34', T35: '35',
  T36: '36', T37: '37', T38: '38', T385: '38.5',
  T39: '39', T395: '39.5', T40: '40', T405: '40.5',
  T41: '41', T415: '41.5', T42: '42', T425: '42.5',
  T43: '43', T435: '43.5', T44: '44', T445: '44.5',
  T45: '45', T455: '45.5', T46: '46', T47: '47',
  T48: '48', T49: '49', T50: '50',
  T_XS: 'XS', T_S: 'S', T_M: 'M', T_L: 'L',
  T_XL: 'XL', T_2XL: '2XL', T_3XL: '3XL'
};


function generarDescripcionCurva(modulo) {

  const talles = [];

  for (
    const [columna, talle]
    of Object.entries(mapaTalles)
  ) {

    const cantidad =
      Number(modulo[columna] || 0);

    if (cantidad > 0) {
      talles.push({
        talle,
        cantidad
      });
    }
  }

  if (talles.length === 0) {
    return (
      `Sin distribución / ` +
      `(PARES ${modulo.PARES})`
    );
  }

  const primero =
    talles[0].talle;

  const ultimo =
    talles[talles.length - 1].talle;

  const distribucion =
    talles
      .map(
        item =>
          `${item.talle}:${item.cantidad}`
      )
      .join(' | ');

  return (
    `(${primero}-${ultimo}) / ` +
    `${distribucion} / ` +
    `(PARES ${modulo.PARES})`
  );
}


async function obtenerTallesModulos({ idEmpresa }) {

  const registros =
    await repository.obtenerTallesModulos(
      idEmpresa
    );

  const disponibles = await require('./maestrosPendientes.service').combinar(registros, idEmpresa, 'MODULO');
  return disponibles.map(
    modulo => ({
      ...modulo,
      DESCRIPCION_CURVA:
        generarDescripcionCurva(modulo)
    })
  );
}

async function obtenerTallesModulosConsulta({ idEmpresa }) {
  const registros = await repository.obtenerTallesModulosConsulta(idEmpresa);
  return registros.map(modulo => ({ ...modulo, DESCRIPCION_CURVA: generarDescripcionCurva(modulo) }));
}

function exportarConsultaMaestros(tipoEntrada, filasEntrada) {
  const tipo = String(tipoEntrada || '').trim().toUpperCase();
  const campos = {
    MODELOS: ['CODIGO_MODELO','DETALLE_MODELO','MARCA_MODELO','RUBRO_MODELO','LICENCIA','CODIGO_PROVEEDOR','DETALLE_PROVEEDOR'],
    COLORES: ['CODIGO_COLOR','DETALLE_COLOR'],
    MODULOS: ['CODIGO_MODULO','DETALLE_MODULO','DESCRIPCION_CURVA','PARES','ES_CONSISTENTE','OBSERVACION'],
    DISCIPLINAS: ['CODIGO_DEPORTE','DETALLE_DEPORTE'],
    PROVEEDORES: ['CODIGO','NVA_RAZON_SOCIAL','PRESEA','RUBRO'],
    PRODUCTOS: ['CODIGO_ALFA','CODIGO_ERP','CODIGO_EAN','TIPO_PRODUCTO','TIPO_PRODUCTO_DETALLE','C_ESTADIO','ESTADO_PRODUCTO','GENERADO_AUTOMATICO','DETALLE_PRODUCTO','CODIGO_MODELO','DETALLE_MODELO','CODIGO_COLOR','DETALLE_COLOR','TALLE_MODULO','DETALLE_MARCA','DETALLE_RUBRO','LICENCIA','CODIGO_ALTA','ESTADO_ALTA','FECHA_CARGA','FECHA_ACTUALIZACION','FECHA_ULTIMA_SYNC']
  }[tipo];
  if (!campos) throw Object.assign(new Error('Tipo de maestro inválido.'), { status: 400 });
  const origen = Array.isArray(filasEntrada) ? filasEntrada.slice(0, 50000) : [];
  if (!origen.length) throw Object.assign(new Error('No hay registros para exportar.'), { status: 400 });
  const filas = origen.map(item => Object.fromEntries(campos.map(campo => [campo, item?.[campo] ?? ''])));
  const hoja = XLSX.utils.json_to_sheet(filas, { header: campos });
  hoja['!cols'] = campos.map(campo => ({ wch: campo.includes('DESCRIP') ? 48 : 20 }));
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, hoja, tipo.slice(0, 31));
  return XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' });
}


module.exports = {
  obtenerAnos,
  obtenerMarcas,
  obtenerRubros,
  obtenerTemporadas,
  obtenerColores,
  obtenerGrupos,
  obtenerSubgrupos,
  obtenerLineas,
  obtenerDeportes,
  obtenerEdades,
  obtenerSexo,
  obtenerClasificaciones,
  obtenerPaises,
  obtenerOrigenes,
  obtenerProveedores,
  obtenerTalles,
  obtenerTallesModulos,
  obtenerTallesModulosConsulta,
  exportarConsultaMaestros,
  buscarModelos,
  consultarModelos,
  consultarProductos,
  obtenerLicenciasModelos,
  validarMarca,
  validarRubro,
  licenciaPermitida
};
