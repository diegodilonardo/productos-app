document.addEventListener('DOMContentLoaded', iniciarPedidos);
let pedidos = [];
let contextoUsuario = null;
let idEmpresaPedido = null;
let accesoEmpresaPedido = null;
let vistaPedidos = sessionStorage.getItem('pedidos.vista') === 'tabla' ? 'tabla' : 'tarjetas';
let paginaPedidos = 1;
const PEDIDOS_POR_PAGINA = 20;

async function iniciarPedidos() {
  window.addEventListener(
    'app:empresa-cambiada',
    actualizarEmpresaPedidos
  );
  window.addEventListener('app:datos-actualizar', cargarPedidos);

  document.getElementById('btnActualizarPedidos')?.addEventListener('click', cargarPedidos);
  document.getElementById('buscarPedido')?.addEventListener('input', cambiarFiltrosPedidos);
  document.getElementById('filtroEstadoPedido')?.addEventListener('change', cambiarFiltrosPedidos);
  document.getElementById('filtroExportacionPedido')?.addEventListener('change', cambiarFiltrosPedidos);
  for (const id of ['filtroLicenciaPedido', 'filtroRubroPedido']) {
    document.getElementById(id)?.addEventListener('change', cambiarFiltrosPedidos);
  }
  document.getElementById('paginacionPedidos')?.addEventListener('click', cambiarPaginaPedidos);
  document.getElementById('mostrarAnuladosPedido')?.addEventListener('change', cambiarVisibilidadAnuladosPedido);
  document.getElementById('btnVistaTarjetasPedidos')?.addEventListener('click', () => aplicarVistaPedidos('tarjetas'));
  document.getElementById('btnVistaTablaPedidos')?.addEventListener('click', () => aplicarVistaPedidos('tabla'));
  document.getElementById('tarjetasPedidos')?.addEventListener('click', manejarAccionTarjetaPedido);
  aplicarVistaPedidos(vistaPedidos);

  try {
    const listo = await cargarContextoPedido();
    if (listo) await cargarPedidos();
  } catch (e) {
    mostrarAlerta(e.message, 'danger');
  }
}

async function actualizarEmpresaPedidos(event) {
  event.preventDefault();

  idEmpresaPedido =
    Number(
      event.detail?.idEmpresa
    ) || null;

  accesoEmpresaPedido =
    (contextoUsuario?.empresas || []).find(
      item =>
        Number(item.idEmpresa) ===
        idEmpresaPedido
    ) || null;

  if (!idEmpresaPedido) {
    return;
  }

  sessionStorage.setItem(
    'pedidos.idEmpresa',
    String(idEmpresaPedido)
  );

  pedidos = [];
  paginaPedidos = 1;
  pintarMetricas();
  pintarPedidosFiltrados();
  actualizarPermisosVisuales();

  await cargarPedidos();
}

async function api(url, opciones) {
  const r = await fetch(url, opciones);
  let d = null; try { d = await r.json(); } catch {}
  if (!r.ok || d?.ok === false) throw new Error(d?.mensaje || `Error HTTP ${r.status}`);
  return d;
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

  const guardada = Number(sessionStorage.getItem('app.idEmpresa'));
  const guardadaValida = empresas.some(x => Number(x.idEmpresa) === guardada);

  if (empresas.length === 1) {
    idEmpresaPedido = Number(empresas[0].idEmpresa);
  } else if (guardadaValida) {
    idEmpresaPedido = guardada;
  } else {
    idEmpresaPedido = null;
  }

  if (!idEmpresaPedido) {
    pedidos = [];
    pintarMetricas();
    pintarPedidosFiltrados();
    mostrarAlerta('Seleccione una empresa para consultar Pedidos.', 'info');
    actualizarPermisosVisuales();
    return false;
  }

  accesoEmpresaPedido = empresas.find(x => Number(x.idEmpresa) === Number(idEmpresaPedido)) || null;
  sessionStorage.setItem('pedidos.idEmpresa', String(idEmpresaPedido));
  actualizarPermisosVisuales();
  return true;
}

