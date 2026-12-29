const express = require('express');

const router = express.Router();

const altasService =
    require('../services/altas.service');

const exportacionService =
    require('../services/exportacion.service');

const modelosBusquedaService =
    require('../services/modelosBusqueda.service');

const borradorExcelService =
    require('../services/borradorExcel.service');

const imagenesAltaService =
    require('../services/imagenesAlta.service');

const reordenAltaService =
    require('../services/reordenAlta.service');

const {
    ejecutarProductosErpProgramado
} = require('../jobs/productosErpSync.scheduler');

const archiver = require('archiver');

const {
    requerirAutenticacion,
    requerirEmpresa,
    requerirEscrituraEmpresa,
    requerirAccesoAlta
} =
    require('../middlewares/auth.middleware');


router.use(
    requerirAutenticacion
);


/* ============================================================
   CREAR ALTA
   ============================================================ */

router.post('/', requerirEmpresa, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const resultado =
            await altasService.crearAlta(
                {
                    ...(req.body || {}),
                    idEmpresa: req.idEmpresa,
                    usuario: req.usuario.usuario
                },
                req.usuario
            );

        res.status(201).json({
            ok: true,
            mensaje: 'Alta creada correctamente.',
            resultado
        });
    } catch (error) {
        res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});


/* ============================================================
   LISTAR ALTAS
   ============================================================ */

router.post('/reportes/compra', requerirEmpresa, async (req, res) => {
    try {
        const { generarReporteAltasCompra } = require('../services/reporteAltasCompra.service');
        const resultado = await generarReporteAltasCompra({
            idEmpresa: req.idEmpresa, acceso: req.accesoEmpresa,
            ids: req.body?.ids, tipo: req.body?.tipo
        });
        res.attachment(resultado.nombre);
        return res.send(resultado.buffer);
    } catch (error) {
        return res.status(error.status || 400).json({ ok: false, mensaje: error.message });
    }
});

router.get('/', requerirEmpresa, async (req, res) => {
    try {
        const resultado =
            await altasService.listarAltas(req.idEmpresa, req.accesoEmpresa);

        res.json({
            ok: true,
            resultado
        });
    } catch (error) {
        res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});

/* ============================================================
   SIMULAR IMPORTACION DE REORDEN HISTORICO (NO GRABA DATOS)
   ============================================================ */

router.get('/reorden/template', requerirEmpresa, requerirEscrituraEmpresa, (req, res) => {
    try {
        const archivo = reordenAltaService.generarTemplateReorden();
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="IMPORTAR_REORDER_TEMPLATE.xlsx"');
        res.send(archivo);
    } catch (error) {
        res.status(500).json({ ok: false, mensaje: error.message });
    }
});

router.post('/variantes-excel', requerirEmpresa, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const datos = await require('../services/variantesExcel.service').importar({
            archivoBase64: req.body?.archivoBase64, confirmar: req.body?.confirmar === true,
            idEmpresa: req.idEmpresa, usuario: req.usuario.usuario, contextoUsuario: req.usuario
        });
        res.json({ ok: true, datos });
    } catch (e) {
        res.status(400).json({ ok: false, mensaje: e.message });
    }
});

router.post('/reorden/preview', requerirEmpresa, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const resultado = await reordenAltaService.simularReorden({
            idEmpresa: req.idEmpresa,
            tipoProducto: req.body?.tipoProducto,
            nombreArchivo: req.body?.nombreArchivo,
            archivoBase64: req.body?.archivoBase64
        });
        res.json({ ok: true, mensaje: 'Simulación generada. No se guardaron Altas.', resultado });
    } catch (error) {
        res.status(400).json({ ok: false, mensaje: error.message });
    }
});

