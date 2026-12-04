const pagina = document.getElementById('paginaProductosAlta');
const ID_ALTA = Number(pagina.dataset.idAlta);
let altaActual = null;
let colores = [];
let modelos = [];
let modelosFiltrados = [];
let timerBusquedaModelo = null;
let secuenciaBusquedaModelo = 0;
let modulos = [];
let modulosFiltrados = [];
let codigosModulosSeleccionados = [];
let zonaImagenPegadoActiva = null;
let tallesParSuelto = [];
let clasificacionesMaestro = [];
let familiasSeleccionadas = new Set();
let contextoUsuarioActual = null;
let puedeUsarTallesMixtos = false;
let distribucionTallesMixtos = new Map();

const columnasTallesModuloMixto = [
  ['T01','01'],['T02','02'],['T03','03'],['T04','04'],['T05','05'],['T06','06'],['T07','07'],['T08','08'],
  ['T10','10'],['T12','12'],['T14','14'],['T15','15'],['T16','16'],['T17','17'],['T18','18'],['T19','19'],
  ['T20','20'],['T21','21'],['T22','22'],['T23','23'],['T24','24'],['T25','25'],['T26','26'],['T27','27'],['T28','28'],['T29','29'],
  ['T30','30'],['T31','31'],['T32','32'],['T33','33'],['T34','34'],['T35','35'],['T36','36'],['T37','37'],['T38','38'],['T385','38.5'],['T39','39'],['T395','39.5'],
  ['T40','40'],['T405','40.5'],['T41','41'],['T415','41.5'],['T42','42'],['T425','42.5'],['T43','43'],['T435','43.5'],['T44','44'],['T445','44.5'],['T45','45'],['T455','45.5'],
  ['T46','46'],['T47','47'],['T48','48'],['T49','49'],['T50','50'],['T_XS','XS'],['T_S','S'],['T_M','M'],['T_L','L'],['T_XL','XL'],['T_2XL','2XL'],['T_3XL','3XL']
];

document.addEventListener('DOMContentLoaded', iniciar);
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('formDesdeModulo');
  if (!form) return;
  const confirmar = document.getElementById('confirmarDesdeModulo');
  const resultado = document.getElementById('resultadoDesdeModulo');
  let vista = null;
  form.addEventListener('input', () => {
    vista = null;
    confirmar.disabled = true;
    resultado.replaceChildren();
  });
  async function ejecutar(datos, guardar) {
    const campos = [...form.elements];
    campos.forEach(campo => { campo.disabled = true; });
    try {
      const { datos: respuesta } = await apiJson(`/api/altas/${ID_ALTA}/desde-modulo`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...datos, confirmar: guardar })
      });
      if (guardar) {
        vista = null;
        form.reset();
        resultado.textContent = 'Productos agregados al borrador.';
        await cargarAlta();
      } else {
        vista = respuesta.productos.length ? datos : null;
        const lista = document.createElement('ul');
        for (const p of respuesta.productos) {
          const fila = document.createElement('li');
          const estado = p.ESTADO_VALIDACION === 'EXISTE_ERP' ? 'Ya existe en Presea' : 'Nuevo';
          fila.textContent = `${p.CODIGO_ALFA} · ${p.DETALLE_PRODUCTO} · ${estado}`;
          lista.append(fila);
        }
        resultado.replaceChildren(document.createTextNode(
          `${respuesta.productos.length} renglones · ${respuesta.omitidos.length} omitidos`
        ), lista);
      }
    } catch (e) {
      vista = null;
      resultado.textContent = e.message;
    } finally {
      campos.forEach(campo => { campo.disabled = false; });
      confirmar.disabled = !vista;
    }
  }
  form.addEventListener('submit', evento => {
    evento.preventDefault();
    vista = null;
    ejecutar(Object.fromEntries(new FormData(form)), false);
  });
  confirmar.addEventListener('click', () => {
    if (vista) ejecutar(vista, true);
  });
});

async function iniciar() {
  try {
    await cargarAlta();
    await cargarUsuarioAutenticado();
    configurarTipoProducto();
    await cargarMaestros();
    configurarEventos();
  } catch (error) {
    mostrarAlerta(error.message, 'danger');
  }
}


async function cargarUsuarioAutenticado() {
  const input = document.getElementById('usuarioProducto');
  if (!input) return;

  let usuario = '';

  try {
    const response = await fetch('/api/auth/me');
    const data = await response.json();

    if (response.ok && data?.autenticado && data?.usuario) {
      const contexto = data.usuario;
      contextoUsuarioActual = contexto;

      const idEmpresa = obtenerIdEmpresaContextoAlta();
      const acceso = (contexto.empresas || []).find(item => Number(item.idEmpresa) === Number(idEmpresa));
      puedeUsarTallesMixtos = Boolean(contexto.superAdmin || acceso?.puedeUsarTallesMixtos);

      usuario = String(
        contexto.nombre ??
        contexto.NOMBRE ??
        contexto.nombreCompleto ??
        contexto.NOMBRE_COMPLETO ??
        contexto.displayName ??
        contexto.DISPLAY_NAME ??
        contexto.usuario ??
        contexto.USUARIO ??
        contexto.nombreUsuario ??
        contexto.NOMBRE_USUARIO ??
        ''
      ).trim();
    }
  } catch {
    // Si la sesión no puede consultarse, usamos el creador del Alta
    // como respaldo visual. El backend mantiene sus propias validaciones.
  }

  if (!usuario) {
    usuario = String(
      altaActual?.USUARIO_CREACION ??
      altaActual?.usuarioCreacion ??
      ''
    ).trim();
  }

  input.value = usuario;
  input.readOnly = true;
  actualizarDisponibilidadTallesMixtos();
}

function obtenerIdEmpresaContextoAlta() {
  const idDesdeAlta = Number(
    altaActual?.ID_EMPRESA ??
    altaActual?.idEmpresa ??
    0
  );

  if (Number.isInteger(idDesdeAlta) && idDesdeAlta > 0) {
    return idDesdeAlta;
  }

  const idGuardado = Number(
    sessionStorage.getItem('app.idEmpresa') ||
    sessionStorage.getItem('pedidos.idEmpresa') ||
    0
  );

  return Number.isInteger(idGuardado) && idGuardado > 0
    ? idGuardado
    : null;
}

function opcionesConEmpresa(opciones = {}) {
  const idEmpresa = obtenerIdEmpresaContextoAlta();
  const headers = new Headers(opciones.headers || {});

  if (idEmpresa) {
    headers.set('x-id-empresa', String(idEmpresa));
  }

  return {
    ...opciones,
    headers
  };
}

async function apiJson(url, opciones = {}) {
  const response = await fetch(
    url,
    opcionesConEmpresa(opciones)
  );
  let data = null;
  try { data = await response.json(); } catch {}
  if (!response.ok) throw new Error(data?.mensaje || `Error HTTP ${response.status} en ${url}`);
  return data;
}

function extraerDatos(data) {
  if (Array.isArray(data)) return data;
  if (data && Object.prototype.hasOwnProperty.call(data, 'datos')) return data.datos;
  if (data && Object.prototype.hasOwnProperty.call(data, 'resultado')) return data.resultado;
  if (data && Object.prototype.hasOwnProperty.call(data, 'data')) return data.data;
  return data;
}

async function obtenerListado(urls) {
  let ultimoError = null;
  for (const url of urls) {
    try {
      const lista = extraerDatos(await apiJson(url));
      if (Array.isArray(lista)) return lista;
      ultimoError = new Error(`La respuesta de ${url} no contiene un listado.`);
    } catch (error) {
      ultimoError = error;
    }
  }
  throw ultimoError || new Error('No se pudo obtener el maestro.');
}

async function cargarAlta() {
  altaActual = extraerDatos(await apiJson(`/api/altas/${ID_ALTA}`));
  if (!altaActual || typeof altaActual !== 'object') throw new Error('No se pudo interpretar la cabecera del alta.');
  pintarCabecera();
  pintarDetalle();
  actualizarControlesEstado();
  actualizarLicenciaAlta();
}

function pintarCabecera() {
  document.getElementById('infoIdAlta').textContent = altaActual.ID_ALTA ?? ID_ALTA;
  document.getElementById('codigoAltaCabecera').textContent = altaActual.CODIGO_ALTA ?? '-';
  const badgeEstadoAlta = document.getElementById('estadoAltaCabecera');
  badgeEstadoAlta.textContent = altaActual.ESTADO ?? '-';
  aplicarClaseEstadoAlta(badgeEstadoAlta, altaActual.ESTADO);
  document.getElementById('infoMarca').textContent = altaActual.DETALLE_MARCA ?? altaActual.CODIGO_MARCA ?? '-';
  document.getElementById('infoRubro').textContent = altaActual.DETALLE_RUBRO ?? altaActual.CODIGO_RUBRO ?? '-';
  document.getElementById('infoTipo').textContent = altaActual.TIPO_PRODUCTO ?? '-';
  document.getElementById('infoAno').textContent = altaActual.CODIGO_ANO ?? '-';
  document.getElementById('infoTemporada').textContent = altaActual.DETALLE_TEMPORADA ?? altaActual.CODIGO_TEMPORADA ?? '-';
  document.getElementById('estadoLote').textContent = altaActual.ESTADO ?? '-';
}


function aplicarClaseEstadoAlta(elemento, estado) {
  if (!elemento) return;

  const valor = String(estado || '').trim().toUpperCase();

  elemento.className = 'badge rounded-pill px-3 py-2';

  const clases = {
    BORRADOR: 'text-bg-secondary',
    VALIDADO: 'text-bg-info',
    EXPORTADO: 'text-bg-primary',
    PARCIAL_ERP: 'text-bg-warning',
    GENERADO_OK_EN_ERP: 'text-bg-success',
    SIN_NOVEDADES_ERP: 'badge-sin-novedades-erp',
    ANULADO: 'text-bg-danger'
  };

  elemento.classList.add(
    clases[valor] || 'text-bg-secondary'
  );
}

function normalizarTipo(valor) {
  return String(valor || '').trim().toUpperCase().replace(/\s+/g, '_').replace(/-+/g, '_');
}

function configurarTipoProducto() {
  const tipo = normalizarTipo(altaActual?.TIPO_PRODUCTO);

  const clas = document.getElementById('contenedorClasificacion');
  const mod = document.getElementById('contenedorModulo');
  const talle = document.getElementById('contenedorTalle');

  const codigoClasificacion =
    document.getElementById('codigoClasificacion');
  const codigoModulo =
    document.getElementById('codigoModulo');
  const codigoTalle =
    document.getElementById('codigoTalle');

  if (tipo === 'MODULO') {
    clas?.classList.remove('d-none');
    mod?.classList.remove('d-none');
    talle?.classList.add('d-none');

    if (codigoClasificacion) {
      codigoClasificacion.required = true;
    }

    if (codigoModulo) {
      codigoModulo.required = true;
    }

    if (codigoTalle) {
      codigoTalle.required = false;
    }

    return;
  }

  clas?.classList.add('d-none');
  mod?.classList.add('d-none');
  talle?.classList.remove('d-none');

  if (codigoClasificacion) {
    codigoClasificacion.required = false;
  }

  if (codigoModulo) {
    codigoModulo.required = false;
  }

  if (codigoTalle) {
    codigoTalle.required = true;
  }
}

async function cargarMaestros() {
  const marca = encodeURIComponent(altaActual.CODIGO_MARCA || '');
  const rubro = encodeURIComponent(altaActual.CODIGO_RUBRO || '');
  const detalleMarca = encodeURIComponent(altaActual.DETALLE_MARCA || '');
  const detalleRubro = encodeURIComponent(altaActual.DETALLE_RUBRO || '');

  const [
    listaModelos, listaLicencias, proveedores, grupos, subgrupos, lineas, deportes,
    listaColores, edades, sexos, paises, clasificaciones
  ] = await Promise.all([
    obtenerListado([
      `/api/maestros/modelos?marca=${detalleMarca}&rubro=${detalleRubro}`,
      `/api/maestros/modelos?codigoMarca=${marca}&codigoRubro=${rubro}`,
      `/api/maestros/modelos?marca=${marca}&rubro=${rubro}`
    ]),
    obtenerListado([
      `/api/maestros/licencias-modelos?marca=${detalleMarca}&rubro=${detalleRubro}`
    ]),
    obtenerListado([
      `/api/maestros/proveedores?marca=${marca}`
    ]),
    obtenerListado(['/api/maestros/grupos']),
    obtenerListado(['/api/maestros/subgrupos']),
    obtenerListado(['/api/maestros/lineas', '/api/maestros/linea']),
    obtenerListado(['/api/maestros/deportes']),
    obtenerListado(['/api/maestros/colores']),
    obtenerListado(['/api/maestros/edades']),
    obtenerListado(['/api/maestros/sexos', '/api/maestros/sexo']),
    obtenerListado(['/api/maestros/paises']),
    obtenerListado(['/api/maestros/clasificaciones', '/api/maestros/clasificacion'])
  ]);

  modelos = Array.isArray(listaModelos)
    ? listaModelos.slice()
    : [];

  modelos.sort(
    (a, b) => {
      const modeloA = formatearModelo(a);
      const modeloB = formatearModelo(b);

      const comparacionNombre =
        modeloA.detalle.localeCompare(
          modeloB.detalle,
          'es',
          {
            sensitivity: 'base',
            numeric: true
          }
        );

      if (comparacionNombre !== 0) {
        return comparacionNombre;
      }

      return modeloA.codigo.localeCompare(
        modeloB.codigo,
        'es',
        {
          sensitivity: 'base',
          numeric: true
        }
      );
    }
  );

  modelosFiltrados = modelos.slice();

  pintarModelos(modelosFiltrados);

  cargarLicenciasModelos(listaLicencias);
  actualizarLicenciaAlta();

  inicializarBuscadorMaestro({
    clave: 'Proveedor',
    lista: proveedores,
    campoCodigo: ['CODIGO', 'codigo', 'CODIGO_PROVEEDOR', 'codigoProveedor'],
    campoDetalle: ['NVA_RAZON_SOCIAL', 'nvaRazonSocial', 'DETALLE_PROVEEDOR', 'detalleProveedor']
  });

  inicializarBuscadorMaestro({
    clave: 'Grupo',
    lista: grupos,
    campoCodigo: ['CODIGO_GRUPO', 'codigoGrupo'],
    campoDetalle: ['DETALLE_GRUPO', 'detalleGrupo']
  });

  inicializarBuscadorMaestro({
    clave: 'Subgrupo',
    lista: subgrupos,
    campoCodigo: ['CODIGO_SUBGRUPO', 'codigoSubgrupo'],
    campoDetalle: ['DETALLE_SUBGRUPO', 'detalleSubgrupo']
  });

  inicializarBuscadorMaestro({
    clave: 'Linea',
    lista: lineas,
    campoCodigo: ['CODIGO_LINEA', 'codigoLinea'],
    campoDetalle: ['DETALLE_LINEA', 'detalleLinea']
  });

  inicializarBuscadorMaestro({
    clave: 'Deporte',
    lista: deportes,
    campoCodigo: ['CODIGO_DEPORTE', 'codigoDeporte'],
    campoDetalle: ['DETALLE_DEPORTE', 'detalleDeporte']
  });

  inicializarBuscadorMaestro({
    clave: 'Edad',
    lista: edades,
    campoCodigo: ['CODIGO_EDAD', 'codigoEdad'],
    campoDetalle: ['DETALLE_EDAD', 'detalleEdad']
  });

  cargarSexo(sexos);

  inicializarBuscadorMaestro({
    clave: 'Pais',
    lista: paises,
    campoCodigo: ['CODIGO_PAIS', 'codigoPais'],
    campoDetalle: ['DETALLE_PAIS', 'detallePais']
  });
  clasificacionesMaestro =
    Array.isArray(clasificaciones)
      ? clasificaciones.slice()
      : [];

  cargarClasificaciones(clasificacionesMaestro);

  colores = listaColores;
  pintarColores(colores);
  if ([...modelos, ...colores].some(fila => fila.PENDIENTE_MAESTRO)) {
    mostrarAlerta('Hay modelos o colores pendientes de registrar en Presea. Podés usarlos para cargar el alta, pero su DBI no podrá enviarse hasta que existan activos en los maestros sincronizados.', 'warning');
  }

  if (normalizarTipo(altaActual.TIPO_PRODUCTO) === 'MODULO') {
    modulos = await obtenerListado([
      '/api/maestros/talles-modulos',
      '/api/maestros/talles_modulos',
      '/api/maestros/modulos'
    ]);

    modulos = Array.isArray(modulos)
      ? modulos.slice()
      : [];

    modulos.sort(compararModulos);
    modulosFiltrados = modulos.slice();
    pintarModulos(modulosFiltrados);
    if (modulos.some(fila => fila.PENDIENTE_MAESTRO)) mostrarAlerta('Hay curvas pendientes de registrar en Presea. La carga está permitida; el envío del DBI se bloqueará hasta que los maestros estén sincronizados.', 'warning');
  } else {
    const talles = await obtenerListado([
      '/api/maestros/talles'
    ]);

    const tallesFiltrados =
      filtrarTallesParSueltoPorRubro(
        talles,
        altaActual.DETALLE_RUBRO ??
        altaActual.detalleRubro ??
        altaActual.CODIGO_RUBRO ??
        altaActual.codigoRubro
      );

    tallesParSuelto = tallesFiltrados;
    pintarTallesParSuelto();
  }
}


