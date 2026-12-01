document.addEventListener('DOMContentLoaded', iniciarNuevoPedido);

let altas = [];
let contextoUsuario = null;
let idEmpresaPedido = null;
let accesoEmpresaPedido = null;
let idsAltasSeleccionadas = new Set();
let modalModelosAlta = null;
let modalProductosSeleccionados = null;
let productosResumenAltas = [];
let revisionResumenProductos = 0;
let opcionesServicios = { marcas: [], proveedores: [] };

async function iniciarNuevoPedido() {
  document.getElementById('tipoPedido').addEventListener('change', aplicarTipoPedido);
  document.getElementById('marcaServicio').addEventListener('change', actualizarResumen);
  document.getElementById('proveedorServicio').addEventListener('change', () => { actualizarCodigoProductoServicio(); actualizarResumen(); });
  document.getElementById('altasPedidoSelector').addEventListener('change', cambiarAlta);
  document.getElementById('altasPedidoSelector').addEventListener('click', event => {
    const boton = event.target.closest('[data-ver-modelos-alta]');
    if (!boton) return;
    event.preventDefault();
    event.stopPropagation();
    mostrarModelosAlta(Number(boton.dataset.verModelosAlta));
  });
  document.getElementById('codigoProveedor').addEventListener('change', actualizarResumen);
  document.getElementById('numeroOrden').addEventListener('input', actualizarResumen);
  document.getElementById('moneda').addEventListener('change', actualizarResumen);
  document.getElementById('formNuevoPedido').addEventListener('submit', crearPedido);
  document.getElementById('selectorEmpresaPedido')?.addEventListener('change', cambiarEmpresaPedido);
  ['filtroTemporadaAlta', 'filtroAnoAlta', 'filtroRubroAlta', 'filtroProveedorAlta'].forEach(id => {
    document.getElementById(id).addEventListener('change', aplicarFiltrosAltas);
  });
  document.getElementById('limpiarFiltrosAltas').addEventListener('click', limpiarFiltrosAltas);
  document.getElementById('filtroModelosAlta').addEventListener('input', renderizarAltasFiltradas);
  document.getElementById('verProductosSeleccionados').addEventListener('click', mostrarProductosSeleccionados);

  actualizarResumen();

  try {
    const listo = await cargarContextoPedido();
    if (listo) {
      await Promise.all([cargarAltas(), cargarOpcionesServicios()]);
      aplicarTipoPedido();
    }
  } catch (error) {
    mostrarAlerta(error.message, 'danger');
  }
}

async function api(url, opciones) {
  const configuracion = {
    ...(opciones || {})
  };

  if (
    idEmpresaPedido &&
    url !== '/api/auth/me'
  ) {
    configuracion.headers = {
      ...(configuracion.headers || {}),
      'x-id-empresa': String(idEmpresaPedido)
    };
  }

  const response = await fetch(url, configuracion);

  let data = null;
  try {
    data = await response.json();
  } catch {}

  if (!response.ok || data?.ok === false) {
    throw new Error(
      data?.mensaje ||
      `Error HTTP ${response.status}`
    );
  }

  return data;
}

