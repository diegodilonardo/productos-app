const maestros = require('./maestros.service');
const repositorio = require('../repositories/maestros.repository');
const { cargarRelaciones, candidatosSegunda } = require('./reordenAlta.service');
const { generarDbiDesactivacion } = require('./desactivacionProductosDbi.service');
const { obtenerConfiguracionExportacion } = require('../repositories/exportacion.repository');
const { enviarDbiBaja, existeArchivo } = require('./ftp.service');
const bajas = require('../repositories/desactivacionProductos.repository');
const { randomUUID } = require('node:crypto');
const { obtenerEstadosProdbase, estadoProductoProdbase } = require('./prodbasePresea.service');

const codigo = valor => String(valor ?? '').trim().toUpperCase();
const activo = producto => producto && codigo(producto.C_ESTADIO) !== '9';
const puedeConfirmarBaja = acceso => ['ADMIN', 'SUPER_ADMIN'].includes(codigo(acceso?.rol));

async function resolverRuta(contexto, principal) {
    if (!codigo(principal.CODIGO_MARCA)) return null;
    const config = await obtenerConfiguracionExportacion(contexto.idEmpresa, principal.CODIGO_MARCA);
    return String(config?.FTP_RUTA_EXPORTACION || '').trim().replace(/\\+/g, '/').replace(/\/+$/g, '');
}

async function prepararDesactivacion(contexto, codigoAlfa, { consultarInactivo = false } = {}) {
    const principalCodigo = codigo(codigoAlfa);
    const permitidos = await maestros.consultarProductos(contexto);
    const porCodigoPermitido = new Map(permitidos.map(item => [codigo(item.CODIGO_ALFA), item]));
    const principal = porCodigoPermitido.get(principalCodigo);
    if (!principal || (!consultarInactivo && !activo(principal))) {
        throw new Error('El producto está inhabilitado o fuera de tu alcance.');
    }

    const tipo = codigo(principal.TIPO_PRODUCTO);
    const esModulo = tipo === 'MODULO';
    if (!esModulo && !['PAR_SUELTO', 'PRIMERA', 'SEGUNDA'].includes(tipo)) {
        throw new Error('El producto debe estar identificado como módulo o suelto para preparar su baja.');
    }
    if (!activo(principal)) {
        return { principal, porCodigoPermitido, vista: {
            principal: { detalle: principal.DETALLE_PRODUCTO || principalCodigo, tipo, curvasActivas: 0 },
            sueltos: [], fueraDeAlcance: 0, relacionesDisponibles: false,
        } };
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
        porCodigoPermitido,
        relacionados,
        vista: {
            principal: resumir(principalCodigo, principal),
            sueltos: [...relacionados].map(([cod, producto]) => resumir(cod, producto)),
            fueraDeAlcance,
            relacionesDisponibles,
        },
    };
}

