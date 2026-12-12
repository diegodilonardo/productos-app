const { getConnection, sql } = require("../config/database");

function codigoAlfaERPComparable(expresion) {
  const normalizado = `UPPER(LTRIM(RTRIM(ISNULL(${expresion}, ''))))`;
  return `CASE
    WHEN LEN(${normalizado}) = 15
      AND SUBSTRING(${normalizado}, 10, 1) = ' '
    THEN LEFT(${normalizado}, 4) + '0'
      + SUBSTRING(${normalizado}, 5, 5)
      + SUBSTRING(${normalizado}, 11, 5)
    ELSE ${normalizado}
  END`;
}

function alcanceMaestroComercialCompartido(alias) {
  return `${alias}.ID_EMPRESA IN (
    SELECT E_ALCANCE.ID_EMPRESA
    FROM dbo.EMPRESAS E_ORIGEN
    INNER JOIN dbo.EMPRESAS E_ALCANCE
      ON E_ALCANCE.ID_EMPRESA = E_ORIGEN.ID_EMPRESA
      OR (
        LTRIM(RTRIM(E_ORIGEN.CODIGO_EMPRESA)) IN ('0','70000','9000','15000')
        AND LTRIM(RTRIM(E_ALCANCE.CODIGO_EMPRESA)) IN ('0','70000','9000','15000')
      )
    WHERE E_ORIGEN.ID_EMPRESA = @ID_EMPRESA
  )`;
}

/* ============================================================
   CABECERA - MAESTROS
   ============================================================ */

