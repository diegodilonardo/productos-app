const maestros = require('./maestros.service');
const repositorio = require('../repositories/maestros.repository');
const { cargarRelaciones, candidatosSegunda } = require('./reordenAlta.service');
const { generarDbiDesactivacion } = require('./desactivacionProductosDbi.service');

const codigo = valor => String(valor ?? '').trim().toUpperCase();
const activo = producto => producto && codigo(producto.C_ESTADIO) !== '9';

async function prepararDesactivacion(contexto, codigoAlfa) {
    const principalCodigo = codigo(codigoAlfa);
    const permitidos = await maestros.consultarProductos(contexto);
    const porCodigoPermitido = new Map(permitidos.map(item => [codigo(item.CODIGO_ALFA), item]));
    const principal = porCodigoPermitido.get(principalCodigo);
    if (!activo(principal)) throw new Error('El producto está inhabilitado o fuera de tu alcance.');

    const tipo = codigo(principal.TIPO_PRODUCTO);
    const esModulo = tipo === 'MODULO';
    if (!esModulo && !['PAR_SUELTO', 'PRIMERA', 'SEGUNDA'].includes(tipo)) {
        throw new Error('El producto debe estar identificado como módulo o suelto para preparar su baja.');
    }

    const [relaciones, productos] = await Promise.all([
        cargarRelaciones(contexto.idEmpresa, { sinFallback: true }).catch(error => {
            console.warn(`[BAJA PRODUCTOS] Relaciones no disponibles para empresa ${contexto.idEmpresa}: ${error.message}`);
            return null;
        }),
        repositorio.consultarProductos(contexto.idEmpresa),
    ]);
    const porCodigo = new Map(productos.map(item => [codigo(item.CODIGO_ALFA), item]));
    const porCurva = new Map();
    const secundarias = new Set();
    for (const [modulo, relacionados] of relaciones || []) {
        if (!activo(porCodigo.get(modulo))) continue;
        const sueltos = new Set(relacionados);
        for (const relacionado of relacionados) {
            const segunda = candidatosSegunda(relacionado).find(candidato =>
                porCodigo.has(candidato) && (!porCodigo.get(relacionado)?.CODIGO_MARCA ||
                    porCodigo.get(relacionado).CODIGO_MARCA === porCodigo.get(candidato).CODIGO_MARCA)
            );
            if (segunda) {
                sueltos.add(segunda);
                secundarias.add(segunda);
            }
        }
        porCurva.set(modulo, sueltos);
    }
    const relacionesDisponibles = Boolean(relaciones && (esModulo ? porCurva.has(principalCodigo) : relaciones.size));

    const resumir = (cod, producto) => {
        const curvas = [...porCurva].filter(([modulo, sueltos]) => modulo !== principalCodigo && sueltos.has(cod));
        return {
            codigoAlfa: cod,
            detalle: producto.DETALLE_PRODUCTO || cod,
            tipo: secundarias.has(cod) ? 'SEGUNDA' : codigo(producto.TIPO_PRODUCTO),
            curvasActivas: curvas.length,
            curvasVisibles: curvas.map(([modulo]) => modulo).filter(modulo => porCodigoPermitido.has(modulo)),
        };
    };
    const relacionados = new Map();
    let fueraDeAlcance = 0;
    for (const cod of porCurva.get(principalCodigo) || []) {
        if (!activo(porCodigo.get(cod))) continue;
        const producto = porCodigoPermitido.get(cod);
        if (producto && codigo(producto.CODIGO_MARCA) === codigo(principal.CODIGO_MARCA)) {
            relacionados.set(cod, producto);
        } else {
            fueraDeAlcance++;
        }
    }
    return {
        principal,
        relacionados,
        vista: {
            principal: resumir(principalCodigo, principal),
            sueltos: [...relacionados].map(([cod, producto]) => resumir(cod, producto)),
            fueraDeAlcance,
            relacionesDisponibles,
        },
    };
}

async function generarDesactivacion(contexto, codigoAlfa, sueltos) {
    if (!Array.isArray(sueltos)) throw new Error('La selección de sueltos es inválida.');
    const { principal, relacionados, vista } = await prepararDesactivacion(contexto, codigoAlfa);
    if (!vista.relacionesDisponibles && codigo(principal.TIPO_PRODUCTO) !== 'MODULO') {
        throw new Error('Para preparar la baja de un suelto se necesita verificar sus curvas en TBL_RELACION.TXT.');
    }
    const seleccionados = [principal];
    for (const cod of new Set(sueltos.map(codigo))) {
        const producto = relacionados.get(cod);
        if (!producto) throw new Error('La selección cambió. Volvé a revisar los sueltos del producto.');
        seleccionados.push(producto);
    }
    return generarDbiDesactivacion({
        productos: seleccionados.map(item => ({ CODIGO: item.CODIGO_ERP })),
        precios: seleccionados.map(item => ({
            COD_MODELO: item.CODIGO_MODELO,
            COD_CURVA: item.CODIGO_MODULO || item.CODIGO_TALLE,
            COD_ANO: item.CODIGO_ANO,
            DCOD_TEM: item.DETALLE_TEMPORADA,
            COLOR: item.CODIGO_COLOR,
        })),
    });
}

module.exports = { prepararDesactivacion, generarDesactivacion };
