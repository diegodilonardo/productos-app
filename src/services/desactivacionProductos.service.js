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

async function prepararDesactivacion(contexto, codigoAlfa, { consultarInactivo = false, activar = false, porCodigoPermitido, cargarDatos } = {}) {
    const principalCodigo = codigo(codigoAlfa);
    if (!porCodigoPermitido) {
        const permitidos = await maestros.consultarProductos(contexto);
        porCodigoPermitido = new Map(permitidos.map(item => [codigo(item.CODIGO_ALFA), item]));
    }
    const principal = porCodigoPermitido.get(principalCodigo);
    if (!principal || (!consultarInactivo && !activo(principal))) {
        throw new Error('El producto está inhabilitado o fuera de tu alcance.');
    }

    const tipo = codigo(principal.TIPO_PRODUCTO);
    const esModulo = tipo === 'MODULO';
    if (!esModulo && !['PAR_SUELTO', 'PRIMERA', 'SEGUNDA'].includes(tipo)) {
        throw new Error('El producto debe estar identificado como módulo o suelto para preparar su baja.');
    }
    if (!activar && !activo(principal)) {
        return { principal, porCodigoPermitido, vista: {
            principal: { detalle: principal.DETALLE_PRODUCTO || principalCodigo, tipo, curvasActivas: 0 },
            sueltos: [], fueraDeAlcance: 0, relacionesDisponibles: false,
        } };
    }

    const { relaciones, porCodigo, porCurva, curvasPorSuelto, secundarias } =
        await (cargarDatos ? cargarDatos() : cargarDatosRelaciones(contexto));
    const relacionesDisponibles = Boolean(relaciones && (esModulo ? porCurva.has(principalCodigo) : relaciones.size));

    const resumir = (cod, producto) => {
        const curvas = (curvasPorSuelto.get(cod) || []).filter(modulo => modulo !== principalCodigo);
        return {
            codigoAlfa: cod,
            detalle: producto.DETALLE_PRODUCTO || producto.DETALLE_MODELO || cod,
            tipo: secundarias.has(cod) ? 'SEGUNDA' : codigo(producto.TIPO_PRODUCTO),
            curvasActivas: curvas.length,
            curvasVisibles: curvas.filter(modulo => porCodigoPermitido.has(modulo)),
        };
    };
    const relacionados = new Map();
    let fueraDeAlcance = 0;
    for (const cod of porCurva.get(principalCodigo) || []) {
        if (!activar && !activo(porCodigo.get(cod))) continue;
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

async function cargarDatosRelaciones(contexto, incluirInactivos = false) {
    const [relaciones, productos] = await Promise.all([
        cargarRelaciones(contexto.idEmpresa, { sinFallback: true }).catch(error => {
            console.warn(`[BAJA PRODUCTOS] Relaciones no disponibles para empresa ${contexto.idEmpresa}: ${error.message}`);
            return null;
        }),
        repositorio.consultarProductos(contexto.idEmpresa),
    ]);
    const porCodigo = new Map(productos.map(item => [codigo(item.CODIGO_ALFA), item]));
    const porCurva = new Map();
    const curvasPorSuelto = new Map();
    const secundarias = new Set();
    for (const [modulo, relacionados] of relaciones || []) {
        const moduloActivo = activo(porCodigo.get(modulo));
        if (!moduloActivo && !incluirInactivos) continue;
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
        if (!moduloActivo) continue;
        for (const suelto of sueltos) {
            if (!curvasPorSuelto.has(suelto)) curvasPorSuelto.set(suelto, []);
            curvasPorSuelto.get(suelto).push(modulo);
        }
    }
    return { relaciones, porCodigo, porCurva, curvasPorSuelto, secundarias };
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
    return enviarSeleccion(contexto, ruta, seleccionados);
}

async function enviarSeleccion(contexto, ruta, seleccionados, estadosProdbase, activar = false) {
    const datosDbi = {
        productos: seleccionados.filter(item => activar || activo(item)).map(item => ({ CODIGO: item.CODIGO_ERP })),
        precios: seleccionados.map(item => ({
            ...(activar && { ACTIVACION: true }),
            COD_MODELO: item.CODIGO_MODELO,
            COD_CURVA: item.CODIGO_MODULO || item.CODIGO_TALLE,
            COD_ANO: item.CODIGO_ANO,
            DCOD_TEM: item.DETALLE_TEMPORADA,
            COLOR: item.DETALLE_COLOR,
        })),
    };
    const archivos = generarDbiDesactivacion({
        ...datosDbi,
        activar,
        precios: activar ? datosDbi.precios : datosDbi.precios.filter((_, indice) => estadoProductoProdbase(estadosProdbase, seleccionados[indice]) !== true),
    });
    const idEnvio = randomUUID();
    try {
        await bajas.reservarBaja({
            ruta, idEnvio, idEmpresa: contexto.idEmpresa,
            productos: seleccionados.map(item => codigo(item.CODIGO_ALFA)),
            precios: datosDbi.precios,
        });
    } catch (error) {
        if ([2601, 2627].includes(error.number)) {
            throw Object.assign(new Error('Hay una operación anterior pendiente de confirmación en Presea para esta carpeta.'), { status: 409 });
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

async function prepararBajaMultiple(contexto, codigos, activar = false) {
    if (!Array.isArray(codigos) || !codigos.length || codigos.some(valor => typeof valor !== 'string' || !codigo(valor))) {
        throw new Error('Seleccioná los productos que querés procesar.');
    }
    const principales = new Map();
    const sueltos = new Map();
    const vistaPrincipales = [];
    const vistaSueltos = new Map();
    const modulosSinRelaciones = [];
    const codigosUnicos = new Set(codigos.map(codigo));
    const [permitidos, estadosProdbase] = await Promise.all([
        maestros.consultarProductos(contexto),
        obtenerEstadosProdbase(contexto.acceso),
    ]);
    if (activar && !estadosProdbase?.size) {
        throw new Error('Para reactivar productos se necesita el maestro de PRODBASE disponible.');
    }
    const porCodigoPermitido = new Map(permitidos.map(item => [codigo(item.CODIGO_ALFA), item]));
    const marcas = new Set([...codigosUnicos].map(cod => codigo(porCodigoPermitido.get(cod)?.CODIGO_MARCA)));
    if (marcas.size !== 1 || marcas.has('')) {
        throw new Error('Seleccioná productos de una misma marca con ficha disponible para enviarlos juntos.');
    }
    const ruta = await resolverRuta(contexto, porCodigoPermitido.get(codigosUnicos.values().next().value));
    if (!ruta) throw new Error('La marca no tiene una carpeta FTP de exportación activa.');
    if (await bajas.obtenerBaja(ruta, contexto.idEmpresa)) {
        throw Object.assign(new Error('Hay una baja pendiente para esta carpeta. Consultala antes de enviar otro lote.'), { status: 409 });
    }
    let datosRelaciones;
    const cargarDatos = () => datosRelaciones ||= cargarDatosRelaciones(contexto, activar);
    let confirmados;
    for (const cod of codigosUnicos) {
        const { principal, relacionados, vista } = await prepararDesactivacion(contexto, cod, {
            consultarInactivo: true, activar, porCodigoPermitido, cargarDatos,
        });
        const stockInactivo = !activo(principal);
        const precioInactivo = estadoProductoProdbase(estadosProdbase, principal);
        if (activar && !stockInactivo && precioInactivo !== true) {
            throw new Error('El producto ' + cod + ' no tiene una baja verificable. Actualizá los maestros.');
        }
        if (!activar && stockInactivo && precioInactivo === null && !confirmados) {
            confirmados = new Set((await bajas.listarProductosConProdbaseConfirmado(contexto.idEmpresa)).map(item => item.CODIGO_ALFA));
        }
        if (!activar && stockInactivo && (precioInactivo ?? confirmados?.has(cod))) {
            throw new Error(`El producto ${cod} ya figura inhabilitado en STOCK y PRODBASE. Quitalo de la selección.`);
        }
        if ((activar || !stockInactivo) && !vista.relacionesDisponibles) {
            if (vista.principal.tipo !== 'MODULO') throw new Error(`No se pudieron verificar las curvas del suelto ${cod}.`);
            modulosSinRelaciones.push(cod);
        }
        principales.set(cod, principal);
        vistaPrincipales.push({ ...vista.principal, stockPendiente: activar || !stockInactivo, prodbasePendiente: activar || precioInactivo !== true });
        for (const relacionado of vista.sueltos) {
            if (codigosUnicos.has(relacionado.codigoAlfa)) continue;
            const suelto = relacionados.get(relacionado.codigoAlfa);
            if (activar && activo(suelto) && estadoProductoProdbase(estadosProdbase, suelto) !== true) continue;
            sueltos.set(relacionado.codigoAlfa, suelto);
            if (!vistaSueltos.has(relacionado.codigoAlfa)) vistaSueltos.set(relacionado.codigoAlfa, relacionado);
        }
    }
    return {
        ruta, principales, sueltos, estadosProdbase,
        vista: { principales: vistaPrincipales, sueltos: [...vistaSueltos.values()], modulosSinRelaciones },
    };
}

async function vistaBajaMultiple(contexto, codigos, activar = false) {
    return (await prepararBajaMultiple(contexto, codigos, activar)).vista;
}

async function enviarBajaMultiple(contexto, codigos, codigosSueltos, activar = false) {
    if (!Array.isArray(codigosSueltos)) throw new Error('La selección de sueltos es inválida.');
    const { ruta, principales, sueltos, estadosProdbase } = await prepararBajaMultiple(contexto, codigos, activar);
    for (const cod of new Set(codigosSueltos.map(codigo))) {
        if (!sueltos.has(cod)) throw new Error(`El suelto ${cod} ya no está disponible para este lote.`);
        principales.set(cod, sueltos.get(cod));
    }
    return enviarSeleccion(contexto, ruta, [...principales.values()], estadosProdbase, activar);
}

module.exports = { vistaDesactivacion, enviarDesactivacion, confirmarBaja, reenviarBaja, vistaBajaMultiple, enviarBajaMultiple };
