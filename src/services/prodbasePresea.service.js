const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { descargarArchivos } = require('./ftp.service');

const archivo = 'TBL_PRODBASE_VICBOR.TXT';
let cacheVicbor;

const clave = campos => JSON.stringify(campos.map(valor => String(valor ?? '').trim().toUpperCase()));
const MARCA_INFORMADA = 'MARCA_INFORMADA';

function leerEstadosProdbase(contenido) {
    const estados = new Map();
    for (const linea of contenido.split(/\r?\n/)) {
        const [ano, curva, modelo, , temporada, marca, , noActualiz, , , , , , color] = linea.split('|');
        const referencia = [modelo, curva, ano, temporada, color];
        if (!referencia.every(valor => valor?.trim())) continue;
        if (marca?.trim()) estados.set(clave([MARCA_INFORMADA, ...referencia]), true);
        const indicador = noActualiz?.trim().toUpperCase();
        if (indicador !== 'S' && indicador !== 'N') continue;
        const id = clave([marca, modelo, curva, ano, temporada, color]);
        const estado = indicador === 'S';
        if (estados.has(id) && estados.get(id) !== estado) estados.set(id, null);
        else estados.set(id, estado);
    }
    return estados;
}

async function leerArchivoProdbaseVicbor() {
    const carpeta = await fs.mkdtemp(path.join(os.tmpdir(), 'prodbase-presea-'));
    try {
        await descargarArchivos('/PRECIOS/VICBOR', [archivo], carpeta);
        const bytes = await fs.readFile(path.join(carpeta, archivo));
        const utf8 = bytes.toString('utf8');
        return utf8.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(bytes) : utf8;
    } finally {
        await fs.rm(carpeta, { recursive: true, force: true });
    }
}

async function cargarVicbor() {
    return leerEstadosProdbase(await leerArchivoProdbaseVicbor());
}

async function obtenerEstadosProdbase(acceso) {
    if (String(acceso?.codigoEmpresa ?? '').trim() !== '0') return null;
    if (!cacheVicbor || cacheVicbor.vence <= Date.now()) {
        cacheVicbor = {
            vence: Date.now() + 15_000,
            estados: cargarVicbor().catch(error => {
                console.warn(`[PRODBASE VICBOR] No se pudo leer el maestro: ${error.message}`);
                return null;
            }),
        };
    }
    return cacheVicbor.estados;
}

function estadoProductoProdbase(estados, producto) {
    if (!estados) return null;
    const referencia = [
        producto.CODIGO_MODELO, producto.CODIGO_MODULO || producto.CODIGO_TALLE,
        producto.CODIGO_ANO, producto.DETALLE_TEMPORADA, producto.DETALLE_COLOR,
    ];
    const conMarca = clave([producto.DETALLE_MARCA, ...referencia]);
    if (estados.has(conMarca)) return estados.get(conMarca);
    if (estados.has(clave([MARCA_INFORMADA, ...referencia]))) return null;
    return estados.get(clave(['', ...referencia])) ?? null;
}

function invalidarProdbaseVicbor() {
    cacheVicbor = undefined;
}

module.exports = { leerArchivoProdbaseVicbor, obtenerEstadosProdbase, estadoProductoProdbase, invalidarProdbaseVicbor, leerEstadosProdbase };