router.post('/reorden/confirmar', requerirEmpresa, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const resultado = await reordenAltaService.confirmarReorden({
            idEmpresa: req.idEmpresa,
            tipoProducto: req.body?.tipoProducto,
            nombreArchivo: req.body?.nombreArchivo,
            archivoBase64: req.body?.archivoBase64,
            usuario: req.usuario.usuario,
            contextoUsuario: req.usuario
        });
        res.status(201).json({ ok: true, mensaje: 'Borradores de reorden creados correctamente.', resultado });
    } catch (error) {
        res.status(400).json({ ok: false, mensaje: error.message });
    }
});


/* ============================================================
   ACTUALIZAR ESTADO ERP DE UN ALTA
   ============================================================ */

router.post('/:id/actualizar-erp', requerirAccesoAlta, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const alta = await altasService.obtenerAlta(req.params.id);

        if (!alta) {
            return res.status(404).json({
                ok: false,
                mensaje: 'Alta no encontrada.'
            });
        }

        const resultado = await ejecutarProductosErpProgramado(
            alta.CODIGO_EMPRESA
        );

        if (resultado?.omitida) {
            return res.status(409).json({
                ok: false,
                mensaje: 'Ya hay una actualización del maestro de productos en curso. Reintentá en unos instantes.'
            });
        }

        if (!resultado?.ok) {
            const mensaje = resultado?.motivo === 'TIMEOUT'
                ? 'La actualización del maestro superó el tiempo máximo permitido.'
                : 'No se pudo completar la actualización del maestro de productos de Presea.';

            return res.status(502).json({
                ok: false,
                mensaje
            });
        }

        const altaActualizada = await altasService.obtenerAlta(req.params.id);

        return res.json({
            ok: true,
            mensaje: 'Alta actualizada con el maestro de productos de Presea.',
            resultado: {
                alta: altaActualizada,
                sincronizacion: resultado
            }
        });
    } catch (error) {
        return res.status(500).json({
            ok: false,
            mensaje: error.message
        });
    }
});


/* ============================================================
   AGREGAR DETALLE / PRODUCTOS
   ============================================================ */

router.post('/:id/desde-modulo', requerirAccesoAlta, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const datos = await altasService.generarDesdeModulo(req.params.id, {
            ...req.body, usuario: req.usuario.usuario
        }, req.usuario, req.body?.confirmar === true);
        res.json({ ok: true, datos });
    } catch (error) {
        res.status(400).json({ ok: false, mensaje: error.message });
    }
});

router.post('/:id/detalle', requerirAccesoAlta, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const resultado =
            await altasService.agregarDetalle(
                req.params.id,
                {
                    ...(req.body || {}),
                    usuario: req.usuario.usuario
                },
                req.usuario
            );

        res.status(201).json({
            ok: true,
            mensaje:
                `${resultado.cantidad} productos agregados correctamente.`,
            resultado
        });
    } catch (error) {
        res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});


/* ============================================================
   EDITAR INFORMACION ADICIONAL DE UNA FAMILIA
   ============================================================ */

router.put('/:id/detalle/:idDetalle/informacion', requerirAccesoAlta, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const resultado =
            await altasService.actualizarInformacionFamilia(
                req.params.id,
                req.params.idDetalle,
                {
                    ...(req.body || {}),
                    usuario: req.usuario?.usuario || req.usuario?.USUARIO || 'SISTEMA'
                },
                req.usuario
            );

        res.json({
            ok: true,
            mensaje: resultado.familiaRegenerada
                ? 'Color/curva y familia actualizados correctamente.'
                : 'Información de la familia actualizada correctamente.',
            resultado
        });
    } catch (error) {
        res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});


/* ============================================================
   ELIMINAR DETALLE
   ============================================================ */

router.delete('/:id/detalle/:idDetalle', requerirAccesoAlta, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const resultado =
            await altasService.eliminarDetalle(
                req.params.id,
                req.params.idDetalle
            );

        res.json({
            ok: true,
            mensaje: 'Producto eliminado correctamente.',
            resultado
        });
    } catch (error) {
        res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});


/* ============================================================
   VALIDAR ALTA
   ============================================================ */