async function cargarContextoPedido() {
  const data = await api('/api/auth/me');
  contextoUsuario = data?.usuario || null;

  if (!contextoUsuario) {
    throw new Error('Debe iniciar sesión.');
  }

  const empresas = Array.isArray(contextoUsuario.empresas) ? contextoUsuario.empresas : [];
  if (!empresas.length) {
    throw new Error('El usuario no tiene empresas habilitadas.');
  }

  const select = document.getElementById('selectorEmpresaPedido');
  const guardada = Number(
    sessionStorage.getItem('app.idEmpresa') ||
    sessionStorage.getItem('pedidos.idEmpresa')
  );
  const guardadaValida = empresas.some(x => Number(x.idEmpresa) === guardada);

  if (empresas.length === 1) {
    idEmpresaPedido = Number(empresas[0].idEmpresa);
  } else if (guardadaValida) {
    idEmpresaPedido = guardada;
  } else {
    idEmpresaPedido = null;
  }

  if (select) {
    select.innerHTML =
      '<option value="">Seleccionar empresa...</option>' +
      empresas.map(x =>
        `<option value="${esc(x.idEmpresa)}">${esc(x.empresa || x.codigoEmpresa || x.idEmpresa)}</option>`
      ).join('');

    select.classList.toggle('d-none', empresas.length <= 1);
    select.value = idEmpresaPedido ? String(idEmpresaPedido) : '';
  }

  if (!idEmpresaPedido) {
    bloquearFormulario(true);
    actualizarPermisosVisuales();
    mostrarAlerta('Seleccione una empresa para crear el Pedido.', 'info');
    return false;
  }

  accesoEmpresaPedido =
    empresas.find(x => Number(x.idEmpresa) === Number(idEmpresaPedido)) || null;

  sessionStorage.setItem('pedidos.idEmpresa', String(idEmpresaPedido));
  sessionStorage.setItem('app.idEmpresa', String(idEmpresaPedido));
  actualizarPermisosVisuales();

  if (!puedeEscribirPedido()) {
    bloquearFormulario(true);
    mostrarAlerta('Su rol es de consulta y no permite crear Pedidos.', 'warning');
    return false;
  }

  bloquearFormulario(false);
  return true;
}

async function cambiarEmpresaPedido() {
  const select = document.getElementById('selectorEmpresaPedido');
  idEmpresaPedido = Number(select?.value || 0) || null;
  altas = [];
  idsAltasSeleccionadas.clear();
  productosResumenAltas = [];
  revisionResumenProductos += 1;

  if (!idEmpresaPedido) {
    sessionStorage.removeItem('pedidos.idEmpresa');
    accesoEmpresaPedido = null;
    bloquearFormulario(true);
    actualizarPermisosVisuales();
    mostrarAlerta('Seleccione una empresa para crear el Pedido.', 'info');
    return;
  }

  accesoEmpresaPedido =
    (contextoUsuario?.empresas || []).find(
      x => Number(x.idEmpresa) === Number(idEmpresaPedido)
    ) || null;

  sessionStorage.setItem('pedidos.idEmpresa', String(idEmpresaPedido));
  sessionStorage.setItem('app.idEmpresa', String(idEmpresaPedido));
  actualizarPermisosVisuales();

  if (!puedeEscribirPedido()) {
    bloquearFormulario(true);
    mostrarAlerta('Su rol es de consulta y no permite crear Pedidos.', 'warning');
    return;
  }

  bloquearFormulario(false);
  ocultarAlerta();
  await Promise.all([cargarAltas(), cargarOpcionesServicios()]);
  aplicarTipoPedido();
}

async function cargarOpcionesServicios() {
  const data = await api('/api/pedidos/servicios/opciones', opcionesEmpresa());
  opcionesServicios = data?.datos || { marcas: [], proveedores: [] };
  const marca = document.getElementById('marcaServicio');
  const proveedor = document.getElementById('proveedorServicio');
  marca.innerHTML = '<option value="">Seleccionar marca...</option>' +
    (opcionesServicios.marcas || []).map(item => `<option value="${esc(item.CODIGO_MARCA)}">${esc(item.DETALLE_MARCA)} (${esc(item.CODIGO_MARCA)})</option>`).join('');
  proveedor.innerHTML = '<option value="">Seleccionar proveedor...</option>' +
    (opcionesServicios.proveedores || []).map(item => `<option value="${esc(item.CODIGO_PROVEEDOR)}">${esc(item.DETALLE_PROVEEDOR)} (${esc(item.CODIGO_PROVEEDOR)})</option>`).join('');
}

function esPedidoServicios() {
  return document.getElementById('tipoPedido')?.value === 'SERVICIOS';
}