async function buscarMarca(codigoMarca, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input("CODIGO_MARCA", sql.VarChar(5), codigoMarca)
    .input("ID_EMPRESA", sql.Int, idEmpresa).query(`
            SELECT TOP 1
                CODIGO_MARCA,
                DETALLE_MARCA
            FROM dbo.MAESTRO_MARCAS
            WHERE
                CODIGO_MARCA = @CODIGO_MARCA
                AND ID_EMPRESA = @ID_EMPRESA
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || null;
}

async function buscarRubro(codigoRubro, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input("CODIGO_RUBRO", sql.VarChar(1), codigoRubro)
    .input("ID_EMPRESA", sql.Int, idEmpresa).query(`
            SELECT TOP 1
                CODIGO_RUBRO,
                DETALLE_RUBRO
            FROM dbo.MAESTRO_RUBROS
            WHERE
                CODIGO_RUBRO = @CODIGO_RUBRO
                AND ID_EMPRESA = @ID_EMPRESA
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || null;
}

async function buscarTemporada(codigoTemporada, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input("CODIGO_TEMPORADA", sql.VarChar(1), codigoTemporada)
    .input("ID_EMPRESA", sql.Int, idEmpresa).query(`
            SELECT TOP 1
                CODIGO_TEMPORADA,
                DETALLE_TEMPORADA
            FROM dbo.MAESTRO_TEMPORADAS
            WHERE
                CODIGO_TEMPORADA = @CODIGO_TEMPORADA
                AND ID_EMPRESA = @ID_EMPRESA
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || null;
}

async function buscarAno(codigoAno, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input("CODIGO_ANO", sql.VarChar(2), codigoAno)
    .input("ID_EMPRESA", sql.Int, idEmpresa).query(`
            SELECT TOP 1
                CODIGO_ANO,
                DETALLE_ANO
            FROM dbo.MAESTRO_ANOS
            WHERE
                CODIGO_ANO = @CODIGO_ANO
                AND ID_EMPRESA = @ID_EMPRESA
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || null;
}

/* ============================================================
   CREAR CABECERA
   ============================================================ */

async function crearAlta(datos) {
  const pool = await getConnection();

  const resultado = await pool
    .request()

    .input("ID_EMPRESA", sql.Int, datos.idEmpresa)

    .input("CODIGO_ALTA", sql.VarChar(50), datos.codigoAlta)

    .input("CODIGO_MARCA", sql.VarChar(5), datos.codigoMarca)

    .input("DETALLE_MARCA", sql.VarChar(30), datos.detalleMarca)

    .input("CODIGO_RUBRO", sql.VarChar(1), datos.codigoRubro)

    .input("DETALLE_RUBRO", sql.VarChar(30), datos.detalleRubro)

    .input("TIPO_PRODUCTO", sql.VarChar(20), datos.tipoProducto)

    .input("CODIGO_TEMPORADA", sql.VarChar(1), datos.codigoTemporada)

    .input("DETALLE_TEMPORADA", sql.VarChar(20), datos.detalleTemporada)

    .input("CODIGO_ANO", sql.VarChar(2), datos.codigoAno)

    .input("USUARIO_CREACION", sql.VarChar(100), datos.usuarioCreacion).query(`
            INSERT INTO dbo.ALTAS_PRODUCTOS
            (
                ID_EMPRESA,
                CODIGO_ALTA,

                CODIGO_MARCA,
                DETALLE_MARCA,

                CODIGO_RUBRO,
                DETALLE_RUBRO,

                TIPO_PRODUCTO,

                CODIGO_TEMPORADA,
                DETALLE_TEMPORADA,

                CODIGO_ANO,

                ESTADO,

                FECHA_CREACION,
                USUARIO_CREACION
            )

            OUTPUT INSERTED.*

            VALUES
            (
                @ID_EMPRESA,
                @CODIGO_ALTA,

                @CODIGO_MARCA,
                @DETALLE_MARCA,

                @CODIGO_RUBRO,
                @DETALLE_RUBRO,

                @TIPO_PRODUCTO,

                @CODIGO_TEMPORADA,
                @DETALLE_TEMPORADA,

                @CODIGO_ANO,

                'BORRADOR',

                SYSDATETIME(),
                @USUARIO_CREACION
            );
        `);

  return resultado.recordset[0];
}

/* ============================================================
   LISTAR CABECERAS
   ============================================================ */

async function listarAltas(idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool.request()
    .input("ID_EMPRESA", sql.Int, idEmpresa)
    .query(`
            SELECT
                A.ID_ALTA,
                A.CODIGO_ALTA,

                A.CODIGO_MARCA,
                A.DETALLE_MARCA,

                A.CODIGO_RUBRO,
                A.DETALLE_RUBRO,

                A.TIPO_PRODUCTO,

                A.CODIGO_TEMPORADA,
                A.DETALLE_TEMPORADA,

                A.CODIGO_ANO,

                (
                    SELECT TOP 1
                        CASE
                            WHEN NULLIF(
                                LTRIM(RTRIM(DL.LICENCIA)),
                                ''
                            ) IS NULL
                            THEN 'SIN LICENCIA'
                            ELSE LTRIM(RTRIM(DL.LICENCIA))
                        END
                    FROM dbo.ALTAS_PRODUCTOS_DETALLE DL
                    WHERE DL.ID_ALTA = A.ID_ALTA
                    ORDER BY DL.ID_DETALLE
                ) AS LICENCIA_ALTA,

                A.ESTADO,

                A.FECHA_CREACION,
                A.USUARIO_CREACION,

                A.FECHA_ANULACION,
                A.USUARIO_ANULACION,
                A.MOTIVO_ANULACION,

                (
                    SELECT COUNT(*)
                    FROM dbo.ALTAS_PRODUCTOS_DETALLE D
                    WHERE D.ID_ALTA = A.ID_ALTA
                ) AS CANTIDAD_PRODUCTOS,

                (
                    SELECT COUNT(*)
                    FROM dbo.ALTAS_PRODUCTOS_DETALLE DM
                    WHERE
                        DM.ID_ALTA = A.ID_ALTA
                        AND UPPER(LTRIM(RTRIM(ISNULL(DM.TIPO_PRODUCTO_DETALLE, '')))) = 'MODULO'
                        AND ISNULL(DM.GENERADO_AUTOMATICO, 0) = 0
                ) AS CANTIDAD_MODULOS

                ,(
                    SELECT COALESCE(SUM(
                        CASE
                            WHEN UPPER(LTRIM(RTRIM(ISNULL(DP.TIPO_PRODUCTO_DETALLE, '')))) = 'MODULO'
                                THEN ISNULL(DP.PARES, 0)
                            ELSE 1
                        END
                    ), 0)
                    FROM dbo.ALTAS_PRODUCTOS_DETALLE DP
                    WHERE
                        DP.ID_ALTA = A.ID_ALTA
                        AND ISNULL(DP.GENERADO_AUTOMATICO, 0) = 0
                ) AS CANTIDAD_PARES

                ,(
                    SELECT COUNT(DISTINCT PI.CODIGO_ALFA)
                    FROM dbo.ALTAS_PRODUCTOS_DETALLE DI
                    INNER JOIN dbo.PRODUCTOS PI
                        ON PI.ID_EMPRESA = DI.ID_EMPRESA
                       AND PI.CODIGO_ALFA = DI.CODIGO_ALFA
                    WHERE DI.ID_EMPRESA = A.ID_EMPRESA
                      AND DI.ID_ALTA = A.ID_ALTA
                      AND LTRIM(RTRIM(ISNULL(PI.C_ESTADIO, ''))) = '9'
                ) AS CANTIDAD_PRODUCTOS_INHABILITADOS

                ,PB.PRODUCTOS_BUSQUEDA

                ,CASE WHEN FE.ID_ENVIO IS NULL THEN CONVERT(BIT, 0) ELSE CONVERT(BIT, 1) END AS FOTOS_EN_PRESEA
                ,FE.FECHA_ENVIO AS FECHA_FOTOS_PRESEA
                ,FE.CANTIDAD_FOTOS AS CANTIDAD_FOTOS_PRESEA
                ,COALESCE(EA.CANTIDAD_EAN_EVALUADOS, 0) AS CANTIDAD_EAN_EVALUADOS
                ,COALESCE(EA.CANTIDAD_EAN_REQUERIDOS, 0) AS CANTIDAD_EAN_REQUERIDOS
                ,COALESCE(EA.CANTIDAD_EAN_DEFINITIVOS, 0) AS CANTIDAD_EAN_DEFINITIVOS

            FROM dbo.ALTAS_PRODUCTOS A
            OUTER APPLY (
                SELECT STUFF((
                    SELECT ' ' + CONCAT(
                        ISNULL(CONVERT(VARCHAR(80), DB.CODIGO_ALFA), ''), ' ',
                        ISNULL(CONVERT(VARCHAR(80), DB.CODIGO_MODELO), ''), ' ',
                        ISNULL(DB.DETALLE_MODELO, ''), ' ',
                        ISNULL(CONVERT(VARCHAR(80), DB.CODIGO_COLOR), ''), ' ',
                        ISNULL(DB.DETALLE_COLOR, ''), ' ',
                        ISNULL(DB.DETALLE_PRODUCTO, '')
                    )
                    FROM dbo.ALTAS_PRODUCTOS_DETALLE DB
                    WHERE DB.ID_EMPRESA = A.ID_EMPRESA
                      AND DB.ID_ALTA = A.ID_ALTA
                    FOR XML PATH(''), TYPE
                ).value('.', 'VARCHAR(MAX)'), 1, 1, '') AS PRODUCTOS_BUSQUEDA
            ) PB
            OUTER APPLY (
                SELECT TOP 1
                    E.ID_ENVIO,
                    E.FECHA_ENVIO,
                    E.CANTIDAD_COPIADAS + E.CANTIDAD_SIN_CAMBIOS AS CANTIDAD_FOTOS
                FROM dbo.ALTAS_PRODUCTOS_FOTOS_ERP_ENVIOS E
                WHERE E.ID_EMPRESA = A.ID_EMPRESA
                  AND E.ID_ALTA = A.ID_ALTA
                ORDER BY E.ID_ENVIO DESC
            ) FE
            OUTER APPLY (
                SELECT
                    COUNT(*) AS CANTIDAD_EAN_EVALUADOS,
                    SUM(CASE WHEN X.REQUIERE_EAN = 1 THEN 1 ELSE 0 END) AS CANTIDAD_EAN_REQUERIDOS,
                    SUM(CASE
                        WHEN X.REQUIERE_EAN = 1
                         AND NULLIF(LTRIM(RTRIM(X.EAN_ACTUAL)), '') IS NOT NULL
                         AND LTRIM(RTRIM(X.EAN_ACTUAL)) <> '7792800015157'
                        THEN 1 ELSE 0
                    END) AS CANTIDAD_EAN_DEFINITIVOS
                FROM (
                    SELECT DISTINCT
                        DE.CODIGO_ALFA,
                        COALESCE(RE.REQUIERE_EAN, CONVERT(BIT, 1)) AS REQUIERE_EAN,
                        COALESCE(
                            NULLIF(NULLIF(LTRIM(RTRIM(CONVERT(VARCHAR(20), GE.EAN_GS1))), ''), '7792800015157'),
                            NULLIF(NULLIF(LTRIM(RTRIM(CONVERT(VARCHAR(20), PE.CODIGO_EAN))), ''), '7792800015157'),
                            NULLIF(NULLIF(LTRIM(RTRIM(CONVERT(VARCHAR(20), PE.EAN))), ''), '7792800015157'),
                            NULLIF(NULLIF(LTRIM(RTRIM(CONVERT(VARCHAR(20), EX.EAN_ERP))), ''), '7792800015157')
                        ) AS EAN_ACTUAL
                    FROM dbo.ALTAS_PRODUCTOS_DETALLE DE
                    LEFT JOIN dbo.PRODUCTOS PE
                        ON PE.ID_EMPRESA = DE.ID_EMPRESA
                       AND PE.CODIGO_ALFA = DE.CODIGO_ALFA
                    LEFT JOIN dbo.ALTAS_PRODUCTOS_EXPORTADOS EX
                        ON EX.ID_EMPRESA = DE.ID_EMPRESA
                       AND EX.ID_ALTA = DE.ID_ALTA
                       AND EX.COD_ALFA = DE.CODIGO_ALFA
                    LEFT JOIN dbo.GS1_PRODUCTOS_EAN GE
                        ON GE.ID_EMPRESA = DE.ID_EMPRESA
                       AND GE.ID_ALTA = DE.ID_ALTA
                       AND GE.COD_ALFA = DE.CODIGO_ALFA
                    OUTER APPLY (
                        SELECT TOP 1 R.REQUIERE_EAN
                        FROM dbo.REGLAS_REQUERIMIENTO_EAN R
                        WHERE R.ID_EMPRESA = A.ID_EMPRESA
                          AND R.ACTIVO = 1
                          AND (
                            (R.MARCA = '*' AND R.RUBRO = '*' AND R.LICENCIA = '')
                            OR (
                              UPPER(LTRIM(RTRIM(R.MARCA))) = UPPER(LTRIM(RTRIM(A.DETALLE_MARCA)))
                              AND UPPER(LTRIM(RTRIM(R.RUBRO))) = UPPER(LTRIM(RTRIM(A.DETALLE_RUBRO)))
                              AND UPPER(LTRIM(RTRIM(R.LICENCIA))) = UPPER(LTRIM(RTRIM(ISNULL(DE.LICENCIA, ''))))
                            )
                          )
                        ORDER BY CASE WHEN R.MARCA = '*' AND R.RUBRO = '*' THEN 1 ELSE 0 END
                    ) RE
                    WHERE DE.ID_EMPRESA = A.ID_EMPRESA
                      AND DE.ID_ALTA = A.ID_ALTA
                      AND (
                        (PE.ID_PRODUCTO IS NOT NULL AND LTRIM(RTRIM(ISNULL(PE.C_ESTADIO, ''))) <> '9')
                        OR (PE.ID_PRODUCTO IS NULL
                            AND DE.ESTADO_VALIDACION IN ('VALIDO', 'EXPORTADO')
                            AND UPPER(LTRIM(RTRIM(ISNULL(DE.TIPO_PRODUCTO_DETALLE, '')))) = 'MODULO')
                      )
                      AND (
                        (
                          UPPER(LTRIM(RTRIM(ISNULL(DE.TIPO_PRODUCTO_DETALLE, '')))) = 'MODULO'
                          AND ISNULL(DE.GENERADO_AUTOMATICO, 0) = 0
                        )
                        OR UPPER(LTRIM(RTRIM(ISNULL(DE.DETALLE_CLASIFICACION, '')))) = 'PRIMERA'
                      )
                ) X
            ) EA
            WHERE A.ID_EMPRESA = @ID_EMPRESA

            ORDER BY
                A.ID_ALTA DESC;
        `);

  return resultado.recordset;
}

/* ============================================================
   OBTENER ALTA
   ============================================================ */

async function obtenerAltaPorId(idAlta) {
  const pool = await getConnection();

  const resultado = await pool.request().input("ID_ALTA", sql.BigInt, idAlta)
    .query(`
            SELECT A.*, E.CODIGO_EMPRESA, E.RAZON_SOCIAL
            FROM dbo.ALTAS_PRODUCTOS A
            INNER JOIN dbo.EMPRESAS E ON E.ID_EMPRESA = A.ID_EMPRESA
            WHERE A.ID_ALTA = @ID_ALTA;
        `);

  return resultado.recordset[0] || null;
}

async function obtenerDetalleAlta(idAlta) {
  const pool = await getConnection();

  const [resultadoDetalle, resultadoRelaciones] =
    await Promise.all([
      pool
        .request()
        .input("ID_ALTA", sql.BigInt, idAlta)
        .query(`
          SELECT D.*, P.C_ESTADIO,
            COALESCE(
              NULLIF(LTRIM(RTRIM(CONVERT(VARCHAR(30), P.CODIGO_ERP))), ''),
              NULLIF(LTRIM(RTRIM(CONVERT(VARCHAR(30), P.CODIGO))), '')
            ) AS CODIGO_PRESEA,
            CASE WHEN LTRIM(RTRIM(ISNULL(P.C_ESTADIO, ''))) = '9'
              THEN CONVERT(BIT, 1) ELSE CONVERT(BIT, 0) END AS INHABILITADO_PRESEA
          FROM dbo.ALTAS_PRODUCTOS_DETALLE D
          LEFT JOIN dbo.PRODUCTOS P
            ON P.ID_EMPRESA = D.ID_EMPRESA
           AND P.CODIGO_ALFA = D.CODIGO_ALFA
          WHERE D.ID_ALTA = @ID_ALTA
          ORDER BY D.ID_DETALLE;
        `),

      pool
        .request()
        .input("ID_ALTA", sql.BigInt, idAlta)
        .query(`
          SELECT
            ID_DETALLE_PADRE,
            ID_DETALLE_HIJO,
            CANTIDAD
          FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE
          WHERE ID_ALTA = @ID_ALTA
          ORDER BY ID_DETALLE_PADRE, ID_DETALLE_HIJO;
        `)
    ]);

  const padresPorHijo = new Map();
  const distribucionPorPadre = new Map();
  const filasPorId = new Map(resultadoDetalle.recordset.map(fila => [String(fila.ID_DETALLE), fila]));

  for (const relacion of resultadoRelaciones.recordset) {
    const hijo = filasPorId.get(String(relacion.ID_DETALLE_HIJO));
    const talle = hijo?.DETALLE_TALLE || hijo?.CODIGO_TALLE;
    const cantidad = Number(relacion.CANTIDAD);
    if (String(hijo?.DETALLE_CLASIFICACION || '').trim().toUpperCase() === 'PRIMERA' && talle && cantidad > 0) {
      const padre = String(relacion.ID_DETALLE_PADRE);
      if (!distribucionPorPadre.has(padre)) distribucionPorPadre.set(padre, new Map());
      const talles = distribucionPorPadre.get(padre);
      talles.set(talle, (talles.get(talle) || 0) + cantidad);
    }
    const clave =
      String(relacion.ID_DETALLE_HIJO);

    if (!padresPorHijo.has(clave)) {
      padresPorHijo.set(clave, []);
    }

    padresPorHijo
      .get(clave)
      .push(Number(relacion.ID_DETALLE_PADRE));
  }

  return resultadoDetalle.recordset.map(item => {
    const clave =
      String(item.ID_DETALLE);

    let familiasPadre =
      padresPorHijo.get(clave) || [];

    /*
     * Compatibilidad con registros históricos durante la transición.
     * Una vez ejecutada la migración, normalmente no será necesario.
     */
    if (
      familiasPadre.length === 0 &&
      item.ID_DETALLE_PADRE !== null &&
      item.ID_DETALLE_PADRE !== undefined
    ) {
      familiasPadre = [
        Number(item.ID_DETALLE_PADRE)
      ];
    }

    return {
      ...item,
      FAMILIAS_PADRE: familiasPadre,
      DISTRIBUCION_CURVA: [...(distribucionPorPadre.get(clave) || [])]
        .sort(([a], [b]) => String(a).localeCompare(String(b), 'es', { numeric: true }))
        .map(([talle, cantidad]) => `${talle}: ${cantidad}`).join(' · ')
    };
  });
}

/* ============================================================
   MAESTROS DEL DETALLE
   ============================================================ */

async function buscarModelo(codigoModelo, marca, rubro, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input("ID_EMPRESA", sql.Int, idEmpresa)

    .input("CODIGO_MODELO", sql.VarChar(6), codigoModelo)

    .input("MARCA", sql.VarChar(30), marca)

    .input("RUBRO", sql.VarChar(30), rubro).query(`
            SELECT TOP 1
                CODIGO_MODELO,
                RUBRO_MODELO,
                DETALLE_MODELO,
                LICENCIA,
                MARCA_MODELO

            FROM dbo.MAESTRO_MODELOS

            WHERE
        ID_EMPRESA = @ID_EMPRESA
        AND                 ID_EMPRESA = @ID_EMPRESA
                AND                 CODIGO_MODELO = @CODIGO_MODELO
                AND MARCA_MODELO = @MARCA
                AND RUBRO_MODELO = @RUBRO
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || await require('../services/maestrosPendientes.service').buscar(idEmpresa, 'MODELO', codigoModelo, marca, rubro);
}


async function buscarProveedor(
  codigo,
  rubro = null,
  idEmpresa,
  codigoMarca
) {
  /*
   * El maestro de proveedores no es por empresa/marca.
   * La habilitación funcional del Alta se determina por:
   *   - CODIGO
   *   - ACTIVO
   *
   * Conservamos idEmpresa/codigoMarca en la firma para no romper
   * las llamadas multiempresa existentes, pero no se usan como
   * filtro de proveedor.
   */
  const pool = await getConnection();

  void rubro;
  void idEmpresa;
  void codigoMarca;

  const resultado = await pool
    .request()
    .input("CODIGO", sql.VarChar(30), codigo)
    .query(`
      SELECT TOP 1
        P.CODIGO,
        P.PRESEA,
        P.RUBRO,
        P.NVA_RAZON_SOCIAL
      FROM dbo.MAESTRO_PROVEEDORES P
      WHERE
        P.CODIGO = @CODIGO
        AND P.ACTIVO = 1;
    `);

  return resultado.recordset[0] || null;
}

async function buscarGrupo(codigo, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool.request()
    .input("ID_EMPRESA", sql.Int, idEmpresa).input("CODIGO", sql.VarChar(2), codigo)
    .query(`
            SELECT TOP 1
                CODIGO_GRUPO,
                DETALLE_GRUPO
            FROM dbo.MAESTRO_GRUPOS M
            WHERE
                ${alcanceMaestroComercialCompartido('M')}
                AND M.CODIGO_GRUPO = @CODIGO
                AND M.ACTIVO = 1
            ORDER BY CASE WHEN M.ID_EMPRESA = @ID_EMPRESA THEN 0 ELSE 1 END, M.ID_EMPRESA;
        `);

  return resultado.recordset[0] || null;
}

async function buscarSubgrupo(codigo, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool.request()
    .input("ID_EMPRESA", sql.Int, idEmpresa).input("CODIGO", sql.VarChar(2), codigo)
    .query(`
            SELECT TOP 1
                CODIGO_SUBGRUPO,
                DETALLE_SUBGRUPO
            FROM dbo.MAESTRO_SUBGRUPOS M
            WHERE
                ${alcanceMaestroComercialCompartido('M')}
                AND M.CODIGO_SUBGRUPO = @CODIGO
                AND M.ACTIVO = 1
            ORDER BY CASE WHEN M.ID_EMPRESA = @ID_EMPRESA THEN 0 ELSE 1 END, M.ID_EMPRESA;
        `);

  return resultado.recordset[0] || null;
}

async function buscarLinea(codigo, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool.request()
    .input("ID_EMPRESA", sql.Int, idEmpresa).input("CODIGO", sql.VarChar(4), codigo)
    .query(`
            SELECT TOP 1
                CODIGO_LINEA,
                DETALLE_LINEA
            FROM dbo.MAESTRO_LINEA M
            WHERE
                ${alcanceMaestroComercialCompartido('M')}
                AND M.CODIGO_LINEA = @CODIGO
                AND M.ACTIVO = 1
            ORDER BY CASE WHEN M.ID_EMPRESA = @ID_EMPRESA THEN 0 ELSE 1 END, M.ID_EMPRESA;
        `);

  return resultado.recordset[0] || null;
}

async function buscarDeporte(codigo, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool.request()
    .input("ID_EMPRESA", sql.Int, idEmpresa).input("CODIGO", sql.VarChar(3), codigo)
    .query(`
            SELECT TOP 1
                CODIGO_DEPORTE,
                DETALLE_DEPORTE
            FROM dbo.MAESTRO_DEPORTES M
            WHERE
                ${alcanceMaestroComercialCompartido('M')}
                AND M.CODIGO_DEPORTE = @CODIGO
                AND M.ACTIVO = 1
            ORDER BY CASE WHEN M.ID_EMPRESA = @ID_EMPRESA THEN 0 ELSE 1 END, M.ID_EMPRESA;
        `);

  return resultado.recordset[0] || null;
}

async function buscarEdad(codigo, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool.request()
    .input("ID_EMPRESA", sql.Int, idEmpresa).input("CODIGO", sql.VarChar(1), codigo)
    .query(`
            SELECT TOP 1
                CODIGO_EDAD,
                DETALLE_EDAD
            FROM dbo.MAESTRO_EDADES
            WHERE
        ID_EMPRESA = @ID_EMPRESA
        AND                 ID_EMPRESA = @ID_EMPRESA
                AND                 CODIGO_EDAD = @CODIGO
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || null;
}

async function buscarSexo(sexo, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool.request()
    .input("ID_EMPRESA", sql.Int, idEmpresa).input("SEXO", sql.VarChar(3), sexo)
    .query(`
            SELECT TOP 1
                SEXO
            FROM dbo.MAESTRO_SEXO
            WHERE
        ID_EMPRESA = @ID_EMPRESA
        AND                 ID_EMPRESA = @ID_EMPRESA
                AND                 SEXO = @SEXO
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || null;
}

async function buscarClasificacion(codigo, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool.request()
    .input("ID_EMPRESA", sql.Int, idEmpresa).input("CODIGO", sql.VarChar(1), codigo)
    .query(`
            SELECT TOP 1
                CODIGO_CLASIFICACION,
                DETALLE_CLASIFICACION
            FROM dbo.MAESTRO_CLASIFICACION
            WHERE
        ID_EMPRESA = @ID_EMPRESA
        AND                 ID_EMPRESA = @ID_EMPRESA
                AND                 CODIGO_CLASIFICACION = @CODIGO
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || null;
}

async function buscarClasificacionPorDetalles(detalles, idEmpresa) {
  const valores = [...new Set((Array.isArray(detalles) ? detalles : []).map(x => String(x || '').trim().toUpperCase()).filter(Boolean))].slice(0, 4);
  if (!valores.length) return null;
  const pool = await getConnection();
  const request = pool.request().input('ID_EMPRESA', sql.Int, idEmpresa);
  valores.forEach((valor, indice) => request.input(`DETALLE_${indice}`, sql.VarChar(50), valor));
  const parametros = valores.map((_, indice) => `@DETALLE_${indice}`).join(', ');
  const resultado = await request.query(`
    SELECT TOP 1 CODIGO_CLASIFICACION, DETALLE_CLASIFICACION
    FROM dbo.MAESTRO_CLASIFICACION
    WHERE ID_EMPRESA = @ID_EMPRESA
      AND UPPER(LTRIM(RTRIM(DETALLE_CLASIFICACION))) IN (${parametros})
      AND ACTIVO = 1
    ORDER BY CASE UPPER(LTRIM(RTRIM(DETALLE_CLASIFICACION)))
      ${valores.map((_, indice) => `WHEN @DETALLE_${indice} THEN ${indice}`).join('\n')}
      ELSE 99 END;
  `);
  return resultado.recordset[0] || null;
}

async function buscarColor(codigo, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool.request()
    .input("ID_EMPRESA", sql.Int, idEmpresa).input("CODIGO", sql.VarChar(2), codigo)
    .query(`
            SELECT TOP 1
                CODIGO_COLOR,
                DETALLE_COLOR
            FROM dbo.MAESTRO_COLORES
            WHERE
        ID_EMPRESA = @ID_EMPRESA
        AND                 ID_EMPRESA = @ID_EMPRESA
                AND                 CODIGO_COLOR = @CODIGO
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || await require('../services/maestrosPendientes.service').buscar(idEmpresa, 'COLOR', codigo);
}

async function buscarColorMix(idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .query(`
      SELECT TOP 1 CODIGO_COLOR, DETALLE_COLOR
      FROM dbo.MAESTRO_COLORES
      WHERE ID_EMPRESA = @ID_EMPRESA
        AND ACTIVO = 1
        AND (
          UPPER(LTRIM(RTRIM(CODIGO_COLOR))) = 'MIX'
          OR UPPER(LTRIM(RTRIM(DETALLE_COLOR))) IN ('MIX', 'MIXED')
        )
      ORDER BY CASE WHEN UPPER(LTRIM(RTRIM(CODIGO_COLOR))) = 'MIX' THEN 0 ELSE 1 END,
               CODIGO_COLOR;
    `);
  return resultado.recordset[0] || null;
}

async function buscarPais(codigo, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool.request()
    .input("ID_EMPRESA", sql.Int, idEmpresa).input("CODIGO", sql.VarChar(3), codigo)
    .query(`
            SELECT TOP 1
                CODIGO_PAIS,
                DETALLE_PAIS,
                PAIS_EAN
            FROM dbo.MAESTRO_PAISES
            WHERE
        ID_EMPRESA = @ID_EMPRESA
        AND                 ID_EMPRESA = @ID_EMPRESA
                AND                 CODIGO_PAIS = @CODIGO
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || null;
}

async function buscarOrigen(codigo, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool.request()
    .input("ID_EMPRESA", sql.Int, idEmpresa).input("CODIGO", sql.VarChar(1), codigo)
    .query(`
            SELECT TOP 1
                CODIGO_ORIGEN,
                DETALLE_ORIGEN
            FROM dbo.MAESTRO_ORIGENES
            WHERE
        ID_EMPRESA = @ID_EMPRESA
        AND                 ID_EMPRESA = @ID_EMPRESA
                AND                 CODIGO_ORIGEN = @CODIGO
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || null;
}

async function buscarTalle(codigo, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input("ID_EMPRESA", sql.Int, idEmpresa)
    .input("CODIGO", sql.VarChar(10), codigo).query(`
            SELECT TOP 1
                CODIGO_TALLE,
                DETALLE_TALLE
            FROM dbo.MAESTRO_TALLES
            WHERE
        ID_EMPRESA = @ID_EMPRESA
        AND                 ID_EMPRESA = @ID_EMPRESA
                AND                 CODIGO_TALLE = @CODIGO
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || null;
}

async function buscarModulo(codigo, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool.request()
    .input("ID_EMPRESA", sql.Int, idEmpresa).input("CODIGO", sql.VarChar(2), codigo)
    .query(`
            SELECT TOP 1
                *
            FROM dbo.MAESTRO_TALLES_MODULOS
            WHERE
        ID_EMPRESA = @ID_EMPRESA
        AND                 ID_EMPRESA = @ID_EMPRESA
                AND                 CODIGO_MODULO = @CODIGO
                AND ACTIVO = 1
                AND ES_CONSISTENTE = 1;
        `);

  return resultado.recordset[0] || await require('../services/maestrosPendientes.service').buscar(idEmpresa, 'MODULO', codigo);
}

/* ============================================================
   RUBRO FACTURACION
   ============================================================ */

async function obtenerCodigoEmpresaFacturacion(idEmpresa) {
  const pool = await getConnection();
  const { recordset } = await pool.request()
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .query('SELECT CODIGO_EMPRESA FROM dbo.EMPRESAS WHERE ID_EMPRESA = @ID_EMPRESA');
  if (!recordset.length) throw new Error('Empresa de facturacion inexistente.');
  return recordset[0].CODIGO_EMPRESA;
}

async function buscarRubroFacturacion(marcaEmpresa, rubroFacturacion, idEmpresa) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input("ID_EMPRESA", sql.Int, idEmpresa)

    .input("MARCA_EMPRESA", sql.VarChar(30), marcaEmpresa)

    .input("RUBRO_FACTURACION", sql.VarChar(30), rubroFacturacion).query(`
            SELECT TOP 1
                CODIGO_EMPRESA,
                NOMBRE_EMPRESA,
                MARCA_EMPRESA,
                RUBRO_FACTURACION

            FROM dbo.MAESTRO_RUBRO_FACT

            WHERE
        ID_EMPRESA = @ID_EMPRESA
        AND                 ID_EMPRESA = @ID_EMPRESA
                AND                 MARCA_EMPRESA = @MARCA_EMPRESA
                AND RUBRO_FACTURACION =
                    @RUBRO_FACTURACION
                AND ACTIVO = 1;
        `);

  return resultado.recordset[0] || null;
}

async function buscarConfiguracionRubroFact({
  idEmpresa,
  marcaEmpresa,
  codigoRubro,
  tipoProducto
}) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .input('MARCA_EMPRESA', sql.VarChar(100), marcaEmpresa)
    .input('CODIGO_RUBRO', sql.VarChar(50), codigoRubro)
    .input('TIPO_PRODUCTO', sql.VarChar(20), tipoProducto)
    .query(`
      SELECT TOP 1
        ID_REGLA_RUBRO_FACT,
        ID_EMPRESA,
        MARCA_EMPRESA,
        CODIGO_RUBRO,
        TIPO_PRODUCTO,
        RUBRO_FACTURACION
      FROM dbo.REGLAS_RUBRO_FACT
      WHERE ID_EMPRESA = @ID_EMPRESA
        AND UPPER(LTRIM(RTRIM(MARCA_EMPRESA))) = UPPER(LTRIM(RTRIM(@MARCA_EMPRESA)))
        AND UPPER(LTRIM(RTRIM(CODIGO_RUBRO))) = UPPER(LTRIM(RTRIM(@CODIGO_RUBRO)))
        AND UPPER(LTRIM(RTRIM(TIPO_PRODUCTO))) = UPPER(LTRIM(RTRIM(@TIPO_PRODUCTO)))
        AND ACTIVA = 1;
    `);

  return resultado.recordset[0] || null;
}

/* ============================================================
   VALIDAR EXISTENCIA ERP
   ============================================================ */

async function buscarModuloOrigen(idEmpresa, codigoAlfa) {
  const pool = await getConnection();
  const { recordset } = await pool.request()
    .input('empresa', sql.Int, idEmpresa)
    .input('alfa', sql.VarChar(30), codigoAlfa)
    .query(`
      SELECT TOP 1 D.*, A.CODIGO_MARCA, A.DETALLE_MARCA, A.CODIGO_RUBRO, A.DETALLE_RUBRO,
        A.CODIGO_ANO, A.CODIGO_TEMPORADA, A.DETALLE_TEMPORADA
      FROM dbo.ALTAS_PRODUCTOS_DETALLE D
      JOIN dbo.ALTAS_PRODUCTOS A ON A.ID_ALTA=D.ID_ALTA AND A.ID_EMPRESA=D.ID_EMPRESA
      WHERE D.ID_EMPRESA=@empresa AND D.CODIGO_ALFA=@alfa
        AND D.TIPO_PRODUCTO_DETALLE='MODULO'
        AND A.ESTADO IN ('GENERADO_OK_EN_ERP','SIN_NOVEDADES_ERP','EXPORTADO')
      ORDER BY D.ID_DETALLE DESC
    `);
  return recordset[0];
}

async function buscarProductoERP(tipoProducto, codigoAlfa, idEmpresa) {
  const pool = await getConnection();

  /*
   * En la réplica de Presea la identidad confiable del producto
   * es CODIGO_ALFA.
   *
   * La comparación se normaliza con TRIM + UPPER para evitar que
   * espacios o diferencias de mayúsculas/minúsculas provenientes de
   * la réplica de Presea hagan aparecer un producto existente como NUEVO.
   *
   * No filtramos por TIPO_PRODUCTO porque existen registros del ERP
   * cuyo tipo no representa correctamente la naturaleza del producto.
   * Ejemplo real detectado:
   *
   *   CODIGO_ALFA 2721131596015R9
   *   TIPO_PRODUCTO = PAR_SUELTO
   *
   * aunque el CODIGO_ALFA corresponde al módulo principal.
   *
   * Si filtráramos además por MODULO, la aplicación lo consideraría
   * erróneamente NUEVO y podría volver a exportarlo.
   *
   * Conservamos tipoProducto en la firma para no modificar todas las
   * llamadas existentes del service.
   */
  const resultado = await pool
    .request()
    .input("ID_EMPRESA", sql.Int, idEmpresa)
    .input(
      "CODIGO_ALFA",
      sql.VarChar(30),
      codigoAlfa
    )
    .query(`
      SELECT TOP 1
        ID_PRODUCTO,
        TIPO_PRODUCTO,
        CODIGO_ALFA,
        CODIGO,
        CODIGO_EAN,
        ACTIVO

      FROM dbo.PRODUCTOS

      WHERE
        ID_EMPRESA = @ID_EMPRESA
        AND ${codigoAlfaERPComparable('CODIGO_ALFA')} =
            ${codigoAlfaERPComparable('@CODIGO_ALFA')}

      ORDER BY
        CASE WHEN ISNULL(ACTIVO, 0) = 1 THEN 0 ELSE 1 END,
        ID_PRODUCTO DESC;
    `);

  return resultado.recordset[0] || null;
}

/* ============================================================
   RECONCILIAR EXISTENCIA ERP DEL ALTA

   Importante:
   - CODIGO_ALFA es la identidad confiable frente a Presea.
   - Solamente promovemos VALIDO -> EXISTE_ERP.
   - No hacemos el camino inverso aquí; si un EXISTE_ERP dejó de
     existir en la réplica, validarAlta() lo detectará y bloqueará.
   ============================================================ */
async function reconciliarExistenciaERPAlta(idAlta) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input("ID_ALTA", sql.Int, idAlta)
    .query(`
      SELECT P.ID_EMPRESA, P.ID_PRODUCTO, P.TIPO_PRODUCTO, P.CODIGO_ALFA,
        P.CODIGO, P.CODIGO_EAN, P.ACTIVO,
        ${codigoAlfaERPComparable('P.CODIGO_ALFA')} AS CODIGO_ALFA_COMPARABLE
      INTO #ProductosValidacionAlta
      FROM dbo.PRODUCTOS P
      WHERE EXISTS (
        SELECT 1 FROM dbo.ALTAS_PRODUCTOS A
        WHERE A.ID_ALTA = @ID_ALTA AND A.ID_EMPRESA = P.ID_EMPRESA
      );

      CREATE INDEX IX_ProductosValidacionAlta
        ON #ProductosValidacionAlta (ID_EMPRESA, CODIGO_ALFA_COMPARABLE);

      UPDATE D
      SET
        D.ESTADO_VALIDACION = 'EXISTE_ERP',
        D.OBSERVACION_VALIDACION =
          CASE
            WHEN P.CODIGO IS NOT NULL AND P.CODIGO_EAN IS NOT NULL
              THEN CONCAT(
                'Ya existe en Presea - Código ERP: ',
                P.CODIGO,
                ' - EAN: ',
                P.CODIGO_EAN
              )
            WHEN P.CODIGO IS NOT NULL
              THEN CONCAT(
                'Ya existe en Presea - Código ERP: ',
                P.CODIGO
              )
            WHEN P.CODIGO_EAN IS NOT NULL
              THEN CONCAT(
                'Ya existe en Presea - EAN: ',
                P.CODIGO_EAN
              )
            ELSE 'Ya existe en Presea'
          END
      OUTPUT
        INSERTED.ID_DETALLE,
        INSERTED.CODIGO_ALFA,
        INSERTED.ESTADO_VALIDACION
      FROM dbo.ALTAS_PRODUCTOS_DETALLE AS D
      CROSS APPLY
      (
        SELECT TOP 1
          P0.CODIGO,
          P0.CODIGO_EAN
        FROM #ProductosValidacionAlta P0
        WHERE
          P0.ID_EMPRESA = D.ID_EMPRESA
          AND P0.CODIGO_ALFA_COMPARABLE =
              ${codigoAlfaERPComparable('D.CODIGO_ALFA')}
        ORDER BY
          CASE WHEN ISNULL(P0.ACTIVO, 0) = 1 THEN 0 ELSE 1 END,
          P0.ID_PRODUCTO DESC
      ) AS P
      WHERE
        D.ID_ALTA = @ID_ALTA
        AND ISNULL(D.ESTADO_VALIDACION, 'VALIDO') <> 'EXISTE_ERP';
    `);

  return resultado.recordset || [];
}

/* ============================================================
   VALIDAR DUPLICADO DEL LOTE
   ============================================================ */

async function buscarDetallePorCodigoAlfa(idAlta, codigoAlfa) {
  const pool = await getConnection();

  const resultado = await pool
    .request()

    .input("ID_ALTA", sql.BigInt, idAlta)

    .input("CODIGO_ALFA", sql.VarChar(30), codigoAlfa).query(`
            SELECT TOP 1
                ID_DETALLE,
                CODIGO_ALFA,
                ESTADO_VALIDACION

            FROM dbo.ALTAS_PRODUCTOS_DETALLE

            WHERE
                ID_ALTA = @ID_ALTA
                AND CODIGO_ALFA = @CODIGO_ALFA;
        `);

  return resultado.recordset[0] || null;
}

/* ============================================================
   BUSCAR CODIGO ALFA EN OTRAS ALTAS ACTIVAS
   ============================================================ */

async function buscarCodigoAlfaEnOtraAlta(idAltaActual, codigoAlfa, idEmpresaSimulacion = null) {
  const pool = await getConnection();

  const resultado = await pool
    .request()

    .input("ID_ALTA_ACTUAL", sql.BigInt, idAltaActual)
    .input("ID_EMPRESA_SIMULACION", sql.Int, idEmpresaSimulacion)

    .input("CODIGO_ALFA", sql.VarChar(30), codigoAlfa).query(`
            SELECT TOP 1
                D.ID_DETALLE,
                D.ID_ALTA,
                D.CODIGO_ALFA,
                D.TIPO_PRODUCTO_DETALLE,
                D.GENERADO_AUTOMATICO,
                D.ESTADO_VALIDACION,

                A.CODIGO_ALTA,
                A.ESTADO AS ESTADO_ALTA

            FROM dbo.ALTAS_PRODUCTOS_DETALLE D

            INNER JOIN dbo.ALTAS_PRODUCTOS A
                ON A.ID_ALTA = D.ID_ALTA

            WHERE
                D.ID_EMPRESA = COALESCE(@ID_EMPRESA_SIMULACION, (
                  SELECT ID_EMPRESA
                  FROM dbo.ALTAS_PRODUCTOS
                  WHERE ID_ALTA = @ID_ALTA_ACTUAL
                ))
                AND D.CODIGO_ALFA = @CODIGO_ALFA
                AND D.ID_ALTA <> @ID_ALTA_ACTUAL
                AND ISNULL(A.ESTADO, '') <> 'ANULADO'

            ORDER BY
                D.ID_ALTA DESC,
                D.ID_DETALLE DESC;
        `);

  return resultado.recordset[0] || null;
}

/* ============================================================
   VALIDACIONES MASIVAS DEL ALTA

   Devuelve en una sola consulta los conflictos con otras Altas y
   la existencia actual en PRODUCTOS. Evita ejecutar dos requests
   por cada detalle durante la validación de lotes grandes.
   ============================================================ */
async function obtenerValidacionesMasivasAlta(idAlta) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input('ID_ALTA', sql.BigInt, idAlta)
    .query(`
      SELECT P.ID_EMPRESA, P.ID_PRODUCTO, P.TIPO_PRODUCTO, P.CODIGO_ALFA,
        P.CODIGO, P.CODIGO_EAN, P.ACTIVO,
        ${codigoAlfaERPComparable('P.CODIGO_ALFA')} AS CODIGO_ALFA_COMPARABLE
      INTO #ProductosValidacionAlta
      FROM dbo.PRODUCTOS P
      WHERE EXISTS (
        SELECT 1 FROM dbo.ALTAS_PRODUCTOS A
        WHERE A.ID_ALTA = @ID_ALTA AND A.ID_EMPRESA = P.ID_EMPRESA
      );

      CREATE INDEX IX_ProductosValidacionAlta
        ON #ProductosValidacionAlta (ID_EMPRESA, CODIGO_ALFA_COMPARABLE);

      SELECT
        D.ID_DETALLE,
        D.CODIGO_ALFA,

        OA.ID_ALTA AS OTRA_ID_ALTA,
        OA.CODIGO_ALTA AS OTRA_CODIGO_ALTA,
        OA.ESTADO_ALTA AS OTRA_ESTADO_ALTA,

        ERP.ID_PRODUCTO AS ERP_ID_PRODUCTO,
        ERP.TIPO_PRODUCTO AS ERP_TIPO_PRODUCTO,
        ERP.CODIGO_ALFA AS ERP_CODIGO_ALFA,
        ERP.CODIGO AS ERP_CODIGO,
        ERP.CODIGO_EAN AS ERP_CODIGO_EAN,
        ERP.ACTIVO AS ERP_ACTIVO

      FROM dbo.ALTAS_PRODUCTOS_DETALLE D

      OUTER APPLY (
        SELECT TOP 1
          DO.ID_ALTA,
          AO.CODIGO_ALTA,
          AO.ESTADO AS ESTADO_ALTA
        FROM dbo.ALTAS_PRODUCTOS_DETALLE DO
        INNER JOIN dbo.ALTAS_PRODUCTOS AO
          ON AO.ID_EMPRESA = DO.ID_EMPRESA
         AND AO.ID_ALTA = DO.ID_ALTA
        WHERE DO.ID_EMPRESA = D.ID_EMPRESA
          AND DO.CODIGO_ALFA = D.CODIGO_ALFA
          AND DO.ID_ALTA <> D.ID_ALTA
          AND ISNULL(AO.ESTADO, '') <> 'ANULADO'
        ORDER BY DO.ID_ALTA DESC, DO.ID_DETALLE DESC
      ) OA

      OUTER APPLY (
        SELECT TOP 1
          P.ID_PRODUCTO,
          P.TIPO_PRODUCTO,
          P.CODIGO_ALFA,
          P.CODIGO,
          P.CODIGO_EAN,
          P.ACTIVO
        FROM #ProductosValidacionAlta P
        WHERE P.ID_EMPRESA = D.ID_EMPRESA
          AND P.CODIGO_ALFA_COMPARABLE =
              ${codigoAlfaERPComparable('D.CODIGO_ALFA')}
        ORDER BY
          CASE WHEN ISNULL(P.ACTIVO, 0) = 1 THEN 0 ELSE 1 END,
          P.ID_PRODUCTO DESC
      ) ERP

      WHERE D.ID_ALTA = @ID_ALTA;
    `);

  return resultado.recordset || [];
}

/* ============================================================
   INSERTAR DETALLES EN TRANSACCION

   Soporta relaciones padre/hijo mediante:
   - CLAVE_TEMPORAL
   - PADRE_TEMPORAL
   ============================================================ */

async function crearDetalles(
  idAlta,
  detalles,
  usuario,
  relacionesFamilia = [],
  opciones = {}
) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);

  await transaction.begin();

  try {
    const empresaAltaResultado =
      await new sql.Request(transaction)
        .input("ID_ALTA_EMPRESA", sql.Int, idAlta)
        .query(`
          SELECT TOP 1 ID_EMPRESA
          FROM dbo.ALTAS_PRODUCTOS
          WHERE ID_ALTA = @ID_ALTA_EMPRESA;
        `);

    const idEmpresa =
      empresaAltaResultado.recordset?.[0]?.ID_EMPRESA;

    if (!idEmpresa) {
      throw new Error(
        'No se pudo resolver la empresa del alta.'
      );
    }

    const creados = [];
    const idsTemporales = new Map();

    for (const d of detalles) {
      let idDetallePadre = null;

      if (d.PADRE_TEMPORAL) {
        idDetallePadre = idsTemporales.get(d.PADRE_TEMPORAL) || null;

        if (!idDetallePadre) {
          throw new Error(
            `No se pudo resolver el detalle padre temporal "${d.PADRE_TEMPORAL}".`,
          );
        }
      }

      const resultado = await new sql.Request(transaction)
        .input("ID_ALTA", sql.BigInt, idAlta)
        .input("ID_EMPRESA", sql.Int, idEmpresa)
        .input("CODIGO_MODELO", sql.VarChar(6), d.CODIGO_MODELO)
        .input("DETALLE_MODELO", sql.VarChar(60), d.DETALLE_MODELO)
        .input("LICENCIA", sql.VarChar(30), d.LICENCIA)
        .input("CODIGO_PROVEEDOR", sql.VarChar(30), d.CODIGO_PROVEEDOR)
        .input("PRESEA_PROVEEDOR", sql.VarChar(30), d.PRESEA_PROVEEDOR)
        .input("RUBRO_PROVEEDOR", sql.VarChar(100), d.RUBRO_PROVEEDOR)
        .input("DETALLE_PROVEEDOR", sql.VarChar(200), d.DETALLE_PROVEEDOR)
        .input("CODIGO_GRUPO", sql.VarChar(2), d.CODIGO_GRUPO)
        .input("DETALLE_GRUPO", sql.VarChar(30), d.DETALLE_GRUPO)
        .input("CODIGO_SUBGRUPO", sql.VarChar(2), d.CODIGO_SUBGRUPO)
        .input("DETALLE_SUBGRUPO", sql.VarChar(30), d.DETALLE_SUBGRUPO)
        .input("CODIGO_LINEA", sql.VarChar(4), d.CODIGO_LINEA)
        .input("DETALLE_LINEA", sql.VarChar(30), d.DETALLE_LINEA)
        .input("CODIGO_DEPORTE", sql.VarChar(3), d.CODIGO_DEPORTE)
        .input("DETALLE_DEPORTE", sql.VarChar(30), d.DETALLE_DEPORTE)
        .input("CODIGO_COLOR", sql.VarChar(2), d.CODIGO_COLOR)
        .input("DETALLE_COLOR", sql.VarChar(30), d.DETALLE_COLOR)
        .input("CODIGO_EDAD", sql.VarChar(1), d.CODIGO_EDAD)
        .input("DETALLE_EDAD", sql.VarChar(20), d.DETALLE_EDAD)
        .input("SEXO", sql.VarChar(3), d.SEXO)
        .input("CODIGO_CLASIFICACION", sql.VarChar(1), d.CODIGO_CLASIFICACION)
        .input(
          "DETALLE_CLASIFICACION",
          sql.VarChar(20),
          d.DETALLE_CLASIFICACION,
        )
        .input("CODIGO_MODULO", sql.VarChar(2), d.CODIGO_MODULO)
        .input("DETALLE_MODULO", sql.VarChar(100), d.DETALLE_MODULO)
        .input("CODIGO_TALLE", sql.VarChar(10), d.CODIGO_TALLE)
        .input("DETALLE_TALLE", sql.VarChar(10), d.DETALLE_TALLE)
        .input("PARES", sql.Int, d.PARES)
        .input("CODIGO_PAIS", sql.VarChar(3), d.CODIGO_PAIS)
        .input("DETALLE_PAIS", sql.VarChar(30), d.DETALLE_PAIS)
        .input("CODIGO_ORIGEN", sql.VarChar(1), d.CODIGO_ORIGEN)
        .input("DETALLE_ORIGEN", sql.VarChar(20), d.DETALLE_ORIGEN)
        .input("RUBRO_FACT", sql.VarChar(30), d.RUBRO_FACT)
        .input("CODIGO_ALFA", sql.VarChar(30), d.CODIGO_ALFA)
        .input("DETALLE_PRODUCTO", sql.VarChar(50), d.DETALLE_PRODUCTO)
        .input("NIVEL", sql.Int, d.NIVEL)
        .input(
          "TIPO_PRODUCTO_DETALLE",
          sql.VarChar(20),
          d.TIPO_PRODUCTO_DETALLE,
        )
        .input("ID_DETALLE_PADRE", sql.Int, idDetallePadre)
        .input("GENERADO_AUTOMATICO", sql.Bit, d.GENERADO_AUTOMATICO ? 1 : 0)
        .input(
          "ESTADO_VALIDACION",
          sql.VarChar(30),
          d.ESTADO_VALIDACION || "VALIDO",
        )
        .input(
          "OBSERVACION_VALIDACION",
          sql.VarChar(255),
          d.OBSERVACION_VALIDACION || null,
        )
        .input("CO_NEW", sql.NVarChar(50), d.CO_NEW || null)
        .input("MUESTRA", sql.NVarChar(50), d.MUESTRA || null)
        .input("COMENTARIO", sql.NVarChar(255), d.COMENTARIO || null)
        .input("CORRECCIONES", sql.NVarChar(255), d.CORRECCIONES || null)
        .input("MATERIAL_CALZADO", sql.NVarChar(100), d.MATERIAL_CALZADO || null)
        .input("MATERIAL_SUELA", sql.NVarChar(100), d.MATERIAL_SUELA || null)
        .input("TIPO_AJUSTE", sql.NVarChar(100), d.TIPO_AJUSTE || null)
        .input("DESCRIPCION", sql.NVarChar(500), d.DESCRIPCION || null)
        .input("FLOW", sql.NVarChar(100), d.FLOW || null)
        .input("USUARIO_CREACION", sql.VarChar(100), usuario).query(`
          INSERT INTO dbo.ALTAS_PRODUCTOS_DETALLE
          (
            ID_ALTA,
            ID_EMPRESA,
            CODIGO_MODELO,
            DETALLE_MODELO,
            LICENCIA,
            CODIGO_PROVEEDOR,
            PRESEA_PROVEEDOR,
            RUBRO_PROVEEDOR,
            DETALLE_PROVEEDOR,
            CODIGO_GRUPO,
            DETALLE_GRUPO,
            CODIGO_SUBGRUPO,
            DETALLE_SUBGRUPO,
            CODIGO_LINEA,
            DETALLE_LINEA,
            CODIGO_DEPORTE,
            DETALLE_DEPORTE,
            CODIGO_COLOR,
            DETALLE_COLOR,
            CODIGO_EDAD,
            DETALLE_EDAD,
            SEXO,
            CODIGO_CLASIFICACION,
            DETALLE_CLASIFICACION,
            CODIGO_MODULO,
            DETALLE_MODULO,
            CODIGO_TALLE,
            DETALLE_TALLE,
            PARES,
            CODIGO_PAIS,
            DETALLE_PAIS,
            CODIGO_ORIGEN,
            DETALLE_ORIGEN,
            RUBRO_FACT,
            CODIGO_ALFA,
            DETALLE_PRODUCTO,
            NIVEL,
            TIPO_PRODUCTO_DETALLE,
            ID_DETALLE_PADRE,
            GENERADO_AUTOMATICO,
            ESTADO_VALIDACION,
            OBSERVACION_VALIDACION,
            CO_NEW,
            MUESTRA,
            COMENTARIO,
            CORRECCIONES,
            MATERIAL_CALZADO,
            MATERIAL_SUELA,
            TIPO_AJUSTE,
            DESCRIPCION,
            FLOW,
            FECHA_CREACION,
            USUARIO_CREACION
          )
          OUTPUT INSERTED.*
          VALUES
          (
            @ID_ALTA,
            @ID_EMPRESA,
            @CODIGO_MODELO,
            @DETALLE_MODELO,
            @LICENCIA,
            @CODIGO_PROVEEDOR,
            @PRESEA_PROVEEDOR,
            @RUBRO_PROVEEDOR,
            @DETALLE_PROVEEDOR,
            @CODIGO_GRUPO,
            @DETALLE_GRUPO,
            @CODIGO_SUBGRUPO,
            @DETALLE_SUBGRUPO,
            @CODIGO_LINEA,
            @DETALLE_LINEA,
            @CODIGO_DEPORTE,
            @DETALLE_DEPORTE,
            @CODIGO_COLOR,
            @DETALLE_COLOR,
            @CODIGO_EDAD,
            @DETALLE_EDAD,
            @SEXO,
            @CODIGO_CLASIFICACION,
            @DETALLE_CLASIFICACION,
            @CODIGO_MODULO,
            @DETALLE_MODULO,
            @CODIGO_TALLE,
            @DETALLE_TALLE,
            @PARES,
            @CODIGO_PAIS,
            @DETALLE_PAIS,
            @CODIGO_ORIGEN,
            @DETALLE_ORIGEN,
            @RUBRO_FACT,
            @CODIGO_ALFA,
            @DETALLE_PRODUCTO,
            @NIVEL,
            @TIPO_PRODUCTO_DETALLE,
            @ID_DETALLE_PADRE,
            @GENERADO_AUTOMATICO,
            @ESTADO_VALIDACION,
            @OBSERVACION_VALIDACION,
            @CO_NEW,
            @MUESTRA,
            @COMENTARIO,
            @CORRECCIONES,
            @MATERIAL_CALZADO,
            @MATERIAL_SUELA,
            @TIPO_AJUSTE,
            @DESCRIPCION,
            @FLOW,
            SYSDATETIME(),
            @USUARIO_CREACION
          );
        `);

      const creado = resultado.recordset[0];
      creados.push(creado);

      if (d.CLAVE_TEMPORAL) {
        idsTemporales.set(d.CLAVE_TEMPORAL, creado.ID_DETALLE);
      }
    }

    /*
     * Registrar relaciones muchos-a-muchos entre principal y automáticos.
     * El hijo se resuelve por CODIGO_ALFA después de insertar todos los
     * detalles, por lo que funciona tanto para hijos nuevos como para
     * productos automáticos que ya existían dentro del Alta.
     */
    for (const relacion of (
      Array.isArray(relacionesFamilia)
        ? relacionesFamilia
        : []
    )) {
      const idPadre =
        idsTemporales.get(
          relacion.padreTemporal
        );

      if (!idPadre) {
        throw new Error(
          `No se pudo resolver el padre temporal ` +
          `"${relacion.padreTemporal}" para una relación de familia.`
        );
      }

      const codigoAlfaHijo =
        String(
          relacion.codigoAlfaHijo || ""
        ).trim();

      if (!codigoAlfaHijo) {
        continue;
      }

      const hijoResultado =
        await new sql.Request(transaction)
          .input("ID_ALTA", sql.BigInt, idAlta)
          .input(
            "CODIGO_ALFA_HIJO",
            sql.VarChar(30),
            codigoAlfaHijo
          )
          .query(`
            SELECT TOP 1
              ID_DETALLE
            FROM dbo.ALTAS_PRODUCTOS_DETALLE
            WHERE
              ID_ALTA = @ID_ALTA
              AND CODIGO_ALFA = @CODIGO_ALFA_HIJO;
          `);

      const idHijo =
        hijoResultado.recordset?.[0]?.ID_DETALLE;

      if (!idHijo) {
        throw new Error(
          `No se encontró el hijo ${codigoAlfaHijo} ` +
          `para registrar la relación de familia.`
        );
      }

      await new sql.Request(transaction)
        .input("ID_ALTA", sql.BigInt, idAlta)
        .input("ID_DETALLE_PADRE", sql.BigInt, idPadre)
        .input("ID_DETALLE_HIJO", sql.BigInt, idHijo)
        .input("CANTIDAD", sql.Int, relacion.cantidad || null)
        .query(`
          IF NOT EXISTS
          (
            SELECT 1
            FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE
            WHERE
              ID_ALTA = @ID_ALTA
              AND ID_DETALLE_PADRE = @ID_DETALLE_PADRE
              AND ID_DETALLE_HIJO = @ID_DETALLE_HIJO
          )
          BEGIN
            INSERT INTO dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE
            (
              ID_ALTA,
              ID_DETALLE_PADRE,
              ID_DETALLE_HIJO,
              CANTIDAD,
              FECHA_CREACION
            )
            VALUES
            (
              @ID_ALTA,
              @ID_DETALLE_PADRE,
              @ID_DETALLE_HIJO,
              @CANTIDAD,
              SYSDATETIME()
            );
          END;
        `);
    }

    const idDetalleReemplazar = Number(opciones.idDetalleReemplazar || 0);

    if (Number.isInteger(idDetalleReemplazar) && idDetalleReemplazar > 0) {
      /*
       * La nueva familia ya quedó insertada y relacionada. Recién entonces
       * retiramos la anterior dentro de esta misma transacción. Los hijos
       * compartidos se conservan porque ya tienen la relación con el nuevo
       * principal; solamente se borran los automáticos que quedan huérfanos.
       */
      await new sql.Request(transaction)
        .input("ID_ALTA", sql.BigInt, idAlta)
        .input("ID_DETALLE_PADRE", sql.BigInt, idDetalleReemplazar)
        .query(`
          DELETE FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE
          WHERE ID_ALTA = @ID_ALTA
            AND ID_DETALLE_PADRE = @ID_DETALLE_PADRE;

          UPDATE H
          SET H.ID_DETALLE_PADRE =
          (
            SELECT MIN(R.ID_DETALLE_PADRE)
            FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE AS R
            WHERE R.ID_ALTA = H.ID_ALTA
              AND R.ID_DETALLE_HIJO = H.ID_DETALLE
          )
          FROM dbo.ALTAS_PRODUCTOS_DETALLE AS H
          WHERE H.ID_ALTA = @ID_ALTA
            AND H.ID_DETALLE_PADRE = @ID_DETALLE_PADRE
            AND EXISTS
            (
              SELECT 1
              FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE AS R
              WHERE R.ID_ALTA = H.ID_ALTA
                AND R.ID_DETALLE_HIJO = H.ID_DETALLE
            );

          DELETE H
          FROM dbo.ALTAS_PRODUCTOS_DETALLE AS H
          WHERE H.ID_ALTA = @ID_ALTA
            AND ISNULL(H.GENERADO_AUTOMATICO, 0) = 1
            AND NOT EXISTS
            (
              SELECT 1
              FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE AS R
              WHERE R.ID_ALTA = H.ID_ALTA
                AND R.ID_DETALLE_HIJO = H.ID_DETALLE
            );

          DELETE FROM dbo.ALTAS_PRODUCTOS_DETALLE
          WHERE ID_ALTA = @ID_ALTA
            AND ID_DETALLE = @ID_DETALLE_PADRE;
        `);

      const imagen = opciones.imagen || {};
      const colorAnterior = String(imagen.codigoColorAnterior || '').trim();
      const colorNuevo = String(imagen.codigoColorNuevo || '').trim();
      const codigoModeloImagen = String(imagen.codigoModelo || '').trim();

      if (colorAnterior && colorNuevo && colorAnterior !== colorNuevo && codigoModeloImagen) {
        const resultadoImagen = await new sql.Request(transaction)
          .input("ID_EMPRESA", sql.Int, idEmpresa)
          .input("ID_ALTA", sql.BigInt, idAlta)
          .input("CODIGO_MODELO", sql.VarChar(30), codigoModeloImagen)
          .input("COLOR_ANTERIOR", sql.VarChar(30), colorAnterior)
          .input("COLOR_NUEVO", sql.VarChar(30), colorNuevo)
          .input("USUARIO", sql.VarChar(100), usuario)
          .query(`
            IF EXISTS
            (
              SELECT 1
              FROM dbo.ALTAS_PRODUCTOS_IMAGENES
              WHERE ID_EMPRESA = @ID_EMPRESA
                AND ID_ALTA = @ID_ALTA
                AND CODIGO_MODELO = @CODIGO_MODELO
                AND CODIGO_COLOR = @COLOR_NUEVO
            )
              THROW 50001, 'El color de destino ya tiene una imagen cargada.', 1;

            UPDATE dbo.ALTAS_PRODUCTOS_IMAGENES
            SET CODIGO_COLOR = @COLOR_NUEVO,
                USUARIO_ACTUALIZACION = @USUARIO,
                FECHA_ACTUALIZACION = SYSDATETIME()
            WHERE ID_EMPRESA = @ID_EMPRESA
              AND ID_ALTA = @ID_ALTA
              AND CODIGO_MODELO = @CODIGO_MODELO
              AND CODIGO_COLOR = @COLOR_ANTERIOR;
          `);

        void resultadoImagen;
      }
    }

    await transaction.commit();
    return creados;
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (_) {}

    throw error;
  }
}