function normalizarBusqueda(valor) {
  return String(valor || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase();
}

function formatearModelo(fila) {
  const codigo =
    obtenerCampo(
      fila,
      ['CODIGO_MODELO', 'codigoModelo']
    ) ?? '';

  const detalle =
    obtenerCampo(
      fila,
      ['DETALLE_MODELO', 'detalleModelo']
    ) ?? '';

  const licencia =
    obtenerCampo(
      fila,
      ['LICENCIA', 'licencia']
    ) ?? '';

  const codigoProveedor =
    obtenerCampo(
      fila,
      ['C_PROVEEDO', 'cProveedo', 'CODIGO_PROVEEDOR', 'codigoProveedor']
    ) ?? '';

  return {
    codigo: String(codigo).trim(),
    detalle: String(detalle).trim(),
    licencia: String(licencia).trim(),
    codigoProveedor: String(codigoProveedor).trim()
  };
}


function resaltarCoincidencia(texto, busqueda) {
  const original =
    String(texto || '');

  const criterio =
    String(busqueda || '').trim();

  if (!criterio) {
    return escapar(original);
  }

  const normalOriginal =
    normalizarBusqueda(original);

  const normalCriterio =
    normalizarBusqueda(criterio);

  const posicion =
    normalOriginal.indexOf(normalCriterio);

  if (posicion < 0) {
    return escapar(original);
  }

  const antes =
    original.slice(0, posicion);

  const coincidencia =
    original.slice(
      posicion,
      posicion + criterio.length
    );

  const despues =
    original.slice(
      posicion + criterio.length
    );

  return (
    escapar(antes) +
    '<mark class="alta-model-match">' +
    escapar(coincidencia) +
    '</mark>' +
    escapar(despues)
  );
}

function pintarModelos(lista) {
  const contenedor =
    document.getElementById('listaModelos');

  if (!contenedor) return;

  contenedor.innerHTML = '';

  if (!Array.isArray(lista) || lista.length === 0) {
    contenedor.innerHTML = `
      <div class="alta-model-empty">
        No se encontraron modelos con ese criterio.
      </div>`;
    return;
  }

  // Para no convertir el DOM en una lista enorme,
  // mostramos como máximo 80 coincidencias.
  const visibles =
    lista.slice(0, 60);

  const busquedaActual =
    document.getElementById('buscarModelo')?.value ?? '';

  for (const fila of visibles) {
    const modelo =
      formatearModelo(fila);

    if (!modelo.codigo) continue;

    const boton =
      document.createElement('button');

    boton.type = 'button';
    boton.className = 'alta-model-item';
    boton.dataset.codigoModelo = modelo.codigo;

    boton.innerHTML = `
      <div class="alta-model-code">
        ${resaltarCoincidencia(modelo.codigo, busquedaActual)}
      </div>
      <div class="alta-model-main">
        <div class="alta-model-name">
          ${resaltarCoincidencia(modelo.detalle || modelo.codigo, busquedaActual)}
          ${fila.PENDIENTE_MAESTRO ? '<span class="badge text-bg-warning">PENDIENTE EN PRESEA</span>' : ''}
        </div>
        ${
          modelo.licencia
            ? `<div class="alta-model-license">${resaltarCoincidencia(modelo.licencia, busquedaActual)}</div>`
            : ''
        }
      </div>`;

    boton.addEventListener(
      'click',
      () => seleccionarModelo(fila)
    );

    contenedor.appendChild(boton);
  }

  if (lista.length > visibles.length) {
    const aviso =
      document.createElement('div');

    aviso.className =
      'alta-model-more';

    aviso.textContent =
      `Mostrando ${visibles.length} de ${lista.length}. ` +
      'Escribí para acotar la búsqueda.';

    contenedor.appendChild(aviso);
  }
}

function cargarLicenciasModelos(lista) {
  const select =
    document.getElementById('licenciaModelo');

  if (!select) return;

  select.innerHTML =
    '<option value="">Todas las licencias</option>';

  for (const fila of (Array.isArray(lista) ? lista : [])) {
    const codigo =
      fila.CODIGO_LICENCIA ??
      fila.codigoLicencia ??
      fila.LICENCIA ??
      fila.licencia ??
      '';

    const detalle =
      fila.DETALLE_LICENCIA ??
      fila.detalleLicencia ??
      codigo;

    if (!String(codigo).trim()) continue;

    const option =
      document.createElement('option');

    option.value =
      String(codigo).trim();

    option.textContent =
      String(detalle || codigo).trim();

    select.appendChild(option);
  }
}


function obtenerLicenciaModeloSeleccionada() {
  return String(
    document
      .getElementById('licenciaModelo')
      ?.value || ''
  ).trim();
}


function obtenerLicenciaAltaDesdeDetalle() {
  const detalle =
    Array.isArray(altaActual?.detalle)
      ? altaActual.detalle
      : (
          Array.isArray(altaActual?.DETALLE)
            ? altaActual.DETALLE
            : []
        );

  if (!detalle.length) {
    return null;
  }

  const licencias =
    [
      ...new Set(
        detalle.map(item => {
          const valor =
            String(
              item.LICENCIA ??
              item.licencia ??
              ''
            ).trim();

          return valor ||
            '__SIN_LICENCIA__';
        })
      )
    ];

  if (licencias.length !== 1) {
    return '__INCONSISTENTE__';
  }

  return licencias[0];
}


function actualizarLicenciaAlta() {
  const select =
    document.getElementById(
      'licenciaModelo'
    );

  if (!select) return;

  const licenciaAlta =
    obtenerLicenciaAltaDesdeDetalle();

  if (!licenciaAlta) {
    select.disabled = false;
    select.value = '';
    select.title =
      'La licencia quedará definida al agregar el primer producto.';
    return;
  }

  if (licenciaAlta === '__INCONSISTENTE__') {
    select.disabled = true;
    select.title =
      'El Alta contiene más de una licencia y debe corregirse.';

    return;
  }

  const valorSelect =
    licenciaAlta === '__SIN_LICENCIA__'
      ? '__SIN_LICENCIA__'
      : licenciaAlta;

  const existeOpcion =
    [...select.options]
      .some(
        option =>
          option.value === valorSelect
      );

  if (existeOpcion) {
    select.value =
      valorSelect;
  }

  select.disabled = true;
  select.title =
    'La licencia quedó definida por los productos de esta Alta.';

  const hiddenModelo =
    document.getElementById(
      'codigoModelo'
    );

  const buscadorModelo =
    document.getElementById(
      'buscarModelo'
    );

  const panelModelo =
    document.getElementById(
      'modeloSeleccionado'
    );

  const listaModelos =
    document.getElementById(
      'listaModelos'
    );

  /*
   * Después de generar una familia, cargarAlta() actualiza el detalle.
   * Si el usuario ya había elegido un modelo, lo conservamos fijado para
   * facilitar nuevas combinaciones. Sólo el botón "Cambiar" lo libera.
   */
  const modeloYaSeleccionado =
    Boolean(
      String(
        hiddenModelo?.value || ''
      ).trim()
    );

  if (modeloYaSeleccionado) {
    panelModelo?.classList.remove(
      'd-none'
    );
    buscadorModelo?.classList.add(
      'd-none'
    );
    listaModelos?.classList.add(
      'd-none'
    );
    return;
  }

  if (hiddenModelo) {
    hiddenModelo.value = '';
  }

  if (buscadorModelo) {
    buscadorModelo.value = '';
    buscadorModelo.classList.remove(
      'd-none'
    );
  }

  panelModelo?.classList.add(
    'd-none'
  );

  listaModelos?.classList.remove(
    'd-none'
  );

  clearTimeout(
    timerBusquedaModelo
  );

  buscarModelosEnServidor('');
}


function cambiarLicenciaModelo() {
  const select =
    document.getElementById(
      'licenciaModelo'
    );

  if (select?.disabled) {
    return;
  }

  const hidden =
    document.getElementById('codigoModelo');

  const buscador =
    document.getElementById('buscarModelo');

  const panel =
    document.getElementById('modeloSeleccionado');

  const lista =
    document.getElementById('listaModelos');

  if (hidden) hidden.value = '';

  if (buscador) {
    buscador.value = '';
    buscador.classList.remove('d-none');
  }

  panel?.classList.add('d-none');
  lista?.classList.remove('d-none');

  clearTimeout(timerBusquedaModelo);

  buscarModelosEnServidor('');

  buscador?.focus();
}


function mostrarEstadoBusquedaModelos(mensaje) {
  const contenedor = document.getElementById('listaModelos');
  if (!contenedor) return;

  contenedor.classList.remove('d-none');
  contenedor.innerHTML = `
    <div class="alta-model-empty">
      ${escapar(mensaje)}
    </div>`;
}

async function buscarModelosEnServidor(texto) {
  if (!altaActual) return;

  const marca =
    altaActual.DETALLE_MARCA ??
    altaActual.detalleMarca ??
    altaActual.CODIGO_MARCA ??
    altaActual.codigoMarca ??
    '';

  const rubro =
    altaActual.DETALLE_RUBRO ??
    altaActual.detalleRubro ??
    altaActual.CODIGO_RUBRO ??
    altaActual.codigoRubro ??
    '';

  const params = new URLSearchParams();

  if (marca) params.set('marca', String(marca).trim());
  if (rubro) params.set('rubro', String(rubro).trim());

  const licencia =
    obtenerLicenciaModeloSeleccionada();

  if (licencia) {
    params.set(
      'licencia',
      licencia
    );
  }

  const criterio = String(texto || '').trim();
  if (criterio) params.set('texto', criterio);

  const secuencia = ++secuenciaBusquedaModelo;

  mostrarEstadoBusquedaModelos(
    criterio ? 'Buscando modelos...' : 'Cargando modelos...'
  );

  try {
    const respuesta = await fetch(
      `/api/maestros/modelos?${params.toString()}`,
      opcionesConEmpresa()
    );

    const data = await respuesta.json();

    if (!respuesta.ok || data.ok === false) {
      throw new Error(
        data.mensaje || 'No se pudieron buscar los modelos.'
      );
    }

    if (secuencia !== secuenciaBusquedaModelo) return;

    const lista =
      Array.isArray(data)
        ? data
        : Array.isArray(data.datos)
          ? data.datos
          : [];

    modelos = lista.slice();

    modelos.sort((a, b) => {
      const modeloA = formatearModelo(a);
      const modeloB = formatearModelo(b);

      const porNombre = modeloA.detalle.localeCompare(
        modeloB.detalle,
        'es',
        { sensitivity: 'base', numeric: true }
      );

      if (porNombre !== 0) return porNombre;

      return modeloA.codigo.localeCompare(
        modeloB.codigo,
        'es',
        { sensitivity: 'base', numeric: true }
      );
    });

    modelosFiltrados = modelos.slice();
    pintarModelos(modelosFiltrados);

  } catch (error) {
    if (secuencia !== secuenciaBusquedaModelo) return;

    mostrarEstadoBusquedaModelos(
      error.message || 'Error buscando modelos.'
    );
  }
}

function filtrarModelos() {
  const input = document.getElementById('buscarModelo');
  const texto = String(input?.value || '').trim();

  const hidden = document.getElementById('codigoModelo');
  if (hidden) hidden.value = '';

  clearTimeout(timerBusquedaModelo);

  timerBusquedaModelo = setTimeout(
    () => buscarModelosEnServidor(texto),
    300
  );
}

function opcionesNavegables(selector) {
  return [...document.querySelectorAll(selector)].filter(elemento =>
    !elemento.classList.contains('d-none') &&
    !elemento.disabled &&
    elemento.getAttribute('aria-disabled') !== 'true'
  );
}

function moverOpcionConTeclado(event, selector) {
  if (!['ArrowDown', 'ArrowUp'].includes(event.key)) return false;

  const opciones = opcionesNavegables(selector);
  if (!opciones.length) return false;

  event.preventDefault();
  const actual = opciones.findIndex(item => item.classList.contains('is-keyboard-active'));
  const siguiente = event.key === 'ArrowDown'
    ? (actual < 0 ? 0 : Math.min(actual + 1, opciones.length - 1))
    : (actual < 0 ? opciones.length - 1 : Math.max(actual - 1, 0));

  document.querySelectorAll(`${selector}.is-keyboard-active`).forEach(item => {
    item.classList.remove('is-keyboard-active');
    item.removeAttribute('aria-current');
  });

  opciones[siguiente].classList.add('is-keyboard-active');
  opciones[siguiente].setAttribute('aria-current', 'true');
  opciones[siguiente].scrollIntoView({ block: 'nearest' });
  return true;
}

function opcionActivaConTeclado(selector) {
  return opcionesNavegables(selector).find(item => item.classList.contains('is-keyboard-active')) || null;
}


async function seleccionarModeloConEnter(
  event
) {
  if (moverOpcionConTeclado(event, '#listaModelos .alta-model-item')) return;
  if (event.key !== 'Enter') return;

  event.preventDefault();

  const activa = opcionActivaConTeclado('#listaModelos .alta-model-item');
  if (activa) {
    activa.click();
    return;
  }

  const input = event.currentTarget;
  const criterio =
    String(input?.value || '').trim();

  clearTimeout(timerBusquedaModelo);

  await buscarModelosEnServidor(
    criterio
  );

  /* La respuesta sólo es válida si el texto no cambió durante la consulta. */
  if (
    normalizarBusqueda(input?.value) !==
    normalizarBusqueda(criterio)
  ) {
    return;
  }

  if (modelosFiltrados.length === 1) {
    seleccionarModelo(
      modelosFiltrados[0]
    );
  }
}

function seleccionarModelo(fila) {
  const modelo =
    formatearModelo(fila);

  const hidden =
    document.getElementById('codigoModelo');

  const buscador =
    document.getElementById('buscarModelo');

  const panel =
    document.getElementById('modeloSeleccionado');

  const texto =
    document.getElementById('modeloSeleccionadoTexto');

  const lista =
    document.getElementById('listaModelos');

  hidden.value =
    modelo.codigo;

  buscador.value =
    modelo.detalle || modelo.codigo;

  texto.textContent =
    [
      modelo.codigo,
      modelo.detalle,
      modelo.licencia
    ]
      .filter(Boolean)
      .join(' - ');

  panel.classList.remove('d-none');
  lista.classList.add('d-none');
  buscador.classList.add('d-none');

  seleccionarProveedorDelModelo(modelo.codigoProveedor);

  actualizarImagenesProducto();
}

function seleccionarProveedorDelModelo(codigoProveedor) {
  /* Cada modelo define nuevamente el valor por defecto. Así evitamos que
   * quede el proveedor del modelo anterior cuando el nuevo no posee uno. */
  limpiarBuscadorMaestro('Proveedor');

  const codigo =
    String(codigoProveedor || '')
      .trim()
      .toUpperCase();

  if (!codigo) return;

  const proveedor =
    buscadoresMaestro.Proveedor
      ?.filas
      ?.find(item =>
        [
          item.codigo,
          obtenerCampo(
            item.original,
            ['PRESEA', 'presea', 'CODIGO_PRESEA', 'codigoPresea']
          )
        ]
          .map(valor => String(valor || '').trim().toUpperCase())
          .includes(codigo)
      );

  if (proveedor) {
    seleccionarBuscadorMaestro(
      'Proveedor',
      proveedor
    );
  }
}

function limpiarModeloSeleccionado() {
  const hidden =
    document.getElementById('codigoModelo');

  const buscador =
    document.getElementById('buscarModelo');

  const panel =
    document.getElementById('modeloSeleccionado');

  const lista =
    document.getElementById('listaModelos');

  hidden.value = '';
  buscador.value = '';

  panel.classList.add('d-none');
  buscador.classList.remove('d-none');
  lista.classList.remove('d-none');

  buscarModelosEnServidor('');

  actualizarImagenesProducto();

  buscador.focus();
}

function cargarSelectBasico(id, lista, campoCodigo, campoDetalle, placeholder) {
  cargarSelect(id, lista, [campoCodigo, camelizar(campoCodigo)], [campoDetalle, camelizar(campoDetalle)], placeholder);
}

function cargarSelect(id, lista, camposCodigo, camposDetalle, placeholder, formateador = null) {
  const select = document.getElementById(id);
  select.innerHTML = `<option value="">${placeholder}</option>`;
  for (const fila of lista) {
    const codigo = obtenerCampo(fila, camposCodigo);
    if (codigo === undefined || codigo === null || String(codigo).trim() === '') continue;
    const detalle = obtenerCampo(fila, camposDetalle);
    const option = document.createElement('option');
    option.value = String(codigo);
    option.textContent = formateador ? formateador(fila) : (detalle ? `${codigo} - ${detalle}` : String(codigo));
    select.appendChild(option);
  }
}

function cargarSexo(lista) {
  inicializarBuscadorMaestro({
    clave: 'Sexo',
    lista,
    campoCodigo: ['SEXO', 'sexo'],
    campoDetalle: ['SEXO', 'sexo']
  });
}


function normalizarValorRegla(valor) {
  return String(valor ?? '')
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function obtenerEdadSeleccionadaDetalle() {
  const codigoEdad =
    String(document.getElementById('codigoEdad')?.value || '').trim();

  if (!codigoEdad) return '';

  const item =
    buscadoresMaestro?.Edad?.filas?.find(
      fila => String(fila.codigo).trim() === codigoEdad
    );

  return normalizarValorRegla(item?.detalle || '');
}

function obtenerClasificacionesPermitidasEdadSexo() {
  const edad = obtenerEdadSeleccionadaDetalle();

  let sexo =
    normalizarValorRegla(
      document.getElementById('codigoSexo')?.value || ''
    );

  if (sexo === 'HOM') sexo = 'MAS';

  if (!edad || !sexo) return [];

  const reglas = {
    ADULTO: {
      MAS: ['MOD.HOM'],
      FEM: ['MOD.MUJ'],
      UNI: ['MOD.UNI']
    },
    BABY: {
      MAS: ['MOD.BB'],
      FEM: ['MOD.BB'],
      UNI: ['MOD.BB']
    },
    JUNIOR: {
      MAS: ['MOD.JUN'],
      FEM: ['MOD.JUN'],
      UNI: ['MOD.JUN']
    },
    KIDS: {
      MAS: ['MOD.KID'],
      FEM: ['MOD.KID'],
      UNI: ['MOD.KID']
    },
    TEEN: {
      MAS: ['MOD.TEEN'],
      FEM: ['MOD.TEEN'],
      UNI: ['MOD.TEEN']
    },
    YOUTH: {
      MAS: ['MOD.YOUTH'],
      FEM: ['MOD.YOUTH'],
      UNI: ['MOD.YOUTH']
    }
  };

  return reglas?.[edad]?.[sexo] || [];
}

function cargarClasificaciones(lista) {
  const select =
    document.getElementById(
      'codigoClasificacion'
    );

  if (!select) return;

  const tipo =
    normalizarTipo(
      altaActual?.TIPO_PRODUCTO
    );

  const filas =
    Array.isArray(lista)
      ? lista
      : [];

  if (tipo !== 'MODULO') {
    const filtradas =
      filas.filter(fila => {
        const codigo =
          String(
            obtenerCampo(
              fila,
              [
                'CODIGO_CLASIFICACION',
                'codigoClasificacion'
              ]
            ) ?? ''
          ).trim();

        return codigo === '1';
      });

    cargarSelect(
      'codigoClasificacion',
      filtradas,
      [
        'CODIGO_CLASIFICACION',
        'codigoClasificacion'
      ],
      [
        'DETALLE_CLASIFICACION',
        'detalleClasificacion'
      ],
      'Seleccionar clasificación...'
    );

    if (filtradas.length === 1) {
      const codigo =
        obtenerCampo(
          filtradas[0],
          [
            'CODIGO_CLASIFICACION',
            'codigoClasificacion'
          ]
        );

      if (
        codigo !== undefined &&
        codigo !== null
      ) {
        select.value = String(codigo);
      }
    }

    return;
  }

  const edad =
    obtenerEdadSeleccionadaDetalle();

  const sexo =
    normalizarValorRegla(
      document
        .getElementById(
          'codigoSexo'
        )
        ?.value || ''
    );

  const permitidas =
    obtenerClasificacionesPermitidasEdadSexo();

  if (!edad || !sexo) {
    select.innerHTML =
      '<option value="">Seleccioná Edad y Sexo primero...</option>';
    select.disabled = true;
    return;
  }

  const filtradas =
    filas.filter(fila => {
      const detalle =
        normalizarValorRegla(
          obtenerCampo(
            fila,
            [
              'DETALLE_CLASIFICACION',
              'detalleClasificacion'
            ]
          )
        );

      return permitidas.includes(
        detalle
      );
    });

  select.disabled = false;

  cargarSelect(
    'codigoClasificacion',
    filtradas,
    [
      'CODIGO_CLASIFICACION',
      'codigoClasificacion'
    ],
    [
      'DETALLE_CLASIFICACION',
      'detalleClasificacion'
    ],
    filtradas.length
      ? 'Seleccionar clasificación...'
      : 'Sin clasificación válida para Edad + Sexo'
  );

  if (filtradas.length === 1) {
    const codigo =
      obtenerCampo(
        filtradas[0],
        [
          'CODIGO_CLASIFICACION',
          'codigoClasificacion'
        ]
      );

    if (
      codigo !== undefined &&
      codigo !== null
    ) {
      select.value = String(codigo);
    }
  }
}


function actualizarClasificacionesEdadSexo() {
  const select =
    document.getElementById(
      'codigoClasificacion'
    );

  if (select) {
    select.value = '';
  }

  cargarClasificaciones(
    clasificacionesMaestro
  );
}


function obtenerClasificacionSeleccionadaDetalle() {
  const codigo =
    String(
      document
        .getElementById(
          'codigoClasificacion'
        )
        ?.value || ''
    ).trim();

  if (!codigo) return '';

  const item =
    (Array.isArray(clasificacionesMaestro)
      ? clasificacionesMaestro
      : []
    ).find(
      fila =>
        String(
          obtenerCampo(
            fila,
            [
              'CODIGO_CLASIFICACION',
              'codigoClasificacion'
            ]
          ) ?? ''
        ).trim() === codigo
    );

  return normalizarValorRegla(
    obtenerCampo(
      item || {},
      [
        'DETALLE_CLASIFICACION',
        'detalleClasificacion'
      ]
    ) || ''
  );
}

function obtenerDatosModulo(fila) {
  const codigo =
    String(
      obtenerCampo(
        fila,
        ['CODIGO_MODULO', 'codigoModulo']
      ) ?? ''
    ).trim();

  const detalle =
    String(
      obtenerCampo(
        fila,
        ['DETALLE_MODULO', 'detalleModulo']
      ) ?? ''
    ).trim();

  const descripcion =
    String(
      obtenerCampo(
        fila,
        ['DESCRIPCION_CURVA', 'descripcionCurva']
      ) ?? ''
    ).trim();

  const pares =
    Number(
      obtenerCampo(
        fila,
        ['PARES', 'pares']
      ) ?? 0
    );

  let rango = '';
  let composicion = '';

  if (descripcion) {
    const partes =
      descripcion
        .split('/')
        .map(parte => parte.trim())
        .filter(Boolean);

    if (partes.length) {
      rango =
        partes[0]
          .replace(/^\(/, '')
          .replace(/\)$/, '')
          .trim();
    }

    if (partes.length >= 2) {
      composicion =
        partes[1].trim();
    }
  }

  if (!rango) {
    rango = detalle;
  }

  if (!composicion && detalle && detalle !== rango) {
    composicion = detalle;
  }

  return {
    codigo,
    detalle,
    descripcion,
    rango,
    composicion,
    pares
  };
}

const CLASIFICACION_POR_RANGO_CURVA = Object.freeze({
  '21-34': ['MOD.KIDS', 'MOD.KID'],
  '24-30': ['MOD.KIDS', 'MOD.KID'],
  '31-37': ['MOD.YOUTH'],
  '33-37': ['MOD.YOUTH'],
  '21-27': ['MOD.BABY', 'MOD.BB'],
  '22-27': ['MOD.BABY', 'MOD.BB'],
  '21-26': ['MOD.BABY', 'MOD.BB'],
  '29-34': ['MOD.JUNIOR', 'MOD.JUN'],
  '27-32': ['MOD.JUNIOR', 'MOD.JUN'],
  '28-34': ['MOD.JUNIOR', 'MOD.JUN'],
  '35-40': ['MOD.MUJER', 'MOD.MUJ'],
  '40-45': ['MOD.HOMBRE', 'MOD.HOM'],
  '38-43': ['MOD.HOMBRE', 'MOD.HOM'],
  '40-43': ['MOD.HOMBRE', 'MOD.HOM']
});

function normalizarRangoCurva(valor) {
  const textoRango = String(valor || '').toUpperCase().split('(')[0];
  const explicito = textoRango.match(/(\d+(?:[.,]\d+)?)\s*(?:AL|A|-)\s*(\d+(?:[.,]\d+)?)/);
  if (explicito) return `${explicito[1].replace(',', '.')}-${explicito[2].replace(',', '.')}`;
  const numeros = textoRango.match(/\d+(?:[.,]\d+)?/g) || [];
  return numeros.length >= 2
    ? `${numeros[0].replace(',', '.')}-${numeros[numeros.length - 1].replace(',', '.')}`
    : '';
}

function clasificacionSugeridaPorCurvas() {
  const sugerencias = codigosModulosSeleccionados.map(codigo => {
    const fila = modulos.find(item => obtenerDatosModulo(item).codigo === codigo);
    const modulo = obtenerDatosModulo(fila || {});
    return CLASIFICACION_POR_RANGO_CURVA[normalizarRangoCurva(modulo.rango || modulo.detalle)] || null;
  }).filter(Boolean);
  if (!sugerencias.length) return null;
  const principal = sugerencias[0][0];
  return sugerencias.every(opciones => opciones[0] === principal) ? sugerencias[0] : null;
}

function aplicarClasificacionSugeridaPorCurvas() {
  const sugerida = clasificacionSugeridaPorCurvas();
  const select = document.getElementById('codigoClasificacion');
  if (!sugerida || !select) return;
  // La regla por talles es solamente una sugerencia. Si Edad/Sexo o el usuario
  // ya definieron una clasificación, no debemos reemplazarla al elegir curvas.
  if (String(select.value || '').trim()) return;
  const opcion = [...select.options].find(item =>
    sugerida.includes(normalizarValorRegla(item.textContent)) ||
    sugerida.includes(normalizarValorRegla(item.dataset.detalle))
  );
  if (opcion) select.value = opcion.value;
}


/*
 * Las curvas consecutivas se leen mejor mostrando únicamente sus
 * cantidades. Cuando hay saltos entre talles conservamos talle:cantidad
 * para que la composición no resulte ambigua.
 */
function composicionModuloParaMostrar(
  composicion
) {
  const original =
    String(composicion || '').trim();

  if (!original) return '';

  const partes =
    original
      .split('|')
      .map(parte => parte.trim())
      .filter(Boolean);

  const items =
    partes.map(parte => {
      const coincidencia =
        parte.match(
          /^(-?\d+(?:[.,]\d+)?)\s*:\s*(.+)$/
        );

      if (!coincidencia) return null;

      return {
        talle: Number(
          coincidencia[1]
            .replace(',', '.')
        ),
        cantidad: coincidencia[2].trim()
      };
    });

  if (
    items.length !== partes.length ||
    items.some(
      item =>
        !item ||
        !Number.isFinite(item.talle) ||
        !item.cantidad
    )
  ) {
    return original;
  }

  const haySalteos =
    items.some(
      (item, indice) =>
        indice > 0 &&
        item.talle !==
          items[indice - 1].talle + 1
    );

  if (haySalteos) {
    return original;
  }

  return items
    .map(item => item.cantidad)
    .join(' | ');
}


function claveOrdenModulo(fila) {
  const modulo =
    obtenerDatosModulo(fila);

  const texto =
    `${modulo.rango} ${modulo.composicion}`;

  const numero =
    texto.match(
      /(?:^|\D)(\d+(?:[.,]\d+)?)/
    );

  if (numero) {
    return {
      grupo: 0,
      valor:
        Number(
          numero[1].replace(',', '.')
        )
    };
  }

  return {
    grupo: 1,
    valor:
      normalizarBusqueda(
        modulo.rango ||
        modulo.composicion ||
        modulo.codigo
      )
  };
}


function compararModulos(a, b) {
  const claveA =
    claveOrdenModulo(a);

  const claveB =
    claveOrdenModulo(b);

  if (claveA.grupo !== claveB.grupo) {
    return claveA.grupo - claveB.grupo;
  }

  if (
    typeof claveA.valor === 'number' &&
    typeof claveB.valor === 'number' &&
    claveA.valor !== claveB.valor
  ) {
    return claveA.valor - claveB.valor;
  }

  const porRango =
    String(claveA.valor).localeCompare(
      String(claveB.valor),
      'es',
      {
        sensitivity: 'base',
        numeric: true
      }
    );

  if (porRango !== 0) {
    return porRango;
  }

  return obtenerDatosModulo(a)
    .codigo
    .localeCompare(
      obtenerDatosModulo(b).codigo,
      'es',
      {
        sensitivity: 'base',
        numeric: true
      }
    );
}


function textoBusquedaModulo(fila) {
  const modulo =
    obtenerDatosModulo(fila);

  return normalizarBusqueda(
    [
      modulo.codigo,
      modulo.detalle,
      modulo.descripcion,
      modulo.rango,
      modulo.composicion,
      modulo.pares,
      modulo.pares
        ? `${modulo.pares} pares`
        : ''
    ]
      .filter(Boolean)
      .join(' ')
  );
}


function filtrarModulos() {
  const texto =
    document
      .getElementById('buscarModulo')
      ?.value || '';

  const terminos =
    normalizarBusqueda(texto)
      .split(/\s+/)
      .filter(Boolean);

  modulosFiltrados =
    modulos.filter(
      fila => {
        const buscable =
          textoBusquedaModulo(fila);

        return terminos.every(
          termino =>
            buscable.includes(termino)
        );
      }
    );

  pintarModulos(
    modulosFiltrados
  );
}


function seleccionarModuloConEnter(event) {
  if (moverOpcionConTeclado(event, '#listaModulos .alta-module-item')) return;
  if (event.key !== 'Enter') return;

  event.preventDefault();

  const activa = opcionActivaConTeclado('#listaModulos .alta-module-item');
  if (activa) {
    activa.click();
    return;
  }
  filtrarModulos();

  if (modulosFiltrados.length !== 1) return;

  const modulo = obtenerDatosModulo(modulosFiltrados[0]);

  if (
    modulo.codigo &&
    !codigosModulosSeleccionados.includes(modulo.codigo)
  ) {
    seleccionarModulo(modulosFiltrados[0]);
  }
}


function pintarModulos(lista) {
  const contenedor =
    document.getElementById('listaModulos');

  if (!contenedor) return;

  contenedor.innerHTML = '';
  contenedor.classList.remove('d-none');

  if (
    !Array.isArray(lista) ||
    lista.length === 0
  ) {
    contenedor.innerHTML = `
      <div class="alta-module-empty">
        No se encontraron curvas con ese criterio.
      </div>`;

    return;
  }

  const visibles =
    lista.slice(0, 60);

  const busqueda =
    document
      .getElementById('buscarModulo')
      ?.value || '';

  for (const fila of visibles) {
    const modulo =
      obtenerDatosModulo(fila);

    if (!modulo.codigo) continue;

    const boton =
      document.createElement('button');

    boton.type = 'button';
    boton.className = 'alta-module-item';
    if (fila.PENDIENTE_MAESTRO) boton.title = 'Pendiente en Presea: no se podrá enviar el DBI hasta sincronizar este módulo.';

    const seleccionado =
      codigosModulosSeleccionados.includes(
        modulo.codigo
      );

    boton.classList.toggle(
      'is-selected',
      seleccionado
    );

    boton.setAttribute(
      'aria-pressed',
      seleccionado ? 'true' : 'false'
    );

    boton.innerHTML = `
      <div class="alta-module-code">
        ${resaltarCoincidencia(modulo.codigo, busqueda)}
      </div>

      <div class="alta-module-main">
        ${fila.PENDIENTE_MAESTRO ? '<span class="badge text-bg-warning">PENDIENTE EN PRESEA</span>' : ''}
        <div class="alta-module-head">
          <strong class="alta-module-range">
            ${resaltarCoincidencia(modulo.rango || modulo.detalle || 'Sin rango', busqueda)}
          </strong>

          ${
            modulo.pares
              ? `<span class="alta-module-pairs">${escapar(modulo.pares)} PARES</span>`
              : ''
          }
        </div>

        <div class="alta-module-composition">
          ${
            modulo.composicion
              ? resaltarCoincidencia(
                  composicionModuloParaMostrar(modulo.composicion),
                  busqueda
                )
              : escapar(modulo.descripcion || modulo.detalle || '')
          }
        </div>
      </div>`;

    boton.addEventListener(
      'click',
      () => seleccionarModulo(fila)
    );

    contenedor.appendChild(
      boton
    );
  }

  if (lista.length > visibles.length) {
    const aviso =
      document.createElement('div');

    aviso.className =
      'alta-module-more';

    aviso.textContent =
      `Mostrando ${visibles.length} de ${lista.length}. ` +
      'Escribí para acotar la búsqueda.';

    contenedor.appendChild(
      aviso
    );
  }
}


function seleccionarModulo(fila) {
  const modulo =
    obtenerDatosModulo(fila);

  if (!modulo.codigo) return;

  if (
    codigosModulosSeleccionados.includes(
      modulo.codigo
    )
  ) {
    codigosModulosSeleccionados =
      codigosModulosSeleccionados.filter(
        codigo => codigo !== modulo.codigo
      );
  } else {
    codigosModulosSeleccionados.push(
      modulo.codigo
    );
  }

  renderizarModulosSeleccionados();
  pintarModulos(modulosFiltrados);
}


function renderizarModulosSeleccionados() {
  const hidden = document.getElementById('codigoModulo');
  const panel = document.getElementById('moduloSeleccionado');
  const cantidad = codigosModulosSeleccionados.length;

  if (hidden) {
    hidden.value = codigosModulosSeleccionados.join(',');
  }

  panel?.classList.toggle('d-none', cantidad === 0);

  const codigo = document.getElementById('moduloSeleccionadoCodigo');
  if (codigo) {
    codigo.textContent = `${cantidad} curva${cantidad === 1 ? '' : 's'}`;
  }

  const chips = document.getElementById('modulosSeleccionadosChips');
  if (chips) {
    chips.innerHTML = '';

    for (const codigoModulo of codigosModulosSeleccionados) {
      const fila = modulos.find(
        item => obtenerDatosModulo(item).codigo === codigoModulo
      );
      const modulo = obtenerDatosModulo(fila || {});
      const textoModulo = [
        codigoModulo,
        modulo.rango || modulo.detalle
      ].filter(Boolean).join(' - ');

      const chip = document.createElement('span');
      chip.className =
        'badge rounded-pill text-bg-primary d-inline-flex align-items-center gap-2 px-3 py-2';

      const textoChip = document.createElement('span');
      textoChip.textContent = textoModulo;

      const quitar = document.createElement('button');
      quitar.type = 'button';
      quitar.className =
        'btn btn-link text-white p-0 border-0 text-decoration-none lh-1';
      quitar.setAttribute(
        'aria-label',
        `Quitar curva ${textoModulo}`
      );
      quitar.textContent = '×';
      quitar.addEventListener('click', () => {
        codigosModulosSeleccionados =
          codigosModulosSeleccionados.filter(
            codigo => codigo !== codigoModulo
          );
        renderizarModulosSeleccionados();
        pintarModulos(modulosFiltrados);
      });

      chip.append(textoChip, quitar);
      chips.appendChild(chip);
    }
  }

  const detalle = document.getElementById('moduloSeleccionadoComposicion');
  if (detalle) {
    detalle.textContent =
      cantidad > 0
        ? 'Se generará una familia por cada combinación de color y curva.'
        : '';
  }

  aplicarClasificacionSugeridaPorCurvas();
  renderizarDistribucionTallesMixtos();
}


function limpiarModuloSeleccionado() {
  const buscador =
    document.getElementById('buscarModulo');

  codigosModulosSeleccionados = [];

  if (buscador) {
    buscador.value = '';
  }

  renderizarModulosSeleccionados();

  modulosFiltrados =
    modulos.slice();

  pintarModulos(
    modulosFiltrados
  );

  buscador?.focus();
}


function formatearModulo(fila) {
  const modulo =
    obtenerDatosModulo(fila);

  return [
    modulo.codigo,
    modulo.rango || modulo.detalle,
    modulo.pares
      ? `${modulo.pares} pares`
      : null
  ]
    .filter(Boolean)
    .join(' - ');
}


/* ============================================================
   TALLES PAR SUELTO POR RUBRO
   ============================================================ */

function normalizarCodigoTalle(valor) {
  return String(
    valor ?? ''
  )
    .trim()
    .toUpperCase();
}


function filtrarTallesParSueltoPorRubro(
  lista,
  rubroEntrada
) {
  if (globalThis.ReglasTallesParSuelto) {
    return globalThis.ReglasTallesParSuelto.filtrar(lista, rubroEntrada);
  }

  const rubro =
    normalizarBusqueda(
      rubroEntrada
    ).toUpperCase();

  const talles =
    Array.isArray(lista)
      ? lista
      : [];

  const excluidosCalzado =
    new Set([
      'T_XS',
      'T_S',
      'T_M',
      'T_L',
      'T_XL',
      'T_2X',
      'T_3X',
      'T_2XL',
      'T_3XL',
      'T_00'
    ]);

  const permitidosIndumentaria =
    new Set([
      'T02', 'T04', 'T06', 'T08', 'T10', 'T12', 'T14',
      'T_XS',
      'T_S',
      'T_M',
      'T_L',
      'T_XL',
      'T_2X',
      'T_3X',
      'T_2XL',
      'T_3XL'
    ]);

  const permitidosAccesorios =
    new Set([
      'T00',
      'T01',
      'T02',
      'T03',
      'T04',
      'T05',
      'T06',
      'T07',
      'XS',
      'S',
      'M',
      'L',
      'XL',
      '2X',
      '3X'
    ]);

  const permitidosPop =
    new Set([
      'T00'
    ]);

  const filtrados =
    talles.filter(fila => {
      const codigo =
        normalizarCodigoTalle(
          fila.CODIGO_TALLE ??
          fila.codigoTalle
        );

      const detalle =
        String(
          fila.DETALLE_TALLE ??
          fila.detalleTalle ??
          ''
        )
          .trim()
          .replace(',', '.');

      if (!codigo) {
        return false;
      }

      switch (rubro) {

        case 'CALZADO':
          return (
            !excluidosCalzado.has(codigo) &&
            Number.isFinite(Number(detalle)) &&
            Number(detalle) > 0
          );

        case 'INDUMENTARIA':
          return permitidosIndumentaria.has(
            codigo
          );

        case 'ACCESORIOS':
          return permitidosAccesorios.has(
            codigo
          );

        case 'POP':
          return permitidosPop.has(
            codigo
          );

        default:
          // Por seguridad, si el rubro no tiene regla
          // no mostramos talles indiscriminadamente.
          return false;
      }
    });

  return filtrados.sort(
    compararTallesParSuelto
  );
}


function compararTallesParSuelto(a, b) {
  const codigoA =
    normalizarCodigoTalle(
      a.CODIGO_TALLE ??
      a.codigoTalle
    );

  const codigoB =
    normalizarCodigoTalle(
      b.CODIGO_TALLE ??
      b.codigoTalle
    );

  const detalleA =
    String(
      a.DETALLE_TALLE ??
      a.detalleTalle ??
      codigoA
    ).trim();

  const detalleB =
    String(
      b.DETALLE_TALLE ??
      b.detalleTalle ??
      codigoB
    ).trim();

  const numeroA =
    Number(
      detalleA.replace(',', '.')
    );

  const numeroB =
    Number(
      detalleB.replace(',', '.')
    );

  const aEsNumero =
    Number.isFinite(numeroA);

  const bEsNumero =
    Number.isFinite(numeroB);

  if (aEsNumero && bEsNumero) {
    return numeroA - numeroB;
  }

  if (aEsNumero !== bEsNumero) {
    return aEsNumero ? -1 : 1;
  }

  const ordenTexto = [
    'XS',
    'S',
    'M',
    'L',
    'XL',
    '2X',
    '2XL',
    '3X',
    '3XL'
  ];

  const posA =
    ordenTexto.indexOf(
      detalleA.toUpperCase()
    );

  const posB =
    ordenTexto.indexOf(
      detalleB.toUpperCase()
    );

  if (
    posA >= 0 ||
    posB >= 0
  ) {
    if (posA < 0) return 1;
    if (posB < 0) return -1;

    return posA - posB;
  }

  return detalleA.localeCompare(
    detalleB,
    'es',
    {
      sensitivity: 'base',
      numeric: true
    }
  );
}



/* ============================================================
   BUSCADORES VISUALES DE MAESTROS
   Grupo / Subgrupo / Línea / Deporte

   - El usuario ve solamente DETALLE.
   - El hidden codigoX conserva el código ERP real.
   ============================================================ */

const buscadoresMaestro = {};


function inicializarBuscadorMaestro({
  clave,
  lista,
  campoCodigo,
  campoDetalle
}) {
  const filas =
    (Array.isArray(lista) ? lista : [])
      .map(fila => ({
        original: fila,
        codigo:
          String(
            obtenerCampo(
              fila,
              campoCodigo
            ) ?? ''
          ).trim(),
        detalle:
          String(
            obtenerCampo(
              fila,
              campoDetalle
            ) ?? ''
          ).trim()
      }))
      .filter(
        item =>
          item.codigo &&
          item.detalle
      )
      .sort(
        (a, b) =>
          a.detalle.localeCompare(
            b.detalle,
            'es',
            {
              sensitivity: 'base',
              numeric: true
            }
          )
      );

  buscadoresMaestro[clave] = {
    filas,
    filtradas: filas.slice()
  };

  const buscador =
    document.getElementById(
      `buscar${clave}`
    );

  const limpiar =
    document.getElementById(
      `btnLimpiar${clave}`
    );

  buscador?.addEventListener(
    'input',
    () =>
      filtrarBuscadorMaestro(
        clave
      )
  );

  if (
    buscador &&
    buscador.dataset.enterUnico !== 'true'
  ) {
    buscador.dataset.enterUnico = 'true';
    buscador.addEventListener(
      'keydown',
      event =>
        seleccionarBuscadorMaestroConEnter(
          event,
          clave
        )
    );
  }

  limpiar?.addEventListener(
    'click',
    () =>
      limpiarBuscadorMaestro(
        clave
      )
  );

  pintarBuscadorMaestro(
    clave,
    filas
  );
}


function filtrarBuscadorMaestro(clave) {
  const estado =
    buscadoresMaestro[clave];

  if (!estado) return;

  const texto =
    document
      .getElementById(
        `buscar${clave}`
      )
      ?.value || '';

  const terminos =
    normalizarBusqueda(texto)
      .split(/\s+/)
      .filter(Boolean);

  const origenFiltro =
    clave === 'Clasificacion' &&
    Array.isArray(estado.permitidas)
      ? estado.permitidas
      : estado.filas;

  estado.filtradas =
    origenFiltro.filter(item => {
      const detalle =
        normalizarBusqueda(
          item.detalle
        );

      return terminos.every(
        termino =>
          detalle.includes(termino)
      );
    });

  pintarBuscadorMaestro(
    clave,
    estado.filtradas
  );
}


function seleccionarBuscadorMaestroConEnter(
  event,
  clave
) {
  const selector = `#lista${clave} .alta-master-item`;
  if (moverOpcionConTeclado(event, selector)) return;
  if (event.key !== 'Enter') return;

  event.preventDefault();

  const activa = opcionActivaConTeclado(selector);
  if (activa) {
    activa.click();
    return;
  }
  filtrarBuscadorMaestro(clave);

  const coincidencias =
    buscadoresMaestro[clave]
      ?.filtradas || [];

  if (coincidencias.length === 1) {
    seleccionarBuscadorMaestro(
      clave,
      coincidencias[0]
    );
  }

}


function pintarBuscadorMaestro(
  clave,
  lista
) {
  const contenedor =
    document.getElementById(
      `lista${clave}`
    );

  if (!contenedor) return;

  contenedor.innerHTML = '';
  contenedor.classList.remove(
    'd-none'
  );

  if (!lista?.length) {
    contenedor.innerHTML = `
      <div class="alta-master-empty">
        No se encontraron opciones.
      </div>`;

    return;
  }

  const busqueda =
    document
      .getElementById(
        `buscar${clave}`
      )
      ?.value || '';

  const visibles =
    lista.slice(0, 50);

  for (const item of visibles) {
    const boton =
      document.createElement(
        'button'
      );

    boton.type = 'button';
    boton.className =
      'alta-master-item';

    boton.innerHTML = `
      <span class="alta-master-detail">
        ${resaltarCoincidencia(
          item.detalle,
          busqueda
        )}
      </span>`;

    boton.addEventListener(
      'click',
      () =>
        seleccionarBuscadorMaestro(
          clave,
          item
        )
    );

    contenedor.appendChild(
      boton
    );
  }

  if (lista.length > visibles.length) {
    const aviso =
      document.createElement(
        'div'
      );

    aviso.className =
      'alta-master-more';

    aviso.textContent =
      `Mostrando ${visibles.length} de ${lista.length}. ` +
      'Escribí para acotar la búsqueda.';

    contenedor.appendChild(
      aviso
    );
  }
}


function seleccionarBuscadorMaestro(
  clave,
  item
) {
  const hidden =
    document.getElementById(
      `codigo${clave}`
    );

  const buscador =
    document.getElementById(
      `buscar${clave}`
    );

  const lista =
    document.getElementById(
      `lista${clave}`
    );

  const claveCamel =
    clave.charAt(0).toLowerCase() +
    clave.slice(1);

  const seleccionado =
    document.getElementById(
      `${claveCamel}Seleccionado`
    );

  const detalle =
    document.getElementById(
      `${claveCamel}SeleccionadoDetalle`
    );

  if (hidden) {
    hidden.value =
      item.codigo;
  }

  if (buscador) {
    buscador.value = '';
    buscador.classList.add(
      'd-none'
    );
  }

  if (detalle) {
    detalle.textContent =
      item.detalle;
  }

  lista?.classList.add(
    'd-none'
  );

  seleccionado?.classList.remove(
    'd-none'
  );

  if (clave === 'Edad' || clave === 'Sexo') {
    actualizarClasificacionesEdadSexo();
  }
}


function limpiarBuscadorMaestro(clave) {
  const estado =
    buscadoresMaestro[clave];

  const hidden =
    document.getElementById(
      `codigo${clave}`
    );

  const buscador =
    document.getElementById(
      `buscar${clave}`
    );

  const lista =
    document.getElementById(
      `lista${clave}`
    );

  const claveCamel =
    clave.charAt(0).toLowerCase() +
    clave.slice(1);

  const seleccionado =
    document.getElementById(
      `${claveCamel}Seleccionado`
    );

  if (hidden) {
    hidden.value = '';
  }

  if (buscador) {
    buscador.value = '';
    buscador.classList.remove(
      'd-none'
    );
  }

  seleccionado?.classList.add(
    'd-none'
  );

  lista?.classList.remove(
    'd-none'
  );

  if (estado) {
    const origen =
      clave === 'Clasificacion' &&
      Array.isArray(estado.permitidas)
        ? estado.permitidas
        : estado.filas;

    estado.filtradas =
      origen.slice();

    pintarBuscadorMaestro(
      clave,
      estado.filtradas
    );
  }

  if (clave === 'Edad' || clave === 'Sexo') {
    actualizarClasificacionesEdadSexo();
  }

  buscador?.focus();
}


function validarBuscadoresMaestro() {
  const campos = [
    {
      clave: 'Proveedor',
      id: 'codigoProveedor',
      mensaje:
        'Debe seleccionar un proveedor.'
    },
    {
      clave: 'Grupo',
      id: 'codigoGrupo',
      mensaje:
        'Debe seleccionar un grupo.'
    },
    {
      clave: 'Subgrupo',
      id: 'codigoSubgrupo',
      mensaje:
        'Debe seleccionar un subgrupo.'
    },
    {
      clave: 'Linea',
      id: 'codigoLinea',
      mensaje:
        'Debe seleccionar una línea.'
    },
    {
      clave: 'Deporte',
      id: 'codigoDeporte',
      mensaje:
        'Debe seleccionar un deporte.'
    },
    {
      clave: 'Edad',
      id: 'codigoEdad',
      mensaje:
        'Debe seleccionar una edad.'
    },
    {
      clave: 'Sexo',
      id: 'codigoSexo',
      mensaje:
        'Debe seleccionar un sexo.'
    },
    {
      clave: 'Pais',
      id: 'codigoPais',
      mensaje:
        'Debe seleccionar un país.'
    }
  ];

  for (const campo of campos) {
    if (!valor(campo.id)) {
      mostrarAlerta(
        campo.mensaje,
        'warning'
      );

      document
        .getElementById(
          `buscar${campo.clave}`
        )
        ?.focus();

      return false;
    }
  }

  return true;
}


function datosTalleParSuelto(fila) {
  return {
    codigo: String(
      obtenerCampo(fila, ['CODIGO_TALLE', 'codigoTalle']) ?? ''
    ).trim(),
    detalle: String(
      obtenerCampo(fila, ['DETALLE_TALLE', 'detalleTalle']) ?? ''
    ).trim()
  };
}


function pintarTallesParSuelto() {
  const contenedor = document.getElementById('listaTalles');
  if (!contenedor) return;

  contenedor.innerHTML = '';

  for (const fila of tallesParSuelto) {
    const talle = datosTalleParSuelto(fila);
    if (!talle.codigo) continue;

    const item = document.createElement('div');
    item.className = 'form-check app-color-item app-talle-item';
    item.dataset.texto = normalizarBusqueda(`${talle.codigo} ${talle.detalle}`);

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'form-check-input talle-check';
    input.value = talle.codigo;
    input.id = `talle_${talle.codigo.replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    input.addEventListener('change', actualizarTallesSeleccionados);

    const label = document.createElement('label');
    label.className = 'form-check-label';
    label.htmlFor = input.id;
    label.textContent = talle.detalle
      ? `${talle.codigo} - ${talle.detalle}`
      : talle.codigo;

    item.append(input, label);
    contenedor.appendChild(item);
  }

  actualizarTallesSeleccionados();
}


function filtrarTallesParSuelto() {
  const texto = normalizarBusqueda(
    document.getElementById('buscarTalle')?.value
  );

  document.querySelectorAll('.app-talle-item').forEach(item => {
    const check = item.querySelector('.talle-check');
    const coincide = !texto || item.dataset.texto.includes(texto);

    item.classList.toggle('d-none', !check?.checked && !coincide);
  });
}


function actualizarTallesSeleccionados() {
  const seleccionados = [
    ...document.querySelectorAll('.talle-check:checked')
  ];
  const hidden = document.getElementById('codigoTalle');
  const contador = document.getElementById('cantidadTalles');
  const chips = document.getElementById('tallesSeleccionados');

  if (hidden) {
    hidden.value = seleccionados.map(check => check.value).join(',');
  }

  if (contador) {
    contador.textContent =
      `${seleccionados.length} seleccionado${seleccionados.length === 1 ? '' : 's'}`;
  }

  if (!chips) return;

  chips.innerHTML = '';
  chips.classList.toggle('d-none', seleccionados.length === 0);
  chips.classList.toggle('d-flex', seleccionados.length > 0);

  for (const check of seleccionados) {
    const label = document.querySelector(`label[for="${CSS.escape(check.id)}"]`);
    const chip = document.createElement('span');
    chip.className =
      'badge rounded-pill text-bg-primary d-inline-flex align-items-center gap-2 px-3 py-2';
    chip.append(document.createTextNode(label?.textContent?.trim() || check.value));

    const quitar = document.createElement('button');
    quitar.type = 'button';
    quitar.className = 'btn btn-link text-white p-0 border-0 lh-1';
    quitar.textContent = '×';
    quitar.setAttribute('aria-label', `Quitar talle ${check.value}`);
    quitar.addEventListener('click', () => {
      check.checked = false;
      actualizarTallesSeleccionados();
      filtrarTallesParSuelto();
    });

    chip.appendChild(quitar);
    chips.appendChild(chip);
  }
}


function seleccionarTalleConEnter(event) {
  if (moverOpcionConTeclado(event, '#listaTalles .app-talle-item')) return;
  if (event.key !== 'Enter') return;

  event.preventDefault();

  const activa = opcionActivaConTeclado('#listaTalles .app-talle-item');
  if (activa) {
    const checkActivo = activa.querySelector('.talle-check');
    if (checkActivo && !checkActivo.checked) {
      checkActivo.checked = true;
      actualizarTallesSeleccionados();
      filtrarTallesParSuelto();
    }
    activa.classList.remove('is-keyboard-active');
    return;
  }
  filtrarTallesParSuelto();

  const coincidencias = [...document.querySelectorAll('.app-talle-item')]
    .filter(item => {
      const check = item.querySelector('.talle-check');
      return !item.classList.contains('d-none') && !check?.checked;
    });

  if (coincidencias.length !== 1) return;

  const check = coincidencias[0].querySelector('.talle-check');
  if (!check) return;

  check.checked = true;
  actualizarTallesSeleccionados();
  filtrarTallesParSuelto();
}


async function actualizarColoresDisponibles() {
  const seleccionados = new Set(
    [...document.querySelectorAll('.color-check:checked')].map(check => check.value)
  );
  const lista = await obtenerListado(['/api/maestros/colores']);
  colores = lista;
  pintarColores(colores);
  document.querySelectorAll('.color-check').forEach(check => {
    check.checked = seleccionados.has(check.value);
  });
  actualizarCantidadColores();
  filtrarColores();
}

async function actualizarAltaYColores() {
  try {
    await cargarAlta();
    await actualizarColoresDisponibles();
  } catch (error) {
    mostrarAlerta(error.message, 'danger');
  }
}

function pintarColores(lista) {
  const contenedor = document.getElementById('listaColores');
  contenedor.innerHTML = '';
  for (const fila of lista) {
    const codigo = obtenerCampo(fila, ['CODIGO_COLOR','codigoColor']);
    const detalle = obtenerCampo(fila, ['DETALLE_COLOR','detalleColor']);
    if (!codigo) continue;

    const div = document.createElement('div');
    div.className = 'form-check app-color-item';
    div.dataset.texto = `${codigo} ${detalle || ''}`.toUpperCase();

    const input = document.createElement('input');
    input.className = 'form-check-input color-check';
    input.type = 'checkbox';
    input.value = codigo;
    input.id = `color_${codigo}`;
    input.addEventListener(
      'change',
      () => {
        actualizarCantidadColores();
        actualizarImagenesProducto();
      }
    );

    const label = document.createElement('label');
    label.className = 'form-check-label';
    label.htmlFor = input.id;
    label.textContent = (detalle ? `${codigo} - ${detalle}` : String(codigo)) + (fila.PENDIENTE_MAESTRO ? ' — PENDIENTE EN PRESEA' : '');

    div.append(input, label);
    contenedor.appendChild(div);
  }

  actualizarCantidadColores();
}

function pintarColoresSeleccionados() {
  const contenedor =
    document.getElementById('coloresSeleccionados');

  if (!contenedor) return;

  const seleccionados =
    [...document.querySelectorAll('.color-check:checked')];

  contenedor.innerHTML = '';

  if (!seleccionados.length) {
    contenedor.classList.add('d-none');
    contenedor.classList.remove('d-flex');
    return;
  }

  contenedor.classList.remove('d-none');
  contenedor.classList.add('d-flex');

  for (const check of seleccionados) {
    const label =
      document.querySelector(`label[for="${CSS.escape(check.id)}"]`);

    const textoColor =
      label?.textContent?.trim() || check.value;

    const chip = document.createElement('span');
    chip.className =
      'badge rounded-pill text-bg-primary d-inline-flex align-items-center gap-2 px-3 py-2';

    const texto = document.createElement('span');
    texto.textContent = textoColor;

    const quitar = document.createElement('button');
    quitar.type = 'button';
    quitar.className =
      'btn btn-sm p-0 border-0 text-white lh-1';
    quitar.style.fontSize = '1rem';
    quitar.style.fontWeight = '700';
    quitar.style.boxShadow = 'none';
    quitar.setAttribute(
      'aria-label',
      `Quitar color ${textoColor}`
    );
    quitar.textContent = '×';

    quitar.addEventListener('click', () => {
      check.checked = false;
      actualizarCantidadColores();
      filtrarColores();
      actualizarImagenesProducto();
    });

    chip.append(texto, quitar);
    contenedor.appendChild(chip);
  }
}

function actualizarCantidadColores() {
  const cantidad = document.querySelectorAll('.color-check:checked').length;
  document.getElementById('cantidadColores').textContent = `${cantidad} seleccionado${cantidad === 1 ? '' : 's'}`;
  pintarColoresSeleccionados();
  renderizarDistribucionTallesMixtos();
}

function actualizarDisponibilidadTallesMixtos() {
  const contenedor = document.getElementById('contenedorTallesMixtos');
  const disponible = puedeUsarTallesMixtos && normalizarTipo(altaActual?.TIPO_PRODUCTO) === 'MODULO';
  contenedor?.classList.toggle('d-none', !disponible);
  if (!disponible) {
    const switchMixto = document.getElementById('tallesMixtos');
    if (switchMixto) switchMixto.checked = false;
    distribucionTallesMixtos.clear();
  }
  renderizarDistribucionTallesMixtos();
}

function moduloSeleccionadoParaMixto() {
  if (codigosModulosSeleccionados.length !== 1) return null;
  return modulos.find(fila => obtenerDatosModulo(fila).codigo === codigosModulosSeleccionados[0]) || null;
}

function coloresDisponiblesParaMixto() {
  return colores.filter(fila => {
    const codigo = String(obtenerCampo(fila, ['CODIGO_COLOR','codigoColor'])).trim();
    const detalle = String(obtenerCampo(fila, ['DETALLE_COLOR','detalleColor'])).trim().toUpperCase();
    return codigo && !['MIX', 'MIXED'].includes(detalle);
  });
}

function renderizarDistribucionTallesMixtos() {
  const activado = Boolean(document.getElementById('tallesMixtos')?.checked);
  const panel = document.getElementById('panelDistribucionTallesMixtos');
  const tabla = document.getElementById('tablaTallesMixtos');
  const aviso = document.getElementById('avisoTallesMixtos');
  const resumen = document.getElementById('resumenTallesMixtos');
  panel?.classList.toggle('d-none', !activado);
  if (!activado || !tabla) return;

  const modulo = moduloSeleccionadoParaMixto();
  const listaColores = coloresDisponiblesParaMixto();
  tabla.innerHTML = '';
  if (!modulo) {
    if (aviso) aviso.textContent = 'Seleccioná exactamente una curva para configurar talles mixtos.';
    if (resumen) resumen.textContent = '';
    return;
  }
  if (!listaColores.length) {
    if (aviso) aviso.textContent = 'No hay colores disponibles para asignar a los sueltos.';
    if (resumen) resumen.textContent = '';
    return;
  }

  const talles = columnasTallesModuloMixto
    .map(([columna, talle]) => ({ columna, talle, pares: Number(modulo[columna] || 0) }))
    .filter(item => item.pares > 0);
  if (aviso) aviso.textContent = 'Distribuí los pares de cada talle entre uno o más colores. El subtotal de cada talle debe coincidir con la curva.';

  const codigosDisponibles = new Set(listaColores.map(color => String(obtenerCampo(color, ['CODIGO_COLOR','codigoColor']))));
  for (const item of talles) {
    const guardado = distribucionTallesMixtos.get(item.talle);
    const anteriores = Array.isArray(guardado) ? guardado : guardado ? [guardado] : [];
    const asignaciones = anteriores
      .filter(fila => !fila.codigoColor || codigosDisponibles.has(String(fila.codigoColor)))
      .map(fila => ({ codigoColor: String(fila.codigoColor), pares: Number(fila.pares) || 0 }));
    if (!asignaciones.length) {
      asignaciones.push({
        codigoColor: [...document.querySelectorAll('.color-check:checked')]
          .map(input => input.value).find(codigo => codigosDisponibles.has(codigo)) || '',
        pares: item.pares
      });
    }
    distribucionTallesMixtos.set(item.talle, asignaciones);

    asignaciones.forEach((asignacion, indice) => {
      const tr = document.createElement('tr');
      tr.dataset.talle = item.talle;
      tr.dataset.indice = String(indice);
      const opciones = '<option value="">Seleccioná un color…</option>' + listaColores.map(color => {
        const codigo = String(obtenerCampo(color, ['CODIGO_COLOR','codigoColor']));
        const detalle = String(obtenerCampo(color, ['DETALLE_COLOR','detalleColor']) || codigo);
        return `<option value="${escapar(codigo)}" ${codigo === asignacion.codigoColor ? 'selected' : ''}>${escapar(codigo)} - ${escapar(detalle)}</option>`;
      }).join('');
      tr.innerHTML = `<td>${indice === 0 ? `<strong>${escapar(item.talle)}</strong><div class="small text-secondary">${item.pares} par${item.pares === 1 ? '' : 'es'} en curva</div>` : ''}</td><td><select class="form-select form-select-sm talle-mixto-color" data-talle="${escapar(item.talle)}">${opciones}</select></td><td><input class="form-control form-control-sm text-end talle-mixto-pares" data-talle="${escapar(item.talle)}" type="number" min="1" step="1" value="${asignacion.pares}"></td><td class="text-end text-nowrap"><button type="button" class="btn btn-sm btn-outline-primary talle-mixto-agregar" title="Agregar otro color al talle">+</button>${asignaciones.length > 1 ? ' <button type="button" class="btn btn-sm btn-outline-danger talle-mixto-quitar" title="Quitar color">×</button>' : ''}</td>`;
      tabla.appendChild(tr);
    });
  }

  for (const clave of [...distribucionTallesMixtos.keys()]) {
    if (!talles.some(item => item.talle === clave)) distribucionTallesMixtos.delete(clave);
  }
  tabla.querySelectorAll('.talle-mixto-color,.talle-mixto-pares').forEach(campo => {
    campo.addEventListener('change', actualizarFilaTalleMixto);
    campo.addEventListener('input', actualizarFilaTalleMixto);
  });
  tabla.querySelectorAll('.talle-mixto-agregar').forEach(boton => boton.addEventListener('click', agregarColorATalleMixto));
  tabla.querySelectorAll('.talle-mixto-quitar').forEach(boton => boton.addEventListener('click', quitarColorDeTalleMixto));
  actualizarResumenTallesMixtos();
}

function actualizarFilaTalleMixto(event) {
  const talle = event.currentTarget.dataset.talle;
  const tr = event.currentTarget.closest('tr');
  const indice = Number(tr?.dataset.indice || 0);
  const filas = distribucionTallesMixtos.get(talle) || [];
  filas[indice] = {
    codigoColor: tr?.querySelector('.talle-mixto-color')?.value || '',
    pares: Number(tr?.querySelector('.talle-mixto-pares')?.value || 0)
  };
  distribucionTallesMixtos.set(talle, filas);
  actualizarResumenTallesMixtos();
}

function agregarColorATalleMixto(event) {
  const tr = event.currentTarget.closest('tr');
  const talle = tr?.dataset.talle;
  const filas = distribucionTallesMixtos.get(talle) || [];
  const usados = new Set(filas.map(fila => String(fila.codigoColor)));
  const disponible = coloresDisponiblesParaMixto().find(color =>
    !usados.has(String(obtenerCampo(color, ['CODIGO_COLOR','codigoColor'])))
  );
  if (!disponible) {
    mostrarAlerta('No quedan colores seleccionados para agregar a este talle.', 'warning');
    return;
  }
  const donante = filas.find(fila => Number(fila.pares) > 1);
  if (donante) donante.pares = Number(donante.pares) - 1;
  filas.push({
    codigoColor: String(obtenerCampo(disponible, ['CODIGO_COLOR','codigoColor'])),
    pares: 1
  });
  distribucionTallesMixtos.set(talle, filas);
  renderizarDistribucionTallesMixtos();
}

function quitarColorDeTalleMixto(event) {
  const tr = event.currentTarget.closest('tr');
  const talle = tr?.dataset.talle;
  const indice = Number(tr?.dataset.indice || 0);
  const filas = distribucionTallesMixtos.get(talle) || [];
  filas.splice(indice, 1);
  distribucionTallesMixtos.set(talle, filas);
  renderizarDistribucionTallesMixtos();
}

function actualizarResumenTallesMixtos() {
  const modulo = moduloSeleccionadoParaMixto();
  const asignados = [...distribucionTallesMixtos.values()].flat().reduce((total, fila) => total + (Number(fila.pares) || 0), 0);
  const requeridos = Number(modulo?.PARES || modulo?.pares || 0);
  const resumen = document.getElementById('resumenTallesMixtos');
  if (!resumen) return;
  resumen.textContent = `Pares asignados: ${asignados} de ${requeridos}`;
  resumen.className = `fw-semibold text-end ${asignados === requeridos ? 'text-success' : 'text-danger'}`;
}

function filtrarColores() {
  const texto = document.getElementById('buscarColor').value.trim().toUpperCase();

  document.querySelectorAll('.app-color-item').forEach(item => {
    const check = item.querySelector('.color-check');
    const seleccionado = Boolean(check?.checked);
    const coincide = !texto || item.dataset.texto.includes(texto);

    // Los colores ya seleccionados permanecen siempre visibles,
    // aunque no coincidan con el filtro de búsqueda.
    item.classList.toggle(
      'd-none',
      !seleccionado && !coincide
    );
  });
}


function seleccionarColorConEnter(event) {
  if (moverOpcionConTeclado(event, '#listaColores .app-color-item')) return;
  if (event.key !== 'Enter') return;

  event.preventDefault();

  const activa = opcionActivaConTeclado('#listaColores .app-color-item');
  if (activa) {
    const checkActivo = activa.querySelector('.color-check');
    if (checkActivo && !checkActivo.checked) {
      checkActivo.checked = true;
      actualizarCantidadColores();
      filtrarColores();
      actualizarImagenesProducto();
    }
    activa.classList.remove('is-keyboard-active');
    return;
  }

  const texto = normalizarBusqueda(
    event.currentTarget?.value
  );

  filtrarColores();

  const coincidencias =
    [...document.querySelectorAll('.app-color-item')]
      .filter(item => {
        const check = item.querySelector('.color-check');

        return (
          !check?.checked &&
          (!texto || normalizarBusqueda(item.dataset.texto).includes(texto))
        );
      });

  if (coincidencias.length !== 1) return;

  const check = coincidencias[0].querySelector('.color-check');
  if (!check) return;

  check.checked = true;
  actualizarCantidadColores();
  filtrarColores();
  actualizarImagenesProducto();
}

function configurarEventos() {

  document
    .getElementById('buscarModelo')
    ?.addEventListener(
      'input',
      filtrarModelos
    );

  document
    .getElementById('buscarModelo')
    ?.addEventListener(
      'keydown',
      seleccionarModeloConEnter
    );

  document
    .getElementById('btnLimpiarModelo')
    ?.addEventListener(
      'click',
      limpiarModeloSeleccionado
    );

  document
    .getElementById('licenciaModelo')
    ?.addEventListener(
      'change',
      cambiarLicenciaModelo
    );

  document
    .getElementById('buscarModulo')
    ?.addEventListener(
      'input',
      filtrarModulos
    );

  document
    .getElementById('buscarModulo')
    ?.addEventListener(
      'keydown',
      seleccionarModuloConEnter
    );

  document
    .getElementById('btnLimpiarModulo')
    ?.addEventListener(
      'click',
      limpiarModuloSeleccionado
    );

  document.getElementById('formProducto').addEventListener('submit', agregarProducto);
  document.getElementById('buscarTalle')?.addEventListener('input', filtrarTallesParSuelto);
  document.getElementById('buscarTalle')?.addEventListener('keydown', seleccionarTalleConEnter);
  document.getElementById('buscarColor').addEventListener('input', filtrarColores);
  document.getElementById('buscarColor').addEventListener('keydown', seleccionarColorConEnter);
  document.getElementById('tallesMixtos')?.addEventListener('change', event => {
    if (event.currentTarget.checked && codigosModulosSeleccionados.length > 1) {
      mostrarAlerta('Para utilizar talles mixtos debe seleccionar una sola curva.', 'warning');
    }
    distribucionTallesMixtos.clear();
    renderizarDistribucionTallesMixtos();
  });
  document.getElementById('btnActualizarAlta').addEventListener('click', actualizarAltaYColores);
  document.getElementById('btnVolverAltas').addEventListener('click', volverAAltas);
  document.getElementById('btnAnularAlta')?.addEventListener('click', anularAlta);
  document.getElementById('btnBorradorExcel')?.addEventListener('click', () => exportarBorradorExcel('MODULOS'));
  document.getElementById('btnBorradorExcelSueltos')?.addEventListener('click', () => exportarBorradorExcel('SUELTOS'));
  document.getElementById('btnDescargarImagenesAlta')?.addEventListener('click', descargarImagenesAlta);
  document.getElementById('btnEnviarFotosErp')?.addEventListener('click', enviarFotosErp);
  document.getElementById('btnValidarAlta').addEventListener('click', validarAlta);
  document.getElementById('btnPreviewAlta').addEventListener('click', mostrarPreview);
  document.getElementById('btnExportarPreviewExcel')?.addEventListener('click', exportarPreviewExcel);

  document
    .querySelectorAll('#modalPreviewExportacion [data-bs-dismiss="modal"]')
    .forEach((boton) => {
      boton.addEventListener('click', () => {
        const modalElemento = document.getElementById('modalPreviewExportacion');
        if (!modalElemento || typeof bootstrap === 'undefined') return;

        bootstrap.Modal
          .getOrCreateInstance(modalElemento)
          .hide();
      });
    });

  document.getElementById('btnExportarAlta').addEventListener('click', exportarAlta);
  document.getElementById('formEditarInformacionProducto')?.addEventListener('submit', guardarInformacionProducto);
  document.getElementById('btnEliminarFamiliasSeleccionadas')?.addEventListener('click', eliminarFamiliasSeleccionadas);
  document.getElementById('seleccionarTodasFamilias')?.addEventListener('change', manejarSeleccionTodasFamilias);

  document
    .getElementById('tablaProductosAlta')
    .addEventListener('click', manejarAccionesDetalle);

  document
    .getElementById('tablaProductosAlta')
    .addEventListener('change', manejarCambioImagenDetalle);

  document
    .getElementById('tablaProductosAlta')
    .addEventListener('change', manejarSeleccionFamilia);

  document
    .getElementById('tablaProductosAlta')
    .addEventListener('dragenter', manejarArrastreImagenDetalle);

  document
    .getElementById('tablaProductosAlta')
    .addEventListener('dragover', manejarArrastreImagenDetalle);

  document
    .getElementById('tablaProductosAlta')
    .addEventListener('dragleave', manejarSalidaArrastreImagenDetalle);

  document
    .getElementById('tablaProductosAlta')
    .addEventListener('drop', manejarDropImagenDetalle);

  document
    .getElementById('tablaProductosAlta')
    .addEventListener('click', activarZonaPegadoImagen);

  document.addEventListener('paste', manejarPegadoImagenDetalle);

  document
    .getElementById('filtroProductosTexto')
    ?.addEventListener('input', aplicarFiltrosProductos);

  document
    .getElementById('filtroProductosEstado')
    ?.addEventListener('change', aplicarFiltrosProductos);

  document
    .getElementById('filtroProductosTipo')
    ?.addEventListener('change', aplicarFiltrosProductos);

  document
    .getElementById('filtroProductosOrigen')
    ?.addEventListener('change', aplicarFiltrosProductos);

  document
    .getElementById('filtroProductosImagen')
    ?.addEventListener('change', aplicarFiltrosProductos);

  document
    .getElementById('btnLimpiarFiltrosProductos')
    ?.addEventListener('click', limpiarFiltrosProductos);
}

async function agregarProducto(event) {
  event.preventDefault();
  ocultarAlerta();

  const form = event.currentTarget;

  if (!valor('codigoModelo')) {
    mostrarAlerta(
      'Debe seleccionar un modelo.',
      'warning'
    );

    document
      .getElementById('buscarModelo')
      ?.focus();

    return;
  }

  if (!validarBuscadoresMaestro()) {
    return;
  }

  if (!form.checkValidity()) {
    form.classList.add('was-validated');
    return;
  }

  const codigosColor = [...document.querySelectorAll('.color-check:checked')].map(input => input.value);
  if (!codigosColor.length && !document.getElementById('tallesMixtos')?.checked) {
    mostrarAlerta('Debe seleccionar al menos un color.', 'warning');
    return;
  }

  const payload = {
    codigoModelo: valor('codigoModelo'),
    codigoProveedor: valor('codigoProveedor'),
    codigoGrupo: valor('codigoGrupo'),
    codigoSubgrupo: valor('codigoSubgrupo'),
    codigoLinea: valor('codigoLinea'),
    codigoDeporte: valor('codigoDeporte'),
    codigoEdad: valor('codigoEdad'),
    sexo: valor('codigoSexo'),
    codigoPais: valor('codigoPais'),
    codigosColor,
    coNew: valor('coNew'),
    muestra: valor('muestra'),
    comentario: valor('comentario'),
    correcciones: valor('correcciones'),
    materialCalzado: valor('materialCalzado'),
    materialSuela: valor('materialSuela'),
    tipoAjuste: valor('tipoAjuste'),
    descripcion: valor('descripcion'),
    flow: valor('flow'),
    usuario: valor('usuarioProducto').toUpperCase()
  };

  if (normalizarTipo(altaActual.TIPO_PRODUCTO) === 'MODULO') {

    if (!codigosModulosSeleccionados.length) {
      mostrarAlerta(
        'Debe seleccionar al menos una curva / módulo.',
        'warning'
      );

      document
        .getElementById('buscarModulo')
        ?.focus();

      return;
    }

    // El backend asigna una clasificación independiente a cada curva por su rango.
    // Edad y Sexo se conservan como información del producto, pero no deciden el módulo.
    payload.codigoClasificacion = valor('codigoClasificacion');

    if (document.getElementById('tallesMixtos')?.checked) {
      if (!puedeUsarTallesMixtos) {
        mostrarAlerta('No tiene permiso para generar módulos con talles mixtos.', 'danger');
        return;
      }
      if (codigosModulosSeleccionados.length !== 1) {
        mostrarAlerta('Los talles mixtos requieren seleccionar exactamente una curva.', 'warning');
        return;
      }
      const filas = [...document.querySelectorAll('#tablaTallesMixtos tr')].map(tr => ({
        codigoTalle: tr.querySelector('.talle-mixto-color')?.dataset.talle || '',
        codigoColor: tr.querySelector('.talle-mixto-color')?.value || '',
        pares: Number(tr.querySelector('.talle-mixto-pares')?.value || 0)
      }));
      const modulo = moduloSeleccionadoParaMixto();
      const total = filas.reduce((suma, fila) => suma + fila.pares, 0);
      const requerido = Number(modulo?.PARES || modulo?.pares || 0);
      if (!filas.length || filas.some(fila => !fila.codigoColor || !Number.isInteger(fila.pares) || fila.pares <= 0)) {
        mostrarAlerta('Completá el color y una cantidad válida para cada talle.', 'warning');
        return;
      }
      const combinaciones = new Set();
      for (const fila of filas) {
        const clave = `${fila.codigoTalle}|${fila.codigoColor}`;
        if (combinaciones.has(clave)) {
          mostrarAlerta(`El color elegido está repetido para el talle ${fila.codigoTalle}.`, 'warning');
          return;
        }
        combinaciones.add(clave);
      }
      for (const [columna, talle] of columnasTallesModuloMixto) {
        const esperado = Number(modulo?.[columna] || 0);
        if (esperado <= 0) continue;
        const subtotal = filas
          .filter(fila => fila.codigoTalle === talle)
          .reduce((suma, fila) => suma + fila.pares, 0);
        if (subtotal !== esperado) {
          mostrarAlerta(`El talle ${talle} suma ${subtotal} pares y la curva requiere ${esperado}.`, 'warning');
          return;
        }
      }
      if (total !== requerido) {
        mostrarAlerta(`La distribución suma ${total} pares y la curva requiere ${requerido}.`, 'warning');
        return;
      }
      payload.tallesMixtos = true;
      payload.distribucionTallesMixtos = filas;
      payload.codigosColor = [...new Set(filas.map(fila => fila.codigoColor))];
    }

  } else {
    payload.codigosTalle = [
      ...document.querySelectorAll('.talle-check:checked')
    ].map(input => input.value);

    if (!payload.codigosTalle.length) {
      mostrarAlerta('Debe seleccionar al menos un talle.', 'warning');
      document.getElementById('buscarTalle')?.focus();
      return;
    }
  }

  const cuerpoSolicitud =
    normalizarTipo(altaActual.TIPO_PRODUCTO) === 'MODULO'
      ? {
          ...payload,
          codigosModulo: codigosModulosSeleccionados
      }
      : {
          ...payload,
          codigosTalle: payload.codigosTalle
        };

  const btn = document.getElementById('btnAgregarProducto');

  try {
    btn.disabled = true;
    btn.textContent = 'Generando...';

    const resultado = extraerDatos(await apiJson(`/api/altas/${ID_ALTA}/detalle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(cuerpoSolicitud)
    }));

    const cantidad =
      resultado?.cantidad ??
      resultado?.cantidadGenerados ??
      resultado?.productos?.length ??
      null;

    const omitidos =
      Array.isArray(resultado?.omitidos)
        ? resultado.omitidos
        : [];

    const cantidadOmitidos =
      Number(
        resultado?.cantidadOmitidos ??
        omitidos.length ??
        0
      ) || 0;

    if (cantidadOmitidos > 0) {
      const omitidosMismaAlta =
        omitidos.filter(
          item =>
            item?.motivo === 'YA_EXISTE_EN_ALTA' ||
            item?.motivo === 'DUPLICADO_OPERACION'
        ).length;

      const omitidosOtraAlta =
        omitidos.filter(
          item =>
            item?.motivo === 'YA_EXISTE_EN_OTRA_ALTA'
        ).length;

      const partesMensaje = [];

      if (cantidad !== null) {
        partesMensaje.push(
          `Familia generada correctamente: ${cantidad} registro(s) nuevo(s).`
        );
      } else {
        partesMensaje.push(
          'Familia generada correctamente.'
        );
      }

      if (omitidosMismaAlta > 0) {
        partesMensaje.push(
          `${omitidosMismaAlta} par(es) suelto(s) ya forman parte de otra familia de esta Alta y no necesitan volver a generarse.`
        );
      }

      if (omitidosOtraAlta > 0) {
        partesMensaje.push(
          `${omitidosOtraAlta} producto(s) ya forman parte de otra Alta activa y fueron omitidos.`
        );
      }

      const omitidosSinDetalle =
        Math.max(
          0,
          cantidadOmitidos -
          omitidosMismaAlta -
          omitidosOtraAlta
        );

      if (omitidosSinDetalle > 0) {
        partesMensaje.push(
          `${omitidosSinDetalle} producto(s) adicional(es) ya existían y fueron omitidos.`
        );
      }

      mostrarAlerta(
        partesMensaje.join(' '),
        omitidosOtraAlta > 0
          ? 'warning'
          : 'info'
      );
    } else {
      mostrarAlerta(
        cantidad !== null
          ? `Producto agregado correctamente. Se generaron ${cantidad} registros.`
          : 'Producto agregado correctamente.',
        'success'
      );
    }

    // Conservamos los colores seleccionados después de generar la familia.
    // Esto permite cargar otra familia con la misma paleta sin volver a marcarlos.
    const switchTallesMixtos = document.getElementById('tallesMixtos');
    if (switchTallesMixtos) switchTallesMixtos.checked = false;
    distribucionTallesMixtos.clear();
    renderizarDistribucionTallesMixtos();
    actualizarCantidadColores();
    actualizarImagenesProducto();
    await cargarAlta();

  } catch (error) {
    mostrarAlerta(error.message, 'danger');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Agregar producto';
  }
}


