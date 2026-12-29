let altasCargadas = [];
let idsAltasFiltradas = [];
let vistaAltas =
  sessionStorage.getItem('altas.vista') === 'tabla'
    ? 'tabla'
    : 'tarjetas';
let modalProductosAlta = null;
let modalReordenAlta = null;
let paginaAltas = 1;
const ALTAS_POR_PAGINA = 20;
const filtrosMultiplesAltas = {
  ano: new Set(),
  temporada: new Set(),
  rubro: new Set(),
  licencia: new Set(),
  ean: new Set(),
  fotos: new Set()
};

document.addEventListener('DOMContentLoaded', iniciarPantallaAltas);
document.addEventListener('DOMContentLoaded', () => {
  const panel = document.getElementById('dialogoVariantesExcel');
  const form = document.getElementById('formVariantesExcel');
  const confirmar = document.getElementById('confirmarVariantesExcel');
  const salida = document.getElementById('resultadoVariantesExcel');
  let vista;
  function limpiar() {
    vista = null;
    confirmar.disabled = true;
    salida.replaceChildren();
  }
  document.getElementById('abrirVariantesExcel').onclick = () => {
    form.reset();
    limpiar();
    panel.showModal();
  };
  document.getElementById('cerrarVariantesExcel').onclick = () => panel.close();
  form.onchange = limpiar;
  window.addEventListener('app:empresa-cambiada', limpiar);
  async function enviar(importacion, guardar) {
    const botones = [...form.elements];
    botones.forEach(b => { b.disabled = true; });
    vista = null;
    salida.textContent = guardar ? 'Creando borradores…' : 'Revisando el Excel…';
    try {
      const respuesta = await fetch('/api/altas/variantes-excel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-id-empresa': String(importacion.empresa) },
        body: JSON.stringify({ archivoBase64: await archivoComoBase64(importacion.archivo), confirmar: guardar })
      });
      const { datos, mensaje } = await respuesta.json();
      if (!respuesta.ok) throw new Error(mensaje);
      salida.replaceChildren();
      for (const grupo of datos.grupos) {
        const bloque = document.createElement('details');
        const titulo = document.createElement('summary');
        titulo.textContent = [grupo.marca, grupo.rubro, grupo.cabecera.codigoAno, grupo.temporada, grupo.licencia, grupo.codigoAlta, grupo.error].filter(Boolean).join(' · ');
        bloque.append(titulo);
        for (const fila of grupo.filas) {
          for (const p of fila.productos) {
            const linea = document.createElement('div');
            linea.textContent = `Fila ${fila.numero} · ${p.codigo} · ${p.detalle} · ${p.estado === 'EXISTE_ERP' ? 'Ya existe en Presea' : 'Nuevo'}`;
            bloque.append(linea);
          }
        }
        salida.append(bloque);
      }
      for (const fila of datos.rechazadas) {
        const error = document.createElement('div');
        error.textContent = `Fila ${fila.numero} · ${fila.codigoAlfaOrigen} · ${fila.motivo}`;
        salida.append(error);
      }
      if (!datos.grupos.length && !datos.rechazadas.length) salida.textContent = 'El archivo no contiene filas.';
      if (!guardar && datos.grupos.length) vista = importacion;
      if (guardar) await cargarAltas();
    } catch (e) { salida.textContent = e.message; }
    finally {
      botones.forEach(b => { b.disabled = false; });
      confirmar.disabled = !vista;
    }
  }
  form.onsubmit = e => {
    e.preventDefault();
    const empresa = obtenerEmpresaActivaAltas();
    if (!empresa) { salida.textContent = 'Seleccioná una empresa.'; return; }
    enviar({ empresa, archivo: form.elements.archivo.files[0] }, false);
  };
  confirmar.onclick = () => {
    if (vista && vista.empresa === obtenerEmpresaActivaAltas()) enviar(vista, true);
  };
});

const seleccionLote = new Set();

function selectorLote(id, estado) {
  if (estado !== 'VALIDADO') return '';
  return `<label data-requiere-crear-alta class="small mt-1"><input type="checkbox"
    class="form-check-input me-1" data-alta-lote="${escapar(id)}"
    ${seleccionLote.has(Number(id)) ? 'checked' : ''}>Seleccionar</label>`;
}

function actualizarSelectorLote() {
  const boton = document.getElementById('exportarLote');
  boton.textContent = 'Exportar seleccionadas a Presea (' + seleccionLote.size + ')';
  boton.disabled = !seleccionLote.size;
  document.querySelectorAll('[data-alta-lote]').forEach(input => {
    input.checked = seleccionLote.has(Number(input.dataset.altaLote));
  });
}

document.getElementById('tiposReporteAltas')?.addEventListener('click', async evento => {
  const boton = evento.target.closest('[data-reporte-altas]');
  if (!boton || boton.disabled) return;
  const empresa = obtenerEmpresaActivaAltas();
  const ids = seleccionLote.size ? [...seleccionLote] : idsAltasFiltradas;
  if (!empresa || !ids.length) {
    mostrarAlerta('No hay altas para generar el reporte.', 'warning');
    return;
  }
  boton.disabled = true;
  try {
    const respuesta = await fetch('/api/altas/reportes/compra', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-id-empresa': String(empresa) },
      body: JSON.stringify({ ids, tipo: boton.dataset.reporteAltas }),
    });
    if (!respuesta.ok) {
      const error = await respuesta.json().catch(() => null);
      throw new Error(error?.mensaje || 'No se pudo generar el reporte.');
    }
    if (empresa !== obtenerEmpresaActivaAltas()) return;
    const url = URL.createObjectURL(await respuesta.blob());
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = respuesta.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/)?.[1] || 'REPORTE_ALTAS.xlsx';
    enlace.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) {
    mostrarAlerta(error.message, 'danger');
  } finally {
    boton.disabled = false;
  }
});

async function consultarLote(ids, empresa, firma) {
  const respuesta = await fetch('/api/altas/exportacion/lote', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-id-empresa': String(empresa) },
    body: JSON.stringify({ ids, firma })
  });
  const data = await respuesta.json();
  if (!respuesta.ok || !data.ok) throw new Error(data.mensaje || 'No se pudo procesar el lote.');
  return data.resultado;
}

function mostrarDestinosLote(resumen) {
  document.getElementById('destinosLote').innerHTML = resumen.map(grupo => `
    <section class="border rounded p-3 mb-2">
      <strong>${escapar(grupo.destino)}</strong>
      <div class="small my-2">${grupo.altas.map(alta => escapar(alta.codigo)).join(' · ')}</div>
      ${grupo.archivos.map(archivo => `<div class="d-flex justify-content-between gap-3 small">
        <span>${escapar(archivo.nombre)}</span><span>${archivo.cantidad} registros</span></div>`).join('')}
      ${grupo.error ? `<div class="text-danger mt-2">${escapar(grupo.error)}</div>` :
        grupo.enviado ? '<div class="text-success mt-2">Enviado · Pendiente de confirmación en Presea</div>' : ''}
    </section>`).join('');
}

async function revisarLote() {
  const ids = [...seleccionLote];
  const empresa = obtenerEmpresaActivaAltas();
  const boton = document.getElementById('exportarLote');
  const dialogo = document.getElementById('resumenLote');
  const enviar = document.getElementById('confirmarLote');
  const cerrar = document.getElementById('cerrarLote');
  boton.disabled = true;
  try {
    const preview = await consultarLote(ids, empresa);
    if (empresa !== obtenerEmpresaActivaAltas()) return;
    mostrarDestinosLote(preview.resumen);
    cerrar.textContent = 'Cancelar';
    cerrar.onclick = () => dialogo.close();
    enviar.hidden = false;
    enviar.disabled = false;
    enviar.onclick = async () => {
      if (empresa !== obtenerEmpresaActivaAltas() || enviar.disabled) return;
      enviar.disabled = true;
      enviar.textContent = 'Enviando…';
      cerrar.disabled = true;
      dialogo.oncancel = event => event.preventDefault();
      try {
        const resultado = await consultarLote(ids, empresa, preview.firma);
        mostrarDestinosLote(resultado.resumen);
        for (const grupo of resultado.resumen) {
          if (grupo.enviado) grupo.altas.forEach(alta => seleccionLote.delete(Number(alta.id)));
        }
        await cargarAltas();
      } catch (error) {
        document.getElementById('destinosLote').textContent = error.message;
      } finally {
        enviar.hidden = true;
        enviar.textContent = 'Enviar DBI a Presea';
        cerrar.disabled = false;
        cerrar.textContent = 'Cerrar';
        dialogo.oncancel = null;
        actualizarSelectorLote();
      }
    };
    dialogo.showModal();
  } catch (error) {
    mostrarAlerta(error.message, 'warning');
  } finally {
    actualizarSelectorLote();
  }
}