function aplicarTipoPedido() {
  const servicios = esPedidoServicios();
  document.getElementById('origenProductosPedido').classList.toggle('d-none', servicios);
  document.getElementById('origenServiciosPedido').classList.toggle('d-none', !servicios);
  document.querySelectorAll('#origenProductosPedido input, #origenProductosPedido select, #origenProductosPedido button').forEach(c => c.disabled = servicios);
  document.getElementById('marcaServicio').disabled = !servicios;
  document.getElementById('proveedorServicio').disabled = !servicios;
  document.getElementById('marcaServicio').required = servicios;
  document.getElementById('proveedorServicio').required = servicios;
  ['servicioDescripcion', 'servicioCantidad', 'servicioPrecio'].forEach(id => { document.getElementById(id).required = servicios; });
  document.getElementById('ayudaServicioPedido').textContent = servicios
    ? 'Obligatorio. Se exportará como el único producto del pedido con el código SERVICIOS seguido del proveedor.'
    : 'Servicio opcional del Pedido. Si se completa, se exportará como el último producto con código SERVICIOS seguido del código del proveedor.';
  actualizarCodigoProductoServicio();
  actualizarResumen();
}

function actualizarCodigoProductoServicio() {
  const proveedor = document.getElementById('proveedorServicio')?.value || 'PBXXXXX';
  setTexto('codigoProductoServicio', `SERVICIOS${proveedor}`);
}

function puedeEscribirPedido() {
  if (contextoUsuario?.superAdmin) return true;

  return ['SUPER_ADMIN','ADMIN','OPERADOR'].includes(
    String(accesoEmpresaPedido?.rol || '').trim().toUpperCase()
  );
}

function actualizarPermisosVisuales() {
  const badge = document.getElementById('rolPedido');
  if (!badge) return;

  const rol = contextoUsuario?.superAdmin
    ? 'SUPER_ADMIN'
    : String(accesoEmpresaPedido?.rol || '').toUpperCase();

  badge.textContent = rol ? `Rol: ${rol}` : '';
  badge.classList.toggle('d-none', !rol);
}

function bloquearFormulario(bloquear) {
  const form = document.getElementById('formNuevoPedido');
  if (!form) return;

  form.querySelectorAll('input, select, textarea, button').forEach(control => {
    control.disabled = Boolean(bloquear);
  });
}

function opcionesEmpresa(opciones = {}) {
  if (!idEmpresaPedido) {
    throw new Error('Debe seleccionar una empresa.');
  }

  return {
    ...opciones,
    headers: {
      ...(opciones.headers || {}),
      'x-id-empresa': String(idEmpresaPedido)
    }
  };
}

async function cargarAltas() {
  try {
    const data =
      await api(
        '/api/pedidos/altas-disponibles',
        opcionesEmpresa()
      );

    altas =
      Array.isArray(data?.datos)
        ? data.datos
        : [];

    cargarOpcionesFiltrosAltas();
    renderizarAltasFiltradas();

    const selectorAlta = document.getElementById('altasPedidoSelector');

    const preseleccionada =
      document
        .getElementById('nuevoPedidoApp')
        .dataset
        .alta;

    if (
      preseleccionada &&
      altas.some(
        alta =>
          String(alta.ID_ALTA) ===
          String(preseleccionada)
      )
    ) {
      idsAltasSeleccionadas.add(Number(preseleccionada));
      const control = selectorAlta.querySelector(`input[value="${CSS.escape(String(preseleccionada))}"]`);
      if (control) control.checked = true;

      await cambiarAlta();
    } else {
      actualizarResumen();
    }

  } catch (error) {
    mostrarAlerta(
      error.message,
      'danger'
    );
  }
}

function cargarOpcionesFiltrosAltas() {
  completarFiltroAlta(
    'filtroTemporadaAlta',
    altas.map(alta => ({
      valor: String(alta.CODIGO_TEMPORADA || alta.DETALLE_TEMPORADA || ''),
      etiqueta: String(alta.DETALLE_TEMPORADA || alta.CODIGO_TEMPORADA || '')
    })),
    'Todas'
  );
  completarFiltroAlta(
    'filtroAnoAlta',
    altas.map(alta => ({ valor: String(alta.CODIGO_ANO || ''), etiqueta: String(alta.CODIGO_ANO || '') })),
    'Todos'
  );
  completarFiltroAlta(
    'filtroRubroAlta',
    altas.map(alta => ({
      valor: String(alta.CODIGO_RUBRO || alta.DETALLE_RUBRO || ''),
      etiqueta: String(alta.DETALLE_RUBRO || alta.CODIGO_RUBRO || '')
    })),
    'Todos'
  );
  completarFiltroAlta(
    'filtroProveedorAlta',
    altas.flatMap(alta => proveedoresDelAlta(alta).map(nombre => ({
      valor: nombre.toLocaleUpperCase('es'),
      etiqueta: nombre
    }))),
    'Todos'
  );
}

