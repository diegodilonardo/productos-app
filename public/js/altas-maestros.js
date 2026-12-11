document.addEventListener('DOMContentLoaded', iniciar);
const $ = id => document.getElementById(id);
let vistaPreviaModelos = [];
let consultaMaestros = [];
let solicitudesMaestros = [];
const seleccionBajaMultiple = new Map();
let paginaConsultaMaestros = 1;
let solicitudMaestroPorConfirmar = null;
let puedeAdministrarEan = false;
let puedeActualizarMaestros = false;
const filasPorPaginaConsulta = 25;
function idEmpresa() { return Number(sessionStorage.getItem('app.idEmpresa') || sessionStorage.getItem('pedidos.idEmpresa') || document.getElementById('navbarEmpresaSelector')?.value); }
function empresaValida() { const id = idEmpresa(); return Number.isInteger(id) && id > 0 ? id : null; }
async function esperarEmpresaActiva(maximoMs = 15000) {
  const inicio = Date.now();
  while (!empresaValida() && Date.now() - inicio < maximoMs) {
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  return empresaValida();
}
async function api(url, opciones = {}) { const empresa = empresaValida(); if (!empresa) throw new Error('Debe seleccionar una empresa desde la barra superior.'); const r = await fetch(url, { ...opciones, headers: { 'Content-Type': 'application/json', 'x-id-empresa': String(empresa), ...(opciones.headers || {}) } }); const d = await r.json(); if (!r.ok) throw Object.assign(new Error(d.mensaje || 'No se pudo completar la operación.'), { destino: d.destino }); return d; }
function alerta(m, tipo = 'success') { const e = $('alertaAltasMaestros'); e.textContent = m; e.className = `alert alert-${tipo}`; }
function limpiarAvisoEmpresa() { const e = $('alertaAltasMaestros'); if (e.textContent.includes('seleccionar una empresa')) { e.textContent = ''; e.className = 'alert d-none'; } }
function textoSeguro(v) { return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function esLicenciaNueva() { return $('licenciaModelo').value === '__NUEVA__'; }
function ajustarLicenciaNueva() { $('datosLicenciaNueva').classList.toggle('d-none', !esLicenciaNueva()); $('codigoMaestro').value = ''; }
function esLicenciaNuevaMasiva() { return $('licenciaModelosMasivos').value === '__NUEVA__'; }
function ajustarLicenciaNuevaMasiva() { $('datosLicenciaNuevaMasiva').classList.toggle('d-none', !esLicenciaNuevaMasiva()); vistaPreviaModelos = []; $('panelVistaPreviaModelos').classList.add('d-none'); }
function disciplinaRequierePrefijo(rubro, licencia, disciplina) {
  return String(licencia).toUpperCase() === '__SIN_LICENCIA__' && String(rubro).toUpperCase() === 'INDUMENTARIA' && !['__SIN_DISCIPLINA__', 'FUTBOL'].includes(String(disciplina).toUpperCase());
}
function ajustarDisciplina() { const selector = $('disciplinaModelo'), conLicencia = Boolean($('licenciaModelo').value) && $('licenciaModelo').value !== '__SIN_LICENCIA__'; if (conLicencia) selector.value = '__SIN_DISCIPLINA__'; selector.disabled = conLicencia; $('datosDisciplina').classList.toggle('d-none', !disciplinaRequierePrefijo($('rubroModelo').value, $('licenciaModelo').value, selector.value)); $('codigoMaestro').value = ''; }
function ajustarDisciplinaMasiva() { const selector = $('disciplinaModelosMasivos'), conLicencia = Boolean($('licenciaModelosMasivos').value) && $('licenciaModelosMasivos').value !== '__SIN_LICENCIA__'; if (conLicencia) selector.value = '__SIN_DISCIPLINA__'; selector.disabled = conLicencia; $('datosDisciplinaMasiva').classList.toggle('d-none', !disciplinaRequierePrefijo($('rubroModelosMasivos').value, $('licenciaModelosMasivos').value, selector.value)); vistaPreviaModelos = []; $('panelVistaPreviaModelos').classList.add('d-none'); }
const tallesModuloPorRubro = {
  CALZADO: ['15','16','17','18','19','20','21','22','23','24','25','26','27','28','29','30','31','32','33','34','35','36','37','38','38.5','39','39.5','40','40.5','41','41.5','42','42.5','43','43.5','44','44.5','45','45.5','46','47','48','49','50'],
  INDUMENTARIA: ['XS','S','M','L','XL','2XL','3XL'],
  ACCESORIOS: ['01','02','03','04','05','06','07']
};
function campoTalleModulo(talle) { return /^\d+\.5$/.test(talle) ? `T${talle.replace('.', '')}` : (/^\d+$/.test(talle) ? `T${talle}` : `T_${talle}`); }
function actualizarTotalModulo() { $('paresModuloTotal').textContent = [...document.querySelectorAll('.cantidad-talle-modulo')].reduce((total, input) => total + Number(input.value || 0), 0); }
function renderEditorModulo() {
  const talles = tallesModuloPorRubro[$('rubroModulo').value] || [];
  $('tallesModuloEditor').innerHTML = talles.map(talle => `<div class="col-4 col-sm-3"><label class="form-label small mb-1">${textoSeguro(talle)}</label><input class="form-control form-control-sm cantidad-talle-modulo" type="number" min="0" max="99" step="1" value="0" data-campo-talle="${campoTalleModulo(talle)}"></div>`).join('') || '<div class="col-12 small text-secondary">Seleccioná un rubro para cargar la distribución.</div>';
  actualizarTotalModulo();
}
function ajustarCampos() { const t = $('tipoMaestro').value; const modulo = t === 'MODULO'; $('camposModeloPrevios').classList.toggle('d-none', t !== 'MODELO'); $('camposModeloPosteriores').classList.toggle('d-none', t !== 'MODELO'); $('editorModulo').classList.toggle('d-none', !modulo); $('nombreMaestro').classList.toggle('d-none', modulo); $('nombreMaestro').required = !modulo; $('codigoMaestro').maxLength = t === 'MODELO' ? 6 : 2; $('codigoMaestro').readOnly = t === 'MODELO'; if (modulo) renderEditorModulo(); }
function proveedorVistaPrevia(x) { return textoSeguro(x.proveedorNombre || '-') + '<div class="small text-secondary">' + textoSeguro(x.cProveedor || '') + '</div>'; }
function cambiarPanelMaestros(panel) {
  const consulta = panel === 'consulta';
  const reglasEan = panel === 'ean';
  const destinos = panel === 'destinos';
  $('panelDestinos').classList.toggle('d-none', !destinos);
  $('tabDestinos').classList.toggle('active', destinos);
  $('panelGestionMaestros').classList.toggle('d-none', consulta || reglasEan || destinos);
  $('panelConsultaMaestros').classList.toggle('d-none', !consulta);
  $('panelReglasEan').classList.toggle('d-none', !reglasEan);
  $('btnEnviarMaestros').classList.toggle('d-none', consulta || reglasEan || destinos);
  $('tabAltasMaestros').classList.toggle('active', !consulta && !reglasEan && !destinos);
  $('tabConsultaMaestros').classList.toggle('active', consulta);
  $('tabReglasEan').classList.toggle('active', reglasEan);
  if (consulta && empresaValida() && !consultaMaestros.length) cargarConsultaMaestros();
  if (reglasEan && empresaValida()) cargarReglasEan();
  if (destinos && empresaValida()) cargarDestinos();
}
function seleccionarDestino(select, valor) {
  const normalizar = texto => texto.trim().toUpperCase().replaceAll('_', ' ');
  const opcion = [...select.options].find(o => normalizar(o.value) === normalizar(valor));
  if (!opcion) select.add(new Option(valor, valor));
  select.value = opcion?.value ?? valor;
}

let consultaLicenciasDestino = 0;
async function cargarLicenciasDestino(licencia = 'SIN LICENCIA') {
  const consulta = ++consultaLicenciasDestino;
  const campos = $('formDestino').elements;
  const select = campos.namedItem('licencia');
  const marca = campos.namedItem('marca').value;
  const rubro = campos.namedItem('rubro').value;
  const empresa = empresaValida();
  const vigente = () => consulta === consultaLicenciasDestino && empresa === empresaValida();
  select.replaceChildren(new Option('Sin licencia', 'SIN LICENCIA'));
  select.disabled = !marca || !rubro;
  if (!marca || !rubro) return;
  select.disabled = true;
  try {
    const q = new URLSearchParams({ marca, rubro, incluirOtrosRubros: 'true' });
    const { datos } = await api('/api/maestros/licencias-modelos?' + q);
    if (!vigente()) return;
    for (const d of datos) {
      if (!['__SIN_LICENCIA__', 'SIN LICENCIA'].includes(d.CODIGO_LICENCIA)) {
        select.add(new Option(d.DETALLE_LICENCIA, d.CODIGO_LICENCIA));
      }
    }
    seleccionarDestino(select, licencia);
  } catch (e) {
    if (vigente()) {
      seleccionarDestino(select, licencia);
      alerta(e.message, 'danger');
    }
  } finally {
    if (vigente()) select.disabled = false;
  }
}

function completarDestino({ marca, rubro, licencia, ruta = '', activo = true }) {
  const campos = $('formDestino').elements;
  seleccionarDestino(campos.namedItem('marca'), marca);
  seleccionarDestino(campos.namedItem('rubro'), rubro);
  cargarLicenciasDestino(licencia);
  campos.namedItem('ruta').value = ruta;
  campos.namedItem('activo').checked = activo;
  campos.namedItem('ruta').focus();
}

function filtrarDestinos() {
  const normalizar = valor => valor.normalize('NFD').replace(/\p{M}/gu, '').replaceAll('_', ' ').toLowerCase().trim();
  const terminos = normalizar($('buscarDestinos').value).split(/\s+/).filter(Boolean);
  let visibles = 0;
  const filas = [...$('tablaDestinos').rows];
  for (const fila of filas) {
    const texto = normalizar(fila.dataset.busqueda);
    fila.hidden = !terminos.every(termino => {
      if (termino === 'activo' || termino === 'inactivo') return fila.dataset.estado === termino;
      return texto.includes(termino);
    });
    if (!fila.hidden) visibles++;
  }
  $('resumenDestinos').textContent = `${visibles} de ${filas.length} destinos`;
}

async function cargarDestinos() {
  const tabla = $('tablaDestinos');
  tabla.replaceChildren();
  const empresa = empresaValida();
  try {
    const { datos } = await api('/api/altas-maestros/destinos');
    if (empresa !== empresaValida()) return;
    for (const d of datos) {
      const fila = tabla.insertRow();
      fila.dataset.busqueda = [d.MARCA, d.RUBRO, d.LICENCIA, d.RUTA_DESTINO].join(' ');
      fila.dataset.estado = d.ACTIVO ? 'activo' : 'inactivo';
      for (const texto of [d.MARCA, d.RUBRO, d.LICENCIA, d.RUTA_DESTINO, d.ACTIVO ? 'Activo' : 'Inactivo']) {
        fila.insertCell().textContent = texto;
      }
      const editar = document.createElement('button');
      editar.type = 'button';
      editar.className = 'btn btn-sm btn-outline-primary';
      editar.textContent = 'Editar';
      editar.onclick = () => completarDestino({
        marca: d.MARCA, rubro: d.RUBRO, licencia: d.LICENCIA, ruta: d.RUTA_DESTINO, activo: d.ACTIVO
      });
      fila.insertCell().append(editar);
    }
    filtrarDestinos();
  } catch (e) { alerta(e.message, 'danger'); }
}

async function operarDestino(evento, verificar) {
  evento.preventDefault();
  const form = $('formDestino');
  if (!verificar && form.elements.namedItem('licencia').disabled) return;
  if (!form.reportValidity()) return;
  const boton = evento.submitter || evento.currentTarget;
  const datos = Object.fromEntries(new FormData(form));
  datos.activo = form.elements.namedItem('activo').checked;
  boton.disabled = true;
  try {
    await api('/api/altas-maestros/destinos' + (verificar ? '/verificar' : ''), {
      method: verificar ? 'POST' : 'PUT', body: JSON.stringify(datos)
    });
    alerta(verificar ? 'La carpeta FTP está disponible.' : 'Destino guardado.');
    if (!verificar) await cargarDestinos();
  } catch (e) { alerta(e.message, 'danger'); }
  finally { boton.disabled = false; }
}
function consultarDisponibilidadProducto(producto) {
  const stockInactivo = producto.ESTADO_PRODUCTO === 'INHABILITADO';
  const prodbase = producto.PRODBASE_INHABILITADO;
  const confirmado = prodbase == null && Boolean(producto.PRODBASE_BAJA_CONFIRMADA);
  return {
    stockInactivo, prodbase, confirmado,
    diferencia: prodbase != null ? prodbase !== stockInactivo : confirmado && !stockInactivo,
  };
}

function filasConsultaFiltradas() {
  const texto = $('buscarConsultaMaestros').value.trim().toUpperCase();
  const estado = $('estadoConsultaModulos').value;
  const tipo = $('tipoConsultaMaestros').value;
  const marca = $('filtroMarcaModelos').value;
  const rubro = $('filtroRubroModelos').value;
  const licencia = $('filtroLicenciaModelos').value;
  const tipoProducto = $('filtroTipoProductos').value;
  const estadoProducto = $('filtroEstadoProductos').value;
  const estadoProdbase = $('filtroProdbaseProductos').value;
  const estadoBaja = $('filtroBajaProductos').value;
  const comparacion = $('filtroComparacionProductos').value;
  const filtrosProducto = tipo === 'PRODUCTOS' ? [
    ['filtroCurvaProductos', 'CODIGO_MODULO', 'DETALLE_MODULO'],
    ['filtroColorProductos', 'CODIGO_COLOR', 'DETALLE_COLOR'],
    ['filtroCodAlfaProductos', 'CODIGO_ALFA'],
  ].map(([id, ...campos]) => [$(id).value.trim().toUpperCase(), campos]) : [];
  return consultaMaestros.filter(item => {
    if (texto && !Object.values(item).some(valor => String(valor ?? '').toUpperCase().includes(texto))) return false;
    if (tipo === 'MODELOS' || tipo === 'PRODUCTOS') {
      if (marca && String(item.MARCA_MODELO || item.DETALLE_MARCA || item.CODIGO_MARCA || '').trim().toUpperCase() !== marca) return false;
      if (rubro && String(item.RUBRO_MODELO || item.DETALLE_RUBRO || item.CODIGO_RUBRO || '').trim().toUpperCase() !== rubro) return false;
      const licenciaItem = String(item.LICENCIA || '').trim().toUpperCase() || '__SIN_LICENCIA__';
      if (licencia && licenciaItem !== licencia) return false;
    }
    if (tipo === 'PRODUCTOS' && tipoProducto !== 'TODOS' && String(item.TIPO_PRODUCTO || '').trim().toUpperCase() !== tipoProducto) return false;
    if (tipo === 'PRODUCTOS' && estadoProducto !== 'TODOS' && String(item.ESTADO_PRODUCTO || 'HABILITADO').trim().toUpperCase() !== estadoProducto) return false;
    if (tipo === 'PRODUCTOS') {
      const { stockInactivo, prodbase, confirmado, diferencia } = consultarDisponibilidadProducto(item);
      const estado = prodbase === true ? 'INHABILITADO' : prodbase === false ? 'HABILITADO'
        : confirmado ? 'CONFIRMADO' : 'SIN_VERIFICAR';
      if (estadoProdbase && estado !== estadoProdbase) return false;
      if (estadoBaja && Boolean(item.BAJA_PENDIENTE) !== (estadoBaja === 'PENDIENTE')) return false;
      if (comparacion === 'DIFERENCIA' && !diferencia) return false;
      if (comparacion === 'AMBOS_INHABILITADOS' && !(stockInactivo && (prodbase === true || confirmado))) return false;
      if (comparacion === 'AMBOS_HABILITADOS' && !(!stockInactivo && prodbase === false)) return false;
    }
    if (!filtrosProducto.every(([busqueda, campos]) =>
      !busqueda || campos.some(campo => String(item[campo] ?? '').toUpperCase().includes(busqueda))
    )) return false;
    if (tipo === 'MODULOS' && estado !== 'TODOS') {
      const consistente = Boolean(Number(item.ES_CONSISTENTE));
      if (estado === 'CONSISTENTES' && !consistente) return false;
      if (estado === 'INCONSISTENTES' && consistente) return false;
    }
    return true;
  });
}
function cargarOpcionesFiltroModelos() {
  const crear = (id, campo, etiquetaTodos, transformar = valor => valor) => {
    const selector = $(id), anterior = selector.value;
    const valores = [...new Set(consultaMaestros.map(item => transformar(item[campo])).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'es'));
    selector.innerHTML = `<option value="">${etiquetaTodos}</option>` + valores.map(valor => `<option value="${textoSeguro(valor)}">${valor === '__SIN_LICENCIA__' ? 'Sin licencia' : textoSeguro(valor)}</option>`).join('');
    if (valores.includes(anterior)) selector.value = anterior;
  };
  const productos = $('tipoConsultaMaestros').value === 'PRODUCTOS';
  crear('filtroMarcaModelos', productos ? 'DETALLE_MARCA' : 'MARCA_MODELO', 'Todas las marcas', valor => String(valor || '').trim().toUpperCase());
  crear('filtroRubroModelos', productos ? 'DETALLE_RUBRO' : 'RUBRO_MODELO', 'Todos los rubros', valor => String(valor || '').trim().toUpperCase());
  crear('filtroLicenciaModelos', 'LICENCIA', 'Todas las licencias', valor => String(valor || '').trim().toUpperCase() || '__SIN_LICENCIA__');
}
function renderConsultaMaestros() {
  const tipo = $('tipoConsultaMaestros').value, filas = filasConsultaFiltradas();
  const paginas = Math.max(1, Math.ceil(filas.length / filasPorPaginaConsulta));
  paginaConsultaMaestros = Math.min(Math.max(1, paginaConsultaMaestros), paginas);
  const inicio = (paginaConsultaMaestros - 1) * filasPorPaginaConsulta, pagina = filas.slice(inicio, inicio + filasPorPaginaConsulta);
  let encabezado, cuerpo;
  if (tipo === 'MODELOS') {
    encabezado = '<tr><th>Código</th><th>Descripción</th><th>Marca</th><th>Rubro</th><th>Licencia</th><th>Código proveedor</th><th>Proveedor</th></tr>';
    cuerpo = pagina.map(x => `<tr><td class="font-monospace fw-bold">${textoSeguro(x.CODIGO_MODELO)}</td><td>${textoSeguro(x.DETALLE_MODELO)}</td><td>${textoSeguro(x.MARCA_MODELO || '-')}</td><td>${textoSeguro(x.RUBRO_MODELO || '-')}</td><td>${textoSeguro(x.LICENCIA || 'Sin licencia')}</td><td>${textoSeguro(x.CODIGO_PROVEEDOR || '-')}</td><td>${textoSeguro(x.DETALLE_PROVEEDOR || '-')}</td></tr>`).join('');
  } else if (tipo === 'PRODUCTOS') {
    encabezado = '<tr><th>Imagen</th><th>Código alfa / ERP</th><th>EAN</th><th>Tipo</th><th>Disponibilidad</th><th>Producto</th><th>Modelo / color</th><th>Talle / módulo</th><th>Marca / rubro</th><th>Alta / estado</th></tr>';
    cuerpo = pagina.map(x => { const tipoProducto = String(x.TIPO_PRODUCTO || '').toUpperCase(), modulo = tipoProducto === 'MODULO', suelto = tipoProducto === 'PAR_SUELTO', etiquetaTipo = modulo ? 'MÓDULO' : suelto ? 'PAR SUELTO' : 'SIN CLASIFICAR', inhabilitado = String(x.C_ESTADIO || '').trim() === '9'; const imagen = x.URL_IMAGEN ? `<a href="${textoSeguro(x.URL_IMAGEN)}" target="_blank" rel="noopener"><img src="${textoSeguro(x.URL_IMAGEN)}" alt="${textoSeguro(x.DETALLE_PRODUCTO || 'Producto')}" loading="lazy" style="width:58px;height:58px;object-fit:contain;border:1px solid #dbe3ec;border-radius:8px;background:#fff" onerror="this.parentElement.outerHTML='<span class=&quot;small text-secondary&quot;>Sin foto</span>'"></a>` : '<span class="small text-secondary">Sin foto</span>'; return `<tr class="${inhabilitado ? 'table-light text-secondary' : ''}"><td>${imagen}</td><td><div class="font-monospace fw-bold">${textoSeguro(x.CODIGO_ALFA)}</div><div class="small text-secondary">ERP ${textoSeguro(x.CODIGO_ERP || '-')}</div></td><td class="font-monospace">${textoSeguro(x.CODIGO_EAN || '-')}</td><td><span class="badge ${modulo ? 'text-bg-primary' : suelto ? 'text-bg-info' : 'text-bg-secondary'}">${etiquetaTipo}</span></td><td><span class="badge ${inhabilitado ? 'text-bg-danger' : 'text-bg-success'}">${inhabilitado ? 'INHABILITADO' : 'HABILITADO'}</span></td><td>${textoSeguro(x.DETALLE_PRODUCTO || '-')}</td><td><div>${textoSeguro(x.DETALLE_MODELO || x.CODIGO_MODELO || '-')}</div><div class="small text-secondary">${textoSeguro(x.DETALLE_COLOR || x.CODIGO_COLOR || '-')}</div></td><td>${textoSeguro(x.TALLE_MODULO || '-')}</td><td><div>${textoSeguro(x.DETALLE_MARCA || x.CODIGO_MARCA || '-')}</div><div class="small text-secondary">${textoSeguro(x.DETALLE_RUBRO || x.CODIGO_RUBRO || '-')} · ${textoSeguro(x.LICENCIA || 'Sin licencia')}</div></td><td><div>${textoSeguro(x.CODIGO_ALTA || '-')}</div><span class="badge text-bg-secondary">${textoSeguro(String(x.ESTADO_ALTA || '-').replaceAll('_', ' '))}</span></td></tr>`; }).join('');
  } else if (tipo === 'COLORES') {
    encabezado = '<tr><th>Código</th><th>Descripción</th></tr>';
    cuerpo = pagina.map(x => `<tr><td class="font-monospace fw-bold">${textoSeguro(x.CODIGO_COLOR)}</td><td>${textoSeguro(x.DETALLE_COLOR)}</td></tr>`).join('');
  } else if (tipo === 'PROVEEDORES') {
    encabezado = '<tr><th>Código</th><th>Razón social</th><th>Código Presea</th><th>Rubro informado</th></tr>';
    cuerpo = pagina.map(x => `<tr><td class="font-monospace fw-bold">${textoSeguro(x.CODIGO || '-')}</td><td>${textoSeguro(x.NVA_RAZON_SOCIAL || '-')}</td><td class="font-monospace">${textoSeguro(x.PRESEA || '-')}</td><td>${textoSeguro(x.RUBRO || '-')}</td></tr>`).join('');
  } else if (tipo === 'MODULOS') {
    encabezado = '<tr><th>Código</th><th>Descripción</th><th>Distribución</th><th>Pares</th><th>Estado</th></tr>';
    cuerpo = pagina.map(x => { const ok = Boolean(Number(x.ES_CONSISTENTE)); return `<tr class="${ok ? '' : 'table-warning'}"><td class="font-monospace fw-bold">${textoSeguro(x.CODIGO_MODULO)}</td><td>${textoSeguro(x.DETALLE_MODULO)}</td><td>${textoSeguro(x.DESCRIPCION_CURVA)}</td><td>${textoSeguro(x.PARES)}</td><td><span class="badge ${ok ? 'text-bg-success' : 'text-bg-warning'}">${ok ? 'CONSISTENTE' : 'INCONSISTENTE'}</span>${x.OBSERVACION ? `<div class="small mt-1">${textoSeguro(x.OBSERVACION)}</div>` : ''}</td></tr>`; }).join('');
  } else {
    encabezado = '<tr><th>Código</th><th>Disciplina</th></tr>';
    cuerpo = pagina.map(x => `<tr><td class="font-monospace fw-bold">${textoSeguro(x.CODIGO_DEPORTE)}</td><td>${textoSeguro(x.DETALLE_DEPORTE)}</td></tr>`).join('');
  }
  if (tipo === 'PRODUCTOS') {
    for (const estado of ['BORRADOR', 'VALIDADO', 'EXPORTADO', 'PARCIAL_ERP', 'GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP', 'ANULADO']) {
      const etiqueta = estado.replaceAll('_', ' ');
      cuerpo = cuerpo.replaceAll(
        `<span class="badge text-bg-secondary">${etiqueta}</span>`,
        `<span class="badge ${claseEstadoAltaConsulta(estado)}">${etiqueta}</span>`
      );
    }
  }
  $('encabezadoConsultaMaestros').innerHTML = encabezado;
  $('tablaConsultaMaestros').innerHTML = cuerpo || `<tr><td colspan="6" class="text-center py-5 text-secondary">No hay resultados.</td></tr>`;
  if (tipo === 'PRODUCTOS') {
    [...$('tablaConsultaMaestros').rows].forEach((fila, indice) => {
      const producto = pagina[indice];
      if (!producto) return;
      const { stockInactivo, prodbase: estadoProdbase, confirmado: prodbaseConfirmado, diferencia } =
        consultarDisponibilidadProducto(producto);
      if (!stockInactivo && estadoProdbase !== true && !prodbaseConfirmado && !producto.BAJA_PENDIENTE && !producto.ACTIVACION_PENDIENTE) return;
      const disponibilidad = fila.cells[4];
      disponibilidad.querySelector('.badge').textContent = stockInactivo ? 'STOCK inhabilitado' : 'STOCK habilitado';
      const agregarEstado = (mensaje, estilo) => {
        const estado = document.createElement('div');
        estado.className = 'mt-1';
        const insignia = document.createElement('span');
        insignia.className = `badge text-bg-${estilo}`;
        insignia.textContent = mensaje;
        estado.append(insignia);
        disponibilidad.append(estado);
      };
      if (estadoProdbase != null) {
        agregarEstado(estadoProdbase ? 'PRODBASE inhabilitado' : 'PRODBASE habilitado', estadoProdbase ? 'danger' : 'success');
        if (diferencia) agregarEstado('Revisar diferencia entre tablas', 'warning');
      } else if (prodbaseConfirmado) {
        agregarEstado('PRODBASE baja confirmada', 'secondary');
        if (!stockInactivo) agregarEstado('Revisar diferencia con STOCK', 'warning');
      } else {
        agregarEstado('PRODBASE sin verificar', 'warning');
      }
      if (producto.ACTIVACION_PENDIENTE) agregarEstado('Activación pendiente en Presea', 'warning');
      if (producto.BAJA_PENDIENTE) agregarEstado('Baja pendiente en Presea', 'warning');
    });
  }
  const botonLote = $('btnPrepararBajaMultiple');
  const permiteLote = tipo === 'PRODUCTOS' && puedeActualizarMaestros;
  $('btnPrepararActivacionMultiple').classList.toggle('d-none', !permiteLote);
  botonLote.classList.toggle('d-none', !permiteLote);
  actualizarBotonBajaMultiple();
  if (permiteLote) {
    const encabezadoProductos = $('encabezadoConsultaMaestros').rows[0];
    const seleccionar = document.createElement('th');
    seleccionar.scope = 'col';
    const casillaPagina = document.createElement('input');
    casillaPagina.type = 'checkbox';
    casillaPagina.className = 'form-check-input';
    casillaPagina.setAttribute('aria-label', 'Seleccionar productos de esta página');
    casillaPagina.title = 'Seleccionar productos de esta página';
    seleccionar.append(casillaPagina);
    const casillasPagina = [];
    const actualizarCasillaPagina = () => {
      const marcadas = casillasPagina.filter(casilla => casilla.checked).length;
      casillaPagina.disabled = casillasPagina.length === 0;
      casillaPagina.checked = !casillaPagina.disabled && marcadas === casillasPagina.length;
      casillaPagina.indeterminate = marcadas > 0 && !casillaPagina.checked;
    };
    encabezadoProductos.prepend(seleccionar);
    const acciones = document.createElement('th');
    acciones.textContent = 'Acciones';
    encabezadoProductos.append(acciones);
    [...$('tablaConsultaMaestros').rows].forEach((fila, indice) => {
      const producto = pagina[indice];
      if (!producto) return;
      const celdaSeleccion = fila.insertCell(0);
      const celda = fila.insertCell();
      const tipoProducto = String(producto.TIPO_PRODUCTO || '').trim().toUpperCase();
      if (!producto.CODIGO_ERP ||
          !['MODULO', 'PAR_SUELTO', 'PRIMERA', 'SEGUNDA'].includes(tipoProducto)) return;
      const bajaCompleta = producto.ESTADO_PRODUCTO === 'INHABILITADO' &&
        (producto.PRODBASE_INHABILITADO ?? Boolean(producto.PRODBASE_BAJA_CONFIRMADA));
      if (producto.ACTIVACION_PENDIENTE) return;
      const reactivable = producto.ESTADO_PRODUCTO === 'INHABILITADO' || producto.PRODBASE_INHABILITADO === true;
      if ((reactivable || !bajaCompleta) && !producto.BAJA_PENDIENTE && producto.CODIGO_MARCA) {
        const casilla = document.createElement('input');
        casilla.type = 'checkbox';
        casilla.className = 'form-check-input';
        casilla.value = producto.CODIGO_ALFA;
        casilla.disponibilidad = { activar: reactivable, baja: !bajaCompleta };
        if (seleccionBajaMultiple.has(casilla.value)) seleccionBajaMultiple.set(casilla.value, casilla.disponibilidad);
        casilla.setAttribute('aria-label', `Seleccionar ${producto.CODIGO_ALFA}`);
        casilla.checked = seleccionBajaMultiple.has(producto.CODIGO_ALFA);
        casilla.onchange = () => {
          if (casilla.checked) seleccionBajaMultiple.set(casilla.value, casilla.disponibilidad);
          else seleccionBajaMultiple.delete(producto.CODIGO_ALFA);
          actualizarCasillaPagina();
          actualizarBotonBajaMultiple();
        };
        casillasPagina.push(casilla);
        celdaSeleccion.append(casilla);
      }
      const boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'btn btn-sm btn-outline-danger';
      boton.textContent = producto.BAJA_PENDIENTE || producto.ESTADO_PRODUCTO === 'INHABILITADO'
        ? 'Consultar baja' : 'Preparar baja';
      boton.addEventListener('click', () => abrirDesactivacionProducto(producto.CODIGO_ALFA, boton));
      if (!bajaCompleta || producto.BAJA_PENDIENTE) celda.append(boton);
      if (reactivable && !producto.BAJA_PENDIENTE && producto.CODIGO_MARCA) {
        const reactivar = document.createElement('button');
        reactivar.type = 'button';
        reactivar.className = 'btn btn-sm btn-outline-success ms-1';
        reactivar.textContent = 'Reactivar';
        reactivar.onclick = () => abrirBajaMultiple(true, [producto.CODIGO_ALFA]);
        celda.append(reactivar);
      }
    });
    casillaPagina.onchange = () => {
      for (const casilla of casillasPagina) {
        casilla.checked = casillaPagina.checked;
        if (casilla.checked) seleccionBajaMultiple.set(casilla.value, casilla.disponibilidad);
        else seleccionBajaMultiple.delete(casilla.value);
      }
      actualizarCasillaPagina();
      actualizarBotonBajaMultiple();
    };
    actualizarCasillaPagina();
    actualizarBotonBajaMultiple();
  }
  $('resumenConsultaMaestros').textContent = `${filas.length} registro(s) encontrados`;
  $('rangoConsultaMaestros').textContent = filas.length ? `Mostrando ${inicio + 1}–${Math.min(inicio + filasPorPaginaConsulta, filas.length)} de ${filas.length}` : 'Sin resultados';
  $('paginaConsultaMaestros').textContent = `Página ${paginaConsultaMaestros} de ${paginas}`;
  $('btnAnteriorConsultaMaestros').disabled = paginaConsultaMaestros <= 1;
  $('btnSiguienteConsultaMaestros').disabled = paginaConsultaMaestros >= paginas;
}
function codigosDisponibilidad(activar) {
  return [...seleccionBajaMultiple]
    .filter(([, opciones]) => activar ? opciones.activar : opciones.baja)
    .map(([codigo]) => codigo);
}

function actualizarBotonBajaMultiple() {
  for (const activar of [false, true]) {
    const boton = $(activar ? 'btnPrepararActivacionMultiple' : 'btnPrepararBajaMultiple');
    const cantidad = codigosDisponibilidad(activar).length;
    boton.disabled = cantidad === 0;
    boton.textContent = (activar ? 'Preparar activación' : 'Preparar baja') + ' (' + cantidad + ')';
  }
  $('btnLimpiarBajaMultiple').classList.toggle('d-none',
    $('btnPrepararBajaMultiple').classList.contains('d-none') || !seleccionBajaMultiple.size);
}

async function abrirBajaMultiple(activar, codigos = codigosDisponibilidad(activar)) {
  const empresa = empresaValida();
  if (!empresa || !codigos.length) return;
  const accion = activar ? 'activación' : 'baja';
  const ruta = '/api/maestros/consulta/productos/' + (activar ? 'activacion' : 'desactivacion') + '/lote';
  $('tituloBajaMultiple').textContent = 'Preparar ' + accion + ' de productos seleccionados';
  const dialogo = $('dialogoBajaMultiple');
  const detalle = $('detalleBajaMultiple');
  const aviso = $('avisoBajaMultiple');
  const enviar = $('btnEnviarBajaMultiple');
  enviar.classList.toggle('btn-danger', !activar);
  enviar.classList.toggle('btn-success', activar);
  enviar.textContent = activar ? 'Enviar activación a Presea' : 'Enviar baja a Presea';
  detalle.replaceChildren();
  aviso.textContent = 'Verificando los productos seleccionados…';
  enviar.disabled = true;
  dialogo.showModal();
  try {
    const { vista } = await api(`${ruta}/vista`, { method: 'POST', body: JSON.stringify({ codigos }) });
    if (!dialogo.open || empresa !== empresaValida()) return;
    const lista = document.createElement('ul');
    for (const item of vista.principales) {
      const fila = document.createElement('li');
      const tablas = [item.stockPendiente && 'STOCK', item.prodbasePendiente && 'PRODBASE'].filter(Boolean).join(' y ');
      fila.textContent = `${item.codigoAlfa} · ${item.detalle} · ${tablas}${item.curvasActivas ? ` · Usado en ${item.curvasActivas} curva(s) activa(s)` : ''}`;
      lista.append(fila);
    }
    detalle.append(lista);
    const seleccionables = [];
    if (vista.sueltos.length) {
      const titulo = document.createElement('p');
      titulo.className = 'fw-semibold mb-1';
      titulo.textContent = 'Sueltos relacionados que también querés ' + (activar ? 'reactivar' : 'desactivar');
      detalle.append(titulo);
    }
    for (const item of vista.sueltos) {
      const opcion = document.createElement('label');
      opcion.className = 'd-block py-1';
      const casilla = document.createElement('input');
      casilla.type = 'checkbox';
      casilla.className = 'form-check-input me-2';
      casilla.value = item.codigoAlfa;
      seleccionables.push(casilla);
      opcion.append(casilla, `${item.codigoAlfa} · ${item.tipo}${item.curvasActivas ? ` · Usado en ${item.curvasActivas} curva(s) activa(s)` : ''}`);
      detalle.append(opcion);
    }
    aviso.textContent = vista.modulosSinRelaciones.length
      ? `No se pudieron verificar los sueltos de ${vista.modulosSinRelaciones.join(', ')}. Para esos módulos se enviará solo la ${accion} del módulo.`
      : '';
    enviar.disabled = false;
    enviar.onclick = async () => {
      if (empresa !== empresaValida()) return;
      const sueltos = seleccionables.filter(casilla => casilla.checked).map(casilla => casilla.value);
      const compartidos = [...vista.principales, ...vista.sueltos.filter(item => sueltos.includes(item.codigoAlfa))]
        .filter(item => item.curvasActivas);
      const advertencia = compartidos.length
        ? `\nLos siguientes productos están vinculados a otras curvas activas: ${compartidos.map(item => item.codigoAlfa).join(', ')}.`
        : '';
      if (!window.confirm(`¿Enviar a Presea la ${accion} de ${codigos.length + sueltos.length} producto(s)?${advertencia}`)) return;
      enviar.disabled = true;
      aviso.textContent = 'Enviando lote a Presea…';
      try {
        const respuesta = await api(`${ruta}/enviar`, { method: 'POST', body: JSON.stringify({ codigos, sueltos }) });
        for (const codigo of codigos) seleccionBajaMultiple.delete(codigo);
        dialogo.close();
        await cargarConsultaMaestros();
        alerta(`DBI enviados: ${respuesta.archivos.join(' y ')}. Pendientes de procesamiento en Presea.`);
      } catch (error) {
        aviso.textContent = error.message;
        enviar.disabled = false;
      }
    };
  } catch (error) {
    aviso.textContent = error.message;
  }
}

async function abrirDesactivacionProducto(codigoAlfa, boton) {
  const empresa = empresaValida();
  const ruta = '/api/maestros/consulta/productos/desactivacion';
  const dialogo = $('dialogoDesactivacionProducto');
  const enviar = $('btnEnviarDesactivacionProducto');
  const confirmar = $('btnConfirmarBajaAplicada');
  const reenviar = $('btnReenviarBajaPendiente');
  const aviso = $('avisoDesactivacionProducto');
  const lista = $('sueltosDesactivacionProducto');
  const advertencia = $('advertenciaSueltosDesactivacion');
  const cantidadCurvas = producto => producto.curvasActivas > 0
    ? ` · En ${producto.curvasActivas} curva(s) activa(s)${producto.curvasVisibles.length ? ` (${producto.curvasVisibles.join(', ')})` : ''}`
    : '';
  boton.disabled = true;
  try {
    const { vista } = await api(`${ruta}/vista`, { method: 'POST', body: JSON.stringify({ codigoAlfa }) });
    if (empresa !== empresaValida() || dialogo.open) return;
    $('principalDesactivacionProducto').textContent =
      `${vista.principal.detalle} · ${codigoAlfa}${cantidadCurvas(vista.principal)}`;
    $('alcanceDesactivacionProducto').textContent = vista.fueraDeAlcance
      ? `${vista.fueraDeAlcance} suelto(s) fuera de tu alcance se conservarán.`
      : '';
    lista.replaceChildren();
    lista.hidden = !vista.sueltos.length;
    $('instruccionesDesactivacionProducto').hidden = !vista.sueltos.length;
    for (const producto of vista.sueltos) {
      const opcion = document.createElement('label');
      opcion.className = 'd-block py-1';
      const incluir = document.createElement('input');
      incluir.type = 'checkbox';
      incluir.className = 'form-check-input me-2';
      incluir.value = producto.codigoAlfa;
      opcion.append(incluir, `${producto.codigoAlfa} · ${producto.tipo}${cantidadCurvas(producto)}`);
      lista.append(opcion);
    }
    const seleccion = () => [...lista.querySelectorAll('input:checked')].map(input => input.value);
    const actualizarAdvertencia = () => {
      const marcados = new Set(seleccion());
      const compartidos = vista.sueltos.filter(producto => marcados.has(producto.codigoAlfa) && producto.curvasActivas > 0);
      if (vista.principal.tipo !== 'MODULO' && vista.principal.curvasActivas > 0) {
        compartidos.push(vista.principal);
      }
      advertencia.classList.toggle('d-none', compartidos.length === 0);
      advertencia.textContent = compartidos.length
        ? `Estos sueltos también pertenecen a otras curvas activas. Su baja afectará a esas curvas: ${compartidos.map(producto => producto.codigoAlfa).join(', ')}.`
        : '';
    };
    lista.onchange = actualizarAdvertencia;
    actualizarAdvertencia();
    aviso.textContent = vista.relacionesDisponibles ? '' : vista.principal.tipo === 'MODULO'
      ? 'No se pudieron verificar los sueltos en TBL_RELACION.TXT. El envío incluye solo el módulo.'
      : 'Para preparar la baja de este suelto, primero tienen que estar disponibles sus relaciones en TBL_RELACION.TXT.';
    if (vista.productoInactivo) {
      aviso.textContent = vista.prodbaseConfirmado
        ? 'STOCK inhabilitado y baja de PRODBASE confirmada.'
        : vista.estadoProdbase === false
          ? 'STOCK inhabilitado. PRODBASE sigue habilitado. Podés enviar solo ese DBI.'
          : 'STOCK inhabilitado. PRODBASE todavía está sin verificar. Si falta aplicar la baja en PRODBASE, podés enviar solo ese DBI.';
    }
    if (vista.bajaPendiente) {
      aviso.textContent = vista.stockAplicado
        ? 'STOCK ya figura aplicado. Para habilitar otro envío, un administrador debe verificar PRODBASE en Presea y confirmarlo acá.'
        : 'Hay una baja pendiente. El próximo envío se habilitará cuando se confirme su aplicación en STOCK y PRODBASE.';
    }
    const soloProdbase = vista.puedeEnviarProdbase;
    const mostrarEnvio = !vista.bajaPendiente && (!vista.productoInactivo || soloProdbase);
    enviar.classList.toggle('d-none', !mostrarEnvio);
    enviar.textContent = soloProdbase ? 'Enviar solo PRODBASE' : 'Enviar baja a Presea';
    enviar.disabled = !mostrarEnvio ||
      (!soloProdbase && !vista.relacionesDisponibles && vista.principal.tipo !== 'MODULO');
    confirmar.classList.toggle('d-none', !vista.idParaConfirmar);
    reenviar.classList.toggle('d-none', !vista.idParaReenviar);
    reenviar.disabled = false;
    reenviar.onclick = async () => {
      if (empresa !== empresaValida() || !vista.idParaReenviar) return;
      if (!window.confirm(`¿Reenviar a Presea la misma baja de ${vista.cantidadParaReenviar} producto(s)?`)) return;
      reenviar.disabled = true;
      confirmar.disabled = true;
      aviso.textContent = 'Reenviando a Presea los DBI que faltan…';
      try {
        const respuesta = await api(`${ruta}/reenviar`, {
          method: 'POST',
          body: JSON.stringify({ codigoAlfa, idEnvio: vista.idParaReenviar }),
        });
        dialogo.close();
        alerta(`DBI reenviados: ${respuesta.archivos.join(' y ')}. Pendientes de procesamiento en Presea.`);
      } catch (error) {
        aviso.textContent = `${error.message} Volvé a abrir Consultar baja para actualizar el estado.`;
      }
    };
    confirmar.disabled = false;
    confirmar.onclick = async () => {
      if (empresa !== empresaValida() || !vista.idParaConfirmar) return;
      const claves = vista.preciosParaConfirmar.map(precio =>
        [precio.COD_MODELO, precio.COD_CURVA, precio.COD_ANO, precio.DCOD_TEM, precio.COLOR].join(' / ')
      ).join('\n');
      if (!window.confirm(`¿Verificaste NO_ACTUALI en estos registros de PRODBASE?\nModelo / Curva / Año / Temporada / Color\n\n${claves}`)) return;
      confirmar.disabled = true;
      reenviar.disabled = true;
      try {
        await api(`${ruta}/confirmar`, {
          method: 'POST',
          body: JSON.stringify({ codigoAlfa, idEnvio: vista.idParaConfirmar }),
        });
        confirmar.classList.add('d-none');
        reenviar.classList.add('d-none');
        aviso.textContent = 'Baja confirmada. Ya podés preparar otro envío.';
        if (empresa === empresaValida() && $('tipoConsultaMaestros').value === 'PRODUCTOS') {
          await cargarConsultaMaestros();
        }
      } catch (error) {
        aviso.textContent = error.message;
        confirmar.disabled = false;
        reenviar.disabled = false;
      }
    };
    enviar.onclick = async () => {
      const sueltos = seleccion();
      const detalle = sueltos.length ? ` junto con ${sueltos.length} suelto(s) seleccionado(s)` : '';
      const destino = soloProdbase ? 'solo a PRODBASE' : 'a Presea';
      if (!window.confirm(`¿Enviar ${destino} la baja de ${codigoAlfa}${detalle}?`)) return;
      enviar.disabled = true;
      aviso.textContent = soloProdbase ? 'Enviando el DBI de PRODBASE…' : 'Enviando la baja a Presea…';
      try {
        if (empresa !== empresaValida()) throw new Error('Cambió la empresa activa. Volvé a abrir la baja.');
        const respuesta = await api(`${ruta}/enviar`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'x-id-empresa': String(empresa) },
          body: JSON.stringify({ codigoAlfa, sueltos, soloProdbase }),
        });
        dialogo.close();
        if (empresa === empresaValida() && $('tipoConsultaMaestros').value === 'PRODUCTOS') {
          const incluidos = new Set([codigoAlfa, ...sueltos].map(codigo => codigo.trim().toUpperCase()));
          for (const producto of consultaMaestros) {
            if (incluidos.has(String(producto.CODIGO_ALFA || '').trim().toUpperCase())) {
              producto.BAJA_PENDIENTE = true;
              producto.PRODBASE_BAJA_CONFIRMADA = null;
            }
          }
          renderConsultaMaestros();
        }
        alerta(`DBI enviados: ${respuesta.archivos.join(' y ')}. Pendientes de procesamiento en Presea.`);
      } catch (error) {
        aviso.textContent = error.message;
        enviar.disabled = false;
      }
    };
    dialogo.showModal();
  } catch (error) {
    alerta(error.message, 'danger');
  } finally {
    boton.disabled = false;
  }
}