async function iniciarPantallaAltas() {
  document.getElementById('exportarLote').addEventListener('click', revisarLote);
  document.addEventListener('change', event => {
    const input = event.target.closest('[data-alta-lote]');
    if (!input) return;
    const id = Number(input.dataset.altaLote);
    if (input.checked) seleccionLote.add(id);
    else seleccionLote.delete(id);
    actualizarSelectorLote();
  });
  window.addEventListener(
    'app:empresa-cambiada',
    actualizarEmpresaAltas
  );
  window.addEventListener('app:datos-actualizar', cargarAltas);

  document
    .getElementById('btnActualizarAltas')
    .addEventListener('click', cargarAltas);

  document.getElementById('btnImportarReorden')?.addEventListener('click', abrirImportadorReorden);
  document.getElementById('btnDescargarTemplateReorden')?.addEventListener('click', descargarTemplateReorden);
  document.getElementById('btnSimularReordenAlta')?.addEventListener('click', simularReordenAlta);
  document.getElementById('btnConfirmarReordenAlta')?.addEventListener('click', confirmarReordenAlta);
  document.getElementById('tipoProductoReordenAlta')?.addEventListener('change', () => {
    document.getElementById('btnConfirmarReordenAlta').classList.add('d-none');
    const preview = document.getElementById('previewReordenAlta');
    preview.replaceChildren();
    preview.classList.add('d-none');
  });

  document
    .getElementById('buscarAlta')
    .addEventListener('input', cambiarFiltrosAltas);

  document
    .getElementById('filtroEstadoAlta')
    .addEventListener('change', cambiarFiltrosAltas);

  document.getElementById('paginacionAltas')?.addEventListener('click', cambiarPaginaAltas);

  document.getElementById('btnLimpiarFiltrosAltas')?.addEventListener('click', limpiarFiltrosAltas);

  document
    .getElementById('mostrarAnuladasAlta')
    .addEventListener('change', cambiarVisibilidadAnuladasAlta);

  document
    .getElementById('btnVistaTarjetasAltas')
    .addEventListener('click', () => aplicarVistaAltas('tarjetas'));

  document
    .getElementById('btnVistaTablaAltas')
    .addEventListener('click', () => aplicarVistaAltas('tabla'));

  document.addEventListener('click', event => {
    const botonRecuperarImagenes = event.target.closest('[data-recuperar-imagenes-alta]');
    if (botonRecuperarImagenes) {
      event.preventDefault();
      recuperarImagenesHistoricasAlta(botonRecuperarImagenes);
      return;
    }
    const botonActualizar = event.target.closest('[data-actualizar-erp-alta]');
    if (botonActualizar) {
      event.preventDefault();
      actualizarErpAltaDesdeTarjeta(botonActualizar);
      return;
    }
    const botonFotos = event.target.closest('[data-enviar-fotos-alta]');
    if (botonFotos) {
      event.preventDefault();
      enviarFotosAltaDesdeTarjeta(botonFotos);
      return;
    }
    const boton = event.target.closest('[data-ver-productos-alta]');
    if (!boton) return;
    event.preventDefault();
    mostrarProductosAlta(Number(boton.dataset.verProductosAlta));
  });

  mostrarMensajeGuardado();
  aplicarVistaAltas(vistaAltas);
  await cargarAltas();
}

function abrirImportadorReorden() {
  const elemento = document.getElementById('modalReordenAlta');
  if (!modalReordenAlta) modalReordenAlta = new bootstrap.Modal(elemento);
  document.getElementById('estadoReordenAlta').innerHTML = '';
  document.getElementById('previewReordenAlta').classList.add('d-none');
  document.getElementById('btnConfirmarReordenAlta').classList.add('d-none');
  modalReordenAlta.show();
}

function archivoComoBase64(archivo) {
  return new Promise((resolve, reject) => {
    const lector = new FileReader();
    lector.onload = () => resolve(String(lector.result || '').split(',').pop());
    lector.onerror = () => reject(new Error('No se pudo leer el archivo seleccionado.'));
    lector.readAsDataURL(archivo);
  });
}

async function descargarTemplateReorden() {
  const boton = document.getElementById('btnDescargarTemplateReorden');
  const estado = document.getElementById('estadoReordenAlta');
  const textoOriginal = boton?.textContent || 'Descargar template';
  try {
    const idEmpresa = obtenerEmpresaActivaAltas();
    if (!idEmpresa) throw new Error('Debe seleccionar una empresa desde la barra superior.');
    boton.disabled = true;
    boton.textContent = 'Preparando...';
    const response = await fetch('/api/altas/reorden/template', {
      headers: { 'x-id-empresa': String(idEmpresa) }
    });
    if (!response.ok) {
      let mensaje = `Error HTTP ${response.status}`;
      try { mensaje = (await response.json())?.mensaje || mensaje; } catch {}
      throw new Error(mensaje);
    }
    const blob = await response.blob();
    const disposicion = response.headers.get('Content-Disposition') || '';
    const coincidencia = disposicion.match(/filename="?([^";]+)"?/i);
    const enlace = document.createElement('a');
    enlace.href = URL.createObjectURL(blob);
    enlace.download = coincidencia?.[1] || 'IMPORTAR_REORDER_TEMPLATE.xlsx';
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
    setTimeout(() => URL.revokeObjectURL(enlace.href), 1500);
    estado.innerHTML = '<div class="alert alert-success mb-0">Template descargado correctamente.</div>';
  } catch (error) {
    estado.innerHTML = `<div class="alert alert-danger mb-0">${escaparHtml(error.message)}</div>`;
  } finally {
    boton.disabled = false;
    boton.textContent = textoOriginal;
  }
}

async function simularReordenAlta() {
  const tipoProducto = document.getElementById('tipoProductoReordenAlta').value;
  const archivo = document.getElementById('archivoReordenAlta')?.files?.[0];
  const boton = document.getElementById('btnSimularReordenAlta');
  const estado = document.getElementById('estadoReordenAlta');
  const preview = document.getElementById('previewReordenAlta');
  if (!archivo) {
    estado.innerHTML = '<div class="alert alert-warning mb-0">Seleccioná un archivo.</div>';
    return;
  }
  try {
    boton.disabled = true;
    boton.textContent = 'Analizando...';
    estado.innerHTML = '<div class="text-secondary">Leyendo archivo y consultando los maestros...</div>';
    preview.classList.add('d-none');
    const response = await fetch('/api/altas/reorden/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-id-empresa': String(obtenerEmpresaActivaAltas()) },
      body: JSON.stringify({ nombreArchivo: archivo.name, archivoBase64: await archivoComoBase64(archivo), tipoProducto })
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.mensaje || `Error HTTP ${response.status}.`);
    if (document.getElementById('tipoProductoReordenAlta').value !== tipoProducto) return;
    estado.innerHTML = '<div class="alert alert-success mb-0">Simulación terminada. No se guardaron Altas.</div>';
    pintarPreviewReorden(data.resultado);
  } catch (error) {
    estado.innerHTML = `<div class="alert alert-danger mb-0">${escapar(error.message)}</div>`;
  } finally {
    boton.disabled = false;
    boton.textContent = 'Analizar archivo';
  }
}