function proveedoresDelAlta(alta) {
  return String(alta.PROVEEDORES_ALTA || '')
    .split('||')
    .map(nombre => nombre.trim())
    .filter(Boolean);
}

function completarFiltroAlta(id, opciones, etiquetaTodas) {
  const select = document.getElementById(id);
  const valorActual = select.value;
  const unicas = [...new Map(
    opciones.filter(item => item.valor).map(item => [item.valor, item])
  ).values()].sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es', { numeric: true }));

  select.innerHTML = `<option value="">${esc(etiquetaTodas)}</option>` +
    unicas.map(item => `<option value="${esc(item.valor)}">${esc(item.etiqueta)}</option>`).join('');
  select.value = unicas.some(item => item.valor === valorActual) ? valorActual : '';
}

function obtenerAltasFiltradas() {
  const temporada = document.getElementById('filtroTemporadaAlta').value;
  const ano = document.getElementById('filtroAnoAlta').value;
  const rubro = document.getElementById('filtroRubroAlta').value;
  const proveedor = document.getElementById('filtroProveedorAlta').value;
  const entradaModelos = document.getElementById('filtroModelosAlta').value;
  const normalizarModelo = valor => String(valor ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().toUpperCase();
  const terminos = entradaModelos.split(entradaModelos.includes(',') ? /[,;\n]+/ : /[;\s]+/)
    .map(normalizarModelo).filter(Boolean);

  return altas.filter(alta =>
    (!temporada || String(alta.CODIGO_TEMPORADA || alta.DETALLE_TEMPORADA || '') === temporada) &&
    (!ano || String(alta.CODIGO_ANO || '') === ano) &&
    (!rubro || String(alta.CODIGO_RUBRO || alta.DETALLE_RUBRO || '') === rubro) &&
    (!proveedor || proveedoresDelAlta(alta).some(nombre => nombre.toLocaleUpperCase('es') === proveedor)) &&
    (!terminos.length || terminos.some(termino => normalizarModelo(alta.MODELOS_ALTA).includes(termino)))
  );
}

function renderizarAltasFiltradas() {
  const filtradas = obtenerAltasFiltradas();
  const selectorAlta = document.getElementById('altasPedidoSelector');
  selectorAlta.innerHTML =
    filtradas
      .map(alta => {
          const campana = [
            alta.DETALLE_TEMPORADA || alta.CODIGO_TEMPORADA,
            alta.CODIGO_ANO
          ].filter(Boolean).join('/');

          const cantidadProductos =
            Number(alta.CANTIDAD_PRODUCTOS_PEDIDO || 0);

          const etiquetaProductos =
            `${cantidadProductos} ${cantidadProductos === 1 ? 'producto' : 'productos'}`;

          return `<div class="pedido-alta-option">` +
            `<label class="pedido-alta-option-main">` +
            `<input class="form-check-input" type="checkbox" name="idsAltas" value="${esc(alta.ID_ALTA)}"${idsAltasSeleccionadas.has(Number(alta.ID_ALTA)) ? ' checked' : ''}>` +
            `<span><strong>${esc(alta.CODIGO_ALTA || `Alta ${alta.ID_ALTA}`)}</strong>` +
            `<small>${esc(alta.DETALLE_MARCA)} · ${esc(alta.DETALLE_RUBRO)} · ` +
            `${esc(campana)} · ${esc(formatearTipo(alta.TIPO_PRODUCTO))} · ${esc(etiquetaProductos)}</small></span>` +
            `</label>` +
            `<button class="btn btn-sm btn-outline-primary pedido-alta-modelos-btn" type="button" data-ver-modelos-alta="${esc(alta.ID_ALTA)}">Ver modelos</button>` +
            `</div>`;
      })
      .join('') || '<div class="text-secondary small p-3">No hay Altas que coincidan con los filtros.</div>';

  setTexto(
    'infoFiltroAltas',
    `${filtradas.length} de ${altas.length} Alta${altas.length === 1 ? '' : 's'} disponible${altas.length === 1 ? '' : 's'}`
  );
}

async function aplicarFiltrosAltas() {
  const idsVisibles = new Set(obtenerAltasFiltradas().map(alta => Number(alta.ID_ALTA)));
  idsAltasSeleccionadas = new Set(
    [...idsAltasSeleccionadas].filter(idAlta => idsVisibles.has(Number(idAlta)))
  );
  renderizarAltasFiltradas();
  await cambiarAlta();
}

function limpiarFiltrosAltas() {
  ['filtroTemporadaAlta', 'filtroAnoAlta', 'filtroRubroAlta', 'filtroProveedorAlta', 'filtroModelosAlta'].forEach(id => {
    document.getElementById(id).value = '';
  });
  renderizarAltasFiltradas();
}

async function mostrarModelosAlta(idAlta) {
  const alta = altas.find(item => Number(item.ID_ALTA) === Number(idAlta));
  if (!alta) return;

  modalModelosAlta ||= new bootstrap.Modal(document.getElementById('modalModelosAlta'));
  setTexto('tituloModelosAlta', alta.CODIGO_ALTA || `Alta ${idAlta}`);
  setTexto('cantidadModelosAlta', '');
  document.getElementById('estadoModelosAlta').classList.remove('d-none');
  document.getElementById('estadoModelosAlta').textContent = 'Cargando modelos...';
  document.getElementById('contenidoModelosAlta').classList.add('d-none');
  document.getElementById('tablaModelosAlta').innerHTML = '';
  modalModelosAlta.show();

  try {
    const data = await api(
      `/api/pedidos/altas/${encodeURIComponent(idAlta)}/resumen-modelos`,
      opcionesEmpresa()
    );
    const filas = Array.isArray(data?.datos) ? data.datos : [];
    const tbody = document.getElementById('tablaModelosAlta');

    if (!filas.length) {
      document.getElementById('estadoModelosAlta').textContent = 'El Alta no tiene modelos disponibles.';
      return;
    }

    tbody.innerHTML = filas.map(fila => `
      <tr>
        <td><strong>${esc(fila.DETALLE_MODELO || fila.CODIGO_MODELO || '-')}</strong><div class="pedido-muted">${esc(fila.CODIGO_MODELO || '')}</div></td>
        <td><strong>${esc(fila.DETALLE_PROVEEDOR || fila.CODIGO_PROVEEDOR || '-')}</strong><div class="pedido-muted">${esc(fila.CODIGO_PROVEEDOR || '')}</div></td>
        <td>${esc(fila.DETALLE_COLOR || fila.CODIGO_COLOR || '-')}</td>
        <td>${esc(fila.CURVA_TALLE || '-')}</td>
        <td>${esc(formatearTipo(fila.TIPO_PRODUCTO_DETALLE))}</td>
        <td><strong>${Number(fila.CANTIDAD_REFERENCIA || 0).toLocaleString('es-AR')} ${esc(fila.UNIDAD_REFERENCIA || '')}</strong></td>
      </tr>`).join('');

    document.getElementById('estadoModelosAlta').classList.add('d-none');
    document.getElementById('contenidoModelosAlta').classList.remove('d-none');
    setTexto('cantidadModelosAlta', `${filas.length} combinación${filas.length === 1 ? '' : 'es'}`);
  } catch (error) {
    document.getElementById('estadoModelosAlta').textContent = error.message;
  }
}

async function cambiarAlta(event) {
  ocultarAlerta();

  const controlCambiado = event?.target?.matches?.('input[name="idsAltas"]')
    ? event.target
    : null;
  if (controlCambiado) {
    const idAlta = Number(controlCambiado.value);
    if (controlCambiado.checked) idsAltasSeleccionadas.add(idAlta);
    else idsAltasSeleccionadas.delete(idAlta);
  } else {
    document.querySelectorAll('#altasPedidoSelector input[name="idsAltas"]:checked').forEach(control => {
      idsAltasSeleccionadas.add(Number(control.value));
    });
  }
  const idsAltas = [...idsAltasSeleccionadas];
  cargarResumenProductosAltas(idsAltas);

  const selectProveedor =
    document
      .getElementById('codigoProveedor');

  const altasElegidas = obtenerAltasSeleccionadas();

  document
    .getElementById('infoAlta')
    .textContent =
      altasElegidas.length
        ? `${altasElegidas.length} Alta(s) seleccionada(s) · ${altasElegidas.reduce((suma, alta) => suma + Number(alta.CANTIDAD_PRODUCTOS_PEDIDO || 0), 0)} productos`
        : 'Solo se muestran Altas confirmadas en ERP.';

  if (!idsAltas.length) {
    selectProveedor.disabled = true;
    selectProveedor.innerHTML =
      '<option value="">Seleccione primero un Alta...</option>';

    actualizarResumen();
    return;
  }

  try {
    selectProveedor.disabled = true;
    selectProveedor.innerHTML =
      '<option value="">Cargando proveedores...</option>';

    const data =
      await api(
        '/api/pedidos/altas/proveedores',
        opcionesEmpresa({
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idsAltas })
        })
      );

    const proveedores =
      Array.isArray(data?.datos)
        ? data.datos
        : [];

    selectProveedor.innerHTML =
      '<option value="">Seleccionar proveedor...</option>' +
      proveedores
        .map(
          proveedor =>
            `<option value="${esc(proveedor.CODIGO_PROVEEDOR)}">` +
            `${esc(proveedor.DETALLE_PROVEEDOR)} ` +
            `(${esc(proveedor.CODIGO_PROVEEDOR)})` +
            `</option>`
        )
        .join('');

    selectProveedor.disabled = false;

  } catch (error) {
    selectProveedor.innerHTML =
      '<option value="">Sin proveedores</option>';

    mostrarAlerta(
      error.message,
      'danger'
    );
  }

  actualizarResumen();
}