/* ============================================================
   IMAGENES POR FAMILIA
   La fila PRINCIPAL administra la imagen.
   Los hijos automáticos usan la misma imagen.

   Archivo físico:
   COD_AÑO + COD_TEMPORADA + COD_MODELO + COD_COLOR + .JPG/.PNG
   ============================================================ */

async function actualizarImagenesProducto() {
  /* Compatibilidad con llamadas anteriores.
     Las imágenes ahora se pintan dentro de la tabla. */
}


function puedeModificarImagenes() {
  return [
    'BORRADOR',
    'VALIDADO',
    'EXPORTADO',
    'PARCIAL_ERP',
    'GENERADO_OK_EN_ERP',
    'SIN_NOVEDADES_ERP'
  ].includes(
    estadoAlta()
  );
}


function parametrosImagenFamilia(fila) {
  return {
    idAlta:
      ID_ALTA,

    ano:
      String(
        altaActual?.CODIGO_ANO ?? ''
      ).trim(),

    temporada:
      String(
        altaActual?.CODIGO_TEMPORADA ?? ''
      ).trim(),

    modelo:
      String(
        fila?.CODIGO_MODELO ?? ''
      ).trim(),

    color:
      String(
        fila?.CODIGO_COLOR ?? ''
      ).trim()
  };
}


