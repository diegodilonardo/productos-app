const { randomUUID } = require('node:crypto');

async function verificarCarpetaLibre(cliente) {
  const pendientes = (await cliente.list()).filter(item => /\.dbi(?:\.tmp)?$/i.test(item.name));
  if (pendientes.length) {
    const nombres = pendientes.map(item => item.name).join(', ');
    throw Object.assign(new Error('Hay archivos pendientes de Presea en el FTP: ' + nombres), { status: 409 });
  }
}

async function publicarLote(cliente, archivos) {
  await verificarCarpetaLibre(cliente);
  const temporales = new Map();
  let publicando = false;
  try {
    for (const archivo of archivos) {
      const nombre = 'alta-' + randomUUID() + '.tmp';
      temporales.set(nombre, archivo);
      await cliente.uploadFrom(archivo.rutaDBI, nombre);
    }
    await verificarCarpetaLibre(cliente);
    // Los archivos de productos se publican después de sus auxiliares.
    const ordenados = [...temporales].sort((a, b) => Number(a[1].principal) - Number(b[1].principal));
    for (const [nombre, archivo] of ordenados) {
      publicando = true;
      await cliente.rename(nombre, archivo.nombreFTP);
      temporales.delete(nombre);
    }
  } catch (error) {
    for (const nombre of temporales.keys()) {
      try { await cliente.remove(nombre, true); } catch {}
    }
    if (publicando) throw new Error('Publicación incierta. Revisá el FTP y Presea antes de reintentar. ' + error.message);
    throw error;
  }
}

module.exports = { publicarLote, verificarCarpetaLibre };
