const express = require("express");
const desactivacion = require('../services/desactivacionProductos.service');

const router =
  express.Router();

const maestrosService =
  require("../services/maestros.service");

const {
  requerirAutenticacion,
  requerirEmpresa,
  requerirEscrituraEmpresa
} =
  require("../middlewares/auth.middleware");


router.use(
  requerirAutenticacion
);


function responderError(
  res,
  error
) {

  return res
    .status(error.status || 400)
    .json({
      ok: false,
      mensaje: error.message
    });
}


function crearRutaSimple(
  metodoService
) {

  return [
    requerirEmpresa,

    async (req, res) => {

      try {

        const datos =
          await metodoService({
            idEmpresa:
              req.idEmpresa,

            acceso:
              req.accesoEmpresa
          });

        res.json({
          ok: true,
          idEmpresa:
            req.idEmpresa,
          cantidad:
            datos.length,
          datos
        });

      } catch (error) {

        console.error(error);

        responderError(
          res,
          error
        );
      }
    }
  ];
}


/* ============================================================
   MAESTROS
   ============================================================ */

router.get(
  "/anos",
  ...crearRutaSimple(
    maestrosService.obtenerAnos
  )
);

router.get(
  "/marcas",
  ...crearRutaSimple(
    maestrosService.obtenerMarcas
  )
);

router.get(
  "/rubros",
  ...crearRutaSimple(
    maestrosService.obtenerRubros
  )
);

router.get(
  "/temporadas",
  ...crearRutaSimple(
    maestrosService.obtenerTemporadas
  )
);

router.get(
  "/colores",
  ...crearRutaSimple(
    maestrosService.obtenerColores
  )
);

router.get(
  "/grupos",
  ...crearRutaSimple(
    maestrosService.obtenerGrupos
  )
);

router.get(
  "/subgrupos",
  ...crearRutaSimple(
    maestrosService.obtenerSubgrupos
  )
);

router.get(
  "/lineas",
  ...crearRutaSimple(
    maestrosService.obtenerLineas
  )
);

router.get(
  "/deportes",
  ...crearRutaSimple(
    maestrosService.obtenerDeportes
  )
);

router.get(
  "/edades",
  ...crearRutaSimple(
    maestrosService.obtenerEdades
  )
);

router.get(
  "/sexo",
  ...crearRutaSimple(
    maestrosService.obtenerSexo
  )
);

router.get(
  "/clasificaciones",
  ...crearRutaSimple(
    maestrosService.obtenerClasificaciones
  )
);

router.get(
  "/paises",
  ...crearRutaSimple(
    maestrosService.obtenerPaises
  )
);

router.get(
  "/origenes",
  ...crearRutaSimple(
    maestrosService.obtenerOrigenes
  )
);

router.get(
  "/talles",
  ...crearRutaSimple(
    maestrosService.obtenerTalles
  )
);

router.get(
  "/talles-modulos",
  ...crearRutaSimple(
    maestrosService.obtenerTallesModulos
  )
);

router.get(
  "/consulta/talles-modulos",
  ...crearRutaSimple(
    maestrosService.obtenerTallesModulosConsulta
  )
);

router.get(
  "/consulta/modelos",
  ...crearRutaSimple(
    maestrosService.consultarModelos
  )
);

router.get(
  "/consulta/productos",
  ...crearRutaSimple(
    contexto => maestrosService.consultarProductos({ ...contexto, incluirBajas: true })
  )
);

router.post('/consulta/productos/desactivacion/vista', requerirEmpresa, requerirEscrituraEmpresa, async (req, res) => {
  try {
    const contexto = { idEmpresa: req.idEmpresa, acceso: req.accesoEmpresa };
    const vista = await desactivacion.vistaDesactivacion(contexto, req.body?.codigoAlfa);
    res.json({ ok: true, vista });
  } catch (error) { responderError(res, error); }
});

router.post('/consulta/productos/desactivacion/enviar', requerirEmpresa, requerirEscrituraEmpresa, async (req, res) => {
  try {
    const contexto = { idEmpresa: req.idEmpresa, acceso: req.accesoEmpresa };
    const archivos = await desactivacion.enviarDesactivacion(contexto, req.body?.codigoAlfa, req.body?.sueltos, {
      soloProdbase: req.body?.soloProdbase === true,
    });
    res.json({ ok: true, archivos });
  } catch (error) { responderError(res, error); }
});

router.post('/consulta/productos/desactivacion/confirmar', requerirEmpresa, requerirEscrituraEmpresa, async (req, res) => {
  try {
    const contexto = { idEmpresa: req.idEmpresa, acceso: req.accesoEmpresa };
    await desactivacion.confirmarBaja(contexto, req.body?.codigoAlfa, req.body?.idEnvio);
    res.json({ ok: true });
  } catch (error) { responderError(res, error); }
});

router.post('/consulta/productos/desactivacion/reenviar', requerirEmpresa, requerirEscrituraEmpresa, async (req, res) => {
  try {
    const contexto = { idEmpresa: req.idEmpresa, acceso: req.accesoEmpresa };
    const archivos = await desactivacion.reenviarBaja(contexto, req.body?.codigoAlfa, req.body?.idEnvio);
    res.json({ ok: true, archivos });
  } catch (error) { responderError(res, error); }
});

