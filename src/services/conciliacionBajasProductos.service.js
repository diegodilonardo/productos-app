const bajas = require('../repositories/desactivacionProductos.repository');
const { existeArchivo } = require('./ftp.service');
const { estadoProductoProdbase } = require('./prodbasePresea.service');

const nombresBaja = ['PRODS_DESAC_STOCK.DBI', 'PRODS_DESAC_PRODBASE.DBI'];
const nombresActivacion = ['PRODS_ACT_STOCK.DBI', 'PRODS_ACT_PRODBASE.DBI'];
const normalizar = valor => String(valor ?? '').trim().toUpperCase();

async function conciliarBajasProductos(idEmpresa, productos, estadosProdbase) {
    if (!estadosProdbase?.size) return;
    const envios = await bajas.listarEnviosParaConciliar(idEmpresa);
    if (!envios.length) return;
    const porCodigo = new Map(productos.map(item => [normalizar(item.CODIGO_ALFA), item]));
    for (const envio of envios) {
        try {
            const codigos = JSON.parse(envio.PRODUCTOS);
            const precios = JSON.parse(envio.PRODBASE);
            if (!codigos.length || precios.length !== codigos.length) continue;
            const activar = precios[0]?.ACTIVACION === true;
            const nombres = activar ? nombresActivacion : nombresBaja;
            const aplicado = codigos.every((codigo, i) => {
                const producto = porCodigo.get(normalizar(codigo));
                if (!producto || normalizar(producto.C_ESTADIO) !== (activar ? '' : '9')) return false;
                const precio = precios[i];
                return estadoProductoProdbase(estadosProdbase, {
                    DETALLE_MARCA: producto.DETALLE_MARCA,
                    CODIGO_MODELO: precio.COD_MODELO,
                    CODIGO_MODULO: precio.COD_CURVA,
                    CODIGO_ANO: precio.COD_ANO,
                    DETALLE_TEMPORADA: precio.DCOD_TEM,
                    DETALLE_COLOR: precio.COLOR,
                }) === !activar;
            });
            if (!aplicado) continue;
            let quedanArchivos = false;
            for (const nombre of nombres) {
                if (await existeArchivo(envio.RUTA_FTP, nombre) || await existeArchivo(envio.RUTA_FTP, `${nombre}.tmp`)) {
                    quedanArchivos = true;
                    break;
                }
            }
            if (!quedanArchivos) await bajas.liberarBajaConfirmada(envio.ID_ENVIO, activar);
        } catch (error) {
            console.warn(`[BAJAS] No se pudo conciliar el envío ${envio.ID_ENVIO}: ${error.message}`);
        }
    }
}

module.exports = { conciliarBajasProductos };