router.post('/:id/validar', requerirAccesoAlta, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const resultado =
            await altasService.validarAlta(
                req.params.id,
                {
                    ...(req.body || {}),
                    usuario: req.usuario.usuario
                }
            );

        res.json({
            ok: true,
            mensaje: 'Alta validada correctamente.',
            resultado
        });
    } catch (error) {
        res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});


/* ============================================================
   ANULAR ALTA
   ============================================================ */

router.post('/:id/anular', requerirAccesoAlta, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const resultado =
            await altasService.anularAlta(
                req.params.id,
                {
                    ...(req.body || {}),
                    usuario: req.usuario.usuario
                }
            );

        res.json({
            ok: true,
            mensaje: 'Alta anulada correctamente.',
            resultado
        });
    } catch (error) {
        res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});


/* ============================================================
   PREVIEW EXPORTACION
   ============================================================ */

router.get('/:id/exportacion/preview', requerirAccesoAlta, async (req, res) => {
    try {
        const resultado =
            await exportacionService.obtenerPreview(
                req.params.id
            );

        res.json({
            ok: true,
            mensaje: 'Preview de exportación generado correctamente.',
            resultado
        });
    } catch (error) {
        res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});


/* ============================================================
   EXPORTAR PREVIEW A EXCEL
   ============================================================ */

router.get('/:id/exportacion/preview-excel', requerirAccesoAlta, async (req, res) => {
    try {
        const resultado =
            await exportacionService.exportarPreviewExcel(
                req.params.id
            );

        res.setHeader(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );

        res.setHeader(
            'Content-Disposition',
            `attachment; filename="${resultado.nombreArchivo}"`
        );

        res.setHeader(
            'Content-Length',
            resultado.buffer.length
        );

        res.end(
            resultado.buffer
        );

    } catch (error) {
        res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});


/* ============================================================
   EXPORTAR DBI
   ============================================================ */

router.post('/exportacion/lote', requerirEmpresa, requerirEscrituraEmpresa, async (req, res) => {
    const { ids, firma } = req.body || {};
    if (!Array.isArray(ids) || !ids.length || !ids.every(id => Number.isSafeInteger(id) && id > 0) ||
        new Set(ids).size !== ids.length) {
        return res.status(400).json({ ok: false, mensaje: 'Seleccioná altas válidas sin repetir.' });
    }
    try {
        for (const id of ids) {
            const solicitud = Object.create(req);
            solicitud.params = { id };
            let permitido = false;
            await requerirAccesoAlta(solicitud, res, () => { permitido = true; });
            if (!permitido) return;
            if (Number(solicitud.idEmpresa) !== Number(req.idEmpresa)) {
                return res.status(403).json({ ok: false, mensaje: 'Seleccioná altas de la empresa activa.' });
            }
            if (solicitud.altaSeguridad.ESTADO !== 'VALIDADO') {
                return res.status(409).json({ ok: false, mensaje: 'El alta ' + id + ' ya no está validada.' });
            }
        }
        const resultado = await require('../services/exportacionLote.service')
            .procesarLote(ids, req.usuario.usuario, firma);
        res.json({ ok: true, resultado });
    } catch (error) {
        res.status(error.status || 400).json({ ok: false, mensaje: error.message });
    }
});

router.post('/:id/exportar', requerirAccesoAlta, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const resultado =
            await exportacionService.exportar(
                req.params.id,
                {
                    ...(req.body || {}),
                    usuario: req.usuario.usuario
                }
            );

        res.json({
            ok: true,
            mensaje: 'Archivo DBI generado correctamente.',
            resultado
        });
    } catch (error) {
        res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});


/* ============================================================
   EXCEL DEL ALTA DE MODULOS
   DISPONIBLE DURANTE EL CIRCUITO ACTIVO DEL ALTA
   ============================================================ */

router.get('/:id/borrador-excel', requerirAccesoAlta, async (req, res) => {
    try {

        const protocolo =
            req.get('x-forwarded-proto') ||
            req.protocol;

        const host =
            req.get('host');

        const baseUrl =
            `${protocolo}://${host}`;


        const resultado =
            await borradorExcelService
                .generarBorradorExcel(
                    req.params.id,
                    baseUrl,
                    req.query.tipo
                );


        res.setHeader(
            'Content-Type',
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        );

        res.setHeader(
            'Content-Disposition',
            `attachment; filename="${resultado.nombreArchivo}"`
        );

        res.setHeader(
            'Content-Length',
            resultado.buffer.length
        );


        res.end(
            resultado.buffer
        );

    } catch (error) {

        res.status(
            400
        ).json({
            ok:
                false,

            mensaje:
                error.message
        });
    }
});


/* ============================================================
   DESCARGAR IMAGENES DEL ALTA
   ============================================================ */

router.get('/:id/imagenes.zip', requerirAccesoAlta, async (req, res) => {
    try {
        const resultado =
            await imagenesAltaService.prepararDescargaImagenesAlta(req.params.id);

        res.setHeader('Content-Type', 'application/zip');
        res.setHeader(
            'Content-Disposition',
            `attachment; filename="${resultado.nombreArchivo}"`
        );

        const zip = archiver('zip', { zlib: { level: 9 } });
        zip.on('error', error => res.destroy(error));
        zip.pipe(res);

        for (const imagen of resultado.archivos) {
            zip.file(imagen.archivo, { name: imagen.nombre });
        }

        zip.append(resultado.csv, { name: 'referencias_productos.csv' });
        await zip.finalize();
    } catch (error) {
        if (res.headersSent) return res.destroy(error);
        return res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});

router.post('/:id/recuperar-imagenes-historicas', requerirAccesoAlta, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const resultado = await imagenesAltaService.recuperarImagenesHistoricasAlta(
            req.params.id,
            { usuario: req.usuario.usuario }
        );
        return res.json({
            ok: true,
            mensaje: `${resultado.recuperadas} imágenes recuperadas; ${resultado.faltantes} pendientes.`,
            resultado
        });
    } catch (error) {
        return res.status(400).json({ ok: false, mensaje: error.message });
    }
});