async function confirmarReordenAlta() {
  const tipoProducto = document.getElementById('tipoProductoReordenAlta').value;
  const archivo = document.getElementById('archivoReordenAlta')?.files?.[0];
  const boton = document.getElementById('btnConfirmarReordenAlta');
  const estado = document.getElementById('estadoReordenAlta');
  if (!archivo) return;
  if (!window.confirm('Se crearán borradores con los productos válidos. ¿Continuar?')) return;
  try {
    boton.disabled = true;
    boton.textContent = 'Creando borradores...';
    const response = await fetch('/api/altas/reorden/confirmar', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'x-id-empresa': String(obtenerEmpresaActivaAltas()) },
      body: JSON.stringify({ nombreArchivo: archivo.name, archivoBase64: await archivoComoBase64(archivo), tipoProducto })
    });
    const data = await response.json().catch(() => null);
    if (!response.ok) throw new Error(data?.mensaje || `Error HTTP ${response.status}.`);
    const resultado = data.resultado;
    const tipo = tipoProducto === 'PAR_SUELTO' ? 'sueltos' : 'módulos';
    estado.innerHTML = `<div class="alert ${resultado.resumen.modulosRechazados ? 'alert-warning' : 'alert-success'} mb-0"><strong>${resultado.resumen.altasCreadas} borrador(es) creados</strong> con ${resultado.resumen.modulosIncluidos} ${tipo}. ${resultado.resumen.modulosRechazados} quedaron pendientes.${resultado.resumen.altasFallidas ? ` ${resultado.resumen.altasFallidas} grupo(s) no pudieron crearse.` : ''}</div>`;
    document.getElementById('previewReordenAlta').innerHTML = `
      <h3 class="h6">Borradores creados</h3>
      <div class="list-group">${resultado.altas.map(alta => `<a class="list-group-item list-group-item-action d-flex justify-content-between" href="/altas/${alta.idAlta}/productos"><span><strong>${escapar(alta.codigoAlta)}</strong><br><small>${alta.cantidadModulos} ${tipo} · ${alta.cantidadDetalles} productos · ${alta.imagenesRecuperadas || 0} imágenes recuperadas · ${alta.imagenesPendientes || 0} pendientes${alta.errorImagenes ? ` · Error de imágenes: ${escapar(alta.errorImagenes)}` : ''}</small></span><span class="badge text-bg-warning align-self-center">${escapar(alta.estado || 'BORRADOR')}</span></a>`).join('')}</div>
      ${(resultado.fallidas || []).length ? `<h3 class="h6 mt-3 text-danger">Grupos no creados</h3><ul class="small">${resultado.fallidas.map(item => `<li>${escapar(item.codigoAno)}/${escapar(item.codigoTemporada)} (${item.cantidadModulos} ${tipo}): ${escapar(item.motivo)}</li>`).join('')}</ul>` : ''}
      ${(resultado.rechazados || []).length ? `<h3 class="h6 mt-3 text-danger">Productos pendientes</h3><ul class="small">${resultado.rechazados.map(item => `<li>Fila ${escapar(item.numeroFila)} · <strong>${escapar(item.codigoAlfa)}</strong> · ${item.motivos.map(escapar).join(', ')}</li>`).join('')}</ul>` : ''}`;
    boton.classList.add('d-none');
    await cargarAltas();
  } catch (error) {
    estado.innerHTML = `<div class="alert alert-danger mb-0">${escapar(error.message)}</div>`;
  } finally {
    boton.disabled = false;
    boton.textContent = 'Crear borradores válidos';
  }
}

function pintarPreviewReorden(resultado) {
  const contenedor = document.getElementById('previewReordenAlta');
  const r = resultado.resumen || {};
  const sueltos = resultado.tipoProducto === 'PAR_SUELTO';
  const tipo = sueltos ? 'sueltos' : 'módulos';
  const metricas = [
    ['Filas', r.filasArchivo], [sueltos ? 'Sueltos únicos' : 'Módulos únicos', r.modulosUnicos], ['Duplicadas', r.filasDuplicadas],
    [sueltos ? 'Códigos reconocidos' : 'Con relación', r.modulosEncontrados], [sueltos ? 'Códigos rechazados' : 'Códigos rechazados', r.modulosSinRelacion], ['Con atributos observados', r.modulosSinAtributos], ['Altas propuestas', r.altasPropuestas],
    ['Productos existentes', r.productosExistentes], ['A reemitir', r.productosAReemitir]
  ];
  const tarjetas = (resultado.altas || []).map(alta => `
    <div class="card mb-2"><div class="card-body py-3">
      <div class="d-flex flex-wrap justify-content-between gap-2">
        <div><strong>${escapar(alta.marca)} · ${escapar(alta.rubro)}</strong><div class="small text-secondary">${escapar(alta.ano)} · ${escapar(alta.temporada)} · ${escapar(alta.licencia)}</div></div>
        <span class="badge text-bg-light border">${alta.cantidadModulos} ${tipo}</span>
      </div>
      <div class="small mt-2">${alta.cantidadPrimeras} primeras · ${alta.cantidadSegundas} segundas deducidas · ${alta.productosExistentes} existentes · <strong>${alta.productosAReemitir} a reemitir</strong></div>
      <div class="small text-secondary mt-1">Proveedores: ${(alta.proveedores || []).map(p => `${escapar(p.codigo || '?')} ${escapar(p.detalle)} (${p.modulos})`).join(' · ') || 'Sin informar'}</div>
      ${alta.cantidadModulosSinAtributos ? `<div class="small text-danger mt-1">${alta.cantidadModulosSinAtributos} producto(s) con observaciones de grupo, subgrupo o línea</div>` : '<div class="small text-success mt-1">Atributos comerciales completos</div>'}
      ${alta.excepciones ? `<div class="small text-info mt-1">${alta.excepciones} relación(es) histórica(s) especial(es) conservadas desde TBL_RELACION.TXT</div>` : ''}
    </div></div>`).join('');
  const errores = (resultado.errores || []).map(e => `<li>Fila ${e.fila}: <strong>${escapar(e.codigoAlfa)}</strong> — ${escapar(e.mensaje)}</li>`).join('');
  const advertencias = (resultado.advertencias || []).slice(0, 50).map(m => `<li>${escapar(m)}</li>`).join('');
  const sinAtributos = (resultado.altas || []).flatMap(alta => (alta.detalleAtributosFaltantes || []).map(item =>
    `<li>Fila ${escapar(item.fila)} · <strong>${escapar(item.codigoAlfa)}</strong> · ${escapar(alta.ano)} / ${escapar(alta.temporada)} / ${escapar(alta.marca)}<br>
    <span class="text-danger">${item.productoEnMaestro ? 'Atributos observados' : 'Código no encontrado en el maestro sincronizado. Campos requeridos'}: ${item.camposFaltantes.map(escapar).join(', ')}</span></li>`
  )).join('');
  contenedor.innerHTML = `
    <div class="row g-2 mb-3">${metricas.map(([etiqueta, valor]) => `<div class="col-6 col-md-3"><div class="border rounded p-2 h-100"><div class="small text-secondary">${etiqueta}</div><div class="h5 mb-0">${Number(valor || 0).toLocaleString('es-AR')}</div></div></div>`).join('')}</div>
    <h3 class="h6">Altas propuestas</h3>${tarjetas || '<div class="text-secondary">No hay Altas para proponer.</div>'}
    ${errores ? `<details class="mt-3"><summary class="text-danger fw-semibold">${sueltos ? 'Códigos rechazados' : 'Códigos rechazados'} (${resultado.errores.length})</summary><ul class="small mt-2">${errores}</ul></details>` : ''}
    ${sinAtributos ? `<details class="mt-2" open><summary class="text-danger fw-semibold">Productos pendientes de atributos (${r.modulosSinAtributos})</summary><p class="small mt-2 mb-1">Completá los campos indicados en el maestro de productos de la empresa, sincronizalo y volvé a analizar el archivo.</p><ul class="small mb-0">${sinAtributos}</ul></details>` : ''}
    ${advertencias ? `<details class="mt-2"><summary class="text-warning fw-semibold">Advertencias (${resultado.advertencias.length})</summary><ul class="small mt-2">${advertencias}</ul></details>` : ''}`;
  contenedor.classList.remove('d-none');
  const generables = Number(r.modulosUnicos || 0) - Number(r.modulosSinRelacion || 0) - Number(r.modulosSinAtributos || 0);
  document.getElementById('btnConfirmarReordenAlta')?.classList.toggle('d-none', generables <= 0);
}

function actualizarEmpresaAltas(event) {
  seleccionLote.clear();
  actualizarSelectorLote();
  event.preventDefault();

  altasCargadas = [];
  paginaAltas = 1;
  pintarContadores();
  pintarAltasFiltradas();
  cargarAltas();
}