function obtenerAltasSeleccionadas() {
  return altas.filter(alta => idsAltasSeleccionadas.has(Number(alta.ID_ALTA)));
}

function renderizarResumenProductos() {
  const estado = document.getElementById('resumenProductosEstado');
  const boton = document.getElementById('verProductosSeleccionados');
  const tabla = document.getElementById('tablaProductosSeleccionados');
  if (!estado || !boton || !tabla) return;
  estado.textContent = productosResumenAltas.length ? `${productosResumenAltas.length} producto${productosResumenAltas.length === 1 ? '' : 's'}` : '';
  boton.disabled = productosResumenAltas.length === 0;
  tabla.innerHTML = productosResumenAltas.map(producto => `<tr>
    <td><span class="badge text-bg-light">${esc(producto.CODIGO_ALTA || `Alta ${producto.ID_ALTA}`)}</span></td>
    <td><strong>${esc(producto.DETALLE_PRODUCTO || producto.DETALLE_MODELO || producto.CODIGO_ALFA || '-')}</strong></td>
    <td>${esc(producto.DETALLE_MODELO || producto.CODIGO_MODELO || '-')}<br><small class="text-secondary">${esc(producto.DETALLE_COLOR || producto.CODIGO_COLOR || '-')}</small></td>
    <td>${esc(producto.TALLE_CURVA || '-')}</td>
    <td>${esc(formatearTipo(producto.TIPO_PRODUCTO_DETALLE))}</td>
    <td><strong>${Number(producto.CANTIDAD_REFERENCIA || 0).toLocaleString('es-AR')}</strong> ${esc(producto.UNIDAD_REFERENCIA || '')}</td>
    <td>${esc(producto.DETALLE_PROVEEDOR || '-')}</td>
  </tr>`).join('');
  setTexto('cantidadProductosSeleccionados', `${productosResumenAltas.length} producto${productosResumenAltas.length === 1 ? '' : 's'}`);
}