/* ============================================================
   OBTENER DETALLE POR ID
   ============================================================ */

async function obtenerDetallePorId(idAlta, idDetalle) {
  const pool = await getConnection();

  const resultado = await pool
    .request()

    .input("ID_ALTA", sql.BigInt, idAlta)

    .input("ID_DETALLE", sql.BigInt, idDetalle).query(`
                SELECT
                    *
                FROM dbo.ALTAS_PRODUCTOS_DETALLE
                WHERE
                    ID_ALTA = @ID_ALTA
                    AND ID_DETALLE = @ID_DETALLE;
            `);

  return resultado.recordset[0] || null;
}

/* ============================================================
   ACTUALIZAR INFORMACION ADICIONAL DE UNA FAMILIA
   ============================================================ */

async function actualizarInformacionFamilia(
  idAlta,
  idDetallePadre,
  informacion
) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input("ID_ALTA", sql.BigInt, idAlta)
    .input("ID_DETALLE_PADRE", sql.BigInt, idDetallePadre)
    .input("CO_NEW", sql.NVarChar(50), informacion.CO_NEW)
    .input("MUESTRA", sql.NVarChar(50), informacion.MUESTRA)
    .input("COMENTARIO", sql.NVarChar(255), informacion.COMENTARIO)
    .input("CORRECCIONES", sql.NVarChar(255), informacion.CORRECCIONES)
    .input("MATERIAL_CALZADO", sql.NVarChar(100), informacion.MATERIAL_CALZADO)
    .input("MATERIAL_SUELA", sql.NVarChar(100), informacion.MATERIAL_SUELA)
    .input("TIPO_AJUSTE", sql.NVarChar(100), informacion.TIPO_AJUSTE)
    .input("DESCRIPCION", sql.NVarChar(500), informacion.DESCRIPCION)
    .input("FLOW", sql.NVarChar(100), informacion.FLOW)
    .query(`
      UPDATE D
      SET
        CO_NEW = @CO_NEW,
        MUESTRA = @MUESTRA,
        COMENTARIO = @COMENTARIO,
        CORRECCIONES = @CORRECCIONES,
        MATERIAL_CALZADO = @MATERIAL_CALZADO,
        MATERIAL_SUELA = @MATERIAL_SUELA,
        TIPO_AJUSTE = @TIPO_AJUSTE,
        DESCRIPCION = @DESCRIPCION,
        FLOW = @FLOW
      OUTPUT INSERTED.ID_DETALLE
      FROM dbo.ALTAS_PRODUCTOS_DETALLE AS D
      WHERE
        D.ID_ALTA = @ID_ALTA
        AND
        (
          D.ID_DETALLE = @ID_DETALLE_PADRE
          OR EXISTS
          (
            SELECT 1
            FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE AS R
            WHERE
              R.ID_ALTA = @ID_ALTA
              AND R.ID_DETALLE_PADRE = @ID_DETALLE_PADRE
              AND R.ID_DETALLE_HIJO = D.ID_DETALLE
          )
          OR D.ID_DETALLE_PADRE = @ID_DETALLE_PADRE
        );
    `);

  return {
    cantidad: resultado.recordset.length,
    idsDetalle: resultado.recordset.map(item => Number(item.ID_DETALLE))
  };
}