async function cargarAltas() {
  ocultarAlerta();

  const btn =
    document.getElementById('btnActualizarAltas');

  try {
    btn.disabled = true;
    btn.textContent = 'Actualizando...';

    const idEmpresa =
      obtenerEmpresaActivaAltas();

    if (!idEmpresa) {
      throw new Error(
        'Debe seleccionar una empresa desde la barra superior.'
      );
    }

    const response =
      await fetch(
        '/api/altas',
        {
          headers: {
            Accept: 'application/json',
            'x-id-empresa': String(idEmpresa)
          }
        }
      );

    let data = null;

    try {
      data = await response.json();
    } catch {}

    if (!response.ok) {
      throw new Error(
        data?.mensaje ||
        `Error HTTP ${response.status}.`
      );
    }

    altasCargadas =
      normalizarListaAltas(data);

    const validas = new Set(altasCargadas.filter(alta => (alta.ESTADO ?? alta.estado) === 'VALIDADO')
      .map(alta => Number(alta.ID_ALTA ?? alta.idAlta)));
    for (const id of seleccionLote) if (!validas.has(id)) seleccionLote.delete(id);
    actualizarSelectorLote();
    completarFiltrosAltas();
    pintarContadores();
    pintarAltasFiltradas();

  } catch (error) {
    mostrarAlerta(
      error.message,
      'danger'
    );
  } finally {
    btn.disabled = false;
    btn.textContent = 'Actualizar';
  }
}

function obtenerEmpresaActivaAltas() {
  const idEmpresa =
    Number(
      sessionStorage.getItem(
        'app.idEmpresa'
      ) ||
      sessionStorage.getItem(
        'pedidos.idEmpresa'
      )
    );

  return Number.isInteger(idEmpresa) &&
    idEmpresa > 0
    ? idEmpresa
    : null;
}

function normalizarListaAltas(data) {
  if (Array.isArray(data)) return data;

  if (Array.isArray(data?.resultado)) {
    return data.resultado;
  }

  if (Array.isArray(data?.datos)) {
    return data.datos;
  }

  if (Array.isArray(data?.data)) {
    return data.data;
  }

  if (Array.isArray(data?.resultado?.altas)) {
    return data.resultado.altas;
  }

  return [];
}

function pintarContadores() {
  const estado = item =>
    String(
      item.ESTADO ||
      item.estado ||
      ''
    ).toUpperCase();

  const borradores =
    altasCargadas.filter(
      item => estado(item) === 'BORRADOR'
    ).length;

  const validados =
    altasCargadas.filter(
      item => estado(item) === 'VALIDADO'
    ).length;

  const exportados =
    altasCargadas.filter(
      item =>
        [
          'EXPORTADO',
          'PARCIAL_ERP',
          'GENERADO_OK_EN_ERP'
        ].includes(estado(item))
    ).length;

  setTexto(
    'contadorBorradores',
    borradores
  );

  setTexto(
    'contadorValidados',
    validados
  );

  setTexto(
    'contadorExportados',
    exportados
  );

  setTexto(
    'contadorTotal',
    altasCargadas.length
  );
}