function mostrarProductosSeleccionados() {
  if (!productosResumenAltas.length) return;
  modalProductosSeleccionados ||= new bootstrap.Modal(document.getElementById('modalProductosSeleccionados'));
  modalProductosSeleccionados.show();
}

async function cargarResumenProductosAltas(idsAltas) {
  const revision = ++revisionResumenProductos;
  productosResumenAltas = [];
  const estado = document.getElementById('resumenProductosEstado');
  if (!idsAltas.length) { renderizarResumenProductos(); return; }
  if (estado) estado.textContent = 'Cargando...';
  document.getElementById('verProductosSeleccionados').disabled = true;
  try {
    const data = await api('/api/pedidos/altas/resumen-productos', opcionesEmpresa({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idsAltas }) }));
    if (revision !== revisionResumenProductos) return;
    productosResumenAltas = Array.isArray(data?.datos) ? data.datos : [];
    renderizarResumenProductos();
  } catch (error) {
    if (revision !== revisionResumenProductos) return;
    if (estado) estado.textContent = 'No disponible';
    document.getElementById('estadoProductosSeleccionados').textContent = error.message;
  }
}

function actualizarResumen() {
  if (esPedidoServicios()) {
    const marca = document.getElementById('marcaServicio');
    const proveedor = document.getElementById('proveedorServicio');
    document.getElementById('pedidoResumenVacio').classList.add('d-none');
    document.getElementById('pedidoResumenDatos').classList.remove('d-none');
    setTexto('resumenAlta', 'Pedido independiente de servicios');
    setTexto('resumenMarcaRubro', marca.selectedOptions?.[0]?.textContent?.trim() || 'Marca pendiente');
    setTexto('resumenTipo', 'Servicios');
    setTexto('resumenProductos', `SERVICIOS${proveedor.value || 'PBXXXXX'}`);
    setTexto('resumenCampana', 'No aplica');
    setTexto('resumenProveedor', proveedor.selectedOptions?.[0]?.textContent?.trim() || 'Pendiente');
    setTexto('resumenOrden', document.getElementById('numeroOrden').value.trim() || 'Pendiente');
    setTexto('resumenMoneda', document.getElementById('moneda').value || 'USD');
    return;
  }
  const altasElegidas = obtenerAltasSeleccionadas();
  const alta = altasElegidas[0];

  const contenedorVacio =
    document
      .getElementById('pedidoResumenVacio');

  const contenedorDatos =
    document
      .getElementById('pedidoResumenDatos');

  if (!altasElegidas.length) {
    contenedorVacio.classList.remove('d-none');
    contenedorDatos.classList.add('d-none');
    productosResumenAltas = [];
    renderizarResumenProductos();
    return;
  }

  contenedorVacio.classList.add('d-none');
  contenedorDatos.classList.remove('d-none');

  setTexto(
    'resumenAlta',
    altasElegidas.map(item => item.CODIGO_ALTA || `Alta ${item.ID_ALTA}`).join(' · ')
  );

  setTexto(
    'resumenMarcaRubro',
    [
      ...new Set(altasElegidas.flatMap(item => [item.DETALLE_MARCA, item.DETALLE_RUBRO]).filter(Boolean))
    ]
      .filter(Boolean)
      .join(' · ') || '-'
  );

  setTexto(
    'resumenTipo',
    [...new Set(altasElegidas.map(item => formatearTipo(item.TIPO_PRODUCTO)))].join(' · ')
  );

  setTexto(
    'resumenProductos',
    `${altasElegidas.reduce((suma, item) => suma + Number(item.CANTIDAD_PRODUCTOS_PEDIDO || 0), 0)} productos`
  );

  setTexto(
    'resumenCampana',
    [
      ...new Set(altasElegidas.map(item => `${item.DETALLE_TEMPORADA || item.CODIGO_TEMPORADA || '-'} / ${item.CODIGO_ANO || '-'}`))
    ]
      .filter(Boolean)
      .join(' / ') || '-'
  );

  const selectProveedor =
    document
      .getElementById('codigoProveedor');

  const proveedorTexto =
    selectProveedor.value
      ? (
          selectProveedor
            .selectedOptions?.[0]
            ?.textContent
            ?.trim() || 'Pendiente'
        )
      : 'Pendiente';

  setTexto(
    'resumenProveedor',
    proveedorTexto
  );

  setTexto(
    'resumenOrden',
    document
      .getElementById('numeroOrden')
      .value
      .trim() || 'Pendiente'
  );

  setTexto(
    'resumenMoneda',
    document
      .getElementById('moneda')
      .value || 'USD'
  );
}