/* ============================================================
   ELIMINAR DETALLE Y SUS HIJOS
   ============================================================ */

async function eliminarDetalle(idAlta, idDetalle) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);

  await transaction.begin();

  try {
    const buscar =
      await new sql.Request(transaction)
        .input("ID_ALTA", sql.BigInt, idAlta)
        .input("ID_DETALLE", sql.BigInt, idDetalle)
        .query(`
          SELECT TOP 1 *
          FROM dbo.ALTAS_PRODUCTOS_DETALLE
          WHERE
            ID_ALTA = @ID_ALTA
            AND ID_DETALLE = @ID_DETALLE;
        `);

    const detalle =
      buscar.recordset[0] || null;

    if (!detalle) {
      await transaction.rollback();
      return null;
    }

    /*
     * 1. Eliminamos solamente las relaciones de ESTA familia.
     */
    await new sql.Request(transaction)
      .input("ID_ALTA", sql.BigInt, idAlta)
      .input("ID_DETALLE_PADRE", sql.BigInt, idDetalle)
      .query(`
        DELETE FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE
        WHERE
          ID_ALTA = @ID_ALTA
          AND ID_DETALLE_PADRE = @ID_DETALLE_PADRE;
      `);

    /*
     * 2. Compatibilidad del campo legado ID_DETALLE_PADRE:
     *    si un hijo todavía pertenece a otra familia, apuntamos
     *    ese campo a uno de sus padres restantes.
     */
    await new sql.Request(transaction)
      .input("ID_ALTA", sql.BigInt, idAlta)
      .input("ID_DETALLE_PADRE", sql.BigInt, idDetalle)
      .query(`
        UPDATE H
        SET
          H.ID_DETALLE_PADRE =
          (
            SELECT MIN(R.ID_DETALLE_PADRE)
            FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE AS R
            WHERE
              R.ID_ALTA = H.ID_ALTA
              AND R.ID_DETALLE_HIJO = H.ID_DETALLE
          )
        FROM dbo.ALTAS_PRODUCTOS_DETALLE AS H
        WHERE
          H.ID_ALTA = @ID_ALTA
          AND H.ID_DETALLE_PADRE = @ID_DETALLE_PADRE
          AND EXISTS
          (
            SELECT 1
            FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE AS R
            WHERE
              R.ID_ALTA = H.ID_ALTA
              AND R.ID_DETALLE_HIJO = H.ID_DETALLE
          );
      `);

    /*
     * 3. Eliminamos automáticos que ya no pertenecen a ninguna familia.
     */
    const huerfanos =
      await new sql.Request(transaction)
        .input("ID_ALTA", sql.BigInt, idAlta)
        .query(`
          DELETE H
          OUTPUT
            DELETED.ID_DETALLE,
            DELETED.CODIGO_ALFA
          FROM dbo.ALTAS_PRODUCTOS_DETALLE AS H
          WHERE
            H.ID_ALTA = @ID_ALTA
            AND ISNULL(H.GENERADO_AUTOMATICO, 0) = 1
            AND NOT EXISTS
            (
              SELECT 1
              FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE AS R
              WHERE
                R.ID_ALTA = H.ID_ALTA
                AND R.ID_DETALLE_HIJO = H.ID_DETALLE
            );
        `);

    /*
     * 4. Finalmente eliminamos el principal solicitado.
     */
    const resultado =
      await new sql.Request(transaction)
        .input("ID_ALTA", sql.BigInt, idAlta)
        .input("ID_DETALLE", sql.BigInt, idDetalle)
        .query(`
          DELETE FROM dbo.ALTAS_PRODUCTOS_DETALLE
          OUTPUT
            DELETED.ID_DETALLE,
            DELETED.ID_ALTA,
            DELETED.CODIGO_ALFA,
            DELETED.DETALLE_PRODUCTO,
            DELETED.TIPO_PRODUCTO_DETALLE,
            DELETED.GENERADO_AUTOMATICO
          WHERE
            ID_ALTA = @ID_ALTA
            AND ID_DETALLE = @ID_DETALLE;
        `);

    await transaction.commit();

    const eliminado =
      resultado.recordset[0] || null;

    return eliminado
      ? {
          ...eliminado,
          AUTOMATICOS_ELIMINADOS:
            huerfanos.recordset.length
        }
      : null;

  } catch (error) {
    try {
      await transaction.rollback();
    } catch (_) {}

    throw error;
  }
}