function registrarLoteDisponibilidad(operacion, activar) {
  const ruta = '/consulta/productos/' + operacion + '/lote';
  router.post(ruta + '/vista', requerirEmpresa, requerirEscrituraEmpresa, async (req, res) => {
    try {
      const contexto = { idEmpresa: req.idEmpresa, acceso: req.accesoEmpresa };
      const vista = await desactivacion.vistaBajaMultiple(contexto, req.body?.codigos, activar);
      res.json({ ok: true, vista });
    } catch (error) { responderError(res, error); }
  });

  router.post(ruta + '/enviar', requerirEmpresa, requerirEscrituraEmpresa, async (req, res) => {
    try {
      const contexto = { idEmpresa: req.idEmpresa, acceso: req.accesoEmpresa };
      const archivos = await desactivacion.enviarBajaMultiple(contexto, req.body?.codigos, req.body?.sueltos, activar);
      res.json({ ok: true, archivos });
    } catch (error) { responderError(res, error); }
  });
}

registrarLoteDisponibilidad('desactivacion', false);
registrarLoteDisponibilidad('activacion', true);

router.get('/consulta/productos/imagen-historica', requerirEmpresa, async (req, res) => {
  try {
    const codigoAlfa = typeof req.query.codigoAlfa === 'string' ? req.query.codigoAlfa.trim().toUpperCase() : '';
    if (!/^[A-Z0-9]{14,15}$/.test(codigoAlfa)) return res.sendStatus(404);
    const acceso = req.accesoEmpresa;
    const [producto] = await maestrosService.consultarProductos({ idEmpresa: req.idEmpresa, acceso, codigoAlfa });
    if (!producto || producto.ID_ALTA) return res.sendStatus(404);
    const archivo = await require('../services/imagenesAlta.service').buscarImagenHistoricaMaestro(acceso, producto);
    if (!archivo) return res.sendStatus(404);
    return res.sendFile(archivo, { maxAge: '5m', cacheControl: false, headers: { 'Cache-Control': 'private, max-age=300, must-revalidate', Vary: 'Cookie, x-id-empresa' } });
  } catch (error) {
    return responderError(res, error);
  }
});

router.get('/consulta/productos/exportar', requerirEmpresa, async (req, res) => {
  try {
    const filas = await maestrosService.consultarProductos({
      idEmpresa: req.idEmpresa,
      acceso: req.accesoEmpresa
    });
    const archivo = maestrosService.exportarConsultaMaestros('PRODUCTOS', filas);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="MAESTRO_PRODUCTOS.xlsx"');
    res.send(archivo);
  } catch (error) { responderError(res, error); }
});

router.post('/consulta/exportar', requerirEmpresa, (req, res) => {
  try {
    const archivo = maestrosService.exportarConsultaMaestros(req.body?.tipo, req.body?.filas);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="MAESTRO_${String(req.body?.tipo || 'CONSULTA').toUpperCase()}.xlsx"`);
    res.send(archivo);
  } catch (error) { responderError(res, error); }
});


/* ============================================================
   PROVEEDORES
   ============================================================ */

router.get(
  "/proveedores",
  requerirEmpresa,
  async (req, res) => {

    try {

      const rubro =
        req.query.rubro
          ? String(req.query.rubro).trim()
          : null;

      const marca =
        req.query.marca
          ? String(req.query.marca).trim()
          : null;

      const datos =
        await maestrosService.obtenerProveedores({
          idEmpresa:
            req.idEmpresa,

          acceso:
            req.accesoEmpresa,

          rubro,
          marca
        });

      res.json({
        ok: true,
        idEmpresa:
          req.idEmpresa,
        cantidad:
          datos.length,
        filtros: {
          rubro,
          marca
        },
        datos
      });

    } catch (error) {

      console.error(error);

      responderError(
        res,
        error
      );
    }
  }
);


/* ============================================================
   LICENCIAS DE MODELOS
   ============================================================ */

router.get(
  "/licencias-modelos",
  requerirEmpresa,
  async (req, res) => {

    try {

      const marca =
        req.query.marca
          ? String(req.query.marca).trim()
          : null;

      const rubro =
        req.query.rubro
          ? String(req.query.rubro).trim()
          : null;

      const datos =
        await maestrosService.obtenerLicenciasModelos({
          incluirOtrosRubros: req.query.incluirOtrosRubros === 'true',
          idEmpresa:
            req.idEmpresa,

          acceso:
            req.accesoEmpresa,

          marca,
          rubro
        });

      res.json({
        ok: true,
        idEmpresa:
          req.idEmpresa,
        cantidad:
          datos.length,
        filtros: {
          marca,
          rubro
        },
        datos
      });

    } catch (error) {

      console.error(error);

      responderError(
        res,
        error
      );
    }
  }
);


/* ============================================================
   MODELOS
   ============================================================ */

router.get(
  "/modelos",
  requerirEmpresa,
  async (req, res) => {

    try {

      const marca =
        req.query.marca
          ? String(req.query.marca).trim()
          : null;

      const rubro =
        req.query.rubro
          ? String(req.query.rubro).trim()
          : null;

      const texto =
        req.query.texto
          ? String(req.query.texto).trim()
          : null;

      const licencia =
        req.query.licencia
          ? String(req.query.licencia).trim()
          : null;

      const datos =
        await maestrosService.buscarModelos({
          idEmpresa:
            req.idEmpresa,

          acceso:
            req.accesoEmpresa,

          marca,
          rubro,
          texto,
          licencia
        });

      res.json({
        ok: true,
        idEmpresa:
          req.idEmpresa,
        cantidad:
          datos.length,
        filtros: {
          marca,
          rubro,
          texto,
          licencia
        },
        datos
      });

    } catch (error) {

      console.error(error);

      responderError(
        res,
        error
      );
    }
  }
);


module.exports =
  router;