function puedeEscribirPedido() {
  if (contextoUsuario?.superAdmin) return true;
  return ['SUPER_ADMIN','ADMIN','OPERADOR'].includes(
    String(accesoEmpresaPedido?.rol || '').trim().toUpperCase()
  );
}

function actualizarPermisosVisuales() {
  const puedeVerFob = String(accesoEmpresaPedido?.codigoEmpresa ?? '').trim() === '0' &&
    (contextoUsuario?.superAdmin || accesoEmpresaPedido?.puedeVerReportes === true);
  document.getElementById('btnControlFobPedido')?.classList.toggle('d-none', !puedeVerFob);

  const botonNuevo = document.getElementById('btnNuevoPedido');
  if (botonNuevo) {
    botonNuevo.classList.toggle('d-none', !idEmpresaPedido || !puedeEscribirPedido());
  }

  const badge = document.getElementById('rolPedido');
  if (badge) {
    const rol = contextoUsuario?.superAdmin
      ? 'SUPER_ADMIN'
      : String(accesoEmpresaPedido?.rol || '').toUpperCase();

    badge.textContent = rol ? `Rol: ${rol}` : '';
    badge.classList.toggle('d-none', !rol);
  }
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

async function cargarPedidos() {
  ocultarAlerta();
  pintarCargaPedidos();
  const btn = document.getElementById('btnActualizarPedidos');
  try {
    if (btn) { btn.disabled = true; btn.textContent = 'Actualizando...'; }
    const data = await api('/api/pedidos', opcionesEmpresa());
    pedidos = Array.isArray(data?.datos) ? data.datos : [];
    pintarMetricas();
    pintarPedidosFiltrados();
  } catch (e) { mostrarAlerta(e.message, 'danger'); }
  finally { if (btn) { btn.disabled = false; btn.textContent = 'Actualizar'; } }
}

function pintarCargaPedidos() {
  for (const id of [
    'metTotal',
    'metBorrador',
    'metValidado',
    'metAnulado'
  ]) {
    setTexto(id, '—');
  }

  const cantidad =
    document.getElementById(
      'cantidadPedidosVisible'
    );

  if (cantidad) {
    cantidad.textContent = '';
  }

  const tbody =
    document.getElementById(
      'tablaPedidos'
    );

  if (tbody) {
    tbody.innerHTML = `
      <tr>
        <td colspan="11" class="text-center py-4">
          <span class="pedidos-loading-state">Actualizando pedidos</span>
        </td>
      </tr>
    `;
  }

  const tarjetas = document.getElementById('tarjetasPedidos');
  if (tarjetas) tarjetas.innerHTML = '<div class="pedidos-cards-loading">Actualizando pedidos</div>';
}

function pintarMetricas() {
  actualizarOpcionesFiltrosPedido();
  setTexto('metTotal', pedidos.length);
  setTexto('metBorrador', pedidos.filter(x => estado(x)==='BORRADOR').length);
  setTexto('metValidado', pedidos.filter(x => estado(x)==='VALIDADO').length);
  setTexto('metAnulado', pedidos.filter(x => estado(x)==='ANULADO').length);
}

function alcancesFiltroPedido(pedido) {
  return pedido.FILTROS_ALTAS?.length ? pedido.FILTROS_ALTAS : [pedido];
}

function valoresFiltroPedido(alta) {
  const valor = dato => String(dato ?? '').trim().toUpperCase();
  return {
    licencia: valor(alta.LICENCIA_ALTA) || 'SIN LICENCIA',
    rubro: valor(alta.CODIGO_RUBRO || alta.DETALLE_RUBRO),
    nombreRubro: valor(alta.DETALLE_RUBRO || alta.CODIGO_RUBRO),
  };
}

function actualizarOpcionesFiltrosPedido() {
  const licencias = new Map();
  const rubros = new Map();
  for (const pedido of pedidos) {
    for (const alta of alcancesFiltroPedido(pedido)) {
      const { licencia, rubro, nombreRubro } = valoresFiltroPedido(alta);
      licencias.set(licencia, licencia);
      if (rubro) rubros.set(rubro, nombreRubro);
    }
  }

  for (const [id, etiqueta, opciones] of [
    ['filtroLicenciaPedido', 'Todas las licencias', licencias],
    ['filtroRubroPedido', 'Todos los rubros', rubros],
  ]) {
    const select = document.getElementById(id);
    if (!select) continue;
    const elegido = select.value;
    const ordenadas = [...opciones].sort((a, b) => a[1].localeCompare(b[1], 'es'));
    select.replaceChildren(new Option(etiqueta, ''),
      ...ordenadas.map(([codigo, nombre]) => new Option(nombre, codigo)));
    select.value = opciones.has(elegido) ? elegido : '';
  }
}

function pintarPedidosFiltrados() {
  const q = (document.getElementById('buscarPedido')?.value || '').trim().toUpperCase();
  const e = document.getElementById('filtroEstadoPedido')?.value || '';
  const ex = document.getElementById('filtroExportacionPedido')?.value || '';
  const mostrarAnulados = document.getElementById('mostrarAnuladosPedido')?.checked === true;
  const licencia = document.getElementById('filtroLicenciaPedido')?.value || '';
  const rubro = document.getElementById('filtroRubroPedido')?.value || '';
  const lista = pedidos.filter(p => {
    if ((licencia || rubro) && !alcancesFiltroPedido(p).some(alta => {
      const valores = valoresFiltroPedido(alta);
      return (!licencia || valores.licencia === licencia) && (!rubro || valores.rubro === rubro);
    })) return false;
    const texto = [
      p.CODIGO_PEDIDO,
      p.CODIGO_ALTA,
      p.CODIGO_PROVEEDOR,
      p.DETALLE_PROVEEDOR,
      p.NUMERO_ORDEN,
      p.DETALLE_RUBRO,
      p.CODIGO_ANO,
      p.DETALLE_TEMPORADA,
      p.PRODUCTOS_BUSQUEDA
    ].join(' ').toUpperCase();
    return (mostrarAnulados || estado(p) !== 'ANULADO') && (!q || texto.includes(q)) && (!e || estado(p)===e) && (!ex || estadoExportacion(p)===ex);
  });
  const totalPaginas = Math.max(1, Math.ceil(lista.length / PEDIDOS_POR_PAGINA));
  paginaPedidos = Math.min(Math.max(1, paginaPedidos), totalPaginas);
  const desdeIndice = (paginaPedidos - 1) * PEDIDOS_POR_PAGINA;
  const pagina = lista.slice(desdeIndice, desdeIndice + PEDIDOS_POR_PAGINA);
  const desde = lista.length ? desdeIndice + 1 : 0;
  const hasta = Math.min(desdeIndice + pagina.length, lista.length);
  setTexto('cantidadPedidosVisible', lista.length ? `${desde}–${hasta} de ${lista.length}` : `0 de ${pedidos.length}`);
  pintarTarjetas(pagina);
  pintarTabla(pagina);
  pintarPaginacionPedidos(lista.length, totalPaginas);
}

function cambiarFiltrosPedidos() {
  paginaPedidos = 1;
  pintarPedidosFiltrados();
}

function cambiarPaginaPedidos(event) {
  const boton = event.target.closest('[data-pedidos-page]');
  if (!boton || boton.disabled) return;
  paginaPedidos = Number(boton.dataset.pedidosPage) || 1;
  pintarPedidosFiltrados();
  document.querySelector('.pedidos-list-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function pintarPaginacionPedidos(total, totalPaginas) {
  const contenedor = document.getElementById('paginacionPedidos');
  if (!contenedor) return;
  contenedor.classList.toggle('d-none', totalPaginas <= 1);
  if (totalPaginas <= 1) {
    contenedor.innerHTML = '';
    return;
  }
  contenedor.innerHTML = `<span class="text-secondary">${total} Pedidos</span><div class="btn-group" role="group" aria-label="Cambiar página de Pedidos"><button class="btn btn-outline-secondary" type="button" data-pedidos-page="${paginaPedidos - 1}" ${paginaPedidos === 1 ? 'disabled' : ''}>Anterior</button><span class="btn btn-light disabled">Página ${paginaPedidos} de ${totalPaginas}</span><button class="btn btn-outline-secondary" type="button" data-pedidos-page="${paginaPedidos + 1}" ${paginaPedidos === totalPaginas ? 'disabled' : ''}>Siguiente</button></div>`;
}

function cambiarVisibilidadAnuladosPedido(event) {
  const mostrar = event.currentTarget.checked;
  const filtro = document.getElementById('filtroEstadoPedido');
  const opcionAnulado = filtro?.querySelector('option[value="ANULADO"]');

  if (opcionAnulado) opcionAnulado.disabled = !mostrar;
  if (!mostrar && filtro?.value === 'ANULADO') filtro.value = '';

  cambiarFiltrosPedidos();
}

function aplicarVistaPedidos(vista) {
  vistaPedidos = vista === 'tabla' ? 'tabla' : 'tarjetas';
  sessionStorage.setItem('pedidos.vista', vistaPedidos);
  const tarjetas = vistaPedidos === 'tarjetas';
  document.getElementById('tarjetasPedidos')?.classList.toggle('d-none', !tarjetas);
  document.getElementById('vistaTablaPedidos')?.classList.toggle('d-none', tarjetas);
  const btnTarjetas = document.getElementById('btnVistaTarjetasPedidos');
  const btnTabla = document.getElementById('btnVistaTablaPedidos');
  btnTarjetas?.classList.toggle('is-active', tarjetas);
  btnTabla?.classList.toggle('is-active', !tarjetas);
  btnTarjetas?.setAttribute('aria-pressed', String(tarjetas));
  btnTabla?.setAttribute('aria-pressed', String(!tarjetas));
}

function pintarTarjetas(lista) {
  const contenedor = document.getElementById('tarjetasPedidos');
  if (!contenedor) return;
  if (!lista.length) {
    contenedor.innerHTML = '<div class="pedidos-card-empty">No hay pedidos para mostrar.</div>';
    return;
  }
  contenedor.innerHTML = lista.map(p => {
    const est = estado(p);
    const inhabilitados = Number(p.CANTIDAD_PRODUCTOS_INHABILITADOS || 0);
    return `<article class="pedido-summary-card pedido-summary-${est.toLowerCase()}">
      <div class="pedido-summary-top"><div class="pedido-summary-title"><div class="pedido-code">${esc(p.CODIGO_PEDIDO || '-')}</div><div class="pedido-muted">Alta ${esc(p.CODIGO_ALTA || '-')}</div></div><span class="badge ${claseEstado(est)}">${esc(est)}</span></div>
      <div class="pedido-summary-provider"><strong>${esc(p.DETALLE_PROVEEDOR || '-')}</strong><span>${esc(p.CODIGO_PROVEEDOR || '')} · Orden ${esc(p.NUMERO_ORDEN || '-')}</span></div>
      ${inhabilitados > 0 ? `<div class="mb-3"><span class="badge text-bg-danger">${num(inhabilitados)} producto${inhabilitados === 1 ? '' : 's'} inhabilitado${inhabilitados === 1 ? '' : 's'}</span></div>` : ''}
      <div class="pedido-summary-meta"><div><span>Rubro</span><strong>${esc(p.DETALLE_RUBRO || p.CODIGO_RUBRO || '-')}</strong></div><div><span>Año / Temporada</span><strong>${esc(p.CODIGO_ANO || '-')} · ${esc(p.DETALLE_TEMPORADA || p.CODIGO_TEMPORADA || '-')}</strong></div><div><span>Productos</span><strong>${num(p.CANTIDAD_PRODUCTOS)}</strong></div><div class="pedido-summary-emphasis"><span>Pares</span><strong>${num(p.TOTAL_PARES)}</strong></div><div class="pedido-summary-emphasis"><span>Total</span><strong>${esc(p.MONEDA || 'USD')} ${dinero(p.TOTAL_PEDIDO)}</strong></div><div><span>Exportación</span>${badgeExportacion(p)}</div></div>
      ${est === 'ANULADO' && p.MOTIVO_ANULACION ? `<div class="pedido-summary-cancel">${esc(p.MOTIVO_ANULACION)}</div>` : ''}
      ${badgeComex(p)}
      <div class="pedido-summary-footer"><span>Creado ${fecha(p.FECHA_CREACION)} · ${esc(p.USUARIO_CREACION || 'SISTEMA')}</span><div class="d-flex flex-wrap gap-2">${est==='VALIDADO'&&!confirmadoImpacto(p)&&puedeEscribirPedido()?`<button class="btn btn-sm btn-success" type="button" data-confirmar-impacto="${esc(p.ID_PEDIDO)}" data-destino="${esPedidoNacional(p)?'presea':'comex'}">Confirmar en ${esPedidoNacional(p)?'Presea':'COMEX'}</button>`:''}${est==='VALIDADO'&&esPedidoNacional(p)?`<button class="btn btn-sm btn-primary" type="button" data-pedido-nacional="${esc(p.ID_PEDIDO)}">Pedido nacional DBI</button>`:''}${['BORRADOR','VALIDADO'].includes(est)&&!esPedidoNacional(p)?`<button class="btn btn-sm btn-outline-success" type="button" data-purchase-order="${esc(p.ID_PEDIDO)}">Purchase Order</button>`:''}<a class="btn btn-sm btn-outline-primary" href="/pedidos/${encodeURIComponent(p.ID_PEDIDO)}">Ver pedido</a></div></div>
    </article>`;
  }).join('');
}

async function manejarAccionTarjetaPedido(event) {
  if (event.target.closest('[data-confirmar-impacto]')) return confirmarImpactoTarjeta(event);
  if (event.target.closest('[data-pedido-nacional]')) return descargarPedidoNacionalTarjeta(event);
  return descargarPurchaseOrderTarjeta(event);
}

async function descargarPedidoNacionalTarjeta(event) {
  const boton = event.target.closest('[data-pedido-nacional]');
  if (!boton) return;
  return descargarArchivoTarjeta(boton, `/api/pedidos/${encodeURIComponent(boton.dataset.pedidoNacional)}/exportacion/pedido-nacional`, `PEDIDO_NACIONAL_${boton.dataset.pedidoNacional}.DBI`, 'Pedido nacional DBI');
}

async function descargarArchivoTarjeta(boton,url,nombrePredeterminado,etiqueta){const textoOriginal=boton.textContent;try{boton.disabled=true;boton.textContent='Generando...';const respuesta=await fetch(url,opcionesEmpresa());if(!respuesta.ok){let mensaje=`Error HTTP ${respuesta.status}`;try{mensaje=(await respuesta.json())?.mensaje||mensaje;}catch{}throw new Error(mensaje);}const blob=await respuesta.blob();const disposicion=respuesta.headers.get('Content-Disposition')||'';const coincidencia=disposicion.match(/filename="?([^";]+)"?/i);const nombre=coincidencia?.[1]||nombrePredeterminado;const objeto=URL.createObjectURL(blob);const enlace=document.createElement('a');enlace.href=objeto;enlace.download=nombre;document.body.appendChild(enlace);enlace.click();enlace.remove();setTimeout(()=>URL.revokeObjectURL(objeto),1500);mostrarAlerta(`${etiqueta} generado: ${nombre}`,'success');await cargarPedidos();}catch(error){mostrarAlerta(error.message,'danger');}finally{boton.disabled=false;boton.textContent=textoOriginal;}}

async function confirmarImpactoTarjeta(event) {
  const boton = event.target.closest('[data-confirmar-impacto]');
  if (!boton) return;
  const destino = boton.dataset.destino === 'presea' ? 'Presea' : 'COMEX';
  if (!confirm(`Esta acción dejará registrado que el pedido impactó correctamente en ${destino}. ¿Confirmar?`)) return;
  const textoOriginal = boton.textContent;
  try {
    boton.disabled = true;
    boton.textContent = 'Confirmando...';
    const respuesta = await api(
      `/api/pedidos/${encodeURIComponent(boton.dataset.confirmarImpacto)}/confirmar-${boton.dataset.destino}`,
      opcionesEmpresa({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    );
    mostrarAlerta(respuesta.mensaje || `Pedido confirmado en ${destino}.`, 'success');
    await cargarPedidos();
  } catch (error) {
    mostrarAlerta(error.message, 'danger');
    boton.disabled = false;
    boton.textContent = textoOriginal;
  }
}

async function descargarPurchaseOrderTarjeta(event) {
  const boton = event.target.closest('[data-purchase-order]');
  if (!boton) return;
  const idPedido = boton.dataset.purchaseOrder;
  const textoOriginal = boton.textContent;
  try {
    boton.disabled = true;
    boton.textContent = 'Generando...';
    const respuesta = await fetch(
      `/api/pedidos/${encodeURIComponent(idPedido)}/exportacion/purchase-order`,
      opcionesEmpresa()
    );
    if (!respuesta.ok) {
      let mensaje = `Error HTTP ${respuesta.status}`;
      try { mensaje = (await respuesta.json())?.mensaje || mensaje; } catch {}
      throw new Error(mensaje);
    }
    const blob = await respuesta.blob();
    const disposicion = respuesta.headers.get('Content-Disposition') || '';
    const coincidencia = disposicion.match(/filename="?([^";]+)"?/i);
    const nombre = coincidencia?.[1] || `PURCHASE_ORDER_${idPedido}.xlsx`;
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = nombre;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    mostrarAlerta(`Purchase Order generada: ${nombre}`, 'success');
  } catch (error) {
    mostrarAlerta(error.message, 'danger');
  } finally {
    boton.disabled = false;
    boton.textContent = textoOriginal;
  }
}

function pintarTabla(lista) {
  const tbody = document.getElementById('tablaPedidos');
  tbody.innerHTML = '';
  if (!lista.length) {
    tbody.innerHTML = '<tr><td colspan="11" class="text-center py-5 text-secondary">No hay pedidos para mostrar.</td></tr>';
    return;
  }
  for (const p of lista) {
    const tr = document.createElement('tr');
    if (estado(p)==='ANULADO') tr.classList.add('opacity-75');
    tr.innerHTML = `
      <td><div class="pedido-code">${esc(p.CODIGO_PEDIDO || '-')}</div><div class="pedido-muted">ID ${esc(p.ID_PEDIDO)}</div></td>
      <td>${esc(p.CODIGO_ALTA || '-')}</td>
      <td><div class="fw-semibold">${esc(p.DETALLE_PROVEEDOR || '-')}</div><div class="pedido-muted">${esc(p.CODIGO_PROVEEDOR || '')}</div></td>
      <td>${esc(p.NUMERO_ORDEN || '-')}</td>
      <td>${num(p.CANTIDAD_PRODUCTOS)}</td>
      <td>${num(p.TOTAL_PARES)}</td>
      <td>${esc(p.MONEDA || 'USD')} ${dinero(p.TOTAL_PEDIDO)}</td>
      <td><span class="badge ${claseEstado(estado(p))}">${esc(estado(p))}</span>${estado(p)==='ANULADO' && p.MOTIVO_ANULACION ? `<div class="pedido-muted mt-1" title="${esc(p.MOTIVO_ANULACION)}">${esc(p.MOTIVO_ANULACION)}</div>`:''}</td>
      <td>${badgeExportacion(p)}</td>
      <td>${fecha(p.FECHA_CREACION)}</td>
      <td><a class="btn btn-sm btn-outline-primary" href="/pedidos/${encodeURIComponent(p.ID_PEDIDO)}">Ver</a></td>`;
    tbody.appendChild(tr);
  }
}

function estado(p){return String(p?.ESTADO||'').toUpperCase();}
function esPedidoNacional(p){return String(p?.CODIGO_PROVEEDOR||'').trim().toUpperCase()==='PB9999'||String(p?.DETALLE_PROVEEDOR||'').trim().toUpperCase().includes('NACIONAL');}
function estadoExportacion(p){return String(p?.ESTADO_EXPORTACION||'NO_EXPORTADO').toUpperCase();}
function badgeExportacion(p){const e=estadoExportacion(p);const clase=e==='COMPLETO'?'text-bg-success':e==='PARCIAL'?'text-bg-warning':'text-bg-secondary';const texto=e==='NO_EXPORTADO'?'NO EXPORTADO':e;const cantidad=Number(p?.CANTIDAD_EXPORTACIONES||0);const detalle=cantidad>0?`<div class="pedido-muted mt-1">${num(cantidad)} salida${cantidad===1?'':'s'}</div>`:'';return `<span class="badge ${clase}">${esc(texto)}</span>${detalle}`;}
function confirmadoImpacto(p){return String(esPedidoNacional(p)?p?.ESTADO_PRESEA:p?.ESTADO_COMEX||'').toUpperCase()==='CONFIRMADO';}
function badgeComex(p){const nacional=esPedidoNacional(p),destino=nacional?'PRESEA':'COMEX',confirmado=confirmadoImpacto(p),fechaConfirmacion=nacional?p?.FECHA_CONFIRMACION_PRESEA:p?.FECHA_CONFIRMACION_COMEX,usuario=nacional?p?.USUARIO_CONFIRMACION_PRESEA:p?.USUARIO_CONFIRMACION_COMEX;if(estado(p)!=='VALIDADO'&&!confirmado)return '';if(!confirmado)return `<div class="mb-3"><span class="badge text-bg-light border text-secondary">${destino} PENDIENTE</span></div>`;const auditoria=[fecha(fechaConfirmacion),usuario].filter(Boolean).join(' · ');return `<div class="mb-3"><span class="badge text-bg-info">CONFIRMADO EN ${destino}</span>${auditoria?`<div class="pedido-muted mt-1">${esc(auditoria)}</div>`:''}</div>`;}
function claseEstado(e){return e==='BORRADOR'?'text-bg-secondary':e==='VALIDADO'?'text-bg-success':e==='SINCRONIZADO'?'text-bg-primary':e==='ANULADO'?'text-bg-danger':'text-bg-secondary';}
function num(v){return Number(v||0).toLocaleString('es-AR');}
function dinero(v){return Number(v||0).toLocaleString('es-AR',{minimumFractionDigits:2,maximumFractionDigits:4});}
function fecha(v){if(!v)return '-'; return new Date(v).toLocaleDateString('es-AR');}
function setTexto(id,v){const e=document.getElementById(id); if(e)e.textContent=v;}
function esc(v){return String(v??'').replace(/[&<>'"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));}
function mostrarAlerta(m,t){const e=document.getElementById('alertaPedidos');e.className=`alert alert-${t}`;e.textContent=m;}
function ocultarAlerta(){const e=document.getElementById('alertaPedidos');e.className='alert d-none';e.textContent='';}