/* ============================================================
   BUSCAR DUPLICADOS DEL LOTE
   ============================================================ */

async function buscarDuplicadosAlta(idAlta) {
  const pool = await getConnection();

  const resultado = await pool
    .request()

    .input("ID_ALTA", sql.BigInt, idAlta).query(`
                SELECT
                    CODIGO_ALFA,
                    COUNT(*) AS CANTIDAD

                FROM dbo.ALTAS_PRODUCTOS_DETALLE

                WHERE
                    ID_ALTA = @ID_ALTA

                GROUP BY
                    CODIGO_ALFA

                HAVING
                    COUNT(*) > 1;
            `);

  return resultado.recordset;
}

/* ============================================================
   MARCAR ALTA COMO VALIDADA
   ============================================================ */

async function marcarAltaValidada(idAlta, usuario) {
  const pool = await getConnection();

  const resultado = await pool
    .request()

    .input("ID_ALTA", sql.BigInt, idAlta)

    .input("USUARIO_VALIDACION", sql.VarChar(100), usuario).query(`
                UPDATE dbo.ALTAS_PRODUCTOS

                SET
                    ESTADO = 'VALIDADO',
                    FECHA_VALIDACION = SYSDATETIME(),
                    USUARIO_VALIDACION =
                        @USUARIO_VALIDACION

                OUTPUT INSERTED.*

                WHERE
                    ID_ALTA = @ID_ALTA
                    AND ESTADO = 'BORRADOR';
            `);

  return resultado.recordset[0] || null;
}