async function enviarDesactivacion(contexto, codigoAlfa, sueltos, { soloProdbase = false } = {}) {
    if (!Array.isArray(sueltos)) throw new Error('La selección de sueltos es inválida.');
    const { principal, relacionados, vista } = await prepararDesactivacion(contexto, codigoAlfa, { consultarInactivo: true });
    const stockInactivo = !activo(principal);
    if (soloProdbase && !stockInactivo) {
        throw Object.assign(new Error('STOCK ya no figura inhabilitado. Volvé a revisar la disponibilidad.'), { status: 409 });
    }
    if (stockInactivo && sueltos.length) {
        throw new Error('El envío complementario de PRODBASE corresponde únicamente al producto seleccionado.');
    }
    if (!stockInactivo && !vista.relacionesDisponibles && codigo(principal.TIPO_PRODUCTO) !== 'MODULO') {
        throw new Error('Para preparar la baja de un suelto se necesita verificar sus curvas en TBL_RELACION.TXT.');
    }
    if (stockInactivo) {
        if (await consultarEstadoProdbase(contexto, principal)) {
            throw Object.assign(new Error('STOCK está inhabilitado y la baja de PRODBASE ya está confirmada.'), { status: 409 });
        }
    }
    const seleccionados = [principal];
    for (const cod of new Set(sueltos.map(codigo))) {
        const producto = relacionados.get(cod);
        if (!producto) throw new Error('La selección cambió. Volvé a revisar los sueltos del producto.');
        seleccionados.push(producto);
    }
    const ruta = await resolverRuta(contexto, principal);
    if (!ruta) {
        throw new Error('La empresa y marca del producto no tienen una carpeta FTP de exportación activa.');
    }
    const datosDbi = {
        productos: seleccionados.filter(activo).map(item => ({ CODIGO: item.CODIGO_ERP })),
        precios: seleccionados.map(item => ({
            COD_MODELO: item.CODIGO_MODELO,
            COD_CURVA: item.CODIGO_MODULO || item.CODIGO_TALLE,
            COD_ANO: item.CODIGO_ANO,
            DCOD_TEM: item.DETALLE_TEMPORADA,
            COLOR: item.DETALLE_COLOR,
        })),
    };
    const archivos = generarDbiDesactivacion(datosDbi);
    const idEnvio = randomUUID();
    try {
        await bajas.reservarBaja({
            ruta, idEnvio, idEmpresa: contexto.idEmpresa,
            productos: seleccionados.map(item => codigo(item.CODIGO_ALFA)),
            precios: datosDbi.precios,
        });
    } catch (error) {
        if ([2601, 2627].includes(error.number)) {
            throw Object.assign(new Error('Hay una baja anterior pendiente de confirmación en Presea para esta carpeta.'), { status: 409 });
        }
        throw error;
    }
    let enviados;
    try {
        enviados = await enviarDbiBaja(ruta, archivos);
    } catch (error) {
        await bajas.actualizarReserva(idEnvio, Boolean(error.envioBajaIncierto));
        throw error;
    }
    await bajas.actualizarReserva(idEnvio, true);
    return enviados;
}

async function consultarEstadoProdbase(contexto, producto) {
    const estado = estadoProductoProdbase(await obtenerEstadosProdbase(contexto.acceso), producto);
    if (estado !== null) return estado;
    const confirmados = await bajas.listarProductosConProdbaseConfirmado(contexto.idEmpresa);
    return confirmados.some(item => item.CODIGO_ALFA === codigo(producto.CODIGO_ALFA)) ? true : null;
}

async function vistaDesactivacion(contexto, codigoAlfa) {
    const { principal, vista, porCodigoPermitido } = await prepararDesactivacion(contexto, codigoAlfa, { consultarInactivo: true });
    const ruta = await resolverRuta(contexto, principal);
    const pendiente = ruta && await bajas.obtenerBaja(ruta, contexto.idEmpresa);
    const productoInactivo = !activo(principal);
    const estadoProdbase = productoInactivo && !pendiente ? await consultarEstadoProdbase(contexto, principal) : null;
    const prodbaseConfirmado = estadoProdbase === true;
    const gestionar = pendiente?.ENVIADO && puedeConfirmarBaja(contexto.acceso) &&
        JSON.parse(pendiente.PRODUCTOS).every(cod => porCodigoPermitido.has(cod));
    const confirmar = gestionar && pendiente.STOCK_APLICADO;
    return {
        ...vista,
        productoInactivo,
        prodbaseConfirmado,
        estadoProdbase,
        puedeEnviarProdbase: Boolean(ruta && productoInactivo && !pendiente && !prodbaseConfirmado),
        bajaPendiente: Boolean(pendiente),
        stockAplicado: Boolean(pendiente?.STOCK_APLICADO),
        idParaConfirmar: confirmar ? pendiente.ID_ENVIO : null,
        idParaReenviar: gestionar ? pendiente.ID_ENVIO : null,
        cantidadParaReenviar: gestionar ? JSON.parse(pendiente.PRODUCTOS).length : 0,
        preciosParaConfirmar: confirmar ? JSON.parse(pendiente.PRODBASE) : [],
    };
}

