const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { escribirDBFGenerico } = require('./dbfWriterGenerico.service');

const camposStock = [
    { nombre: 'CODIGO', tipo: 'N', largo: 20 },
    { nombre: 'C_ESTADIO', tipo: 'C', largo: 1 },
];

const camposProdbase = [
    { nombre: 'COD_MODELO', tipo: 'C', largo: 6 },
    { nombre: 'COD_CURVA', tipo: 'C', largo: 10 },
    { nombre: 'COD_ANO', tipo: 'C', largo: 2 },
    { nombre: 'DCOD_TEM', tipo: 'C', largo: 20 },
    { nombre: 'COLOR', tipo: 'C', largo: 30 },
    { nombre: 'NO_ACTUALI', tipo: 'L', largo: 1 },
];

function generarDbiDesactivacion({ productos = [], precios = [], activar = false }) {
    if (!productos.length && !precios.length) {
        throw new Error('La baja requiere registros pendientes en STOCK o PRODBASE.');
    }

    const stock = new Map();
    for (const producto of productos) {
        const codigo = String(producto.CODIGO ?? '').trim();
        if (!/^\d{1,20}$/.test(codigo) || !Number.isSafeInteger(Number(codigo))) {
            throw new Error('La selección contiene un CODIGO ERP inválido o fuera del rango numérico seguro.');
        }
        stock.set(Number(codigo), { CODIGO: codigo, C_ESTADIO: activar ? '' : '9' });
    }

    const prodbase = new Map();
    const camposClave = camposProdbase.slice(0, -1);
    for (const precio of precios) {
        const registro = {};
        for (const campo of camposClave) {
            const valor = String(precio[campo.nombre] ?? '').trim();
            if (!valor || valor.length > campo.largo) {
                throw new Error(`Campo ${campo.nombre} faltante o demasiado largo para PRODBASE.`);
            }
            registro[campo.nombre] = valor;
        }
        const clave = JSON.stringify(Object.values(registro));
        prodbase.set(clave, { ...registro, NO_ACTUALI: !activar });
    }

    const carpeta = fs.mkdtempSync(path.join(os.tmpdir(), 'desactivacion-dbi-'));
    try {
        return [
            [activar ? 'PRODS_ACT_STOCK.DBI' : 'PRODS_DESAC_STOCK.DBI', [...stock.values()], camposStock],
            [activar ? 'PRODS_ACT_PRODBASE.DBI' : 'PRODS_DESAC_PRODBASE.DBI', [...prodbase.values()], camposProdbase],
        ].filter(([, registros]) => registros.length).map(([nombre, registros, campos]) => {
            const ruta = path.join(carpeta, nombre);
            escribirDBFGenerico(ruta, registros, campos);
            return { nombre, contenido: fs.readFileSync(ruta) };
        });
    } finally {
        fs.rmSync(carpeta, { recursive: true, force: true });
    }
}

module.exports = { generarDbiDesactivacion };