/* ============================================================
   CERRAR ALTA SIN NOVEDADES ERP

   Se usa cuando, al validar, TODOS los productos ya existen
   en Presea. No se genera exportación ni queda pendiente ERP.
   ============================================================ */
async function marcarAltaSinNovedadesERP(idAlta, usuario) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input("ID_ALTA", sql.BigInt, idAlta)
    .input("USUARIO_VALIDACION", sql.VarChar(100), usuario)
    .query(`
      UPDATE dbo.ALTAS_PRODUCTOS
      SET
        ESTADO = 'SIN_NOVEDADES_ERP',
        FECHA_VALIDACION = SYSDATETIME(),
        USUARIO_VALIDACION = @USUARIO_VALIDACION,
        FECHA_EXPORTACION = NULL,
        USUARIO_EXPORTACION = NULL,
        ARCHIVO_EXPORTADO = NULL
      OUTPUT INSERTED.*
      WHERE
        ID_ALTA = @ID_ALTA
        AND ESTADO = 'BORRADOR';
    `);

  return resultado.recordset[0] || null;
}

async function marcarAltaValidadaSinNovedadesERP(idAlta, usuario) {
  const pool = await getConnection();
  const resultado = await pool
    .request()
    .input("ID_ALTA", sql.BigInt, idAlta)
    .input("USUARIO_VALIDACION", sql.VarChar(100), usuario)
    .query(`
      UPDATE dbo.ALTAS_PRODUCTOS
      SET
        ESTADO = 'SIN_NOVEDADES_ERP',
        FECHA_VALIDACION = COALESCE(FECHA_VALIDACION, SYSDATETIME()),
        USUARIO_VALIDACION = COALESCE(USUARIO_VALIDACION, @USUARIO_VALIDACION),
        FECHA_EXPORTACION = NULL,
        USUARIO_EXPORTACION = NULL,
        ARCHIVO_EXPORTADO = NULL
      OUTPUT INSERTED.*
      WHERE ID_ALTA = @ID_ALTA
        AND ESTADO = 'VALIDADO';
    `);
  return resultado.recordset[0] || null;
}