function pintarAltasFiltradas() {
  const texto =
    document
      .getElementById('buscarAlta')
      .value
      .trim()
      .toUpperCase();

  const idExplicito = texto.match(/^(?:ID\s*:?\s*|#\s*)(\d+)$/)?.[1];
  const idNumerico = /^\d+$/.test(texto) ? texto : null;
  const idBuscado = idExplicito || (idNumerico && altasCargadas.some(
    alta => String(alta.ID_ALTA) === idNumerico
  ) ? idNumerico : null);

  const estadoFiltro =
    document
      .getElementById('filtroEstadoAlta')
      .value
      .trim()
      .toUpperCase();


  const mostrarAnuladas =
    document
      .getElementById('mostrarAnuladasAlta')
      ?.checked === true;

  const filtradas =
    altasCargadas.filter(item => {
      const estado =
        String(
          item.ESTADO ||
          item.estado ||
          ''
        ).toUpperCase();

      if (
        estado === 'ANULADO' &&
        !mostrarAnuladas
      ) {
        return false;
      }

      if (
        estadoFiltro &&
        estado !== estadoFiltro
      ) {
        return false;
      }

      if (filtrosMultiplesAltas.ano.size && !filtrosMultiplesAltas.ano.has(normalizarFiltroAlta(item.CODIGO_ANO))) return false;
      if (filtrosMultiplesAltas.temporada.size && !filtrosMultiplesAltas.temporada.has(normalizarFiltroAlta(item.CODIGO_TEMPORADA))) return false;
      if (filtrosMultiplesAltas.rubro.size && !filtrosMultiplesAltas.rubro.has(normalizarFiltroAlta(item.CODIGO_RUBRO))) return false;
      const licencia = normalizarFiltroAlta(normalizarLicenciaAlta(item) || 'SIN LICENCIA');
      if (filtrosMultiplesAltas.licencia.size && !filtrosMultiplesAltas.licencia.has(licencia)) return false;
      if (filtrosMultiplesAltas.ean.size && !filtrosMultiplesAltas.ean.has(estadoEanAlta(item))) return false;
      if (filtrosMultiplesAltas.fotos.size && !filtrosMultiplesAltas.fotos.has(estadoFotosAlta(item))) return false;

      if (!texto) {
        return true;
      }

      if (idBuscado) return String(item.ID_ALTA) === idBuscado;

      const bolsa = [
        item.CODIGO_ALTA,
        item.DETALLE_MARCA,
        item.DETALLE_RUBRO,
        item.TIPO_PRODUCTO,
        item.CODIGO_ANO,
        item.DETALLE_TEMPORADA,
        item.CODIGO_TEMPORADA,
        item.LICENCIA_ALTA,
        item.LICENCIA,
        item.USUARIO_CREACION,
        item.PRODUCTOS_BUSQUEDA,
        item.productosBusqueda
      ]
        .filter(Boolean)
        .join(' ')
        .toUpperCase();

      return bolsa.includes(texto);
    });

  idsAltasFiltradas = filtradas.map(alta => Number(alta.ID_ALTA));
  const totalPaginas = Math.max(1, Math.ceil(filtradas.length / ALTAS_POR_PAGINA));
  paginaAltas = Math.min(Math.max(1, paginaAltas), totalPaginas);
  const desdeIndice = (paginaAltas - 1) * ALTAS_POR_PAGINA;
  const pagina = filtradas.slice(desdeIndice, desdeIndice + ALTAS_POR_PAGINA);
  pintarTarjetasAltas(pagina);
  pintarTablaAltas(pagina);
  pintarPaginacionAltas(filtradas.length, totalPaginas);
}

function cambiarFiltrosAltas() {
  paginaAltas = 1;
  pintarAltasFiltradas();
}

function cambiarPaginaAltas(event) {
  const boton = event.target.closest('[data-altas-page]');
  if (!boton || boton.disabled) return;
  paginaAltas = Number(boton.dataset.altasPage) || 1;
  pintarAltasFiltradas();
  document.querySelector('.altas-list-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function pintarPaginacionAltas(total, totalPaginas) {
  const contenedor = document.getElementById('paginacionAltas');
  if (!contenedor) return;
  contenedor.classList.toggle('d-none', totalPaginas <= 1);
  if (totalPaginas <= 1) {
    contenedor.innerHTML = '';
    return;
  }
  contenedor.innerHTML = `<span class="text-secondary">${total} Altas</span><div class="btn-group" role="group" aria-label="Cambiar página de Altas"><button class="btn btn-outline-secondary" type="button" data-altas-page="${paginaAltas - 1}" ${paginaAltas === 1 ? 'disabled' : ''}>Anterior</button><span class="btn btn-light disabled">Página ${paginaAltas} de ${totalPaginas}</span><button class="btn btn-outline-secondary" type="button" data-altas-page="${paginaAltas + 1}" ${paginaAltas === totalPaginas ? 'disabled' : ''}>Siguiente</button></div>`;
}

function normalizarFiltroAlta(valor) {
  return String(valor ?? '').trim().toUpperCase();
}

function completarFiltrosAltas() {
  poblarFiltroAlta('ano', 'opcionesFiltroAnoAlta', 'btnFiltroAnoAlta', 'Todos los años', 'Año', altasCargadas.map(alta => ({
    valor: alta.CODIGO_ANO,
    etiqueta: alta.CODIGO_ANO
  })));
  poblarFiltroAlta('temporada', 'opcionesFiltroTemporadaAlta', 'btnFiltroTemporadaAlta', 'Todas las temporadas', 'Temporada', altasCargadas.map(alta => ({
    valor: alta.CODIGO_TEMPORADA,
    etiqueta: alta.DETALLE_TEMPORADA || alta.CODIGO_TEMPORADA
  })));
  poblarFiltroAlta('rubro', 'opcionesFiltroRubroAlta', 'btnFiltroRubroAlta', 'Todos los rubros', 'Rubro', altasCargadas.map(alta => ({
    valor: alta.CODIGO_RUBRO,
    etiqueta: alta.DETALLE_RUBRO || alta.CODIGO_RUBRO
  })));
  poblarFiltroAlta('licencia', 'opcionesFiltroLicenciaAlta', 'btnFiltroLicenciaAlta', 'Todas las licencias', 'Licencia', altasCargadas.map(alta => ({
    valor: normalizarLicenciaAlta(alta) || 'SIN LICENCIA',
    etiqueta: normalizarLicenciaAlta(alta) || 'SIN LICENCIA'
  })));
  poblarFiltroAlta('ean', 'opcionesFiltroEanAlta', 'btnFiltroEanAlta', 'Todos los EAN', 'EAN', altasCargadas.map(alta => ({
    valor: estadoEanAlta(alta),
    etiqueta: etiquetaEstadoEanAlta(estadoEanAlta(alta))
  })));
  poblarFiltroAlta('fotos', 'opcionesFiltroFotosAlta', 'btnFiltroFotosAlta', 'Todas las fotos', 'Fotos', altasCargadas.map(alta => ({
    valor: estadoFotosAlta(alta),
    etiqueta: estadoFotosAlta(alta) === 'FOTOS_EN_PRESEA' ? 'Fotos en Presea' : 'Fotos pendientes'
  })));
}

function estadoFotosAlta(alta) {
  return alta.FOTOS_EN_PRESEA === true || Number(alta.FOTOS_EN_PRESEA) === 1
    ? 'FOTOS_EN_PRESEA'
    : 'FOTOS_PENDIENTES';
}

function estadoEanAlta(alta) {
  const evaluados = Number(alta.CANTIDAD_EAN_EVALUADOS || 0);
  const requeridos = Number(alta.CANTIDAD_EAN_REQUERIDOS || 0);
  const definitivos = Number(alta.CANTIDAD_EAN_DEFINITIVOS || 0);
  if (evaluados <= 0) return 'SIN_DATOS_EAN';
  if (requeridos <= 0) return 'EAN_NO_REQUERIDO';
  if (definitivos >= requeridos) return 'EAN_COMPLETOS';
  if (definitivos > 0) return 'EAN_PARCIALES';
  return 'SIN_EAN';
}

function etiquetaEstadoEanAlta(estado) {
  return ({
    EAN_COMPLETOS: 'EAN completos',
    EAN_PARCIALES: 'EAN parciales',
    SIN_EAN: 'Sin EAN',
    EAN_NO_REQUERIDO: 'EAN no requerido',
    SIN_DATOS_EAN: 'Todavía no evaluado'
  })[estado] || estado;
}

function poblarFiltroAlta(clave, idOpciones, idBoton, opcionTodos, etiquetaCorta, opciones) {
  const contenedor = document.getElementById(idOpciones);
  if (!contenedor) return;
  const unicas = new Map();
  for (const opcion of opciones) {
    const valor = normalizarFiltroAlta(opcion.valor);
    if (valor && !unicas.has(valor)) unicas.set(valor, String(opcion.etiqueta || opcion.valor).trim());
  }
  for (const valor of [...filtrosMultiplesAltas[clave]]) {
    if (!unicas.has(valor)) filtrosMultiplesAltas[clave].delete(valor);
  }
  contenedor.innerHTML = [...unicas.entries()]
      .sort((a, b) => a[1].localeCompare(b[1], 'es', { numeric: true }))
      .map(([valor, etiqueta], indice) => `<label class="altas-multifilter-option"><input class="form-check-input m-0" type="checkbox" value="${escapar(valor)}" data-filtro-multiple="${clave}" ${filtrosMultiplesAltas[clave].has(valor) ? 'checked' : ''}><span>${escapar(etiqueta)}</span></label>`)
      .join('');
  if (!unicas.size) contenedor.innerHTML = '<div class="small text-secondary p-2">Sin opciones disponibles</div>';
  contenedor.querySelectorAll(`[data-filtro-multiple="${clave}"]`).forEach(input => {
    input.addEventListener('change', () => {
      if (input.checked) filtrosMultiplesAltas[clave].add(input.value);
      else filtrosMultiplesAltas[clave].delete(input.value);
      actualizarBotonFiltroAlta(clave, idBoton, opcionTodos, etiquetaCorta);
      cambiarFiltrosAltas();
    });
  });
  actualizarBotonFiltroAlta(clave, idBoton, opcionTodos, etiquetaCorta);
}

function actualizarBotonFiltroAlta(clave, idBoton, opcionTodos, etiquetaCorta) {
  const boton = document.getElementById(idBoton);
  if (!boton) return;
  const cantidad = filtrosMultiplesAltas[clave].size;
  boton.textContent = cantidad ? `${etiquetaCorta}: ${cantidad} seleccionado${cantidad === 1 ? '' : 's'}` : opcionTodos;
  boton.classList.toggle('has-selection', cantidad > 0);
}

function limpiarFiltrosAltas() {
  document.getElementById('buscarAlta').value = '';
  document.getElementById('filtroEstadoAlta').value = '';
  Object.values(filtrosMultiplesAltas).forEach(seleccion => seleccion.clear());
  completarFiltrosAltas();
  cambiarFiltrosAltas();
}

function cambiarVisibilidadAnuladasAlta(event) {
  const mostrar = event.currentTarget.checked;
  const filtro = document.getElementById('filtroEstadoAlta');
  const opcionAnulado = filtro?.querySelector('option[value="ANULADO"]');

  if (opcionAnulado) {
    opcionAnulado.disabled = !mostrar;
  }

  if (!mostrar && filtro?.value === 'ANULADO') {
    filtro.value = '';
  }

  cambiarFiltrosAltas();
}

function aplicarVistaAltas(vista) {
  vistaAltas = vista === 'tabla' ? 'tabla' : 'tarjetas';
  sessionStorage.setItem('altas.vista', vistaAltas);

  const mostrarTarjetas = vistaAltas === 'tarjetas';
  document.getElementById('tarjetasAltas').classList.toggle('d-none', !mostrarTarjetas);
  document.getElementById('vistaTablaAltas').classList.toggle('d-none', mostrarTarjetas);

  const btnTarjetas = document.getElementById('btnVistaTarjetasAltas');
  const btnTabla = document.getElementById('btnVistaTablaAltas');
  btnTarjetas.classList.toggle('is-active', mostrarTarjetas);
  btnTabla.classList.toggle('is-active', !mostrarTarjetas);
  btnTarjetas.setAttribute('aria-pressed', String(mostrarTarjetas));
  btnTabla.setAttribute('aria-pressed', String(!mostrarTarjetas));
}

function pintarTarjetasAltas(filas) {
  const contenedor = document.getElementById('tarjetasAltas');

  if (!filas.length) {
    contenedor.innerHTML = `
      <div class="altas-card-empty">
        <div class="altas-empty-icon">ALT</div>
        <strong>No hay altas para mostrar</strong>
        <span>Probá cambiando la búsqueda o el filtro de estado.</span>
        <a href="/altas/nueva" data-requiere-crear-alta class="btn btn-sm btn-outline-primary mt-2">Crear nueva Alta</a>
      </div>
    `;
    return;
  }

  contenedor.innerHTML = filas.map(alta => {
    const id = alta.ID_ALTA ?? alta.idAlta;
    const estado = String(alta.ESTADO || alta.estado || '-').toUpperCase();
    const cantidad = alta.CANTIDAD_PRODUCTOS ?? alta.cantidadProductos ?? 0;
    const cantidadModulos = alta.CANTIDAD_MODULOS ?? alta.cantidadModulos ?? 0;
    const inhabilitados = Number(alta.CANTIDAD_PRODUCTOS_INHABILITADOS ?? alta.cantidadProductosInhabilitados ?? 0);
    const fotosEnPresea = alta.FOTOS_EN_PRESEA === true || Number(alta.FOTOS_EN_PRESEA) === 1;
    const cantidadFotosPresea = Number(alta.CANTIDAD_FOTOS_PRESEA || 0);
    const eanEvaluados = Number(alta.CANTIDAD_EAN_EVALUADOS || 0);
    const eanRequeridos = Number(alta.CANTIDAD_EAN_REQUERIDOS || 0);
    const eanDefinitivos = Number(alta.CANTIDAD_EAN_DEFINITIVOS || 0);
    const badgeEan = eanEvaluados <= 0
      ? ''
      : eanRequeridos <= 0
        ? '<span class="badge text-bg-secondary" title="Los productos de esta Alta no requieren gestión de EAN">EAN NO REQUERIDO</span>'
        : eanDefinitivos >= eanRequeridos
          ? `<span class="badge text-bg-info" title="${escapar(eanDefinitivos)} de ${escapar(eanRequeridos)} productos con EAN definitivo">EAN COMPLETOS ${escapar(eanDefinitivos)}/${escapar(eanRequeridos)}</span>`
          : eanDefinitivos > 0
            ? `<span class="badge text-bg-warning" title="${escapar(eanDefinitivos)} de ${escapar(eanRequeridos)} productos con EAN definitivo">EAN PARCIALES ${escapar(eanDefinitivos)}/${escapar(eanRequeridos)}</span>`
            : `<span class="badge text-bg-danger" title="Ninguno de los ${escapar(eanRequeridos)} productos tiene EAN definitivo">SIN EAN 0/${escapar(eanRequeridos)}</span>`;
    const temporada = alta.DETALLE_TEMPORADA ?? alta.CODIGO_TEMPORADA ?? '-';
    const motivo = alta.MOTIVO_ANULACION ?? alta.motivoAnulacion ?? 'Sin motivo informado';

    return `
      <article class="alta-summary-card alta-summary-${estado.toLowerCase().replaceAll('_', '-')}">
        <div class="alta-summary-top">
          <div class="alta-summary-title">
            <div class="altas-code">${escapar(alta.CODIGO_ALTA ?? '-')}</div>
            <div class="altas-id">ID ${escapar(id ?? '-')}</div>
            ${selectorLote(id, estado)}
          </div>
          <div class="d-flex flex-column align-items-end gap-1">
            <span class="badge ${claseEstado(estado)}">${escapar(estado)}</span>
            ${fotosEnPresea ? `<span class="badge text-bg-primary" title="${escapar(cantidadFotosPresea)} foto${cantidadFotosPresea === 1 ? '' : 's'} enviada${cantidadFotosPresea === 1 ? '' : 's'} a Presea">FOTOS EN PRESEA</span>` : ''}
            ${badgeEan}
          </div>
        </div>

        <div class="alta-summary-brand">
          <strong>${escapar(alta.DETALLE_MARCA ?? '-')}</strong>
          <span>${escapar(alta.DETALLE_RUBRO ?? '-')}</span>
        </div>

        ${inhabilitados > 0 ? `<div class="mb-3"><span class="badge text-bg-danger">${escapar(inhabilitados)} producto${inhabilitados === 1 ? '' : 's'} inhabilitado${inhabilitados === 1 ? '' : 's'}</span></div>` : ''}

        <div class="alta-summary-meta">
          <div><span>Tipo</span><strong>${escapar(alta.TIPO_PRODUCTO ?? '-')}</strong></div>
          <div><span>Campaña</span><strong>${escapar(alta.CODIGO_ANO ?? '-')} · ${escapar(temporada)}</strong></div>
          <div><span>Licencia</span>${badgeLicencia(normalizarLicenciaAlta(alta))}</div>
          <div><span>Productos</span><strong class="alta-summary-count">${escapar(cantidad)}</strong></div>
          <div><span>Módulos</span><strong class="alta-summary-count">${escapar(cantidadModulos)}</strong></div>
        </div>

        ${estado === 'ANULADO' ? `<div class="alta-summary-cancel">${escapar(motivo)}</div>` : ''}

        <div class="alta-summary-footer">
          <span>Creada ${escapar(formatearFecha(alta.FECHA_CREACION))} · ${escapar(alta.USUARIO_CREACION || 'SISTEMA')}</span>
          <div class="d-flex justify-content-end flex-wrap gap-1">
            ${botonActualizarErpAlta(id)}
            ${botonRecuperarImagenesAlta(id, estado)}
            ${botonEnviarFotosAlta(id, estado, fotosEnPresea)}
            ${botonVerProductos(id)}
            ${botonAccion(id, estado)}
          </div>
        </div>
      </article>
    `;
  }).join('');
}

function pintarTablaAltas(filas) {
  const tbody =
    document.getElementById('tablaAltas');

  tbody.innerHTML = '';

  if (!filas.length) {
    tbody.innerHTML = `
      <tr>
        <td colspan="10" class="text-center py-5 text-secondary">
          <div class="altas-empty">
            <div class="altas-empty-icon">ALT</div>
            <strong>No hay altas para mostrar</strong>
            <span>Probá cambiando la búsqueda o el filtro de estado.</span>
            <a href="/altas/nueva" data-requiere-crear-alta class="btn btn-sm btn-outline-primary mt-2">
              Crear nueva Alta
            </a>
          </div>
        </td>
      </tr>
    `;

    return;
  }

  for (const alta of filas) {
    const id =
      alta.ID_ALTA ??
      alta.idAlta;

    const estado =
      String(
        alta.ESTADO ||
        alta.estado ||
        '-'
      ).toUpperCase();

    const cantidad =
      alta.CANTIDAD_PRODUCTOS ??
      alta.cantidadProductos ??
      0;

    const cantidadModulos =
      alta.CANTIDAD_MODULOS ??
      alta.cantidadModulos ??
      0;

    const licencia =
      normalizarLicenciaAlta(
        alta
      );

    const temporada =
      alta.DETALLE_TEMPORADA ??
      alta.CODIGO_TEMPORADA ??
      '-';

    const tr =
      document.createElement('tr');

    tr.className =
      `altas-row altas-row-${estado.toLowerCase().replaceAll('_', '-')}`;

    tr.innerHTML = `
      <td class="alta-cell">
        ${selectorLote(id, estado)}
        <div class="altas-code">
          ${escapar(
            alta.CODIGO_ALTA ??
            '-'
          )}
        </div>

        <div class="altas-id">
          ID ${escapar(
            id ??
            '-'
          )}
        </div>
      </td>

      <td>
        <div class="altas-primary-text">
          ${escapar(
            alta.DETALLE_MARCA ??
            '-'
          )}
        </div>

        <div class="altas-secondary-text">
          ${escapar(
            alta.DETALLE_RUBRO ??
            '-'
          )}
        </div>
      </td>

      <td>
        <span class="altas-type">
          ${escapar(
            alta.TIPO_PRODUCTO ??
            '-'
          )}
        </span>
      </td>

      <td>
        <div class="altas-primary-text">
          ${escapar(
            alta.CODIGO_ANO ??
            '-'
          )}
        </div>

        <div class="altas-secondary-text">
          ${escapar(
            temporada
          )}
        </div>
      </td>

      <td>
        ${badgeLicencia(
          licencia
        )}
      </td>

      <td class="text-center">
        <span class="altas-product-count">
          ${escapar(
            cantidad
          )}
        </span>
      </td>

      <td class="text-center">
        <span class="altas-product-count">
          ${escapar(cantidadModulos)}
        </span>
      </td>

      <td>
        <span class="badge ${claseEstado(estado)}">
          ${escapar(
            estado
          )}
        </span>

        ${
          estado === 'ANULADO'
            ? `
                <div
                  class="altas-cancel-reason"
                  title="${escapar(alta.MOTIVO_ANULACION ?? alta.motivoAnulacion ?? '')}"
                >
                  ${escapar(alta.MOTIVO_ANULACION ?? alta.motivoAnulacion ?? 'Sin motivo informado')}
                </div>
              `
            : ''
        }
      </td>

      <td class="text-nowrap">
        <div class="altas-date">
          ${escapar(
            formatearFecha(
              alta.FECHA_CREACION
            )
          )}
        </div>
      </td>

      <td class="text-end">
        <div class="d-flex justify-content-end flex-wrap gap-1">
          ${botonActualizarErpAlta(id)}
          ${botonRecuperarImagenesAlta(id, estado)}
          ${botonVerProductos(id)}
          ${botonAccion(id, estado)}
        </div>
      </td>
    `;

    tbody.appendChild(
      tr
    );
  }
}


function normalizarLicenciaAlta(alta) {
  const valor =
    alta.LICENCIA_ALTA ??
    alta.LICENCIA ??
    alta.licenciaAlta ??
    alta.licencia;

  if (
    valor === undefined ||
    valor === null ||
    String(valor).trim() === ''
  ) {
    const cantidad =
      Number(
        alta.CANTIDAD_PRODUCTOS ??
        alta.cantidadProductos ??
        0
      );

    return cantidad > 0
      ? 'SIN LICENCIA'
      : 'SIN DEFINIR';
  }

  const texto =
    String(
      valor
    ).trim();

  if (
    texto ===
    '__SIN_LICENCIA__'
  ) {
    return 'SIN LICENCIA';
  }

  return texto;
}


function badgeLicencia(valor) {
  const texto =
    String(
      valor ||
      'SIN DEFINIR'
    );

  if (
    texto ===
    'SIN DEFINIR'
  ) {
    return `
      <span class="altas-license altas-license-muted">
        Sin definir
      </span>
    `;
  }

  if (
    texto ===
    'SIN LICENCIA'
  ) {
    return `
      <span class="altas-license altas-license-neutral">
        Sin licencia
      </span>
    `;
  }

  return `
    <span
      class="altas-license"
      title="${escapar(texto)}"
    >
      ${escapar(texto)}
    </span>
  `;
}


function botonAccion(id, estado) {
  if (!id) {
    return '-';
  }

  const hrefProductos =
    `/altas/${encodeURIComponent(id)}/productos`;

  if (
    [
      'BORRADOR',
      'VALIDADO'
    ].includes(
      estado
    )
  ) {
    return `
      <a
        href="${hrefProductos}"
        class="btn btn-sm btn-primary altas-action-btn"
        title="Abrir lote, productos e imágenes"
      >
        Abrir
      </a>
    `;
  }

  if (
    [
      'EXPORTADO',
      'PARCIAL_ERP',
      'GENERADO_OK_EN_ERP'
    ].includes(
      estado
    )
  ) {
    return `
      <div class="d-flex justify-content-end gap-1">
        <a
          href="${hrefProductos}"
          class="btn btn-sm btn-outline-secondary altas-action-btn"
          title="Ver productos e imágenes"
        >
          Ver
        </a>

        <a
          href="/seguimiento/${encodeURIComponent(id)}"
          class="btn btn-sm btn-outline-success altas-action-btn"
          title="Abrir seguimiento ERP"
        >
          ERP
        </a>
      </div>
    `;
  }

  return `
    <a
      href="${hrefProductos}"
      class="btn btn-sm btn-outline-secondary altas-action-btn"
    >
      Ver
    </a>
  `;
}

function botonVerProductos(id) {
  if (!id) return '';
  return `
    <button
      type="button"
      class="btn btn-sm btn-outline-primary altas-action-btn"
      data-ver-productos-alta="${escapar(id)}"
      title="Ver el resumen de productos del Alta"
    >
      Ver productos
    </button>
  `;
}

function botonActualizarErpAlta(id) {
  if (!id) return '';
  return `
    <button
      type="button"
      class="btn btn-sm btn-outline-secondary altas-action-btn"
      data-actualizar-erp-alta="${escapar(id)}"
      title="Actualizar esta Alta con el maestro de productos de Presea"
    >
      Actualizar
    </button>
  `;
}

function botonRecuperarImagenesAlta(id, estado) {
  if (!id || estado !== 'BORRADOR') return '';
  return `
    <button
      type="button"
      class="btn btn-sm btn-outline-info altas-action-btn"
      data-recuperar-imagenes-alta="${escapar(id)}"
      title="Buscar fotos existentes en la carpeta histórica"
    >
      Recuperar fotos
    </button>
  `;
}

async function recuperarImagenesHistoricasAlta(boton) {
  const idAlta = Number(boton.dataset.recuperarImagenesAlta);
  if (!idAlta) return;
  ocultarAlerta();
  const textoOriginal = boton.textContent;
  try {
    boton.disabled = true;
    boton.textContent = 'Buscando...';
    const response = await fetch(`/api/altas/${encodeURIComponent(idAlta)}/recuperar-imagenes-historicas`, {
      method: 'POST',
      headers: { Accept: 'application/json', 'x-id-empresa': String(obtenerEmpresaActivaAltas()) }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.ok === false) throw new Error(data?.mensaje || `No se pudieron recuperar las imágenes (${response.status}).`);
    const resultado = data.resultado || {};
    await cargarAltas();
    mostrarAlerta(`Alta ${idAlta}: ${Number(resultado.recuperadas || 0)} imágenes recuperadas y ${Number(resultado.faltantes || 0)} pendientes de carga manual.`, resultado.faltantes ? 'warning' : 'success');
  } catch (error) {
    mostrarAlerta(error.message, 'danger');
  } finally {
    if (boton.isConnected) {
      boton.disabled = false;
      boton.textContent = textoOriginal;
    }
  }
}

async function actualizarErpAltaDesdeTarjeta(boton) {
  const idAlta = Number(boton.dataset.actualizarErpAlta);
  if (!idAlta) return;

  ocultarAlerta();
  const textoOriginal = boton.textContent;

  try {
    boton.disabled = true;
    boton.textContent = 'Actualizando...';

    const response = await fetch(
      `/api/altas/${encodeURIComponent(idAlta)}/actualizar-erp`,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'x-id-empresa': String(obtenerEmpresaActivaAltas())
        }
      }
    );
    const data = await response.json().catch(() => ({}));

    if (!response.ok || data?.ok === false) {
      throw new Error(
        data?.mensaje ||
        `No se pudo actualizar el Alta (${response.status}).`
      );
    }

    await cargarAltas();
    mostrarAlerta(
      data?.mensaje || 'Alta actualizada correctamente.',
      'success'
    );
  } catch (error) {
    mostrarAlerta(error.message, 'danger');
  } finally {
    if (boton.isConnected) {
      boton.disabled = false;
      boton.textContent = textoOriginal;
    }
  }
}

function botonEnviarFotosAlta(id, estado, fotosEnPresea) {
  if (!id || fotosEnPresea || !['GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP'].includes(estado)) return '';
  return `
    <button
      type="button"
      class="btn btn-sm btn-outline-success altas-action-btn"
      data-enviar-fotos-alta="${escapar(id)}"
      title="Enviar las fotos pendientes a Presea"
    >
      Enviar fotos
    </button>
  `;
}

async function enviarFotosAltaDesdeTarjeta(boton) {
  const idAlta = Number(boton.dataset.enviarFotosAlta);
  if (!idAlta || !confirm('¿Enviar las fotos de esta Alta a Presea?')) return;

  ocultarAlerta();
  const textoOriginal = boton.textContent;
  try {
    boton.disabled = true;
    boton.textContent = 'Enviando...';
    const response = await fetch(`/api/altas/${encodeURIComponent(idAlta)}/fotos-erp`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'x-id-empresa': String(obtenerEmpresaActivaAltas())
      }
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data?.ok === false) {
      throw new Error(data?.mensaje || `No se pudieron enviar las fotos (${response.status}).`);
    }
    const resultado = data.resultado || {};
    const copiadas = Number(resultado.copiadas || 0);
    const existentes = Number(resultado.sinCambios || 0);
    mostrarAlerta(
      `Fotos enviadas a Presea: ${copiadas} nueva${copiadas === 1 ? '' : 's'} y ${existentes} ya existente${existentes === 1 ? '' : 's'}.`,
      'success'
    );
    await cargarAltas();
  } catch (error) {
    mostrarAlerta(error.message, 'danger');
    boton.disabled = false;
    boton.textContent = textoOriginal;
  }
}

async function mostrarProductosAlta(idAlta) {
  const alta = altasCargadas.find(item => Number(item.ID_ALTA ?? item.idAlta) === Number(idAlta));
  if (!alta) return;

  modalProductosAlta ||= new bootstrap.Modal(document.getElementById('modalProductosAlta'));
  setTexto('tituloProductosAlta', alta.CODIGO_ALTA || `Alta ${idAlta}`);
  setTexto('cantidadProductosAlta', '');
  document.getElementById('filtroModeloProductosAlta').value = '';
  document.getElementById('filtroColorProductosAlta').value = '';
  document.getElementById('filtrosProductosAlta').classList.add('d-none');
  document.getElementById('estadoProductosAlta').classList.remove('d-none');
  document.getElementById('estadoProductosAlta').textContent = 'Cargando productos...';
  document.getElementById('contenidoProductosAlta').classList.add('d-none');
  document.getElementById('tablaProductosAlta').innerHTML = '';
  modalProductosAlta.show();

  try {
    const response = await fetch(`/api/altas/${encodeURIComponent(idAlta)}`, {
      headers: {
        Accept: 'application/json',
        'x-id-empresa': String(obtenerEmpresaActivaAltas())
      }
    });
    const data = await response.json();
    if (!response.ok || data?.ok === false) {
      throw new Error(data?.mensaje || `Error HTTP ${response.status}.`);
    }

    const detalle = Array.isArray(data?.resultado?.detalle) ? data.resultado.detalle : [];
    const principales = detalle.filter(item =>
      item.GENERADO_AUTOMATICO === false ||
      item.GENERADO_AUTOMATICO === 0 ||
      String(item.GENERADO_AUTOMATICO || '').toLowerCase() === 'false'
    );
    const filas = principales.length ? principales : detalle;

    if (!filas.length) {
      document.getElementById('estadoProductosAlta').textContent = 'El Alta todavía no tiene productos.';
      return;
    }

    const textoBusqueda = valor => String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
    const coincide = (item, modelo, color) => {
      const textoModelo = textoBusqueda(`${item.CODIGO_MODELO || ''} ${item.DETALLE_MODELO || ''}`);
      const textoColor = textoBusqueda(`${item.CODIGO_COLOR || ''} ${item.DETALLE_COLOR || ''}`);
      return (!modelo || textoModelo.includes(modelo)) && (!color || textoColor.includes(color));
    };
    const renderizarProductos = () => {
      const modelo = textoBusqueda(document.getElementById('filtroModeloProductosAlta').value);
      const color = textoBusqueda(document.getElementById('filtroColorProductosAlta').value);
      const visibles = filas.filter(item => coincide(item, modelo, color));
      const registrosVisibles = detalle.filter(item => coincide(item, modelo, color));

      document.getElementById('tablaProductosAlta').innerHTML = visibles.length ? visibles.map(item => {
        const tipo = String(item.TIPO_PRODUCTO_DETALLE || alta.TIPO_PRODUCTO || '').trim().toUpperCase();
        const curvaTalle = tipo === 'MODULO'
          ? (item.DETALLE_MODULO || item.CODIGO_MODULO || '-')
          : (item.DETALLE_TALLE || item.CODIGO_TALLE || '-');
        const cantidad = tipo === 'MODULO'
          ? `${Number(item.PARES || 0).toLocaleString('es-AR')} pares`
          : '1 unidad';
        const inhabilitado = item.INHABILITADO_PRESEA === true || Number(item.INHABILITADO_PRESEA) === 1 || String(item.C_ESTADIO || '').trim() === '9';

        return `
          <tr class="${inhabilitado ? 'table-danger' : ''}">
            <td><strong>${escapar(item.DETALLE_MODELO || item.CODIGO_MODELO || '-')}</strong><div class="altas-secondary-text">${escapar(item.CODIGO_MODELO || '')}</div></td>
            <td><strong>${escapar(item.DETALLE_PROVEEDOR || item.CODIGO_PROVEEDOR || '-')}</strong><div class="altas-secondary-text">${escapar(item.CODIGO_PROVEEDOR || '')}</div></td>
            <td>${escapar(item.DETALLE_COLOR || item.CODIGO_COLOR || '-')}</td>
            <td>${escapar(curvaTalle)}${tipo === 'MODULO' && item.DISTRIBUCION_CURVA ? `<div class="altas-secondary-text">${escapar(item.DISTRIBUCION_CURVA)}</div>` : ''}</td>
            <td>${escapar(tipo.replaceAll('_', ' ') || '-')}</td>
            <td><span class="badge ${inhabilitado ? 'text-bg-danger' : 'text-bg-success'}">${inhabilitado ? 'INHABILITADO' : 'HABILITADO'}</span></td>
            <td>${escapar(item.DETALLE_CLASIFICACION || item.CODIGO_CLASIFICACION || '-')}</td>
            <td><strong>${escapar(cantidad)}</strong></td>
          </tr>
        `;
      }).join('') : '<tr><td colspan="8" class="py-4 text-center text-secondary">No hay productos que coincidan con los filtros.</td></tr>';

      const filtrando = Boolean(modelo || color);
      setTexto(
        'cantidadProductosAlta',
        `${visibles.length}${filtrando ? ` de ${filas.length}` : ''} combinación${visibles.length === 1 ? '' : 'es'} principal${visibles.length === 1 ? '' : 'es'} · ${registrosVisibles.length}${filtrando ? ` de ${detalle.length}` : ''} registro${registrosVisibles.length === 1 ? '' : 's'} total${registrosVisibles.length === 1 ? '' : 'es'}`
      );
    };

    document.getElementById('filtroModeloProductosAlta').oninput = renderizarProductos;
    document.getElementById('filtroColorProductosAlta').oninput = renderizarProductos;
    renderizarProductos();

    document.getElementById('estadoProductosAlta').classList.add('d-none');
    document.getElementById('filtrosProductosAlta').classList.remove('d-none');
    document.getElementById('contenidoProductosAlta').classList.remove('d-none');
  } catch (error) {
    document.getElementById('estadoProductosAlta').textContent = error.message;
  }
}

function mostrarMensajeGuardado() {
  const params =
    new URLSearchParams(
      window.location.search
    );

  const id =
    params.get('retorno');

  if (!id) {
    return;
  }

  const productos =
    params.get('productos');

  mostrarAlerta(
    productos !== null
      ? (
          `Volviste desde el Alta ID ${id}. ` +
          `${productos} producto(s) permanecen en el lote y podés retomarlo cuando quieras.`
        )
      : (
          `Volviste desde el Alta ID ${id}. Los cambios agregados quedaron guardados automáticamente.`
        ),
    'success'
  );

  /*
    Limpiamos la URL para que el aviso no reaparezca
    al refrescar la pantalla.
  */
  window.history.replaceState(
    {},
    document.title,
    '/altas'
  );
}

function claseEstado(estado) {
  switch (estado) {
    case 'BORRADOR':
      return 'text-bg-secondary';

    case 'VALIDADO':
      return 'text-bg-info';

    case 'EXPORTADO':
      return 'text-bg-primary';

    case 'PARCIAL_ERP':
      return 'text-bg-warning';

    case 'GENERADO_OK_EN_ERP':
      return 'text-bg-success';

    case 'SIN_NOVEDADES_ERP':
      return 'badge-sin-novedades-erp';

    case 'ANULADO':
      return 'text-bg-danger';

    default:
      return 'text-bg-secondary';
  }
}

function formatearFecha(valor) {
  if (!valor) {
    return '-';
  }

  const fecha =
    new Date(valor);

  if (
    Number.isNaN(
      fecha.getTime()
    )
  ) {
    return valor;
  }

  return fecha.toLocaleString(
    'es-AR'
  );
}

function setTexto(id, valor) {
  document
    .getElementById(id)
    .textContent = valor;
}

function mostrarAlerta(mensaje, tipo) {
  const el =
    document.getElementById('alertaAltas');

  el.className =
    `alert alert-${tipo}`;

  el.textContent =
    mensaje;
}

function ocultarAlerta() {
  const el =
    document.getElementById('alertaAltas');

  el.className =
    'alert d-none';

  el.textContent =
    '';
}

function escapar(valor) {
  return String(valor ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');
}