function nombreBaseImagenFamilia(fila) {
  const p =
    parametrosImagenFamilia(
      fila
    );

  return (
    p.ano +
    p.temporada +
    p.modelo +
    p.color
  );
}


function idImagenFamilia(fila) {
  return (
    String(
      fila?.ID_DETALLE ??
      fila?.idDetalle ??
      ''
    )
  ).replace(
    /[^A-Za-z0-9_-]/g,
    '_'
  );
}


function urlEstadoImagenFamilia(fila) {
  const p =
    parametrosImagenFamilia(
      fila
    );

  return (
    '/api/imagenes/estado?' +
    new URLSearchParams({
      idAlta:
        p.idAlta,
      ano:
        p.ano,
      temporada:
        p.temporada,
      modelo:
        p.modelo,
      color:
        p.color
    }).toString()
  );
}


function urlArchivoImagenFamilia(fila) {
  const p =
    parametrosImagenFamilia(
      fila
    );

  return (
    '/api/imagenes/archivo?' +
    new URLSearchParams({
      idAlta:
        p.idAlta,
      ano:
        p.ano,
      temporada:
        p.temporada,
      modelo:
        p.modelo,
      color:
        p.color,
      v:
        Date.now()
    }).toString()
  );
}


function htmlImagenFamilia(
  fila,
  esPrincipal
) {
  if (!esPrincipal) {
    return `
      <div
        class="alta-family-image-child"
        title="Usa la misma imagen de la fila principal"
      >
        <span class="alta-family-image-child-icon">↳</span>
        <span>Principal</span>
      </div>
    `;
  }

  const id =
    idImagenFamilia(
      fila
    );

  const editable =
    puedeModificarImagenes();

  const nombre =
    nombreBaseImagenFamilia(
      fila
    );

  return `
    <div
      class="alta-family-image${editable ? ' alta-family-image--editable' : ''}"
      data-id-imagen="${escapar(id)}"
      data-imagen-editable="${editable ? 'true' : 'false'}"
      ${editable ? 'tabindex="0"' : ''}
      title="${escapar(nombre)}.JPG / PNG${editable ? ' · Arrastrá o pegá con Ctrl+V' : ''}"
    >
      <div class="alta-family-image-preview">
        <div
          id="sinFotoFila_${id}"
          class="alta-family-image-empty"
        >
          <span class="alta-family-image-empty-icon">▧</span>
          <span class="alta-family-image-empty-text">Sin foto</span>
        </div>

        <img
          id="fotoFila_${id}"
          class="d-none"
          alt="Imagen ${escapar(
            fila.DETALLE_PRODUCTO ??
            fila.DETALLE ??
            ''
          )}"
        >
      </div>

      <div
        id="estadoFotoFila_${id}"
        class="alta-family-image-status"
      >
        Revisando...
      </div>

      ${
        editable
          ? `
            <div class="alta-family-image-actions">
              <label
                class="btn btn-sm btn-outline-primary alta-family-image-button mb-0"
                title="Seleccionar una imagen JPG o PNG"
              >
                <span id="textoFotoFila_${id}">
                  Agregar
                </span>

                <input
                  type="file"
                  class="d-none control-imagen-producto"
                  accept=".jpg,.jpeg,.png,image/jpeg,image/png"
                  data-accion="seleccionar-imagen-familia"
                  data-id-detalle="${escapar(
                    fila.ID_DETALLE ??
                    fila.idDetalle ??
                    ''
                  )}"
                >
              </label>

              <small class="text-secondary d-block mt-1">
                Arrastrá o pegá con Ctrl+V
              </small>

              <small class="text-secondary d-block">
                Máximo 350 KB
              </small>

            </div>
          `
          : `
            <div class="alta-family-image-readonly">
              Solo lectura
            </div>
          `
      }
    </div>
  `;
}