async function crearPedido(event) {
  event.preventDefault();
  ocultarAlerta();

  const form =
    event.currentTarget;

  if (!esPedidoServicios() && !idsAltasSeleccionadas.size) {
    mostrarAlerta('Debe seleccionar al menos un Alta.', 'warning');
    return;
  }

  if (!form.checkValidity()) {
    form.classList.add('was-validated');
    return;
  }

  const boton =
    document
      .getElementById('btnCrearPedido');

  const payload = {
    tipoPedido: esPedidoServicios() ? 'SERVICIOS' : 'PRODUCTOS',
    idsAltas: [...idsAltasSeleccionadas],

    codigoProveedor:
      document
        .getElementById(esPedidoServicios() ? 'proveedorServicio' : 'codigoProveedor')
        .value,

    codigoMarca: esPedidoServicios() ? document.getElementById('marcaServicio').value : undefined,

    numeroOrden:
      document
        .getElementById('numeroOrden')
        .value
        .trim(),

    moneda:
      document
        .getElementById('moneda')
        .value,

    servicioDescripcion:
      document.getElementById('servicioDescripcion').value.trim(),

    servicioCantidad:
      document.getElementById('servicioCantidad').value,

    servicioPrecio:
      document.getElementById('servicioPrecio').value,

    observaciones:
      document
        .getElementById('observaciones')
        .value
        .trim()
  };

  if (esPedidoServicios()) payload.idsAltas = [];

  try {
    boton.disabled = true;
    boton.textContent =
      'Creando...';

    const data =
      await api(
        '/api/pedidos',
        {
          method: 'POST',
          headers: {
            'Content-Type':
              'application/json'
          },
          body:
            JSON.stringify(
              payload
            )
        }
      );

    window.location.href =
      `/pedidos/${encodeURIComponent(
        data.resultado.ID_PEDIDO
      )}`;

  } catch (error) {
    mostrarAlerta(
      error.message,
      'danger'
    );

    boton.disabled = false;
    boton.textContent =
      'Crear Pedido y continuar';
  }
}

function formatearTipo(valor) {
  const texto =
    String(valor || '')
      .trim()
      .toUpperCase();

  if (texto === 'MODULO') {
    return 'MÓDULO';
  }

  if (texto === 'PAR_SUELTO') {
    return 'PAR SUELTO';
  }

  return valor || '-';
}

function setTexto(id, valor) {
  const elemento =
    document.getElementById(id);

  if (elemento) {
    elemento.textContent =
      valor ?? '-';
  }
}

function esc(valor) {
  return String(
    valor ?? ''
  )
    .replace(
      /[&<>'"]/g,
      caracter => ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        "'": '&#39;',
        '"': '&quot;'
      })[caracter]
    );
}

function mostrarAlerta(
  mensaje,
  tipo
) {
  const elemento =
    document
      .getElementById(
        'alertaNuevoPedido'
      );

  elemento.className =
    `alert alert-${tipo}`;

  elemento.textContent =
    mensaje;
}

function ocultarAlerta() {
  const elemento =
    document
      .getElementById(
        'alertaNuevoPedido'
      );

  elemento.className =
    'alert d-none';

  elemento.textContent =
    '';
}