async function cargarConsultaMaestros() {
  const tipo = $('tipoConsultaMaestros').value;
  $('filtrosTipoEstadoConsulta').classList.toggle('d-none', !['MODULOS', 'PRODUCTOS'].includes(tipo));
  $('estadoConsultaModulos').classList.toggle('d-none', tipo !== 'MODULOS');
  $('filtroTipoProductos').classList.toggle('d-none', tipo !== 'PRODUCTOS');
  $('filtroEstadoProductos').classList.toggle('d-none', tipo !== 'PRODUCTOS');
  $('filtrosDisponibilidadProductos').classList.toggle('d-none', tipo !== 'PRODUCTOS');
  $('filtrosDetalleProductos').classList.toggle('d-none', tipo !== 'PRODUCTOS');
  $('filtrosModelosConsulta').classList.toggle('d-none', !['MODELOS', 'PRODUCTOS'].includes(tipo));
  $('tablaConsultaMaestros').innerHTML = '<tr><td colspan="6" class="text-center py-5 text-secondary">Cargando...</td></tr>';
  try {
    const endpoint = tipo === 'MODELOS' ? '/api/maestros/consulta/modelos' : tipo === 'PRODUCTOS' ? '/api/maestros/consulta/productos' : tipo === 'PROVEEDORES' ? '/api/maestros/proveedores' : tipo === 'COLORES' ? '/api/maestros/colores' : tipo === 'MODULOS' ? '/api/maestros/consulta/talles-modulos' : '/api/maestros/deportes';
    const datos = await api(endpoint);
    consultaMaestros = Array.isArray(datos.datos) ? datos.datos : [];
    if (tipo === 'MODELOS' || tipo === 'PRODUCTOS') cargarOpcionesFiltroModelos();
    paginaConsultaMaestros = 1; renderConsultaMaestros();
  } catch (e) { alerta(e.message, 'danger'); }
}
async function exportarConsultaMaestros() {
  const filas = filasConsultaFiltradas();
  if (!filas.length) return;
  const tipo = $('tipoConsultaMaestros').value, empresa = empresaValida();
  try {
    const productosCompletos = tipo === 'PRODUCTOS' && filas.length === consultaMaestros.length;
    const respuesta = await fetch(productosCompletos ? '/api/maestros/consulta/productos/exportar' : '/api/maestros/consulta/exportar', productosCompletos ? { headers: { 'x-id-empresa': String(empresa) } } : { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-id-empresa': String(empresa) }, body: JSON.stringify({ tipo, filas }) });
    if (!respuesta.ok) { const error = await respuesta.json(); throw new Error(error.mensaje || 'No se pudo exportar la consulta.'); }
    const enlace = document.createElement('a'); enlace.href = URL.createObjectURL(await respuesta.blob()); enlace.download = `MAESTRO_${tipo}.xlsx`; document.body.appendChild(enlace); enlace.click(); enlace.remove(); URL.revokeObjectURL(enlace.href);
  } catch (e) { alerta(e.message, 'danger'); }
}
async function aplicarPermisosPantallaMaestros() {
  try {
    const respuesta = await fetch('/api/auth/me', { headers: { Accept: 'application/json' } });
    const datos = await respuesta.json();
    const usuario = datos.usuario || {};
    const accesoActivo = (usuario.empresas || []).find(x => Number(x.idEmpresa) === empresaValida());
    const puedeEscribir = Boolean(usuario.superAdmin) || ['SUPER_ADMIN','ADMIN','OPERADOR'].includes(String(accesoActivo?.rol || '').toUpperCase());
    puedeAdministrarEan = Boolean(usuario.superAdmin) || ['SUPER_ADMIN','ADMIN'].includes(String(accesoActivo?.rol || '').toUpperCase());
    puedeActualizarMaestros = puedeEscribir;
    $('tabDestinos').classList.toggle('d-none', !puedeAdministrarEan);
    $('btnActualizarMaestros')?.classList.toggle('d-none', !puedeActualizarMaestros);
    $('formReglaEan')?.classList.toggle('d-none', !puedeAdministrarEan);
    $('tabAltasMaestros').classList.toggle('d-none', !puedeEscribir);
    if (consultaMaestros.length && !$('panelConsultaMaestros').classList.contains('d-none')) {
      renderConsultaMaestros();
    }
    if (!puedeEscribir) cambiarPanelMaestros('consulta');
  } catch (_) {}
}

async function actualizarMaestrosDesdePresea() {
  const btn = $('btnActualizarMaestros');
  if (!btn || !puedeActualizarMaestros) return;
  const original = btn.textContent;
  const empresa = empresaValida();
  const consultarProductos = !$('panelConsultaMaestros').classList.contains('d-none') &&
    $('tipoConsultaMaestros').value === 'PRODUCTOS';
  try {
    btn.disabled = true;
    btn.textContent = 'Actualizando...';
    alerta(consultarProductos
      ? 'Actualizando el maestro de productos y su disponibilidad desde Presea.'
      : 'Descargando e importando los maestros de Presea. Esta operación puede demorar unos minutos.', 'info');
    const resultado = await api('/api/altas-maestros/sincronizar', {
      method: 'POST',
      body: JSON.stringify(consultarProductos ? { tipo: 'PRODUCTOS' } : {}),
    });
    if (empresa !== empresaValida()) return;
    consultaMaestros = [];
    await Promise.all([
      cargarCatalogosModelo(),
      cargar(),
      $('panelConsultaMaestros').classList.contains('d-none')
        ? Promise.resolve()
        : cargarConsultaMaestros()
    ]);
    const segundos = Math.max(1, Math.round(Number(resultado.duracionMs || 0) / 1000));
    alerta(`${resultado.mensaje} Duración: ${segundos} s.`, 'success');
  } catch (e) {
    alerta(e.message, 'danger');
  } finally {
    btn.disabled = false;
    btn.textContent = original;
  }
}
function opciones(items, codigo, detalle, inicial) { return `<option value="">${inicial}</option>` + items.map(x => `<option value="${x[codigo]}">${x[detalle]} (${x[codigo]})</option>`).join(''); }
async function cargarCatalogosModelo() {
  const [marcas, rubros, proveedores, disciplinas] = await Promise.all([api('/api/maestros/marcas'), api('/api/maestros/rubros'), api('/api/maestros/proveedores'), api('/api/maestros/deportes')]);
  $('marcaModelo').innerHTML = opciones(marcas.datos, 'DETALLE_MARCA', 'DETALLE_MARCA', 'Seleccione marca...');
  $('rubroModelo').innerHTML = opciones(rubros.datos, 'DETALLE_RUBRO', 'DETALLE_RUBRO', 'Seleccione rubro...');
  const destino = $('formDestino').elements;
  for (const [nombre, datos, campo] of [
    ['marca', marcas.datos, 'DETALLE_MARCA'],
    ['rubro', rubros.datos, 'DETALLE_RUBRO']
  ]) {
    const valores = [...new Set(datos.map(fila => fila[campo]).filter(Boolean))];
    destino.namedItem(nombre).replaceChildren(
      new Option('Seleccioná ' + nombre, ''),
      ...valores.map(valor => new Option(valor, valor))
    );
  }
  $('marcaReferenciaColor').innerHTML = opciones(marcas.datos, 'DETALLE_MARCA', 'DETALLE_MARCA', 'Sin referencia de marca');
  $('marcaModulo').innerHTML = opciones(marcas.datos, 'DETALLE_MARCA', 'DETALLE_MARCA', 'Seleccione marca del módulo...');
  $('rubroReferenciaColor').innerHTML = opciones(rubros.datos, 'DETALLE_RUBRO', 'DETALLE_RUBRO', 'Sin referencia de rubro');
  $('marcaReglaEan').innerHTML = opciones(marcas.datos, 'DETALLE_MARCA', 'DETALLE_MARCA', 'Seleccione marca...');
  $('rubroReglaEan').innerHTML = opciones(rubros.datos, 'DETALLE_RUBRO', 'DETALLE_RUBRO', 'Seleccione rubro...');
  const proveedoresPresea = proveedores.datos.map(x => ({
    codigo: String(x.CODIGO || '').trim().toUpperCase(),
    nombre: String(x.NVA_RAZON_SOCIAL || '').trim()
  })).filter(x => /^PB[A-Z0-9]{4}$/.test(x.codigo));
  const opcionesProveedor = '<option value="">Seleccione proveedor...</option>' + proveedoresPresea.map(x => `<option value="${x.codigo}">${x.nombre || x.codigo} (${x.codigo})</option>`).join('');
  $('proveedorModelo').innerHTML = opcionesProveedor;
  $('marcaModelosMasivos').innerHTML = opciones(marcas.datos, 'DETALLE_MARCA', 'DETALLE_MARCA', 'Seleccione marca...');
  $('rubroModelosMasivos').innerHTML = opciones(rubros.datos, 'DETALLE_RUBRO', 'DETALLE_RUBRO', 'Seleccione rubro...');
  const opcionesDisciplina = '<option value="__SIN_DISCIPLINA__">Sin disciplina</option>' + disciplinas.datos.map(x => `<option value="${textoSeguro(x.DETALLE_DEPORTE)}">${textoSeguro(x.DETALLE_DEPORTE)} (${textoSeguro(x.CODIGO_DEPORTE)})</option>`).join('');
  $('disciplinaModelo').innerHTML = opcionesDisciplina;
  $('disciplinaModelosMasivos').innerHTML = opcionesDisciplina;
  await cargarLicencias();
  await cargarLicenciasMasivas();
  ajustarDisciplina();
  ajustarDisciplinaMasiva();
}

async function cargarLicenciasReglaEan() {
  const marca=$('marcaReglaEan').value, rubro=$('rubroReglaEan').value, select=$('licenciaReglaEan');
  if(!marca||!rubro){select.disabled=true;select.innerHTML='<option value="">Sin licencia</option>';return;}
  const d=await api(`/api/maestros/licencias-modelos?marca=${encodeURIComponent(marca)}&rubro=${encodeURIComponent(rubro)}`);
  const filas=Array.isArray(d.datos)?d.datos:[];
  select.innerHTML='<option value="">Sin licencia</option>'+filas.filter(x=>x.CODIGO_LICENCIA!=='__SIN_LICENCIA__').map(x=>`<option value="${textoSeguro(x.DETALLE_LICENCIA||x.CODIGO_LICENCIA)}">${textoSeguro(x.DETALLE_LICENCIA||x.CODIGO_LICENCIA)}</option>`).join('');
  select.disabled=false;
}
async function cargarReglasEan(){try{const d=await api('/api/altas-maestros/reglas-ean');const requiere=d.configuracion?.REQUIERE_EAN!==false;$('requiereEanEmpresa').value=String(requiere);$('requiereEanEmpresa').disabled=!puedeAdministrarEan;$('btnGuardarConfiguracionEanEmpresa').disabled=!puedeAdministrarEan;$('estadoGeneralEan').textContent=requiere?'Por defecto: requiere EAN':'Por defecto: no requiere EAN';$('estadoGeneralEan').className=`badge border ${requiere?'text-bg-success':'text-bg-secondary'}`;$('tablaReglasEan').innerHTML=(d.datos||[]).map(x=>`<tr><td>${textoSeguro(x.MARCA)}</td><td>${textoSeguro(x.RUBRO)}</td><td>${textoSeguro(x.LICENCIA||'Sin licencia')}</td><td><span class="badge ${x.REQUIERE_EAN?'text-bg-success':'text-bg-secondary'}">${x.REQUIERE_EAN?'REQUIERE EAN':'EAN NO REQUERIDO'}</span></td><td><div>${textoSeguro(x.USUARIO_ACTUALIZACION)}</div><small class="text-secondary">${textoSeguro(new Date(x.FECHA_ACTUALIZACION).toLocaleString('es-AR'))}</small></td><td>${puedeAdministrarEan?`<button class="btn btn-sm btn-outline-danger" data-eliminar-regla-ean="${x.ID_REGLA_EAN}">Eliminar</button>`:''}</td></tr>`).join('')||`<tr><td colspan="6" class="text-center text-secondary">No hay excepciones configuradas. Se aplica la configuración general: ${requiere?'requiere EAN':'no requiere EAN'}.</td></tr>`;}catch(e){alerta(e.message,'danger');}}
async function guardarConfiguracionEanEmpresa(){try{await api('/api/altas-maestros/reglas-ean/configuracion',{method:'PUT',body:JSON.stringify({requiereEan:$('requiereEanEmpresa').value==='true'})});alerta('Configuración general de EAN guardada correctamente.','success');await cargarReglasEan();}catch(e){alerta(e.message,'danger');}}
async function guardarReglaEan(){try{await api('/api/altas-maestros/reglas-ean',{method:'POST',body:JSON.stringify({marca:$('marcaReglaEan').value,rubro:$('rubroReglaEan').value,licencia:$('licenciaReglaEan').value,requiereEan:$('requiereReglaEan').value==='true'})});alerta('Regla de EAN guardada correctamente.','success');await cargarReglasEan();}catch(e){alerta(e.message,'danger');}}
async function eliminarReglaEan(event){const boton=event.target.closest('[data-eliminar-regla-ean]');if(!boton||!confirm('¿Eliminar esta regla? La combinación volverá a requerir EAN por defecto.'))return;try{await api(`/api/altas-maestros/reglas-ean/${boton.dataset.eliminarReglaEan}`,{method:'DELETE'});await cargarReglasEan();}catch(e){alerta(e.message,'danger');}}
async function cargarLicencias() {
  const marca = $('marcaModelo').value, rubro = $('rubroModelo').value;
  $('codigoMaestro').value = '';
  $('datosLicenciaNueva').classList.add('d-none');
  if (!marca || !rubro) { $('licenciaModelo').innerHTML = '<option value="">Seleccione primero marca y rubro...</option>'; $('licenciaModelo').disabled = true; return; }
  const d = await api(`/api/maestros/licencias-modelos?marca=${encodeURIComponent(marca)}&rubro=${encodeURIComponent(rubro)}&incluirOtrosRubros=true`);
  const licencias = Array.isArray(d.datos) ? d.datos : [];
  const tieneSinLicencia = licencias.some(x => x.CODIGO_LICENCIA === '__SIN_LICENCIA__');
  const opcionesLicencia = (!tieneSinLicencia ? [{ CODIGO_LICENCIA: '__SIN_LICENCIA__', DETALLE_LICENCIA: 'Sin licencia' }, ...licencias] : licencias);
  $('licenciaModelo').innerHTML = '<option value="">Seleccione licencia...</option>' + opcionesLicencia.map(x => `<option value="${x.CODIGO_LICENCIA}">${x.DETALLE_LICENCIA}</option>`).join('') + '<option value="__NUEVA__">+ Nueva licencia</option>';
  $('licenciaModelo').value = '__SIN_LICENCIA__';
  $('licenciaModelo').disabled = false;
  ajustarDisciplina();
}
async function cargarLicenciasMasivas() {
  const marca = $('marcaModelosMasivos').value, rubro = $('rubroModelosMasivos').value;
  vistaPreviaModelos = []; $('panelVistaPreviaModelos').classList.add('d-none'); $('datosLicenciaNuevaMasiva').classList.add('d-none');
  if (!marca || !rubro) { $('licenciaModelosMasivos').innerHTML = '<option value="">Seleccione primero marca y rubro...</option>'; $('licenciaModelosMasivos').disabled = true; return; }
  const d = await api(`/api/maestros/licencias-modelos?marca=${encodeURIComponent(marca)}&rubro=${encodeURIComponent(rubro)}&incluirOtrosRubros=true`);
  const licencias = Array.isArray(d.datos) ? d.datos : [], tieneSinLicencia = licencias.some(x => x.CODIGO_LICENCIA === '__SIN_LICENCIA__');
  const lista = !tieneSinLicencia ? [{ CODIGO_LICENCIA: '__SIN_LICENCIA__', DETALLE_LICENCIA: 'Sin licencia' }, ...licencias] : licencias;
  $('licenciaModelosMasivos').innerHTML = '<option value="">Seleccione licencia...</option>' + lista.map(x => `<option value="${x.CODIGO_LICENCIA}">${x.DETALLE_LICENCIA}</option>`).join('') + '<option value="__NUEVA__">+ Nueva licencia</option>';
  $('licenciaModelosMasivos').value = '__SIN_LICENCIA__';
  $('licenciaModelosMasivos').disabled = false;
  ajustarDisciplinaMasiva();
}
async function sugerir() { try { const tipo = $('tipoMaestro').value; let url = `/api/altas-maestros/siguiente-codigo/${tipo}`; if (tipo === 'MODELO') { const licencia = esLicenciaNueva() ? $('detalleLicenciaNueva').value : $('licenciaModelo').value; const q = new URLSearchParams({ marca: $('marcaModelo').value, rubro: $('rubroModelo').value, licencia, disciplina: $('disciplinaModelo').value, prefijoDisciplina: $('prefijoDisciplina').value, nuevaLicencia: String(esLicenciaNueva()), prefijo: $('prefijoLicencia').value }); url += `?${q}`; } const d = await api(url); $('codigoMaestro').value = d.codigo; } catch (e) { alerta(e.message, 'danger'); } }
function presentacionEstadoMaestro(valor) {
  const estado = String(valor || '').trim().toUpperCase();
  const estados = {
    PENDIENTE_ENVIO: { etiqueta: 'PENDIENTE DE ENVÍO', clase: 'text-bg-warning' },
    ENVIADO_PRESEA: { etiqueta: 'ENVIADO A PRESEA', clase: 'text-bg-primary' },
    CONFIRMADO_ERP: { etiqueta: 'REGISTRADO EN PRESEA', clase: 'text-bg-success' },
    FALTANTE_PRESEA: { etiqueta: 'FALTANTE EN PRESEA', clase: 'text-bg-danger' },
    ERROR_ENVIO: { etiqueta: 'ERROR DE ENVÍO', clase: 'text-bg-danger' }
  };
  return estados[estado] || {
    etiqueta: estado.replaceAll('_', ' ') || 'SIN ESTADO',
    clase: 'text-bg-secondary'
  };
}

function claseEstadoAltaConsulta(valor) {
  const estado = String(valor || '').trim().toUpperCase();
  const clases = {
    BORRADOR: 'text-bg-secondary',
    VALIDADO: 'text-bg-info',
    EXPORTADO: 'text-bg-primary',
    PARCIAL_ERP: 'text-bg-warning',
    GENERADO_OK_EN_ERP: 'text-bg-success',
    SIN_NOVEDADES_ERP: 'badge-sin-novedades-erp',
    ANULADO: 'text-bg-danger'
  };
  return clases[estado] || 'text-bg-secondary';
}

function mostrarConfirmacionEnvioMaestros(resultado) {
  const archivos = Array.isArray(resultado?.archivos) ? resultado.archivos : [];
  const archivoModelos = archivos.find(archivo => String(archivo.nombre || '').toUpperCase() === 'TBL_MODELOS.DBI');
  $('mensajeModalEnvioMaestros').textContent = archivoModelos
    ? `Se envió el archivo de modelos a Presea con ${Number(archivoModelos.registros || 0)} registro(s).`
    : `Se enviaron ${Number(resultado?.registros || 0)} registro(s) a Presea.`;
  $('archivosModalEnvioMaestros').innerHTML = archivos
    .map(archivo => `<div><strong>${textoSeguro(archivo.nombre)}</strong> · ${Number(archivo.registros || 0)} registro(s)</div>`)
    .join('');
  bootstrap.Modal.getOrCreateInstance($('modalEnvioMaestros')).show();
}

function accionesNombreModelo(registro) {
  if (registro.TIPO !== 'MODELO' || !['PENDIENTE_ENVIO', 'CONFIRMADO_ERP'].includes(registro.ESTADO)) return '';
  const id = Number(registro.ID_ALTA_MAESTRO);
  let actualizacion = false;
  try { actualizacion = JSON.parse(registro.DATOS_JSON || '{}').actualizarNombre === true; } catch {}
  const editar = `<button class="btn btn-sm btn-outline-primary me-1" type="button" data-editar-nombre="${id}" data-nombre="${textoSeguro(registro.NOMBRE)}" data-rubro="${textoSeguro(registro.RUBRO)}" data-proveedor="${textoSeguro(registro.C_PROVEEDO)}">Editar modelo</button>`;
  const enviar = `<button class="btn btn-sm btn-primary me-1" type="button" data-enviar-nombre="${id}">Enviar cambio</button>`;
  return editar + (actualizacion && registro.ESTADO === 'PENDIENTE_ENVIO' ? enviar : '');
}

function pedirCambiosModelo(boton) {
  const dialogo = $('dialogoEditarModelo');
  const form = $('formEditarModelo');
  form.elements.nombre.value = boton.dataset.nombre;
  const selector = form.elements.rubro;
  selector.replaceChildren(...[...$('rubroModelo').options].map(opcion => opcion.cloneNode(true)));
  selector.value = [...selector.options].find(o => o.value.trim().toUpperCase() === boton.dataset.rubro.trim().toUpperCase())?.value || '';
  const proveedor = form.elements.cProveedor;
  proveedor.replaceChildren(...[...$('proveedorModelo').options].map(opcion => opcion.cloneNode(true)));
  proveedor.value = boton.dataset.proveedor;
  dialogo.returnValue = '';
  return new Promise(resolve => {
    dialogo.addEventListener('close', () => {
      resolve(dialogo.returnValue === 'guardar' ? Object.fromEntries(new FormData(form)) : null);
    }, { once: true });
    dialogo.showModal();
  });
}

async function gestionarNombreModelo(evento) {
  const boton = evento.target.closest('[data-editar-nombre], [data-enviar-nombre]');
  if (!boton) return;
  const editar = Boolean(boton.dataset.editarNombre);
  const id = Number(boton.dataset.editarNombre || boton.dataset.enviarNombre);
  const empresa = empresaValida();
  const cambios = editar ? await pedirCambiosModelo(boton) : null;
  if (empresa !== empresaValida()) return;
  if (editar ? !cambios || (cambios.nombre.trim() === boton.dataset.nombre && cambios.rubro === boton.dataset.rubro && cambios.cProveedor === boton.dataset.proveedor) : !confirm('¿Enviar la actualización de este modelo a Presea?')) return;
  boton.disabled = true;
  try {
    await api(`/api/altas-maestros/modelos/${id}/${editar ? 'nombre' : 'enviar-nombre'}`, {
      method: editar ? 'PATCH' : 'POST', body: JSON.stringify(cambios || {})
    });
    alerta(editar ? 'Modelo actualizado. El cambio quedó pendiente de envío.' : 'Cambio enviado a Presea.');
    await cargar();
  } catch (e) { alerta(e.message, 'danger'); }
  finally { boton.disabled = false; }
}

function accionEliminarSolicitudMaestro(registro) {
  if (String(registro.ESTADO || '').toUpperCase() !== 'PENDIENTE_ENVIO') return '';
  return `<button class="btn btn-sm btn-outline-danger" type="button" data-eliminar-solicitud-maestro="${Number(registro.ID_ALTA_MAESTRO)}" data-codigo-solicitud="${textoSeguro(registro.CODIGO)}">Eliminar</button>`;
}

async function cargar() {
  try {
    const empresa = empresaValida();
    const d = await api('/api/altas-maestros');
    if (empresa !== empresaValida()) return;
    solicitudesMaestros = Array.isArray(d.registros) ? d.registros : [];
    for (const selector of $('filtrosSolicitudesMaestros').querySelectorAll('select')) {
      const anterior = selector.value;
      const valores = [...new Set(solicitudesMaestros.map(item => valorFiltroSolicitud(item, selector.dataset.campo)))]
        .filter(Boolean).sort((a, b) => a.localeCompare(b, 'es'));
      selector.replaceChildren(new Option('Todos', ''), ...valores.map(valor => new Option(valor, valor)));
      selector.value = valores.includes(anterior) ? anterior : '';
    }
    pintarSolicitudesMaestros();
  } catch (e) {
    alerta(e.message, 'danger');
  }
}

function valorFiltroSolicitud(item, campo) {
  if (campo === 'ESTADO') return presentacionEstadoMaestro(item.ESTADO).etiqueta;
  return String(item[campo] || (campo === 'LICENCIA' ? 'Sin licencia' : '')).trim();
}

function pintarSolicitudesMaestros() {
    const normalizar = valor => String(valor ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    const terminos = normalizar($('buscarSolicitudMaestro').value).trim().split(/\s+/).filter(Boolean);
    const filtros = [...$('filtrosSolicitudesMaestros').querySelectorAll('select')].filter(selector => selector.value);
    const registros = solicitudesMaestros.filter(item => {
      if (!filtros.every(selector => valorFiltroSolicitud(item, selector.dataset.campo) === selector.value)) return false;
      const datos = ['ID_ALTA_MAESTRO', 'TIPO', 'CODIGO', 'NOMBRE', 'MARCA', 'RUBRO', 'LICENCIA', 'USUARIO_CREACION', 'ESTADO']
        .map(campo => valorFiltroSolicitud(item, campo));
      datos.push(new Date(item.FECHA_CREACION).toLocaleString('es-AR'));
      const texto = normalizar(datos.join(' '));
      return terminos.every(termino => texto.includes(termino));
    });
    $('cantidadSolicitudesFiltradas').textContent = `${registros.length} de ${solicitudesMaestros.length}`;
    $('tablaAltasMaestros').innerHTML = registros.map(x => {
      const estado = presentacionEstadoMaestro(x.ESTADO);
      const id = Number(x.ID_ALTA_MAESTRO);
      return `<tr><td><button class="btn btn-sm btn-light border font-monospace fw-bold" type="button" data-copiar-id-maestro="${id}" title="Copiar ID ${id}">${id}</button></td><td>${textoSeguro(x.TIPO)}</td><td class="font-monospace fw-bold">${textoSeguro(x.CODIGO)}</td><td>${textoSeguro(x.NOMBRE)}</td><td>${textoSeguro(x.MARCA || '-')}</td><td>${textoSeguro(x.RUBRO || '-')}</td><td>${textoSeguro(x.LICENCIA || 'Sin licencia')}</td><td>${textoSeguro(x.USUARIO_CREACION || '-')}</td><td><span class="badge ${estado.clase}">${estado.etiqueta}</span></td><td>${new Date(x.FECHA_CREACION).toLocaleString('es-AR')}</td><td class="text-end">${accionesNombreModelo(x)}${accionEliminarSolicitudMaestro(x)}</td></tr>`;
    }).join('') || `<tr><td colspan="11" class="text-center text-secondary py-4">${solicitudesMaestros.length
      ? 'No hay solicitudes que coincidan con los filtros.'
      : 'No hay solicitudes para tus permisos en esta empresa.'}</td></tr>`;
}

async function copiarTextoPortapapeles(texto) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(texto);
    return;
  }
  const campo = document.createElement('textarea');
  campo.value = texto;
  campo.style.position = 'fixed';
  campo.style.opacity = '0';
  document.body.appendChild(campo);
  campo.select();
  document.execCommand('copy');
  campo.remove();
}

async function manejarSeleccionIdsMaestros(evento) {
  const copiar = evento.target.closest('[data-copiar-id-maestro]');
  if (copiar) {
    const id = copiar.dataset.copiarIdMaestro;
    try {
      await copiarTextoPortapapeles(id);
      alerta(`ID ${id} copiado.`, 'success');
    } catch (error) {
      alerta(`No se pudo copiar automáticamente. ID: ${id}`, 'warning');
    }
    return;
  }
}

async function eliminarSolicitudMaestro(evento) {
  const boton = evento.target.closest('[data-eliminar-solicitud-maestro]');
  if (!boton) return;
  const codigo = boton.dataset.codigoSolicitud || '';
  if (!confirm(`¿Eliminar la solicitud ${codigo}? El código volverá a quedar disponible.`)) return;
  try {
    boton.disabled = true;
    await api(`/api/altas-maestros/${boton.dataset.eliminarSolicitudMaestro}`, { method: 'DELETE' });
    alerta(`La solicitud ${codigo} fue eliminada correctamente.`, 'success');
    await cargar();
  } catch (e) {
    boton.disabled = false;
    alerta(e.message, 'danger');
  }
}
function cuerpoSolicitudMaestro() {
  const tipo = $('tipoMaestro').value;
  if (!$('codigoMaestro').value.trim()) throw new Error(`Primero debe sugerir o ingresar el código de ${tipo.toLowerCase()}.`);
  if (tipo !== 'MODULO' && !$('nombreMaestro').value.trim()) throw new Error('Debe indicar el nombre o descripción.');
  const cuerpo = { tipo, codigo: $('codigoMaestro').value, nombre: $('nombreMaestro').value, cProveedor: $('proveedorModelo').value, licencia: esLicenciaNueva() ? $('detalleLicenciaNueva').value : $('licenciaModelo').value, marca: $('marcaModelo').value, rubro: $('rubroModelo').value, disciplina: $('disciplinaModelo').value, prefijoDisciplina: $('prefijoDisciplina').value };
  if (tipo === 'COLOR') {
    cuerpo.marca = $('marcaReferenciaColor').value;
    cuerpo.rubro = $('rubroReferenciaColor').value;
    cuerpo.licencia = '';
    cuerpo.cProveedor = '';
    cuerpo.disciplina = '';
    cuerpo.prefijoDisciplina = '';
    if (!cuerpo.marca || !cuerpo.rubro) throw new Error('Para exportar un color debe seleccionar la marca y el rubro de destino.');
  }
  if (tipo === 'MODELO' && (!cuerpo.marca || !cuerpo.rubro || !cuerpo.licencia || !cuerpo.disciplina || !cuerpo.cProveedor)) throw new Error('Para un modelo debe indicar marca, rubro, licencia, disciplina y proveedor.');
  if (tipo === 'MODULO') {
    cuerpo.marca = $('marcaModulo').value;
    cuerpo.licencia = '';
    cuerpo.cProveedor = '';
    cuerpo.disciplina = '';
    cuerpo.prefijoDisciplina = '';
    if (!cuerpo.marca) throw new Error('Seleccione la marca del módulo.');
    cuerpo.rubro = $('rubroModulo').value;
    const activos = [...document.querySelectorAll('.cantidad-talle-modulo')].filter(input => Number(input.value) > 0).map(input => ({ campo: input.dataset.campoTalle, talle: input.previousElementSibling?.textContent || input.dataset.campoTalle, cantidad: Number(input.value) }));
    cuerpo.datos = { distribucion: Object.fromEntries(activos.map(item => [item.campo, item.cantidad])) };
    const pares = activos.reduce((total, item) => total + item.cantidad, 0);
    if (!cuerpo.rubro) throw new Error('Seleccioná el rubro del módulo.');
    if (!pares) throw new Error('Ingrese al menos un talle con cantidad mayor a cero.');
    cuerpo.nombre = activos.length === 1 ? `${activos[0].talle} X ${pares} (${activos[0].cantidad})` : `${activos[0].talle} AL ${activos.at(-1).talle} X ${pares} (${activos.map(x => x.cantidad).join(',')})`;
  }
  return cuerpo;
}

function filaConfirmacionMaestro(etiqueta, valor) {
  return `<dt class="col-5 text-secondary">${textoSeguro(etiqueta)}</dt><dd class="col-7 fw-semibold">${textoSeguro(valor || '-')}</dd>`;
}

function mostrarConfirmacionSolicitudMaestro(cuerpo) {
  const filas = [
    ['Tipo', cuerpo.tipo],
    ['Código', cuerpo.codigo],
    ['Descripción', cuerpo.nombre]
  ];
  if (cuerpo.tipo === 'COLOR') filas.push(['Marca de referencia', cuerpo.marca], ['Rubro de referencia', cuerpo.rubro]);
  if (cuerpo.tipo === 'MODELO') filas.push(
    ['Marca', cuerpo.marca],
    ['Rubro', cuerpo.rubro],
    ['Licencia', cuerpo.licencia === '__SIN_LICENCIA__' ? 'SIN LICENCIA' : cuerpo.licencia],
    ['Disciplina', cuerpo.disciplina === '__SIN_DISCIPLINA__' ? 'SIN DISCIPLINA' : cuerpo.disciplina],
    ['Proveedor', $('proveedorModelo').selectedOptions[0]?.textContent || cuerpo.cProveedor]
  );
  if (cuerpo.tipo === 'MODULO') filas.push(['Marca', cuerpo.marca], ['Rubro', cuerpo.rubro], ['Distribución', cuerpo.nombre], ['Total', `${Object.values(cuerpo.datos.distribucion).reduce((total, cantidad) => total + cantidad, 0)} pares/unidades`]);
  $('detalleConfirmarSolicitudMaestro').innerHTML = filas.map(([etiqueta, valor]) => filaConfirmacionMaestro(etiqueta, valor)).join('');
  bootstrap.Modal.getOrCreateInstance($('modalConfirmarSolicitudMaestro')).show();
}

function guardar(ev) {
  ev.preventDefault();
  try {
    solicitudMaestroPorConfirmar = cuerpoSolicitudMaestro();
    mostrarConfirmacionSolicitudMaestro(solicitudMaestroPorConfirmar);
  } catch (e) {
    solicitudMaestroPorConfirmar = null;
    alerta(e.message, 'danger');
  }
}

async function confirmarSolicitudMaestro() {
  if (!solicitudMaestroPorConfirmar) return;
  const btn = $('btnConfirmarSolicitudMaestro');
  const textoOriginal = btn.textContent;
  try {
    btn.disabled = true;
    btn.textContent = 'Guardando...';
    const d = await api('/api/altas-maestros', { method: 'POST', body: JSON.stringify(solicitudMaestroPorConfirmar) });
    bootstrap.Modal.getInstance($('modalConfirmarSolicitudMaestro'))?.hide();
    alerta(`${d.registro.TIPO} ${d.registro.CODIGO} reservado correctamente.`);
    solicitudMaestroPorConfirmar = null;
    $('formAltaMaestro').reset();
    ajustarCampos();
    await cargarCatalogosModelo();
    await cargar();
  } catch (e) {
    alerta(e.message, 'danger');
  } finally {
    btn.disabled = false;
    btn.textContent = textoOriginal;
  }
}
async function enviar() {
  if (!confirm('¿Generar y enviar los DBI pendientes a Presea?')) return;
  const empresa = empresaValida();
  try {
    const d = await api('/api/altas-maestros/enviar-presea', { method: 'POST', body: '{}' });
    alerta(`${d.registros} registros enviados correctamente en ${d.archivos.length} archivo(s).`);
    await cargar();
    mostrarConfirmacionEnvioMaestros(d);
  } catch (e) {
    alerta(e.message, 'danger');
    if (e.destino && puedeAdministrarEan && empresa === empresaValida()) {
      const boton = document.createElement('button');
      boton.type = 'button';
      boton.className = 'btn btn-sm btn-outline-danger ms-2';
      boton.textContent = 'Configurar destino';
      boton.onclick = () => {
        if (empresa !== empresaValida()) return;
        cambiarPanelMaestros('destinos');
        completarDestino(e.destino);
      };
      $('alertaAltasMaestros').append(boton);
    }
  }
}
function pintarVistaPreviaModelos(resultado) {
  vistaPreviaModelos = resultado.filas || [];
  $('panelVistaPreviaModelos').classList.remove('d-none');
  $('resumenVistaPreviaModelos').textContent = `${resultado.listos} de ${resultado.total} modelos listos`;
  $('tablaVistaPreviaModelos').innerHTML = vistaPreviaModelos.map((x, indice) => `<tr class="${x.estado === 'LISTO' ? '' : 'table-danger'}"><td>${x.fila}</td><td class="font-monospace fw-bold">${textoSeguro(x.codigo || '-')}</td><td><input class="form-control form-control-sm text-uppercase nombre-modelo-vista-previa" data-indice="${indice}" maxlength="100" value="${textoSeguro(x.nombre)}" aria-label="Nombre del modelo de la fila ${x.fila}"></td><td>${textoSeguro(x.marca)}</td><td>${textoSeguro(x.rubro)}</td><td>${textoSeguro(x.licencia)}</td><td>${textoSeguro(x.disciplina)}</td><td>${proveedorVistaPrevia(x)}</td><td>${x.estado === 'LISTO' ? '<span class="badge text-bg-success">LISTO</span>' : `<span class="badge text-bg-danger">REVISAR</span><div class="small text-danger mt-1">${textoSeguro(x.error)}</div>`}</td></tr>`).join('');
  $('btnConfirmarModelosMasivos').disabled = resultado.listos !== resultado.total || !resultado.total;
  $('btnDescargarVistaPreviaModelos').disabled = !resultado.total;
}
function actualizarNombreModeloVistaPrevia(evento) {
  const campo = evento.target.closest('.nombre-modelo-vista-previa');
  if (!campo) return;
  const indice = Number(campo.dataset.indice);
  if (!Number.isInteger(indice) || !vistaPreviaModelos[indice]) return;
  const nombre = campo.value.trim().toUpperCase();
  campo.value = nombre;
  vistaPreviaModelos[indice].nombre = nombre;
  const hayNombresVacios = vistaPreviaModelos.some(x => !String(x.nombre || '').trim());
  $('btnConfirmarModelosMasivos').disabled = hayNombresVacios || vistaPreviaModelos.some(x => x.estado !== 'LISTO' || !x.codigo);
  $('btnDescargarVistaPreviaModelos').disabled = hayNombresVacios;
  if (hayNombresVacios) alerta('Todos los modelos deben conservar un nombre antes de descargar o guardar.', 'warning');
}
async function previsualizarModelosMasivos() {
  const archivo = $('archivoModelosMasivos').files[0];
  if (!archivo) { alerta('Seleccione el template de modelos.', 'warning'); return; }
  const marca = $('marcaModelosMasivos').value;
  const rubro = $('rubroModelosMasivos').value;
  const licencia = esLicenciaNuevaMasiva() ? $('detalleLicenciaMasiva').value.trim() : $('licenciaModelosMasivos').value;
  const prefijo = esLicenciaNuevaMasiva() ? $('prefijoLicenciaMasiva').value.trim() : '';
  const disciplina = $('disciplinaModelosMasivos').value;
  const prefijoDisciplina = $('prefijoDisciplinaMasiva').value.trim();
  if (!marca || !rubro || !licencia) { alerta('Seleccione marca, rubro y licencia.', 'warning'); return; }
  if (esLicenciaNuevaMasiva() && (!/^[A-Za-z0-9]{2,3}$/.test(prefijo) || !licencia)) { alerta('Ingresá el nombre de la licencia y un prefijo de 2 o 3 caracteres.', 'warning'); return; }
  const btn = $('btnPrevisualizarModelos'), original = btn.textContent;
  try {
    btn.disabled = true; btn.textContent = 'Procesando...';
    const empresa = empresaValida(); if (!empresa) throw new Error('Debe seleccionar una empresa desde la barra superior.');
    const parametros = new URLSearchParams({ marca, rubro, licencia, prefijo, disciplina, prefijoDisciplina });
    const r = await fetch(`/api/altas-maestros/modelos/vista-previa?${parametros}`, { method: 'POST', headers: { 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'x-id-empresa': String(empresa) }, body: await archivo.arrayBuffer() });
    const d = await r.json(); if (!r.ok) throw new Error(d.mensaje || 'No se pudo procesar el template.');
    pintarVistaPreviaModelos(d); alerta('Template procesado. Revise los códigos antes de guardar.', 'info');
  } catch (e) { alerta(e.message, 'danger'); }
  finally { btn.disabled = false; btn.textContent = original; }
}
async function descargarTemplateModelos() {
  const btn = $('btnDescargarTemplateModelos'), original = btn.textContent;
  try {
    btn.disabled = true; btn.textContent = 'Preparando...';
    const empresa = empresaValida(); if (!empresa) throw new Error('Debe seleccionar una empresa desde la barra superior.');
    const r = await fetch('/api/altas-maestros/modelos/template', { headers: { 'x-id-empresa': String(empresa) } });
    if (!r.ok) { const d = await r.json(); throw new Error(d.mensaje || 'No se pudo generar el template.'); }
    const blob = await r.blob(), enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(blob); enlace.download = 'ALTA_MODELOS_TEMPLATE.xlsx';
    document.body.appendChild(enlace); enlace.click(); enlace.remove(); URL.revokeObjectURL(enlace.href);
  } catch (e) { alerta(e.message, 'danger'); }
  finally { btn.disabled = false; btn.textContent = original; }
}
async function confirmarModelosMasivos() {
  if (!vistaPreviaModelos.length) return;
  const btn = $('btnConfirmarModelosMasivos'), original = btn.textContent;
  try {
    btn.disabled = true; btn.textContent = 'Guardando...';
    const d = await api('/api/altas-maestros/modelos/confirmar', { method: 'POST', body: JSON.stringify({ filas: vistaPreviaModelos }) });
    alerta(`${d.cantidad} modelos reservados correctamente.`, 'success');
    vistaPreviaModelos = []; $('panelVistaPreviaModelos').classList.add('d-none'); $('archivoModelosMasivos').value = ''; await cargar();
  } catch (e) { alerta(e.message, 'danger'); btn.disabled = false; }
  finally { btn.textContent = original; }
}
async function descargarVistaPreviaModelos() {
  if (!vistaPreviaModelos.length) return;
  const btn = $('btnDescargarVistaPreviaModelos'), original = btn.textContent;
  try {
    btn.disabled = true; btn.textContent = 'Preparando...';
    const empresa = empresaValida(); if (!empresa) throw new Error('Debe seleccionar una empresa desde la barra superior.');
    const r = await fetch('/api/altas-maestros/modelos/descargar-vista-previa', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-id-empresa': String(empresa) }, body: JSON.stringify({ filas: vistaPreviaModelos }) });
    if (!r.ok) { const d = await r.json(); throw new Error(d.mensaje || 'No se pudo generar el archivo.'); }
    const blob = await r.blob();
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(blob);
    enlace.download = `MODELOS_ASIGNADOS_${new Date().toISOString().slice(0, 10)}.xlsx`;
    document.body.appendChild(enlace); enlace.click(); enlace.remove(); URL.revokeObjectURL(enlace.href);
    alerta('Archivo de asignación descargado. Todavía puede revisar los datos antes de guardarlos.', 'info');
  } catch (e) { alerta(e.message, 'danger'); }
  finally { btn.disabled = false; btn.textContent = original; }
}
async function iniciar() {
  $('marcaReglaEan').addEventListener('change',cargarLicenciasReglaEan);
  $('rubroReglaEan').addEventListener('change',cargarLicenciasReglaEan);
  $('btnGuardarReglaEan').addEventListener('click',guardarReglaEan);
  $('btnGuardarConfiguracionEanEmpresa').addEventListener('click',guardarConfiguracionEanEmpresa);
  $('tablaReglasEan').addEventListener('click',eliminarReglaEan);
  $('tabAltasMaestros').addEventListener('click', () => cambiarPanelMaestros('altas'));
  $('tabConsultaMaestros').addEventListener('click', () => cambiarPanelMaestros('consulta'));
  $('tabReglasEan').addEventListener('click', () => cambiarPanelMaestros('ean'));
  $('tabDestinos').addEventListener('click', () => {
    $('formDestino').reset();
    cambiarPanelMaestros('destinos');
  });
  $('formDestino').addEventListener('submit', e => operarDestino(e, false));
  $('buscarDestinos').addEventListener('input', filtrarDestinos);
  $('formDestino').addEventListener('change', e => {
    if (['marca', 'rubro'].includes(e.target.name)) cargarLicenciasDestino();
  });
  $('formDestino').addEventListener('reset', () => queueMicrotask(() => cargarLicenciasDestino()));
  $('verificarDestino').addEventListener('click', e => operarDestino(e, true));
  $('tipoConsultaMaestros').addEventListener('change', cargarConsultaMaestros);
  $('buscarConsultaMaestros').addEventListener('input', () => { paginaConsultaMaestros = 1; renderConsultaMaestros(); });
  $('filtrosDetalleProductos').addEventListener('input', () => {
    paginaConsultaMaestros = 1;
    renderConsultaMaestros();
  });
  $('estadoConsultaModulos').addEventListener('change', () => { paginaConsultaMaestros = 1; renderConsultaMaestros(); });
  $('filtroTipoProductos').addEventListener('change', () => { paginaConsultaMaestros = 1; renderConsultaMaestros(); });
  $('filtroEstadoProductos').addEventListener('change', () => { paginaConsultaMaestros = 1; renderConsultaMaestros(); });
  $('filtrosDisponibilidadProductos').addEventListener('change', () => { paginaConsultaMaestros = 1; renderConsultaMaestros(); });
  for (const id of ['filtroMarcaModelos', 'filtroRubroModelos', 'filtroLicenciaModelos']) $(id).addEventListener('change', () => { paginaConsultaMaestros = 1; renderConsultaMaestros(); });
  $('btnAnteriorConsultaMaestros').addEventListener('click', () => { paginaConsultaMaestros -= 1; renderConsultaMaestros(); });
  $('btnSiguienteConsultaMaestros').addEventListener('click', () => { paginaConsultaMaestros += 1; renderConsultaMaestros(); });
  $('btnExportarConsultaMaestros').addEventListener('click', exportarConsultaMaestros);
  $('btnPrepararActivacionMultiple').addEventListener('click', () => abrirBajaMultiple(true));
  $('btnPrepararBajaMultiple').addEventListener('click', () => abrirBajaMultiple(false));
  $('btnLimpiarBajaMultiple').addEventListener('click', () => {
    seleccionBajaMultiple.clear();
    renderConsultaMaestros();
  });
  $('tipoMaestro').addEventListener('change', ajustarCampos);
  $('tipoMaestro').addEventListener('change', () => $('camposModuloPrevios').classList.toggle('d-none', $('tipoMaestro').value !== 'MODULO'));
  $('tipoMaestro').addEventListener('change', () => $('referenciasColor').classList.toggle('d-none', $('tipoMaestro').value !== 'COLOR'));
  $('rubroModulo').addEventListener('change', renderEditorModulo);
  $('tallesModuloEditor').addEventListener('input', actualizarTotalModulo);
  $('marcaModelo').addEventListener('change', cargarLicencias);
  $('rubroModelo').addEventListener('change', cargarLicencias);
  $('licenciaModelo').addEventListener('change', () => { ajustarLicenciaNueva(); ajustarDisciplina(); });
  $('disciplinaModelo').addEventListener('change', ajustarDisciplina);
  $('marcaModelosMasivos').addEventListener('change', cargarLicenciasMasivas);
  $('rubroModelosMasivos').addEventListener('change', cargarLicenciasMasivas);
  $('licenciaModelosMasivos').addEventListener('change', () => { ajustarLicenciaNuevaMasiva(); ajustarDisciplinaMasiva(); });
  $('disciplinaModelosMasivos').addEventListener('change', ajustarDisciplinaMasiva);
  $('btnSugerirCodigo').addEventListener('click', sugerir);
  $('btnActualizarMaestros').addEventListener('click', actualizarMaestrosDesdePresea);
  $('btnEnviarMaestros').addEventListener('click', enviar);
  $('btnPrevisualizarModelos').addEventListener('click', previsualizarModelosMasivos);
  $('btnDescargarTemplateModelos').addEventListener('click', descargarTemplateModelos);
  $('btnDescargarVistaPreviaModelos').addEventListener('click', descargarVistaPreviaModelos);
  $('tablaVistaPreviaModelos').addEventListener('input', actualizarNombreModeloVistaPrevia);
  $('btnConfirmarModelosMasivos').addEventListener('click', confirmarModelosMasivos);
  $('btnConfirmarSolicitudMaestro').addEventListener('click', confirmarSolicitudMaestro);
  $('buscarSolicitudMaestro').addEventListener('input', pintarSolicitudesMaestros);
  $('filtrosSolicitudesMaestros').addEventListener('change', pintarSolicitudesMaestros);
  $('limpiarFiltrosSolicitudes').addEventListener('click', () => {
    $('buscarSolicitudMaestro').value = '';
    for (const selector of $('filtrosSolicitudesMaestros').querySelectorAll('select')) selector.value = '';
    pintarSolicitudesMaestros();
  });
  $('tablaAltasMaestros').addEventListener('click', evento => {
    gestionarNombreModelo(evento);
    eliminarSolicitudMaestro(evento);
    manejarSeleccionIdsMaestros(evento);
  });
  $('formAltaMaestro').addEventListener('submit', guardar);
  window.addEventListener('app:empresa-cambiada', event => {
    solicitudesMaestros = [];
    $('limpiarFiltrosSolicitudes').click();
    seleccionBajaMultiple.clear();
    event.preventDefault();
    if (!$('panelDestinos').classList.contains('d-none')) {
      $('formDestino').reset();
      $('tablaDestinos').replaceChildren();
      $('buscarDestinos').value = '';
      filtrarDestinos();
      alerta('');
      $('alertaAltasMaestros').classList.add('d-none');
      cambiarPanelMaestros('altas');
    }
    limpiarAvisoEmpresa();
    vistaPreviaModelos = [];
    consultaMaestros = [];
    paginaConsultaMaestros = 1;
    $('panelVistaPreviaModelos').classList.add('d-none');
    $('archivoModelosMasivos').value = '';
    aplicarPermisosPantallaMaestros()
      .then(() => Promise.all([
        cargarCatalogosModelo(),
        cargar(),
        cargarReglasEan(),
        $('panelConsultaMaestros').classList.contains('d-none') ? Promise.resolve() : cargarConsultaMaestros()
      ]))
      .catch(e => alerta(e.message, 'danger'));
  });
  window.addEventListener('app:datos-actualizar', cargar);
  ajustarCampos();
  await aplicarPermisosPantallaMaestros();
  if (await esperarEmpresaActiva()) {
    limpiarAvisoEmpresa();
    await cargarCatalogosModelo();
    await cargar();
    await cargarReglasEan();
    if (!$('panelConsultaMaestros').classList.contains('d-none')) await cargarConsultaMaestros();
  }
  else alerta('Debe seleccionar una empresa desde la barra superior.', 'danger');
}