function buscarFilaDetallePorId(
  idDetalle
) {
  return detalleActual()
    .find(
      item =>
        String(
          item.ID_DETALLE ??
          item.idDetalle ??
          ''
        ) ===
        String(
          idDetalle
        )
    ) || null;
}


async function cargarEstadoImagenFila(
  fila
) {
  const id =
    idImagenFamilia(
      fila
    );

  const img =
    document.getElementById(
      `fotoFila_${id}`
    );

  if (!img) return;

  const sinFoto =
    document.getElementById(
      `sinFotoFila_${id}`
    );

  const estado =
    document.getElementById(
      `estadoFotoFila_${id}`
    );

  const textoBoton =
    document.getElementById(
      `textoFotoFila_${id}`
    );

  try {
    const data =
      await apiJson(
        urlEstadoImagenFamilia(
          fila
        )
      );

    if (
      data.existe
    ) {
      actualizarFiltroImagenFamilia(fila, 'CON_FOTO');

      img.src =
        urlArchivoImagenFamilia(
          fila
        );

      img.classList.remove(
        'd-none'
      );

      sinFoto?.classList.add(
        'd-none'
      );

      if (estado) {
        estado.textContent =
          'Imagen guardada';

        estado.className =
          'alta-family-image-status text-success';
      }

      const contenedor =
        img.closest(
          '.alta-family-image'
        );

      if (
        contenedor &&
        data.archivo
      ) {
        contenedor.title =
          data.archivo;
      }

      if (textoBoton) {
        textoBoton.textContent =
          'Reemplazar';
      }

    } else {
      actualizarFiltroImagenFamilia(fila, 'SIN_FOTO');

      img.removeAttribute('src');
      img.classList.add('d-none');
      sinFoto?.classList.remove('d-none');

      if (estado) {
        estado.textContent =
          'Sin imagen';

        estado.className =
          'alta-family-image-status text-secondary';
      }

      if (textoBoton) {
        textoBoton.textContent =
          'Agregar imagen';
      }
    }

  } catch (error) {
    actualizarFiltroImagenFamilia(fila, 'ERROR');

    if (estado) {
      estado.textContent =
        'Error';

      estado.className =
        'alta-family-image-status text-danger';
    }
  }
}


function actualizarFiltroImagenFamilia(fila, valor) {
  const id = String(
    fila.ID_DETALLE ??
    fila.idDetalle ??
    ''
  );

  if (!id) return;

  document
    .querySelectorAll('#tablaProductosAlta tr')
    .forEach(filaTabla => {
      const perteneceFamilia =
        filaTabla.dataset.idFamiliaPrincipal === id ||
        filaTabla.dataset.idPadreFamilia === id;

      if (perteneceFamilia) {
        filaTabla.dataset.filtroImagen = valor;
      }
    });

  if (document.getElementById('filtroProductosImagen')?.value) {
    aplicarFiltrosProductos();
  }
}


async function manejarCambioImagenDetalle(
  event,
  archivoArrastrado = null
) {
  const input =
    event.target.closest(
      '[data-accion="seleccionar-imagen-familia"]'
    );

  if (!input) return;

  const fila =
    buscarFilaDetallePorId(
      input.dataset.idDetalle
    );

  if (!fila) return;

  const archivo =
    archivoArrastrado ||
    input.files?.[0];

  const id =
    idImagenFamilia(
      fila
    );

  if (!archivo) {
    cargarEstadoImagenFila(
      fila
    );

    return;
  }

  if (
    ![
      'image/jpeg',
      'image/png'
    ].includes(
      archivo.type
    )
  ) {
    mostrarAlerta(
      'La imagen debe ser JPG o PNG.',
      'warning'
    );

    input.value = '';
    return;
  }

  if (
    archivo.size >
    350 * 1024
  ) {
    mostrarAlerta(
      'La imagen supera el máximo permitido de 350 KB.',
      'warning'
    );

    input.value = '';
    return;
  }

  const img =
    document.getElementById(
      `fotoFila_${id}`
    );

  const sinFoto =
    document.getElementById(
      `sinFotoFila_${id}`
    );

  const estado =
    document.getElementById(
      `estadoFotoFila_${id}`
    );

  const extension =
    archivo.type ===
      'image/png'
        ? '.png'
        : '.jpg';

  if (img) {
    img.src =
      URL.createObjectURL(
        archivo
      );

    img.classList.remove(
      'd-none'
    );
  }

  sinFoto?.classList.add(
    'd-none'
  );

  if (estado) {
    estado.textContent =
      'Vista previa';

    estado.className =
      'alta-family-image-status text-primary';
  }

  const contenedor =
    img?.closest(
      '.alta-family-image'
    );

  if (contenedor) {
    contenedor.title =
      nombreBaseImagenFamilia(
        fila
      ) +
      extension;
  }

  await guardarImagenFamilia(
    input,
    archivo
  );
}


function zonaArrastreImagenDetalle(
  event
) {
  return event.target.closest(
    '.alta-family-image[data-imagen-editable="true"]'
  );
}


function manejarArrastreImagenDetalle(
  event
) {
  const zona =
    zonaArrastreImagenDetalle(
      event
    );

  if (!zona) return;

  event.preventDefault();

  if (event.dataTransfer) {
    event.dataTransfer.dropEffect =
      'copy';
  }

  zona.classList.add(
    'is-dragging'
  );
}


function manejarSalidaArrastreImagenDetalle(
  event
) {
  const zona =
    zonaArrastreImagenDetalle(
      event
    );

  if (!zona) return;

  if (
    event.relatedTarget &&
    zona.contains(
      event.relatedTarget
    )
  ) {
    return;
  }

  zona.classList.remove(
    'is-dragging'
  );
}


async function manejarDropImagenDetalle(
  event
) {
  const zona =
    zonaArrastreImagenDetalle(
      event
    );

  if (!zona) return;

  event.preventDefault();

  zona.classList.remove(
    'is-dragging'
  );

  const archivo =
    event.dataTransfer
      ?.files?.[0];

  if (!archivo) return;

  const input =
    zona.querySelector(
      '[data-accion="seleccionar-imagen-familia"]'
    );

  if (!input) return;

  await manejarCambioImagenDetalle(
    { target: input },
    archivo
  );
}


function activarZonaPegadoImagen(event) {
  const zona = zonaArrastreImagenDetalle(event);
  if (!zona) return;
  zonaImagenPegadoActiva = zona;
  zona.focus({ preventScroll: true });
}


async function manejarPegadoImagenDetalle(event) {
  const editableTexto = event.target.closest?.('input, textarea, [contenteditable="true"]');
  if (editableTexto && !event.target.closest?.('.alta-family-image')) return;

  const zona = event.target.closest?.('.alta-family-image[data-imagen-editable="true"]') || zonaImagenPegadoActiva;
  if (!zona || !document.body.contains(zona)) return;

  const imagenes = [...(event.clipboardData?.items || [])]
    .filter(item => item.kind === 'file' && ['image/jpeg', 'image/png'].includes(item.type))
    .map(item => item.getAsFile())
    .filter(Boolean);

  if (!imagenes.length) return;
  event.preventDefault();

  if (imagenes.length > 1) {
    mostrarAlerta('Se pegaron varias imágenes. Se utilizará solamente la primera.', 'warning');
  }

  const input = zona.querySelector('[data-accion="seleccionar-imagen-familia"]');
  if (!input) return;
  await manejarCambioImagenDetalle({ target: input }, imagenes[0]);
}


async function archivoABase64Familia(
  archivo
) {
  return new Promise(
    (resolve, reject) => {
      const lector =
        new FileReader();

      lector.onload =
        () => {
          const resultado =
            String(
              lector.result || ''
            );

          const coma =
            resultado.indexOf(
              ','
            );

          resolve(
            coma >= 0
              ? resultado.slice(
                  coma + 1
                )
              : resultado
          );
        };

      lector.onerror =
        () =>
          reject(
            new Error(
              'No se pudo leer la imagen seleccionada.'
            )
          );

      lector.readAsDataURL(
        archivo
      );
    }
  );
}


async function guardarImagenFamilia(
  input,
  archivoSeleccionado = null
) {
  if (
    !puedeModificarImagenes()
  ) {
    mostrarAlerta(
      'Las imágenes solamente se pueden modificar mientras el Alta permanezca activa.',
      'warning'
    );
    return;
  }

  const fila =
    buscarFilaDetallePorId(
      input.dataset.idDetalle
    );

  if (!fila) {
    mostrarAlerta(
      'No se pudo identificar el producto principal.',
      'danger'
    );
    return;
  }

  const id =
    idImagenFamilia(
      fila
    );

  const archivo =
    archivoSeleccionado ||
    input?.files?.[0];

  if (!archivo) {
    mostrarAlerta(
      'Seleccioná una imagen antes de guardar.',
      'warning'
    );
    return;
  }

  const estado =
    document.getElementById(
      `estadoFotoFila_${id}`
    );

  try {
    input.disabled =
      true;

    if (estado) {
      estado.textContent = 'Guardando imagen...';
      estado.className = 'alta-family-image-status text-primary';
    }

    const contenidoBase64 =
      await archivoABase64Familia(
        archivo
      );

    const resultado =
      await apiJson(
        '/api/imagenes/producto',
        {
          method:
            'POST',

          headers: {
            'Content-Type':
              'application/json'
          },

          body:
            JSON.stringify({
              ...parametrosImagenFamilia(
                fila
              ),
              nombreOriginal: archivo.name,
              contenidoBase64
            })
        }
      );

    input.value = '';

    await cargarEstadoImagenFila(
      fila
    );

    mostrarToastProductos(
      `Imagen ${resultado.archivo} guardada correctamente.`,
      'success'
    );

  } catch (error) {
    if (estado) {
      estado.textContent =
        'Error al guardar';

      estado.className =
        'alta-family-image-status text-danger';
    }

    mostrarAlerta(
      error.message,
      'danger'
    );

  } finally {
    input.disabled =
      false;
  }
}



function obtenerIdsPadresFamilia(fila) {
  const relaciones =
    fila.FAMILIAS_PADRE ??
    fila.familiasPadre ??
    [];

  if (Array.isArray(relaciones) && relaciones.length) {
    return [
      ...new Set(
        relaciones
          .map(Number)
          .filter(
            id =>
              Number.isInteger(id) &&
              id > 0
          )
      )
    ];
  }

  const legado =
    fila.ID_DETALLE_PADRE ??
    fila.idDetallePadre ??
    null;

  if (
    legado !== null &&
    legado !== undefined &&
    legado !== ''
  ) {
    const id = Number(legado);

    return Number.isInteger(id) && id > 0
      ? [id]
      : [];
  }

  return [];
}


function productoInhabilitadoPresea(fila) {
  return (
    fila?.INHABILITADO_PRESEA === true ||
    Number(fila?.INHABILITADO_PRESEA) === 1 ||
    String(fila?.C_ESTADIO || '').trim() === '9'
  );
}