/* ============================================================
   MARCAR ALTA COMO ANULADA
   ============================================================ */

async function marcarAltaAnulada(
  idAlta,
  usuario,
  motivo
) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input("ID_ALTA", sql.Int, idAlta)
    .input("USUARIO_ANULACION", sql.VarChar(100), usuario)
    .input("MOTIVO_ANULACION", sql.VarChar(500), motivo)
    .query(`
      UPDATE dbo.ALTAS_PRODUCTOS
      SET
        ESTADO = 'ANULADO',
        FECHA_ANULACION = SYSDATETIME(),
        USUARIO_ANULACION = @USUARIO_ANULACION,
        MOTIVO_ANULACION = @MOTIVO_ANULACION
      OUTPUT INSERTED.*
      WHERE
        ID_ALTA = @ID_ALTA
        AND ESTADO = 'BORRADOR';
    `);

  return resultado.recordset[0] || null;
}

module.exports = {
  codigoAlfaERPComparable,
  buscarMarca,
  buscarRubro,
  buscarTemporada,
  buscarAno,

  crearAlta,
  listarAltas,
  obtenerAltaPorId,
  obtenerDetalleAlta,

  buscarModelo,
  buscarProveedor,
  buscarGrupo,
  buscarSubgrupo,
  buscarLinea,
  buscarDeporte,
  buscarEdad,
  buscarSexo,
  buscarClasificacion,
  buscarClasificacionPorDetalles,
  buscarColor,
  buscarColorMix,
  buscarPais,
  buscarOrigen,
  buscarTalle,
  buscarModulo,

  obtenerCodigoEmpresaFacturacion,
  buscarRubroFacturacion,
  buscarConfiguracionRubroFact,

  buscarProductoERP,
  buscarModuloOrigen,
  reconciliarExistenciaERPAlta,
  buscarDetallePorCodigoAlfa,
  buscarCodigoAlfaEnOtraAlta,
  obtenerValidacionesMasivasAlta,

  crearDetalles,
  obtenerDetallePorId,
  actualizarInformacionFamilia,
  eliminarDetalle,
  buscarDuplicadosAlta,
  marcarAltaValidada,
  marcarAltaSinNovedadesERP,
  marcarAltaValidadaSinNovedadesERP,
  marcarAltaAnulada,
};