async function confirmarBaja(contexto, codigoAlfa, idEnvio) {
    if (!puedeConfirmarBaja(contexto.acceso)) {
        throw Object.assign(new Error('Solo un administrador puede confirmar la aplicación de PRODBASE en Presea.'), { status: 403 });
    }
    const productos = await maestros.consultarProductos(contexto);
    const principal = productos.find(item => codigo(item.CODIGO_ALFA) === codigo(codigoAlfa));
    const ruta = principal && await resolverRuta(contexto, principal);
    const pendiente = ruta && await bajas.obtenerBaja(ruta, contexto.idEmpresa);
    if (!pendiente?.ENVIADO || !pendiente.STOCK_APLICADO || pendiente.ID_ENVIO !== idEnvio) {
        throw Object.assign(new Error('La baja pendiente cambió o todavía no figura aplicada en el maestro de STOCK.'), { status: 409 });
    }
    const codigosPermitidos = new Set(productos.map(item => codigo(item.CODIGO_ALFA)));
    if (!JSON.parse(pendiente.PRODUCTOS).every(cod => codigosPermitidos.has(cod))) {
        throw Object.assign(new Error('La baja incluye productos fuera de tu alcance.'), { status: 403 });
    }
    const archivos = ['PRODS_DESAC_STOCK.DBI', 'PRODS_DESAC_PRODBASE.DBI'];
    for (const archivo of archivos) {
        if (await existeArchivo(ruta, archivo) || await existeArchivo(ruta, `${archivo}.tmp`)) {
            throw Object.assign(new Error('Todavía hay archivos de baja en el FTP.'), { status: 409 });
        }
    }
    if (!await bajas.liberarBajaConfirmada(idEnvio)) {
        throw Object.assign(new Error('La baja pendiente cambió. Volvé a abrir la consulta.'), { status: 409 });
    }
}

async function reenviarBaja(contexto, codigoAlfa, idEnvio) {
    if (!puedeConfirmarBaja(contexto.acceso)) {
        throw Object.assign(new Error('Solo un administrador puede reenviar una baja pendiente.'), { status: 403 });
    }
    const productos = await maestros.consultarProductos(contexto);
    const permitidos = new Map(productos.map(item => [codigo(item.CODIGO_ALFA), item]));
    const principal = permitidos.get(codigo(codigoAlfa));
    const ruta = principal && await resolverRuta(contexto, principal);
    const pendiente = ruta && await bajas.obtenerBaja(ruta, contexto.idEmpresa);
    const conflicto = () => Object.assign(new Error('La baja pendiente cambió o hay un envío en curso. Volvé a abrir la consulta.'), { status: 409 });
    if (!pendiente?.ENVIADO || pendiente.ID_ENVIO !== idEnvio) throw conflicto();

    const seleccionados = JSON.parse(pendiente.PRODUCTOS).map(cod => permitidos.get(cod));
    if (seleccionados.some(item => !item)) {
        throw Object.assign(new Error('La baja incluye productos fuera de tu alcance.'), { status: 403 });
    }
    const preciosOriginales = JSON.parse(pendiente.PRODBASE);
    if (preciosOriginales.length !== seleccionados.length) {
        throw new Error('La baja pendiente no tiene una ficha de PRODBASE por producto.');
    }
    const precios = preciosOriginales.map((precio, indice) => ({
        ...precio,
        COLOR: seleccionados[indice].DETALLE_COLOR,
    }));
    const archivos = generarDbiDesactivacion({
        productos: seleccionados.filter(activo).map(item => ({ CODIGO: item.CODIGO_ERP })),
        precios,
    });
    const idNuevo = randomUUID();
    if (!await bajas.reservarReenvio(idEnvio, idNuevo)) throw conflicto();
    let enviados;
    try {
        enviados = await enviarDbiBaja(ruta, archivos);
    } catch (error) {
        await bajas.finalizarReenvio(idNuevo, error.envioBajaIncierto ? precios : null);
        throw error;
    }
    await bajas.finalizarReenvio(idNuevo, precios);
    return enviados;
}

module.exports = { vistaDesactivacion, enviarDesactivacion, confirmarBaja, reenviarBaja };