function pintarDetalle() {
  const detalle = Array.isArray(altaActual.detalle)
    ? altaActual.detalle
    : (Array.isArray(altaActual.DETALLE) ? altaActual.DETALLE : []);

  /*
   * Los contadores representan PRODUCTOS FÍSICOS únicos,
   * no cantidad de relaciones visuales con familias.
   */
  document.getElementById('cantidadProductosAlta').textContent = detalle.length;

  const cantidadExistentesERP =
    detalle.filter(
      item =>
        String(item.ESTADO_VALIDACION || '').toUpperCase() === 'EXISTE_ERP'
    ).length;

  document.getElementById('cantidadProductosExistentesERP').textContent =
    cantidadExistentesERP;

  document.getElementById('cantidadProductosExportables').textContent =
    detalle.length - cantidadExistentesERP;

  const tbody = document.getElementById('tablaProductosAlta');
  tbody.innerHTML = '';

  if (!detalle.length) {
    tbody.innerHTML =
      '<tr><td colspan="11" class="text-center py-4 text-secondary">Todavía no hay productos en esta alta.</td></tr>';
    actualizarAccionFamiliasSeleccionadas();
    return;
  }

  const puedeEditar = estadoAlta() === 'BORRADOR';

  const principales =
    detalle.filter(
      item =>
        !esValorVerdadero(
          item.GENERADO_AUTOMATICO
        )
    );

  const automaticos =
    detalle.filter(
      item =>
        esValorVerdadero(
          item.GENERADO_AUTOMATICO
        )
    );

  const hijosPorPadre = new Map();

  for (const hijo of automaticos) {
    for (const idPadre of obtenerIdsPadresFamilia(hijo)) {
      const clave =
        String(idPadre);

      if (!hijosPorPadre.has(clave)) {
        hijosPorPadre.set(clave, []);
      }

      hijosPorPadre
        .get(clave)
        .push(hijo);
    }
  }

  function renderFila(
    fila,
    {
      esPrincipal,
      idPadreVisual = null
    }
  ) {
    const generadoAutomatico =
      esValorVerdadero(
        fila.GENERADO_AUTOMATICO
      );

    const idDetalle =
      fila.ID_DETALLE ??
      fila.idDetalle;

    const tipoDetalle = String(
      fila.TIPO_PRODUCTO_DETALLE ??
      fila.TIPO_PRODUCTO ??
      ''
    ).toUpperCase();

    const puedeEliminar =
      puedeEditar &&
      esPrincipal &&
      idDetalle;

    const selectorFamilia = puedeEliminar
      ? `<input class="form-check-input seleccionar-familia" type="checkbox" value="${escapar(idDetalle)}" data-codigo-alfa="${escapar(fila.CODIGO_ALFA ?? fila.COD_ALFA ?? '')}" ${familiasSeleccionadas.has(String(idDetalle)) ? 'checked' : ''} aria-label="Seleccionar familia ${escapar(fila.CODIGO_ALFA ?? fila.COD_ALFA ?? '')}">`
      : '';

    const cantidadHijos =
      esPrincipal && idDetalle
        ? (
            hijosPorPadre.get(
              String(idDetalle)
            ) || []
          ).length
        : 0;

    const cantidadHijosInhabilitados =
      esPrincipal && idDetalle
        ? (
            hijosPorPadre.get(
              String(idDetalle)
            ) || []
          ).filter(productoInhabilitadoPresea).length
        : 0;

    const avisoFamiliaInhabilitada =
      cantidadHijosInhabilitados > 0
        ? `<span class="badge rounded-pill text-bg-danger alta-family-disabled-badge">${cantidadHijosInhabilitados} INHABILITADO${cantidadHijosInhabilitados === 1 ? '' : 'S'}</span>`
        : '';

    const botonFamilia =
      cantidadHijos > 0
        ? `
          <button
            type="button"
            class="btn btn-sm btn-outline-secondary alta-family-toggle"
            data-accion="toggle-familia"
            data-id-padre="${escapar(idDetalle)}"
            data-cantidad-hijos="${cantidadHijos}"
            aria-expanded="false"
            title="Mostrar productos automáticos de esta familia"
          >
            <span class="alta-family-toggle-icon" aria-hidden="true">▸</span>
            <span class="alta-family-toggle-text">Ver familia (${cantidadHijos})</span>
          </button>
          ${avisoFamiliaInhabilitada}
        `
        : '';

    let botonEliminar = '';

    const botonEditarInformacion =
      puedeEditar && esPrincipal && idDetalle
        ? `
          <button
            type="button"
            class="btn btn-sm btn-outline-primary"
            data-accion="editar-informacion"
            data-id-detalle="${escapar(idDetalle)}"
          >
            Editar información
          </button>
        `
        : '';

    if (puedeEliminar) {
      const texto =
        tipoDetalle === 'MODULO'
          ? 'Eliminar familia'
          : 'Eliminar';

      botonEliminar = `
        <button
          type="button"
          class="btn btn-sm btn-outline-danger"
          data-accion="eliminar-detalle"
          data-id-detalle="${escapar(idDetalle)}"
          data-tipo-detalle="${escapar(tipoDetalle)}"
          data-codigo-alfa="${escapar(fila.CODIGO_ALFA ?? fila.COD_ALFA ?? '')}"
        >
          ${texto}
        </button>
      `;
    }

    const accion =
      (botonFamilia || botonEditarInformacion || botonEliminar)
        ? `
          <div class="alta-family-actions">
            ${botonFamilia}
            ${botonEditarInformacion}
            ${botonEliminar}
          </div>
        `
        : '<span class="text-secondary">-</span>';

    const estadoValidacion =
      String(fila.ESTADO_VALIDACION || 'VALIDO').toUpperCase();

    const inhabilitadoPresea =
      productoInhabilitadoPresea(fila);

    const badgeEstado =
      `<div class="d-flex flex-column align-items-start gap-1">${
        estadoValidacion === 'EXISTE_ERP'
          ? '<span class="badge rounded-pill text-bg-warning px-3 py-2">YA EXISTE EN PRESEA</span>'
          : '<span class="badge rounded-pill text-bg-success px-3 py-2">NUEVO</span>'
      }${
        inhabilitadoPresea
          ? '<span class="badge rounded-pill text-bg-danger px-3 py-2">INHABILITADO EN PRESEA</span>'
          : ''
      }</div>`;

    const tr =
      document.createElement('tr');

    tr.dataset.idDetalleProducto =
      String(idDetalle ?? '');

    if (esPrincipal) {
      tr.classList.add(
        'alta-row-principal'
      );

      tr.dataset.idFamiliaPrincipal =
        String(idDetalle ?? '');

    } else {
      tr.classList.add(
        'alta-row-hijo',
        'd-none'
      );

      if (
        idPadreVisual !== null &&
        idPadreVisual !== undefined
      ) {
        tr.dataset.idPadreFamilia =
          String(idPadreVisual);
      }
    }

    if (estadoValidacion === 'EXISTE_ERP') {
      tr.classList.add(
        'alta-row-existente'
      );

      tr.title =
        fila.OBSERVACION_VALIDACION ||
        'Ya existe en Presea';
    }

    if (inhabilitadoPresea) {
      tr.classList.add(
        'alta-row-inhabilitado'
      );

      tr.title =
        'Producto inhabilitado en Presea (C_ESTADIO 9)';
    }

    const origenFiltro =
      esPrincipal
        ? 'PRINCIPAL'
        : 'AUTOMATICO';

    const estadoFiltro =
      estadoValidacion === 'EXISTE_ERP'
        ? 'EXISTE_ERP'
        : 'NUEVO';

    tr.dataset.filtroTexto = normalizarTextoFiltro([
      fila.CODIGO_ALFA ?? fila.COD_ALFA ?? '',
      fila.DETALLE_PRODUCTO ?? fila.DETALLE ?? '',
      fila.DETALLE_COLOR ?? fila.CODIGO_COLOR ?? '',
      fila.DETALLE_CLASIFICACION ?? fila.CODIGO_CLASIFICACION ?? '',
      fila.DETALLE_MODULO ?? fila.DETALLE_TALLE ??
        fila.CODIGO_MODULO ?? fila.CODIGO_TALLE ?? '',
      inhabilitadoPresea ? 'INHABILITADO PRESEA' : ''
    ].join(' '));

    tr.dataset.filtroEstado =
      inhabilitadoPresea
        ? 'INHABILITADO'
        : estadoFiltro;

    tr.dataset.filtroTipo =
      normalizarTipo(tipoDetalle);

    tr.dataset.filtroOrigen =
      origenFiltro;

    tr.dataset.filtroImagen =
      'CARGANDO';

    const badgeOrigen =
      esPrincipal
        ? '<span class="badge alta-badge-principal">PRINCIPAL</span>'
        : '<span class="badge alta-badge-auto">AUTOMÁTICO</span>';

    const detalleVisual =
      esPrincipal
        ? `<div class="fw-semibold">${escapar(fila.DETALLE_PRODUCTO ?? fila.DETALLE ?? '-')}</div>`
        : `<div class="alta-child-detail"><span class="alta-child-line"></span>${escapar(fila.DETALLE_PRODUCTO ?? fila.DETALLE ?? '-')}</div>`;

    tr.innerHTML = `
      <td class="text-center">${esPrincipal ? selectorFamilia : ''}</td>
      <td class="font-monospace alta-cod-alfa">${escapar(fila.CODIGO_ALFA ?? fila.COD_ALFA ?? '-')}</td>
      <td>${detalleVisual}</td>
      <td>${escapar(fila.TIPO_PRODUCTO_DETALLE ?? fila.TIPO_PRODUCTO ?? '-')}</td>
      <td>${escapar(fila.DETALLE_CLASIFICACION ?? fila.CODIGO_CLASIFICACION ?? '-')}</td>
      <td>${escapar(fila.DETALLE_COLOR ?? fila.CODIGO_COLOR ?? '-')}</td>
      <td>${escapar(fila.DETALLE_MODULO ?? fila.DETALLE_TALLE ?? fila.CODIGO_MODULO ?? fila.CODIGO_TALLE ?? '-')}</td>
      <td>${badgeOrigen}</td>
      <td class="alta-image-cell">${htmlImagenFamilia(fila, esPrincipal)}</td>
      <td>${badgeEstado}</td>
      <td class="text-end text-nowrap">${accion}</td>`;

    tbody.appendChild(tr);

    if (esPrincipal) {
      cargarEstadoImagenFila(
        fila
      );
    }
  }

  /*
   * Cada principal se dibuja seguido de TODOS los productos automáticos
   * que forman parte de su curva. Un mismo producto puede aparecer
   * visualmente debajo de más de una familia, pero sigue existiendo
   * una sola vez en ALTAS_PRODUCTOS_DETALLE.
   */
  for (const principal of principales) {
    const idPrincipal =
      principal.ID_DETALLE ??
      principal.idDetalle;

    renderFila(
      principal,
      {
        esPrincipal: true
      }
    );

    const hijos =
      hijosPorPadre.get(
        String(idPrincipal)
      ) || [];

    for (const hijo of hijos) {
      renderFila(
        hijo,
        {
          esPrincipal: false,
          idPadreVisual: idPrincipal
        }
      );
    }
  }

  /*
   * Salvaguarda para datos históricos inconsistentes:
   * si existiera un automático sin ninguna relación, se muestra una sola
   * vez como hijo huérfano para que no quede invisible.
   */
  const idsRelacionados =
    new Set(
      [...hijosPorPadre.values()]
        .flat()
        .map(item =>
          String(
            item.ID_DETALLE ??
            item.idDetalle ??
            ''
          )
        )
    );

  for (const hijo of automaticos) {
    const idHijo =
      String(
        hijo.ID_DETALLE ??
        hijo.idDetalle ??
        ''
      );

    if (!idsRelacionados.has(idHijo)) {
      renderFila(
        hijo,
        {
          esPrincipal: false,
          idPadreVisual: null
        }
      );
    }
  }

  aplicarFiltrosProductos();
  actualizarAccionFamiliasSeleccionadas();
}


/* ============================================================
   FILTROS - PRODUCTOS GENERADOS
   ============================================================ */

function normalizarTextoFiltro(valor) {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}


function obtenerFiltrosProductos() {
  return {
    texto:
      normalizarTextoFiltro(
        document.getElementById('filtroProductosTexto')?.value
      ),

    estado:
      String(
        document.getElementById('filtroProductosEstado')?.value || ''
      ).trim().toUpperCase(),

    tipo:
      normalizarTipo(
        document.getElementById('filtroProductosTipo')?.value
      ),

    origen:
      String(
        document.getElementById('filtroProductosOrigen')?.value || ''
      ).trim().toUpperCase(),

    imagen:
      String(
        document.getElementById('filtroProductosImagen')?.value || ''
      ).trim().toUpperCase()
  };
}


function hayFiltrosProductosActivos(filtros = obtenerFiltrosProductos()) {
  return Boolean(
    filtros.texto ||
    filtros.estado ||
    filtros.tipo ||
    filtros.origen ||
    filtros.imagen
  );
}


function restaurarFamiliasPlegadas() {
  document
    .querySelectorAll('#tablaProductosAlta tr.alta-row-hijo')
    .forEach(fila => {
      fila.classList.add('d-none');
    });

  document
    .querySelectorAll('#tablaProductosAlta .alta-family-toggle')
    .forEach(boton => {
      boton.setAttribute('aria-expanded', 'false');

      const icono =
        boton.querySelector('.alta-family-toggle-icon');

      const texto =
        boton.querySelector('.alta-family-toggle-text');

      const cantidad =
        Number(boton.dataset.cantidadHijos || 0);

      if (icono) {
        icono.textContent = '▸';
      }

      if (texto) {
        texto.textContent =
          `Ver familia (${cantidad})`;
      }

      boton.title =
        'Mostrar productos automáticos de esta familia';
    });
}


function aplicarFiltrosProductos() {
  const tbody =
    document.getElementById('tablaProductosAlta');

  if (!tbody) return;

  const filas =
    [...tbody.querySelectorAll('tr')].filter(
      fila =>
        fila.dataset.filtroTexto !== undefined
    );

  if (!filas.length) {
    const resultado =
      document.getElementById('resultadoFiltrosProductos');

    if (resultado) {
      resultado.textContent = '';
    }

    return;
  }

  const filtros =
    obtenerFiltrosProductos();

  const activos =
    hayFiltrosProductosActivos(filtros);

  tbody.classList.toggle(
    'alta-filtros-activos',
    activos
  );

  if (!activos) {
    for (const fila of filas) {
      fila.classList.remove('alta-filter-hidden');
    }

    restaurarFamiliasPlegadas();

    const principales =
      filas.filter(
        fila =>
          fila.dataset.filtroOrigen === 'PRINCIPAL'
      ).length;

    const resultado =
      document.getElementById('resultadoFiltrosProductos');

    if (resultado) {
      resultado.textContent =
        `${principales} familia(s)`;
    }

    return;
  }

  /*
    Con filtros activos mostramos las coincidencias reales,
    incluidos productos automáticos. Así el filtro Origen
    "Automático" tiene utilidad aunque las familias normalmente
    estén plegadas.
  */
  const automaticosMostrados =
    new Set();

  for (const fila of filas) {
    fila.classList.remove('d-none');

    const coincideTexto =
      !filtros.texto ||
      String(fila.dataset.filtroTexto || '')
        .includes(filtros.texto);

    const coincideEstado =
      !filtros.estado ||
      fila.dataset.filtroEstado === filtros.estado;

    const coincideTipo =
      !filtros.tipo ||
      fila.dataset.filtroTipo === filtros.tipo;

    const coincideOrigen =
      !filtros.origen ||
      fila.dataset.filtroOrigen === filtros.origen;

    const coincideImagen =
      !filtros.imagen ||
      fila.dataset.filtroImagen === filtros.imagen;

    let visible =
      coincideTexto &&
      coincideEstado &&
      coincideTipo &&
      coincideOrigen &&
      coincideImagen;

    /*
     * Un automático compartido puede tener varias filas visuales
     * (una por familia), pero con filtros debe contarse/mostrarse
     * una sola vez porque físicamente es un único producto.
     */
    if (
      visible &&
      fila.dataset.filtroOrigen === 'AUTOMATICO'
    ) {
      const idProducto =
        fila.dataset.idDetalleProducto || '';

      if (
        idProducto &&
        automaticosMostrados.has(idProducto)
      ) {
        visible = false;
      } else if (idProducto) {
        automaticosMostrados.add(idProducto);
      }
    }

    fila.classList.toggle(
      'alta-filter-hidden',
      !visible
    );
  }

  const visibles =
    filas.filter(
      fila =>
        !fila.classList.contains('alta-filter-hidden')
    ).length;

  const resultado =
    document.getElementById('resultadoFiltrosProductos');

  if (resultado) {
    resultado.textContent =
      visibles === 1
        ? '1 coincidencia'
        : `${visibles} coincidencias`;
  }
}


function limpiarFiltrosProductos() {
  const ids = [
    'filtroProductosTexto',
    'filtroProductosEstado',
    'filtroProductosTipo',
    'filtroProductosOrigen',
    'filtroProductosImagen'
  ];

  for (const id of ids) {
    const control =
      document.getElementById(id);

    if (control) {
      control.value = '';
    }
  }

  aplicarFiltrosProductos();

  document
    .getElementById('filtroProductosTexto')
    ?.focus();
}


function alternarFamilia(boton) {
  /*
    El modo filtro muestra coincidencias individuales.
    Al usar "Ver familia", volvemos a la navegación normal
    para evitar mezclar ambos modos de visibilidad.
  */
  if (hayFiltrosProductosActivos()) {
    limpiarFiltrosProductos();
  }

  const idPadre =
    String(
      boton.dataset.idPadre || ''
    );

  if (!idPadre) return;

  const filas =
    document.querySelectorAll(
      '#tablaProductosAlta tr[data-id-padre-familia]'
    );

  const filasFamilia =
    [...filas].filter(
      fila =>
        String(fila.dataset.idPadreFamilia || '') === idPadre
    );

  if (!filasFamilia.length) return;

  const estaAbierta =
    boton.getAttribute('aria-expanded') === 'true';

  const abrir =
    !estaAbierta;

  for (const fila of filasFamilia) {
    fila.classList.toggle(
      'd-none',
      !abrir
    );
  }

  boton.setAttribute(
    'aria-expanded',
    abrir ? 'true' : 'false'
  );

  const cantidad =
    Number(
      boton.dataset.cantidadHijos || filasFamilia.length
    );

  const icono =
    boton.querySelector(
      '.alta-family-toggle-icon'
    );

  const texto =
    boton.querySelector(
      '.alta-family-toggle-text'
    );

  if (icono) {
    icono.textContent =
      abrir ? '▾' : '▸';
  }

  if (texto) {
    texto.textContent =
      abrir
        ? `Ocultar familia (${cantidad})`
        : `Ver familia (${cantidad})`;
  }

  boton.title =
    abrir
      ? 'Ocultar productos automáticos de esta familia'
      : 'Mostrar productos automáticos de esta familia';
}

function esValorVerdadero(valor) {
  return (
    valor === true ||
    valor === 1 ||
    String(valor).trim().toLowerCase() === 'true'
  );
}

async function manejarAccionesDetalle(event) {
  const botonFamilia =
    event.target.closest(
      '[data-accion="toggle-familia"]'
    );

  if (botonFamilia) {
    alternarFamilia(
      botonFamilia
    );
    return;
  }

  const botonEditar = event.target.closest(
    '[data-accion="editar-informacion"]'
  );

  if (botonEditar) {
    abrirEdicionInformacionProducto(botonEditar.dataset.idDetalle);
    return;
  }

  const boton = event.target.closest(
    '[data-accion="eliminar-detalle"]'
  );

  if (!boton) return;

  if (estadoAlta() !== 'BORRADOR') {
    mostrarAlerta(
      `No se pueden eliminar productos porque el alta está en estado ${estadoAlta()}.`,
      'warning'
    );
    return;
  }

  const idDetalle = boton.dataset.idDetalle;
  const tipoDetalle = String(
    boton.dataset.tipoDetalle || ''
  ).toUpperCase();
  const codigoAlfa = boton.dataset.codigoAlfa || '';

  const mensaje =
    tipoDetalle === 'MODULO'
      ? (
          `Se eliminará la familia completa del módulo ${codigoAlfa}.\n\n` +
          'Esto incluye el MÓDULO y todas las PRIMERAS y SEGUNDAS ' +
          'generadas automáticamente para sus talles.\n\n' +
          '¿Continuar?'
        )
      : (
          `Se eliminará el producto ${codigoAlfa} y su familia automática.\n\n` +
          '¿Continuar?'
        );

  if (!window.confirm(mensaje)) return;

  const textoOriginal = boton.textContent;

  try {
    boton.disabled = true;
    boton.textContent = 'Eliminando...';

    await apiJson(
      `/api/altas/${ID_ALTA}/detalle/${idDetalle}`,
      {
        method: 'DELETE'
      }
    );

    mostrarAlerta(
      tipoDetalle === 'MODULO'
        ? 'Familia del módulo eliminada correctamente.'
        : 'Producto y su familia eliminados correctamente.',
      'success'
    );

    await cargarAlta();

  } catch (error) {
    mostrarAlerta(error.message, 'danger');

    boton.disabled = false;
    boton.textContent = textoOriginal;
  }
}


function valor(id) { return document.getElementById(id).value.trim(); }

function obtenerCampo(objeto, candidatos) {
  for (const campo of candidatos) {
    if (Object.prototype.hasOwnProperty.call(objeto, campo)) return objeto[campo];
  }
}

function camelizar(valor) {
  const partes = String(valor).toLowerCase().split('_');
  return partes.map((parte, i) => i === 0 ? parte : parte.charAt(0).toUpperCase() + parte.slice(1)).join('');
}

let timerToastProductos = null;

function mostrarToastProductos(mensaje, tipo = 'success') {
  let contenedor =
    document.getElementById('toastProductosContainer');

  if (!contenedor) {
    contenedor = document.createElement('div');
    contenedor.id = 'toastProductosContainer';
    contenedor.className = 'alta-toast-container';
    document.body.appendChild(contenedor);
  }

  let toast =
    document.getElementById('toastProductos');

  if (!toast) {
    toast = document.createElement('div');
    toast.id = 'toastProductos';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    toast.setAttribute('aria-atomic', 'true');
    contenedor.appendChild(toast);
  }

  if (timerToastProductos) {
    clearTimeout(timerToastProductos);
    timerToastProductos = null;
  }

  const iconos = {
    success: '✓',
    danger: '!',
    warning: '!',
    info: 'i'
  };

  toast.className =
    `alta-toast alta-toast-${tipo}`;

  toast.innerHTML = `
    <span class="alta-toast-icon" aria-hidden="true">
      ${iconos[tipo] || 'i'}
    </span>

    <span class="alta-toast-message">
      ${escapar(mensaje)}
    </span>

    <button
      type="button"
      class="alta-toast-close"
      aria-label="Cerrar"
    >
      ×
    </button>
  `;

  toast
    .querySelector('.alta-toast-close')
    ?.addEventListener(
      'click',
      () => {
        toast.classList.remove('is-visible');
      },
      { once: true }
    );

  requestAnimationFrame(() => {
    toast.classList.add('is-visible');
  });

  const duracionPorTipo = {
    success: 3800,
    info: 4200,
    warning: 5200,
    danger: 6500
  };

  timerToastProductos =
    setTimeout(() => {
      toast.classList.remove('is-visible');
    }, duracionPorTipo[tipo] || 4200);
}


function mostrarAlerta(mensaje, tipo = 'info') {
  /*
   * Mensajes transitorios de control:
   * success / warning / danger / info
   *
   * Se muestran como toast flotante para no alterar la posición
   * de trabajo del usuario dentro de la pantalla.
   */
  mostrarToastProductos(
    mensaje,
    tipo
  );

  /*
   * Compatibilidad:
   * si quedó visible la antigua alerta superior por una versión
   * anterior del front, la ocultamos sin mover el scroll.
   */
  const alerta =
    document.getElementById('alertaProductos');

  if (alerta) {
    alerta.className =
      'alert d-none';

    alerta.textContent =
      '';
  }
}