router.post('/:id/fotos-erp', requerirAccesoAlta, requerirEscrituraEmpresa, async (req, res) => {
    try {
        const resultado = await imagenesAltaService.enviarFotosAltaErp(
            req.params.id,
            { usuario: req.usuario.usuario }
        );
        return res.json({
            ok: true,
            mensaje: `${resultado.cantidad} fotos procesadas para ERP.`,
            resultado
        });
    } catch (error) {
        return res.status(400).json({ ok: false, mensaje: error.message });
    }
});

router.get('/:id/fotos-erp/estado', requerirAccesoAlta, async (req, res) => {
    return res.json({
        ok: true,
        resultado: imagenesAltaService.obtenerEstadoEnvioFotosErp(req.params.id)
    });
});


/* ============================================================
   BUSCAR MODELOS DEL ALTA
   ============================================================ */

router.get('/:id/modelos', requerirAccesoAlta, async (req, res) => {
    try {
        const resultado =
            await modelosBusquedaService.buscarModelosPorAlta(
                req.params.id,
                req.query.buscar || '',
                req.query.limite || 60
            );

        res.json({
            ok: true,
            cantidad: resultado.cantidad,
            criterio: resultado.criterio,
            datos: resultado.datos
        });
    } catch (error) {
        res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});


/* ============================================================
   OBTENER ALTA POR ID
   IMPORTANTE: DEJAR ESTA RUTA AL FINAL
   ============================================================ */

router.get('/:id', requerirAccesoAlta, async (req, res) => {
    try {
        const resultado =
            await altasService.obtenerAlta(req.params.id);

        if (!resultado) {
            return res.status(404).json({
                ok: false,
                mensaje: 'Alta no encontrada.'
            });
        }

        res.json({
            ok: true,
            resultado
        });
    } catch (error) {
        res.status(400).json({
            ok: false,
            mensaje: error.message
        });
    }
});


module.exports = router;