function ocultarAlerta() {
  const alerta =
    document.getElementById('alertaProductos');

  if (alerta) {
    alerta.className =
      'alert d-none';

    alerta.textContent =
      '';
  }

  const toast =
    document.getElementById(
      'toastProductos'
    );

  toast?.classList.remove(
    'is-visible'
  );

  if (timerToastProductos) {
    clearTimeout(
      timerToastProductos
    );

    timerToastProductos =
      null;
  }
}

function escapar(valor) {
  return String(valor ?? '')
    .replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
    .replaceAll('"','&quot;').replaceAll("'","&#039;");
}


/* ============================================================
   CIERRE DEL ALTA
   VALIDAR -> PREVIEW -> EXPORTAR DBI
   ============================================================ */

function estadoAlta() {
  return String(altaActual?.ESTADO || '').trim().toUpperCase();
}

function detalleActual() {
  if (Array.isArray(altaActual?.detalle)) return altaActual.detalle;
  if (Array.isArray(altaActual?.DETALLE)) return altaActual.DETALLE;
  return [];
}

function actualizarControlesEstado() {
  const estado = estadoAlta();
  const cantidad = detalleActual().length;

  const btnAgregar = document.getElementById('btnAgregarProducto');
  const btnVolverAltas = document.getElementById('btnVolverAltas');
  const mensajeGuardadoAutomatico = document.getElementById('mensajeGuardadoAutomatico');
  const btnAnular = document.getElementById('btnAnularAlta');
  const btnBorradorExcel = document.getElementById('btnBorradorExcel');
  const btnBorradorExcelSueltos = document.getElementById('btnBorradorExcelSueltos');
  const btnDescargarImagenesAlta = document.getElementById('btnDescargarImagenesAlta');
  const btnValidar = document.getElementById('btnValidarAlta');
  const btnPreview = document.getElementById('btnPreviewAlta');
  const btnExportar = document.getElementById('btnExportarAlta');
  const btnSeguimiento = document.getElementById('btnSeguimientoAlta');
  const panelForm = document.getElementById('formProducto');
  const mensajeEstado = document.getElementById('mensajeEstadoAlta');
  const archivo = document.getElementById('archivoExportadoAlta');
  const panelCargaProductos = document.getElementById('panelCargaProductos');
  const panelInformacionAdicional = document.getElementById('panelInformacionAdicional');
  const panelMotivoAnulacion = document.getElementById('panelMotivoAnulacion');
  const motivoAnulacionAlta = document.getElementById('motivoAnulacionAlta');

  const esBorrador = estado === 'BORRADOR';
  const esValidado = estado === 'VALIDADO';
  const esAnulado = estado === 'ANULADO';
  const esSinNovedadesERP = estado === 'SIN_NOVEDADES_ERP';
  const esExportado = ['EXPORTADO', 'PARCIAL_ERP', 'GENERADO_OK_EN_ERP'].includes(estado);

  /*
   * Fuera de BORRADOR la carga queda cerrada también visualmente.
   * No alcanza con deshabilitar inputs/buttons porque los maestros
   * personalizados (Modelo, Grupo, Subgrupo, etc.) se renderizan como
   * listas HTML y todavía podían seleccionarse visualmente.
   *
   * En VALIDADO / EXPORTADO / PARCIAL_ERP / GENERADO_OK_EN_ERP / ANULADO
   * ocultamos todo el panel de selección. El detalle generado permanece
   * visible para consulta, filtros, familias e imágenes existentes.
   */
  if (panelCargaProductos) {
    panelCargaProductos.classList.toggle(
      'd-none',
      !esBorrador
    );
  }

  if (panelInformacionAdicional) {
    panelInformacionAdicional.classList.toggle('d-none', !esBorrador);
    panelInformacionAdicional
      .querySelectorAll('input, textarea')
      .forEach(control => {
        control.disabled = !esBorrador;
      });
  }

  if (panelMotivoAnulacion) {
    panelMotivoAnulacion.classList.toggle('d-none', !esAnulado);

    if (esAnulado && motivoAnulacionAlta) {
      motivoAnulacionAlta.textContent =
        String(
          altaActual?.MOTIVO_ANULACION ??
          altaActual?.motivoAnulacion ??
          'Sin motivo informado.'
        ).trim() || 'Sin motivo informado.';
    }
  }

  if (panelForm) {
    panelForm.querySelectorAll('input, select, button').forEach(control => {
      if (control.id === 'btnActualizarAlta') return;

      control.disabled = !esBorrador;
    });
  }

  if (btnAgregar) btnAgregar.disabled = !esBorrador;

  if (btnVolverAltas) {
    btnVolverAltas.disabled = !esBorrador;
    btnVolverAltas.classList.toggle('d-none', !esBorrador);
  }

  if (mensajeGuardadoAutomatico) {
    mensajeGuardadoAutomatico.classList.toggle('d-none', !esBorrador);
  }

  if (btnAnular) {
    btnAnular.disabled = !esBorrador;
    btnAnular.classList.toggle('d-none', !esBorrador);
  }

  if (btnBorradorExcel) {
    const tieneModulos =
      detalleActual().some(
        item =>
          normalizarTipo(item?.TIPO_PRODUCTO_DETALLE) === 'MODULO' &&
          !esValorVerdadero(item?.GENERADO_AUTOMATICO)
      );

    const puedeDescargarExcel =
      [
        'BORRADOR',
        'VALIDADO',
        'EXPORTADO',
        'PARCIAL_ERP',
        'GENERADO_OK_EN_ERP',
        'SIN_NOVEDADES_ERP'
      ].includes(estado) &&
      tieneModulos;

    btnBorradorExcel.disabled =
      !puedeDescargarExcel;

    btnBorradorExcel.classList.toggle(
      'd-none',
      !puedeDescargarExcel
    );

    if (!btnBorradorExcel.disabled || btnBorradorExcel.textContent !== 'Generando Excel...') {
      btnBorradorExcel.textContent =
        'Descargar Alta módulos';
    }
  }

  if (btnBorradorExcelSueltos) {
    const tienePrimerasSueltas = detalleActual().some(item =>
      normalizarTipo(item?.TIPO_PRODUCTO_DETALLE) === 'PAR_SUELTO' &&
      normalizarTipo(item?.DETALLE_CLASIFICACION) === 'PRIMERA'
    );
    const puedeDescargarSueltos = [
      'BORRADOR', 'VALIDADO', 'EXPORTADO', 'PARCIAL_ERP',
      'GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP'
    ].includes(estado) && tienePrimerasSueltas;
    btnBorradorExcelSueltos.disabled = !puedeDescargarSueltos;
    btnBorradorExcelSueltos.classList.toggle('d-none', !puedeDescargarSueltos);
    if (btnBorradorExcelSueltos.textContent !== 'Generando Excel...') {
      btnBorradorExcelSueltos.textContent = 'Descargar Alta sueltos';
    }
  }

  if (btnDescargarImagenesAlta) {
    const puedeDescargarImagenes = [
      'BORRADOR',
      'VALIDADO',
      'EXPORTADO',
      'PARCIAL_ERP',
      'GENERADO_OK_EN_ERP',
      'SIN_NOVEDADES_ERP'
    ].includes(estado) && detalleActual().some(item => !esValorVerdadero(item?.GENERADO_AUTOMATICO));

    btnDescargarImagenesAlta.disabled = !puedeDescargarImagenes;
    btnDescargarImagenesAlta.classList.toggle('d-none', !puedeDescargarImagenes);
    if (btnDescargarImagenesAlta.textContent !== 'Generando ZIP...') {
      btnDescargarImagenesAlta.textContent = 'Descargar imágenes (ZIP)';
    }
  }

  const btnEnviarFotosErp = document.getElementById('btnEnviarFotosErp');
  if (btnEnviarFotosErp) {
    const puedeEnviarFotos = ['GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP'].includes(estado) &&
      detalleActual().some(item => !esValorVerdadero(item?.GENERADO_AUTOMATICO));
    btnEnviarFotosErp.disabled = !puedeEnviarFotos;
    btnEnviarFotosErp.classList.toggle('d-none', !puedeEnviarFotos);
    if (btnEnviarFotosErp.textContent.trim() !== 'Enviando fotos...') {
      btnEnviarFotosErp.textContent = 'Enviar fotos a ERP';
    }
  }

  if (btnValidar) {
    btnValidar.disabled = !esBorrador || cantidad === 0;
    btnValidar.classList.toggle('d-none', !esBorrador);
  }

  if (btnPreview) {
    btnPreview.disabled = !esValidado;
    btnPreview.classList.toggle('d-none', !esValidado);
  }

  if (btnExportar) {
    btnExportar.disabled = !esValidado;
    btnExportar.classList.toggle('d-none', !esValidado);
  }

  if (btnSeguimiento) {
    btnSeguimiento.classList.toggle(
      'd-none',
      !['EXPORTADO', 'PARCIAL_ERP', 'GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP'].includes(estado)
    );
  }

  if (mensajeEstado) {
    if (esBorrador) {
      mensajeEstado.className = 'alert alert-info mb-3';
      mensajeEstado.textContent =
        cantidad === 0
          ? 'Agregá productos al lote. Cuando haya productos, podrás validar el alta.'
          : 'El lote está en BORRADOR. Podés agregar productos, eliminar familias o validarlo para cerrar definitivamente la edición.';
    } else if (esValidado) {
      mensajeEstado.className = 'alert alert-success mb-3';
      mensajeEstado.textContent =
        'Alta VALIDADA. La carga de productos quedó bloqueada. Revisá el Preview y luego exportá el DBI.';
    } else if (esSinNovedadesERP) {
      mensajeEstado.className = 'alert alert-info mb-3';
      mensajeEstado.textContent =
        'Alta cerrada SIN NOVEDADES ERP. Todos los productos ya existian en Presea; no se genero ningun DBI ni queda sincronizacion pendiente.';
    } else if (esExportado) {
      mensajeEstado.className = 'alert alert-primary mb-3';
      mensajeEstado.textContent =
        'Alta exportada. El lote ya no admite modificaciones.';
    } else if (esAnulado) {
      mensajeEstado.className = 'alert alert-danger mb-3';
      mensajeEstado.textContent =
        'Alta ANULADA. El lote queda disponible únicamente para consulta.';
    } else {
      mensajeEstado.className = 'alert alert-secondary mb-3';
      mensajeEstado.textContent = `Estado actual: ${estado || '-'}.`;
    }
  }

  if (archivo) {
    const nombre = altaActual?.ARCHIVO_EXPORTADO;
    archivo.textContent = nombre || '-';
  }

  document.getElementById('estadoAltaCabecera').className =
    `badge ${claseEstado(estado)}`;
}

function claseEstado(estado) {
  switch (estado) {
    case 'BORRADOR': return 'text-bg-secondary';
    case 'VALIDADO': return 'text-bg-success';
    case 'EXPORTADO': return 'text-bg-primary';
    case 'PARCIAL_ERP': return 'text-bg-warning';
    case 'GENERADO_OK_EN_ERP': return 'text-bg-success';
    case 'SIN_NOVEDADES_ERP': return 'badge-sin-novedades-erp';
    case 'ANULADO': return 'text-bg-danger';
    default: return 'text-bg-secondary';
  }
}

function usuarioOperacion() {
  const valorUsuario =
    document.getElementById('usuarioProducto')?.value?.trim().toUpperCase();

  return valorUsuario || altaActual?.USUARIO_CREACION || 'SISTEMA';
}


async function anularAlta() {
  if (estadoAlta() !== 'BORRADOR') {
    mostrarAlerta(
      `El alta no puede anularse desde el estado ${estadoAlta()}.`,
      'warning'
    );
    return;
  }

  const aceptar = window.confirm(
    'Se anulará esta Alta.\n\n' +
    'Los productos permanecerán registrados como histórico y las imágenes físicas no se eliminarán.\n\n' +
    '¿Continuar?'
  );

  if (!aceptar) return;

  const motivo = window.prompt(
    'Ingresá el motivo de la anulación:',
    ''
  );

  if (motivo === null) return;

  const motivoLimpio = String(motivo).trim();

  if (!motivoLimpio) {
    mostrarAlerta(
      'Debés indicar un motivo para anular el Alta.',
      'warning'
    );
    return;
  }

  if (motivoLimpio.length > 500) {
    mostrarAlerta(
      'El motivo de anulación no puede superar los 500 caracteres.',
      'warning'
    );
    return;
  }

  const btn = document.getElementById('btnAnularAlta');
  const textoOriginal = btn?.textContent || 'Anular Alta';

  try {
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Anulando...';
    }

    await apiJson(
      `/api/altas/${ID_ALTA}/anular`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          usuario: usuarioOperacion(),
          motivo: motivoLimpio
        })
      }
    );

    mostrarAlerta(
      'Alta anulada correctamente.',
      'success'
    );

    await cargarAlta();

  } catch (error) {
    mostrarAlerta(error.message, 'danger');

    if (btn) {
      btn.disabled = false;
      btn.textContent = textoOriginal;
    }
  }
}


async function volverAAltas() {
  ocultarAlerta();

  const btn =
    document.getElementById('btnVolverAltas');

  try {
    btn.disabled = true;
    btn.textContent = 'Volviendo...';

    /*
      La cabecera y cada detalle ya se persisten en SQL al momento
      de crearlos/eliminarlos. Recargamos desde la API para confirmar
      que el estado siga siendo BORRADOR antes de salir.
    */
    await cargarAlta();

    if (estadoAlta() !== 'BORRADOR') {
      throw new Error(
        `El alta ya no está en BORRADOR. Estado actual: ${estadoAlta()}.`
      );
    }

    const cantidad = detalleActual().length;

    window.location.href =
      `/altas?retorno=${encodeURIComponent(ID_ALTA)}` +
      `&productos=${encodeURIComponent(cantidad)}`;

  } catch (error) {
    mostrarAlerta(error.message, 'danger');

    btn.disabled = false;
    btn.textContent = 'Volver a Altas';
  }
}

async function validarAlta() {
  if (estadoAlta() !== 'BORRADOR') {
    mostrarAlerta(`El alta no puede validarse desde el estado ${estadoAlta()}.`, 'warning');
    return;
  }

  const detalle = detalleActual();
  const cantidad = detalle.length;

  const cantidadExistentesERP =
    detalle.filter(
      item =>
        String(item.ESTADO_VALIDACION || '').toUpperCase() === 'EXISTE_ERP'
    ).length;

  const cantidadAExportar =
    cantidad - cantidadExistentesERP;

  if (!cantidad) {
    mostrarAlerta('El alta no contiene productos para validar.', 'warning');
    return;
  }

  const mensajeConfirmacion =
    cantidadAExportar === 0
      ? (
          `Productos del lote: ${cantidad}\n` +
          `Ya existen en Presea: ${cantidadExistentesERP}\n` +
          'Nuevos / a exportar: 0\n\n' +
          'Todos los productos del lote ya existen en Presea.\n' +
          'Esta Alta se cerrara como SIN_NOVEDADES_ERP, no generara archivos DBI y no quedara pendiente de sincronizacion.\n\n' +
          'Despues de cerrar ya no podras agregar ni quitar productos de este lote.\n\n' +
          '¿Cerrar el Alta?'
        )
      : (
          `Productos del lote: ${cantidad}\n` +
          `Ya existen en Presea: ${cantidadExistentesERP}\n` +
          `Nuevos / a exportar: ${cantidadAExportar}\n\n` +
          'Despues de validar ya no podras agregar ni quitar productos de este lote.\n\n' +
          '¿Continuar?'
        );

  const aceptar = window.confirm(
    mensajeConfirmacion
  );

  if (!aceptar) return;

  const btn = document.getElementById('btnValidarAlta');

  try {
    btn.disabled = true;
    btn.textContent = 'Validando...';

    const respuesta = extraerDatos(await apiJson(
      `/api/altas/${ID_ALTA}/validar`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario: usuarioOperacion() })
      }
    ));

    const cantidadValidada =
      respuesta?.cantidadProductos ??
      cantidad;

    const existentes =
      respuesta?.cantidadExistentesERP ??
      cantidadExistentesERP;

    const exportables =
      respuesta?.cantidadAExportar ??
      (cantidadValidada - existentes);

    const estadoFinal =
      String(
        respuesta?.estadoFinal ??
        respuesta?.alta?.ESTADO ??
        ''
      ).trim().toUpperCase();

    if (estadoFinal === 'SIN_NOVEDADES_ERP') {
      mostrarAlerta(
        `Alta cerrada sin novedades ERP. ` +
        `${cantidadValidada} productos ya existen en Presea. ` +
        'No se genero ningun DBI y no queda sincronizacion pendiente.',
        'success'
      );
    } else {
      mostrarAlerta(
        `Alta validada correctamente. ` +
        `${cantidadValidada} productos en el lote: ` +
        `${exportables} nuevos para exportar y ` +
        `${existentes} ya existentes en Presea.`,
        'success'
      );
    }

    await cargarAlta();

  } catch (error) {
    mostrarAlerta(error.message, 'danger');
  } finally {
    btn.textContent = 'Validar Alta';
    actualizarControlesEstado();
  }
}

async function descargarImagenesAlta() {
  const btn = document.getElementById('btnDescargarImagenesAlta');

  try {
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Generando ZIP...';
    }

    const respuesta = await fetch(`/api/altas/${ID_ALTA}/imagenes.zip`, {
      headers: { Accept: 'application/zip' }
    });

    if (!respuesta.ok) {
      let mensaje = `No se pudieron descargar las imágenes (${respuesta.status}).`;
      try {
        const errorJson = await respuesta.json();
        mensaje = errorJson?.mensaje || errorJson?.message || mensaje;
      } catch (_) {
        // La respuesta puede no ser JSON.
      }
      throw new Error(mensaje);
    }

    const blob = await respuesta.blob();
    const disposicion = respuesta.headers.get('Content-Disposition') || '';
    const coincidencia = disposicion.match(/filename="?([^";]+)"?/i);
    const nombre = coincidencia?.[1] || `IMAGENES_ALTA_${ID_ALTA}.zip`;
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = nombre;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    URL.revokeObjectURL(url);

    mostrarAlerta('ZIP de imágenes generado correctamente.', 'success');
  } catch (error) {
    mostrarAlerta(error.message, 'danger');
  } finally {
    if (btn) btn.textContent = 'Descargar imágenes (ZIP)';
    actualizarControlesEstado();
  }

}

async function enviarFotosErp() {
  const btn = document.getElementById('btnEnviarFotosErp');
  if (!confirm('¿Enviar las fotos de esta Alta a la carpeta de ERP correspondiente a su empresa y marca?')) return;
  let seguirConsultando = true;
  const consultarProgreso = async () => {
    while (seguirConsultando) {
      try {
        const respuesta = await fetch(`/api/altas/${ID_ALTA}/fotos-erp/estado`, { headers: { Accept: 'application/json' } });
        const datos = await respuesta.json();
        if (respuesta.ok) pintarProgresoFotosErp(datos.resultado || {});
      } catch (_) {}
      if (seguirConsultando) await new Promise(resolve => setTimeout(resolve, 350));
    }
  };
  try {
    btn.disabled = true;
    btn.textContent = 'Enviando fotos...';
    mostrarProgresoFotosErp();
    const sondeo = consultarProgreso();
    const respuesta = await fetch(`/api/altas/${ID_ALTA}/fotos-erp`, {
      method: 'POST',
      headers: { Accept: 'application/json' }
    });
    const datos = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok || datos?.ok === false) {
      throw new Error(datos?.mensaje || `No se pudieron enviar las fotos (${respuesta.status}).`);
    }
    const resultado = datos.resultado || {};
    seguirConsultando = false;
    await sondeo;
    pintarProgresoFotosErp({
      estado: 'COMPLETADO', total: resultado.cantidad, procesadas: resultado.cantidad,
      copiadas: resultado.copiadas, sinCambios: resultado.sinCambios, porcentaje: 100
    });
    const copiadas = Number(resultado.copiadas || 0);
    const existentes = Number(resultado.sinCambios || 0);
    const resumen = [
      copiadas ? `${copiadas} ${copiadas === 1 ? 'foto copiada' : 'fotos copiadas'}` : '',
      existentes ? `${existentes} ${existentes === 1 ? 'foto ya existía' : 'fotos ya existían'} en destino` : ''
    ].filter(Boolean).join(' y ');
    mostrarAlerta(
      `Fotos enviadas a ERP: ${resumen || 'no se procesaron fotos'}. ` +
      `Destino: ${resultado.rutaDestino || '-'}.`,
      'success'
    );
  } catch (error) {
    seguirConsultando = false;
    mostrarAlerta(error.message, 'danger');
  } finally {
    seguirConsultando = false;
    btn.textContent = 'Enviar fotos a ERP';
    actualizarControlesEstado();
  }
}

function mostrarProgresoFotosErp() {
  document.getElementById('progresoFotosErp')?.classList.remove('d-none');
  pintarProgresoFotosErp({ estado: 'EN_CURSO', total: 0, procesadas: 0, porcentaje: 0 });
}

function pintarProgresoFotosErp(progreso) {
  const porcentaje = Math.max(0, Math.min(100, Number(progreso.porcentaje || 0)));
  const total = Number(progreso.total || 0);
  const procesadas = Number(progreso.procesadas || 0);
  const barra = document.getElementById('barraProgresoFotosErp');
  const contenedor = document.getElementById('progresoFotosErp');
  if (!barra || !contenedor) return;
  contenedor.classList.remove('d-none');
  barra.style.width = `${porcentaje}%`;
  barra.classList.toggle('progress-bar-animated', progreso.estado === 'EN_CURSO');
  document.getElementById('porcentajeFotosErp').textContent = `${porcentaje}%`;
  document.getElementById('textoProgresoFotosErp').textContent = total
    ? `${procesadas} de ${total} fotos procesadas`
    : 'Preparando fotos...';
}

function valorDetalle(fila, campo) {
  const valor = fila?.[campo];
  return valor === null || valor === undefined ? '' : String(valor);
}

function abrirEdicionInformacionProducto(idDetalle) {
  if (estadoAlta() !== 'BORRADOR') {
    mostrarAlerta('La información solamente puede editarse mientras el Alta esté en BORRADOR.', 'warning');
    return;
  }

  const fila = buscarFilaDetallePorId(idDetalle);
  if (!fila || esValorVerdadero(fila.GENERADO_AUTOMATICO)) return;

  document.getElementById('idDetalleInformacionProducto').value = String(idDetalle);
  document.getElementById('codigoInformacionProducto').textContent =
    `${fila.CODIGO_ALFA ?? '-'} · ${fila.DETALLE_PRODUCTO ?? '-'}`;

  const selectorColor = document.getElementById('editarCodigoColor');
  selectorColor.innerHTML = colores.map(color => {
    const codigo = String(color.CODIGO_COLOR ?? color.CODIGO ?? '').trim();
    const detalle = String(color.DETALLE_COLOR ?? color.DETALLE ?? '').trim();
    return `<option value="${escapar(codigo)}">${escapar(codigo)} - ${escapar(detalle)}</option>`;
  }).join('');
  selectorColor.value = valorDetalle(fila, 'CODIGO_COLOR');
  selectorColor.dataset.valorOriginal = selectorColor.value;

  const esModulo = String(fila.TIPO_PRODUCTO_DETALLE || '').toUpperCase() === 'MODULO';
  const grupoModulo = document.getElementById('grupoEditarCodigoModulo');
  const selectorModulo = document.getElementById('editarCodigoModulo');
  grupoModulo.classList.toggle('d-none', !esModulo);
  selectorModulo.required = esModulo;
  selectorModulo.innerHTML = esModulo
    ? modulos.map(modulo => {
        const datos = obtenerDatosModulo(modulo);
        return `<option value="${escapar(datos.codigo)}">${escapar(datos.codigo)} - ${escapar(datos.detalle)}</option>`;
      }).join('')
    : '';
  if (esModulo) selectorModulo.value = valorDetalle(fila, 'CODIGO_MODULO');
  selectorModulo.dataset.valorOriginal = selectorModulo.value;

  const grupoClasificacion = document.getElementById('grupoEditarCodigoClasificacion');
  const selectorClasificacion = document.getElementById('editarCodigoClasificacion');
  grupoClasificacion.classList.toggle('d-none', !esModulo);
  selectorClasificacion.required = esModulo;
  selectorClasificacion.innerHTML = esModulo
    ? clasificacionesMaestro
        .filter(item => ['0', '3', '4', '5', '6', '7', '8', '9'].includes(
          String(obtenerCampo(item, ['CODIGO_CLASIFICACION', 'codigoClasificacion']) ?? '').trim()
        ))
        .map(item => {
          const codigo = String(obtenerCampo(item, ['CODIGO_CLASIFICACION', 'codigoClasificacion']) ?? '').trim();
          const detalle = String(obtenerCampo(item, ['DETALLE_CLASIFICACION', 'detalleClasificacion']) ?? '').trim();
          return `<option value="${escapar(codigo)}">${escapar(codigo)} - ${escapar(detalle)}</option>`;
        }).join('')
    : '';
  if (esModulo) selectorClasificacion.value = valorDetalle(fila, 'CODIGO_CLASIFICACION');
  selectorClasificacion.dataset.valorOriginal = selectorClasificacion.value;

  const campos = {
    editarCoNew: 'CO_NEW',
    editarMuestra: 'MUESTRA',
    editarComentario: 'COMENTARIO',
    editarCorrecciones: 'CORRECCIONES',
    editarMaterialCalzado: 'MATERIAL_CALZADO',
    editarMaterialSuela: 'MATERIAL_SUELA',
    editarTipoAjuste: 'TIPO_AJUSTE',
    editarFlow: 'FLOW',
    editarDescripcion: 'DESCRIPCION'
  };

  Object.entries(campos).forEach(([id, campo]) => {
    document.getElementById(id).value = valorDetalle(fila, campo);
  });

  bootstrap.Modal
    .getOrCreateInstance(document.getElementById('modalInformacionProducto'))
    .show();
}

async function guardarInformacionProducto(event) {
  event.preventDefault();

  const idDetalle = document.getElementById('idDetalleInformacionProducto').value;
  const boton = document.getElementById('btnGuardarInformacionProducto');

  const body = {
    codigoColor: valor('editarCodigoColor'),
    codigoModulo: valor('editarCodigoModulo'),
    codigoClasificacion: valor('editarCodigoClasificacion'),
    coNew: valor('editarCoNew'),
    muestra: valor('editarMuestra'),
    comentario: valor('editarComentario'),
    correcciones: valor('editarCorrecciones'),
    materialCalzado: valor('editarMaterialCalzado'),
    materialSuela: valor('editarMaterialSuela'),
    tipoAjuste: valor('editarTipoAjuste'),
    flow: valor('editarFlow'),
    descripcion: valor('editarDescripcion')
  };

  const cambioColor = body.codigoColor !==
    (document.getElementById('editarCodigoColor').dataset.valorOriginal || '');
  const cambioModulo = body.codigoModulo !==
    (document.getElementById('editarCodigoModulo').dataset.valorOriginal || '');
  const cambioClasificacion = body.codigoClasificacion !==
    (document.getElementById('editarCodigoClasificacion').dataset.valorOriginal || '');

  if ((cambioColor || cambioModulo || cambioClasificacion) && !window.confirm(
    'Se regenerarán el producto y toda su familia con el nuevo color, curva o clasificación. ¿Continuar?'
  )) return;

  try {
    boton.disabled = true;
    boton.textContent = 'Guardando...';

    const respuesta = extraerDatos(await apiJson(
      `/api/altas/${ID_ALTA}/detalle/${idDetalle}/informacion`,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      }
    ));

    bootstrap.Modal
      .getOrCreateInstance(document.getElementById('modalInformacionProducto'))
      .hide();

    await cargarAlta();
    mostrarAlerta(
      respuesta?.familiaRegenerada
        ? `Familia regenerada correctamente (${respuesta?.cantidadActualizada ?? 1} productos).`
        : `Información actualizada en ${respuesta?.cantidadActualizada ?? 1} producto(s) de la familia.`,
      'success'
    );
  } catch (error) {
    mostrarAlerta(error.message, 'danger');
  } finally {
    boton.disabled = false;
    boton.textContent = 'Guardar cambios';
  }
}

function actualizarAccionFamiliasSeleccionadas() {
  const boton = document.getElementById('btnEliminarFamiliasSeleccionadas');
  const cantidad = document.getElementById('cantidadFamiliasSeleccionadas');
  const seleccionarTodas = document.getElementById('seleccionarTodasFamilias');
  const checks = [...document.querySelectorAll('#tablaProductosAlta .seleccionar-familia')];
  const idsDisponibles = new Set(checks.map(check => String(check.value)));
  familiasSeleccionadas = new Set([...familiasSeleccionadas].filter(id => idsDisponibles.has(String(id))));
  checks.forEach(check => { check.checked = familiasSeleccionadas.has(String(check.value)); });
  if (cantidad) cantidad.textContent = String(familiasSeleccionadas.size);
  boton?.classList.toggle('d-none', familiasSeleccionadas.size === 0 || estadoAlta() !== 'BORRADOR');
  if (seleccionarTodas) {
    const visibles = checks.filter(check => !check.closest('tr')?.classList.contains('alta-filter-hidden'));
    seleccionarTodas.checked = visibles.length > 0 && visibles.every(check => check.checked);
    seleccionarTodas.indeterminate = visibles.some(check => check.checked) && !seleccionarTodas.checked;
    seleccionarTodas.disabled = estadoAlta() !== 'BORRADOR' || !checks.length;
  }
}

function manejarSeleccionFamilia(event) {
  const check = event.target.closest('.seleccionar-familia');
  if (!check) return;
  const id = String(check.value);
  if (check.checked) familiasSeleccionadas.add(id);
  else familiasSeleccionadas.delete(id);
  actualizarAccionFamiliasSeleccionadas();
}

function manejarSeleccionTodasFamilias(event) {
  const checks = [...document.querySelectorAll('#tablaProductosAlta .seleccionar-familia')]
    .filter(check => !check.closest('tr')?.classList.contains('alta-filter-hidden'));
  checks.forEach(check => {
    check.checked = event.currentTarget.checked;
    if (check.checked) familiasSeleccionadas.add(String(check.value));
    else familiasSeleccionadas.delete(String(check.value));
  });
  actualizarAccionFamiliasSeleccionadas();
}

async function eliminarFamiliasSeleccionadas() {
  if (estadoAlta() !== 'BORRADOR' || !familiasSeleccionadas.size) return;
  const ids = [...familiasSeleccionadas];
  if (!window.confirm(
    `Se eliminarán ${ids.length} familias completas.\n\n` +
    'Esto incluye sus productos principales y los automáticos que queden sin otra familia.\n\n¿Continuar?'
  )) return;
  const boton = document.getElementById('btnEliminarFamiliasSeleccionadas');
  let eliminadas = 0;
  try {
    boton.disabled = true;
    for (const idDetalle of ids) {
      await apiJson(`/api/altas/${ID_ALTA}/detalle/${idDetalle}`, { method: 'DELETE' });
      eliminadas += 1;
    }
    familiasSeleccionadas.clear();
    await cargarAlta();
    mostrarAlerta(`${eliminadas} familia(s) eliminada(s) correctamente.`, 'success');
  } catch (error) {
    familiasSeleccionadas.clear();
    await cargarAlta();
    mostrarAlerta(eliminadas
      ? `${eliminadas} familia(s) fueron eliminadas antes del error: ${error.message}`
      : error.message, 'danger');
  } finally {
    boton.disabled = false;
    actualizarAccionFamiliasSeleccionadas();
  }
}


async function exportarBorradorExcel(tipoReporte = 'MODULOS') {

  if (
    ![
      'BORRADOR',
      'VALIDADO',
      'EXPORTADO',
      'PARCIAL_ERP',
      'GENERADO_OK_EN_ERP',
      'SIN_NOVEDADES_ERP'
    ].includes(estadoAlta())
  ) {
    mostrarAlerta(
      'El Excel no está disponible para el estado actual del Alta.',
      'warning'
    );

    return;
  }


  const btn =
    document.getElementById(
      tipoReporte === 'SUELTOS' ? 'btnBorradorExcelSueltos' : 'btnBorradorExcel'
    );


  try {

    if (btn) {
      btn.disabled =
        true;

      btn.textContent =
        'Generando Excel...';
    }


    const respuesta =
      await fetch(
        `/api/altas/${ID_ALTA}/borrador-excel?tipo=${encodeURIComponent(tipoReporte)}`,
        {
          method:
            'GET',

          headers: {
            Accept:
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
          }
        }
      );


    if (
      !respuesta.ok
    ) {

      let mensaje =
        `No se pudo generar el Excel del Alta (${respuesta.status}).`;


      try {

        const errorJson =
          await respuesta.json();


        mensaje =
          errorJson?.mensaje ||
          errorJson?.message ||
          mensaje;

      } catch (_) {
        // La respuesta puede no ser JSON.
      }


      throw new Error(
        mensaje
      );
    }


    const blob =
      await respuesta.blob();


    let nombreArchivo =
      `ALTA_${ID_ALTA}.xlsx`;


    const disposicion =
      respuesta.headers.get(
        'content-disposition'
      ) || '';


    const coincidencia =
      disposicion.match(
        /filename\*?=(?:UTF-8''|")?([^";]+)/i
      );


    if (
      coincidencia?.[1]
    ) {

      try {

        nombreArchivo =
          decodeURIComponent(
            coincidencia[1]
              .replace(
                /^"+|"+$/g,
                ''
              )
              .trim()
          );

      } catch (_) {

        nombreArchivo =
          coincidencia[1]
            .replace(
              /^"+|"+$/g,
              ''
            )
            .trim();
      }
    }


    const url =
      URL.createObjectURL(
        blob
      );


    const enlace =
      document.createElement(
        'a'
      );


    enlace.href =
      url;

    enlace.download =
      nombreArchivo;


    document.body
      .appendChild(
        enlace
      );


    enlace.click();
    enlace.remove();


    setTimeout(
      () =>
        URL.revokeObjectURL(
          url
        ),

      1000
    );


    mostrarAlerta(
      `Excel generado: ${nombreArchivo}`,
      'success'
    );

  } catch (error) {

    mostrarAlerta(
      error.message,
      'danger'
    );

  } finally {

    if (btn) {
      btn.disabled =
        false;
    }


    actualizarControlesEstado();
  }
}


async function obtenerPreviewAlta() {
  return extraerDatos(
    await apiJson(`/api/altas/${ID_ALTA}/exportacion/preview`)
  );
}

async function mostrarPreview() {
  if (estadoAlta() !== 'VALIDADO') {
    mostrarAlerta('El Preview solamente está disponible para un alta VALIDADA.', 'warning');
    return;
  }

  const btn = document.getElementById('btnPreviewAlta');

  try {
    btn.disabled = true;
    btn.textContent = 'Preparando...';

    const preview = await obtenerPreviewAlta();
    pintarPreview(preview);

    const modalElemento = document.getElementById('modalPreviewExportacion');

    // Mantener el modal directamente bajo <body> evita que un stacking
    // context de la pantalla deje el backdrop por encima e intercepte
    // los clicks de X / Cerrar / Exportar a Excel.
    if (modalElemento && modalElemento.parentElement !== document.body) {
      document.body.appendChild(modalElemento);
    }

    // El Preview debe quedar siempre por encima del backdrop.
    // En algunas combinaciones de layout/Bootstrap el backdrop puede
    // interceptar los clicks aunque el modal sea visible.
    modalElemento.style.zIndex = '2000';
    modalElemento.style.pointerEvents = 'auto';

    const modalDialog = modalElemento.querySelector('.modal-dialog');
    const modalContent = modalElemento.querySelector('.modal-content');

    if (modalDialog) {
      modalDialog.style.pointerEvents = 'auto';
    }

    if (modalContent) {
      modalContent.style.pointerEvents = 'auto';
    }

    const modal = bootstrap.Modal.getOrCreateInstance(modalElemento);

    modalElemento.addEventListener(
      'shown.bs.modal',
      () => {
        const backdrops = document.querySelectorAll('.modal-backdrop');
        const backdrop = backdrops[backdrops.length - 1];

        if (backdrop) {
          backdrop.style.zIndex = '1990';
        }
      },
      { once: true }
    );

    modal.show();

  } catch (error) {
    mostrarAlerta(error.message, 'danger');
  } finally {
    btn.textContent = 'Preview DBI';
    actualizarControlesEstado();
  }
}

function pintarPreview(preview) {
  document.getElementById('previewCodigoAlta').textContent =
    preview?.codigoAlta ?? '-';

  document.getElementById('previewCantidadDetalles').textContent =
    preview?.cantidadDetalles ?? 0;

  document.getElementById('previewCantidadExistentesERP').textContent =
    preview?.cantidadExistentesERP ?? 0;

  document.getElementById('previewCantidadRegistros').textContent =
    preview?.cantidadAExportar ??
    preview?.cantidadRegistros ??
    0;

  document.getElementById('previewCantidadCampos').textContent =
    preview?.cantidadCampos ?? 0;

  const campos = Array.isArray(preview?.campos)
    ? preview.campos
    : [];

  const registros = Array.isArray(preview?.registros)
    ? preview.registros
    : [];

  const tbody = document.getElementById('tablaPreviewExportacion');

  /*
   * No dependemos de modificar productos.hbs.
   * Tomamos el THEAD de la misma tabla que contiene el tbody actual.
   * Así este fix funciona sobre el template estable que ya usa el proyecto.
   */
  const thead =
    tbody?.closest('table')?.querySelector('thead') || null;

  if (!thead || !tbody) {
    throw new Error(
      'No se encontró la tabla del Preview Archivos a Exportar.'
    );
  }

  /*
   * El backend devuelve preview.campos en el MISMO ORDEN utilizado
   * por camposERP para escribir el DBF/DBI.
   *
   * El preview visual debe respetar exactamente esa estructura,
   * por eso ya no mostramos un subconjunto fijo de columnas.
   */
  thead.innerHTML = '';

  const trHead = document.createElement('tr');

  const thNumero = document.createElement('th');
  thNumero.textContent = '#';
  trHead.appendChild(thNumero);

  for (const campo of campos) {
    const th = document.createElement('th');
    th.textContent = campo?.nombre ?? '';
    th.title =
      `${campo?.tipo ?? ''}` +
      (campo?.largo ? `(${campo.largo}${campo?.decimales ? `,${campo.decimales}` : ''})` : '');
    trHead.appendChild(th);
  }

  thead.appendChild(trHead);

  tbody.innerHTML = '';

  if (!registros.length) {
    const tr = document.createElement('tr');
    const td = document.createElement('td');

    td.colSpan = Math.max(1, campos.length + 1);
    td.className = 'text-center text-secondary py-4';
    td.textContent = 'Sin registros.';

    tr.appendChild(td);
    tbody.appendChild(tr);

    document.getElementById('previewAvisoLimite').textContent =
      'No hay registros exportables.';
    return;
  }

  const limite = Math.min(registros.length, 100);

  for (let i = 0; i < limite; i++) {
    const registro = registros[i];
    const tr = document.createElement('tr');

    const tdNumero = document.createElement('td');
    tdNumero.textContent = String(i + 1);
    tr.appendChild(tdNumero);

    for (const campo of campos) {
      const nombre = campo?.nombre ?? '';
      const td = document.createElement('td');

      if (nombre === 'COD_ALFA') {
        td.classList.add('font-monospace');
      }

      const valor = registro?.[nombre];

      td.textContent =
        valor === null ||
        valor === undefined
          ? ''
          : String(valor);

      tr.appendChild(td);
    }

    tbody.appendChild(tr);
  }

  document.getElementById('previewAvisoLimite').textContent =
    registros.length > limite
      ? `Mostrando los primeros ${limite} de ${registros.length} registros. ` +
        `${campos.length} campos ERP en el orden real del DBI.`
      : `Mostrando ${registros.length} registros. ` +
        `${campos.length} campos ERP en el orden real del DBI.`;
}


async function exportarPreviewExcel() {
  if (estadoAlta() !== 'VALIDADO') {
    mostrarAlerta(
      'El Excel del Preview solamente está disponible para un alta VALIDADA.',
      'warning'
    );
    return;
  }

  const btn = document.getElementById('btnExportarPreviewExcel');

  try {
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Generando Excel...';
    }

    const respuesta = await fetch(
      `/api/altas/${ID_ALTA}/exportacion/preview-excel`,
      {
        method: 'GET',
        headers: {
          'Accept':
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }
      }
    );

    if (!respuesta.ok) {
      let mensaje =
        `No se pudo generar el Excel del Preview (${respuesta.status}).`;

      try {
        const errorJson = await respuesta.json();
        mensaje =
          errorJson?.mensaje ||
          errorJson?.message ||
          mensaje;
      } catch (_) {
        // La respuesta puede no ser JSON.
      }

      throw new Error(mensaje);
    }

    const blob = await respuesta.blob();

    let nombreArchivo =
      `PREVIEW_DBI_ALTA_${ID_ALTA}.xlsx`;

    const disposicion =
      respuesta.headers.get('content-disposition') || '';

    const coincidencia =
      disposicion.match(
        /filename\*?=(?:UTF-8''|")?([^";]+)/i
      );

    if (coincidencia?.[1]) {
      try {
        nombreArchivo =
          decodeURIComponent(
            coincidencia[1]
              .replace(/^"+|"+$/g, '')
              .trim()
          );
      } catch (_) {
        nombreArchivo =
          coincidencia[1]
            .replace(/^"+|"+$/g, '')
            .trim();
      }
    }

    const url =
      URL.createObjectURL(blob);

    const enlace =
      document.createElement('a');

    enlace.href = url;
    enlace.download = nombreArchivo;

    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();

    setTimeout(
      () => URL.revokeObjectURL(url),
      1000
    );

    mostrarAlerta(
      `Preview exportado a Excel: ${nombreArchivo}`,
      'success'
    );

  } catch (error) {
    mostrarAlerta(
      error.message,
      'danger'
    );
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Exportar a Excel';
    }
  }
}


async function exportarAlta() {
  if (estadoAlta() !== 'VALIDADO') {
    mostrarAlerta('El alta debe estar VALIDADA antes de exportar.', 'warning');
    return;
  }

  let preview;

  try {
    preview = await obtenerPreviewAlta();
  } catch (error) {
    mostrarAlerta(error.message, 'danger');
    return;
  }

  const cantidad = preview?.cantidadRegistros ?? 0;

  const aceptar = window.confirm(
    `Se generará el DBI principal con ${cantidad} registros.\n\n` +
    'Si el lote contiene módulos, también se generarán RELFORMU y RELACION.\n' +
    'Todos los archivos requeridos se enviarán automáticamente al FTP de Presea.\n' +
    'El Alta cambiará a EXPORTADO solamente si todos los envíos finalizan correctamente.\n\n' +
    '¿Generar y enviar archivos?'
  );

  if (!aceptar) return;

  const btn = document.getElementById('btnExportarAlta');

  try {
    btn.disabled = true;
    btn.textContent = 'Exportando...';

    const resultado = extraerDatos(await apiJson(
      `/api/altas/${ID_ALTA}/exportar`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ usuario: usuarioOperacion() })
      }
    ));

    const archivo = resultado?.archivo ?? '-';
    const cant = resultado?.cantidadRegistros ?? cantidad;

    const archivos =
      Array.isArray(resultado?.archivos)
        ? resultado.archivos
        : [];

    document.getElementById('resultadoArchivo').textContent =
      archivos.length
        ? archivos.map(item => item.archivo).join(' | ')
        : archivo;

    document.getElementById('resultadoRuta').textContent =
      archivos.length
        ? archivos.map(item => item.ruta).join(' | ')
        : (resultado?.ruta ?? '-');

    document.getElementById('resultadoRegistros').textContent = cant;

    const ftp = resultado?.ftp || {};
    const archivosFtp =
      Array.isArray(ftp?.archivos)
        ? ftp.archivos
        : [];

    const resultadoFtpEstado =
      document.getElementById('resultadoFtpEstado');

    const resultadoFtpRuta =
      document.getElementById('resultadoFtpRuta');

    if (resultadoFtpEstado) {
      resultadoFtpEstado.textContent =
        archivosFtp.length
          ? `${archivosFtp.length} ARCHIVOS ENVIADOS OK`
          : (
              ftp?.enviado
                ? 'ENVIADO OK'
                : 'NO ENVIADO'
            );
    }

    if (resultadoFtpRuta) {
      resultadoFtpRuta.textContent =
        archivosFtp.length
          ? archivosFtp.map(item => item.rutaRemota).join(' | ')
          : (ftp?.rutaRemota ?? '-');
    }

    document.getElementById('panelResultadoExportacion').classList.remove('d-none');

    const nombresFTP =
      archivosFtp.length
        ? archivosFtp.map(item => item.archivoFTP).join(', ')
        : (ftp?.archivoFTP ?? 'ALTAS_PRODUCTOS.DBI');

    mostrarAlerta(
      `Exportación correcta: ${resultado?.cantidadArchivos ?? 1} archivo(s) DBI. ` +
      `${cant} productos en el DBI principal. FTP: ${nombresFTP}.`,
      'success'
    );

    await cargarAlta();

    document.getElementById('panelResultadoExportacion')
      .scrollIntoView({ behavior: 'smooth', block: 'center' });

  } catch (error) {
    mostrarAlerta(
      error.message +
      ' Si los DBI locales ya fueron generados, podés volver a presionar Exportar Archivos a Presea para reintentar el envío.',
      'danger'
    );
  } finally {
    btn.textContent = 'Exportar DBI';
    actualizarControlesEstado();
  }
}
