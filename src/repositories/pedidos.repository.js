const { getConnection, sql } = require('../config/database');

async function obtenerOpcionesPedidoServicios(idEmpresa) {
  const pool = await getConnection();
  const [marcasResult, proveedoresResult] = await Promise.all([
    pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`
      SELECT DISTINCT M.CODIGO_MARCA, M.DETALLE_MARCA
      FROM dbo.EMPRESAS_MARCAS EM
      INNER JOIN dbo.MAESTRO_MARCAS M
        ON M.ID_EMPRESA = EM.ID_EMPRESA AND M.CODIGO_MARCA = EM.CODIGO_MARCA
      WHERE EM.ID_EMPRESA = @ID_EMPRESA AND EM.ACTIVA = 1 AND M.ACTIVO = 1
      ORDER BY M.DETALLE_MARCA, M.CODIGO_MARCA;
    `),
    pool.request().query(`
      SELECT CODIGO AS CODIGO_PROVEEDOR,
        COALESCE(NULLIF(LTRIM(RTRIM(NVA_RAZON_SOCIAL)), ''), CODIGO) AS DETALLE_PROVEEDOR
      FROM dbo.MAESTRO_PROVEEDORES
      WHERE ACTIVO = 1 AND CODIGO LIKE 'PB%'
      ORDER BY DETALLE_PROVEEDOR, CODIGO;
    `),
  ]);
  return { marcas: marcasResult.recordset || [], proveedores: proveedoresResult.recordset || [] };
}

/* ============================================================
   ALTAS DISPONIBLES PARA PEDIDOS
   - Solo altas completamente generadas en ERP.
   ============================================================ */
async function obtenerAltasDisponibles(idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .query(`
      SELECT
        A.ID_ALTA, A.ID_EMPRESA, A.CODIGO_ALTA,
        A.CODIGO_MARCA, A.DETALLE_MARCA,
        A.CODIGO_RUBRO, A.DETALLE_RUBRO,
        A.TIPO_PRODUCTO,
        A.CODIGO_TEMPORADA, A.DETALLE_TEMPORADA,
        A.CODIGO_ANO,
        STUFF((
          SELECT DISTINCT '||' + CONCAT(DM.CODIGO_MODELO, ' ', DM.DETALLE_MODELO)
          FROM dbo.ALTAS_PRODUCTOS_DETALLE DM
          INNER JOIN dbo.PRODUCTOS PM
            ON PM.ID_EMPRESA = DM.ID_EMPRESA
           AND PM.CODIGO_ALFA = DM.CODIGO_ALFA
           AND LTRIM(RTRIM(ISNULL(PM.C_ESTADIO, ''))) <> '9'
          WHERE DM.ID_EMPRESA = A.ID_EMPRESA AND DM.ID_ALTA = A.ID_ALTA
            AND (DM.TIPO_PRODUCTO_DETALLE = 'MODULO'
              OR (DM.TIPO_PRODUCTO_DETALLE = 'PAR_SUELTO' AND DM.CODIGO_CLASIFICACION = '1'))
          FOR XML PATH(''), TYPE
        ).value('.', 'nvarchar(max)'), 1, 2, '') AS MODELOS_ALTA,
        STUFF((
          SELECT DISTINCT
            '||' + LTRIM(RTRIM(DP.DETALLE_PROVEEDOR))
          FROM dbo.ALTAS_PRODUCTOS_DETALLE DP
          INNER JOIN dbo.PRODUCTOS PP
            ON PP.ID_EMPRESA = DP.ID_EMPRESA
           AND PP.CODIGO_ALFA = DP.CODIGO_ALFA
           AND LTRIM(RTRIM(ISNULL(PP.C_ESTADIO, ''))) <> '9'
          WHERE DP.ID_EMPRESA = A.ID_EMPRESA
            AND DP.ID_ALTA = A.ID_ALTA
            AND NULLIF(LTRIM(RTRIM(DP.DETALLE_PROVEEDOR)), '') IS NOT NULL
            AND (
              DP.TIPO_PRODUCTO_DETALLE = 'MODULO'
              OR (DP.TIPO_PRODUCTO_DETALLE = 'PAR_SUELTO' AND DP.CODIGO_CLASIFICACION = '1')
            )
          FOR XML PATH(''), TYPE
        ).value('.', 'nvarchar(max)'), 1, 2, '') AS PROVEEDORES_ALTA,
        (
          SELECT TOP 1
            CASE
              WHEN NULLIF(LTRIM(RTRIM(DL.LICENCIA)), '') IS NULL
                THEN 'SIN LICENCIA'
              ELSE LTRIM(RTRIM(DL.LICENCIA))
            END
          FROM dbo.ALTAS_PRODUCTOS_DETALLE DL
          WHERE DL.ID_EMPRESA = A.ID_EMPRESA
            AND DL.ID_ALTA = A.ID_ALTA
          ORDER BY DL.ID_DETALLE
        ) AS LICENCIA_ALTA,
        (
          SELECT COUNT(DISTINCT P2.ID_PRODUCTO)
          FROM dbo.ALTAS_PRODUCTOS_DETALLE D2
          INNER JOIN dbo.PRODUCTOS P2
            ON P2.ID_EMPRESA = D2.ID_EMPRESA
           AND P2.CODIGO_ALFA = D2.CODIGO_ALFA
           AND LTRIM(RTRIM(ISNULL(P2.C_ESTADIO, ''))) <> '9'
          WHERE D2.ID_EMPRESA = A.ID_EMPRESA
            AND D2.ID_ALTA = A.ID_ALTA
            AND (
              D2.TIPO_PRODUCTO_DETALLE = 'MODULO'
              OR (
                D2.TIPO_PRODUCTO_DETALLE = 'PAR_SUELTO'
                AND D2.CODIGO_CLASIFICACION = '1'
                AND NOT EXISTS (
                  SELECT 1
                  FROM dbo.ALTAS_PRODUCTOS_DETALLE DM
                  INNER JOIN dbo.PRODUCTOS PM
                    ON PM.ID_EMPRESA = DM.ID_EMPRESA AND PM.CODIGO_ALFA = DM.CODIGO_ALFA
                  WHERE DM.ID_EMPRESA = D2.ID_EMPRESA AND DM.ID_ALTA = D2.ID_ALTA
                    AND DM.TIPO_PRODUCTO_DETALLE = 'MODULO'
                    AND LTRIM(RTRIM(ISNULL(PM.C_ESTADIO, ''))) <> '9'
                )
              )
            )
        ) AS CANTIDAD_PRODUCTOS_PEDIDO,
        A.ESTADO, A.FECHA_CREACION
      FROM dbo.ALTAS_PRODUCTOS A
      WHERE A.ID_EMPRESA = @ID_EMPRESA
        AND A.ESTADO IN ('GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP')
      ORDER BY A.ID_ALTA DESC;
    `);
  return resultado.recordset;
}

/* ============================================================
   OBTENER ALTA DISPONIBLE POR ID
   - Se usa para validar que el Alta pueda originar un Pedido.
   ============================================================ */
async function obtenerAltaDisponiblePorId(idAlta, idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_ALTA', sql.Int, idAlta)
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .query(`
      SELECT TOP 1
        A.ID_ALTA, A.ID_EMPRESA, A.CODIGO_ALTA,
        A.CODIGO_MARCA, A.DETALLE_MARCA,
        A.CODIGO_RUBRO, A.DETALLE_RUBRO,
        A.TIPO_PRODUCTO,
        A.CODIGO_TEMPORADA, A.DETALLE_TEMPORADA,
        A.CODIGO_ANO,
        (
          SELECT TOP 1
            CASE
              WHEN NULLIF(LTRIM(RTRIM(DL.LICENCIA)), '') IS NULL
                THEN 'SIN LICENCIA'
              ELSE LTRIM(RTRIM(DL.LICENCIA))
            END
          FROM dbo.ALTAS_PRODUCTOS_DETALLE DL
          WHERE DL.ID_EMPRESA = A.ID_EMPRESA
            AND DL.ID_ALTA = A.ID_ALTA
          ORDER BY DL.ID_DETALLE
        ) AS LICENCIA_ALTA,
        A.ESTADO
      FROM dbo.ALTAS_PRODUCTOS A
      WHERE A.ID_EMPRESA = @ID_EMPRESA
        AND A.ID_ALTA = @ID_ALTA
        AND A.ESTADO IN ('GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP');
    `);
  return resultado.recordset[0] || null;
}

/* ============================================================
   PROVEEDORES PRESENTES EN UN ALTA
   - El usuario selecciona la razón social / detalle.
   - Internamente se conserva CODIGO_PROVEEDOR.
   - Solo se muestran proveedores que tengan al menos un producto
     confirmado y no inhabilitado explícitamente en Presea.
   ============================================================ */
async function obtenerProveedoresPorAlta(idAlta, idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_ALTA', sql.Int, idAlta)
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .query(`
      SELECT DISTINCT
        D.CODIGO_PROVEEDOR,
        D.DETALLE_PROVEEDOR
      FROM dbo.ALTAS_PRODUCTOS_DETALLE D
      INNER JOIN dbo.ALTAS_PRODUCTOS A
        ON A.ID_EMPRESA = D.ID_EMPRESA
       AND A.ID_ALTA = D.ID_ALTA
      INNER JOIN dbo.PRODUCTOS P
        ON P.ID_EMPRESA = D.ID_EMPRESA
       AND P.CODIGO_ALFA = D.CODIGO_ALFA
      WHERE D.ID_EMPRESA = @ID_EMPRESA
        AND D.ID_ALTA = @ID_ALTA
        AND A.ESTADO IN ('GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP')
        AND LTRIM(RTRIM(ISNULL(P.C_ESTADIO, ''))) <> '9'
        AND NULLIF(LTRIM(RTRIM(D.CODIGO_PROVEEDOR)), '') IS NOT NULL
        AND NULLIF(LTRIM(RTRIM(D.DETALLE_PROVEEDOR)), '') IS NOT NULL
        AND (
          D.TIPO_PRODUCTO_DETALLE = 'MODULO'
          OR (D.TIPO_PRODUCTO_DETALLE = 'PAR_SUELTO' AND D.CODIGO_CLASIFICACION = '1')
        )
      ORDER BY D.DETALLE_PROVEEDOR;
    `);
  return resultado.recordset;
}

async function obtenerProveedoresPorAltas(idsAltas, idEmpresa) {
  const ids = [...new Set(idsAltas.map(Number))];
  const pool = await getConnection();
  const request = pool.request().input('ID_EMPRESA', sql.Int, idEmpresa);
  const parametros = ids.map((id, indice) => {
    const nombre = `ID_ALTA_${indice}`;
    request.input(nombre, sql.BigInt, id);
    return `@${nombre}`;
  });

  const resultado = await request.query(`
    SELECT D.CODIGO_PROVEEDOR,
      MAX(D.DETALLE_PROVEEDOR) AS DETALLE_PROVEEDOR,
      COUNT(DISTINCT D.ID_ALTA) AS CANTIDAD_ALTAS,
      COUNT(DISTINCT P.ID_PRODUCTO) AS CANTIDAD_PRODUCTOS
    FROM dbo.ALTAS_PRODUCTOS_DETALLE D
    INNER JOIN dbo.ALTAS_PRODUCTOS A
      ON A.ID_EMPRESA = D.ID_EMPRESA AND A.ID_ALTA = D.ID_ALTA
    INNER JOIN dbo.PRODUCTOS P
      ON P.ID_EMPRESA = D.ID_EMPRESA AND P.CODIGO_ALFA = D.CODIGO_ALFA
    WHERE D.ID_EMPRESA = @ID_EMPRESA
      AND D.ID_ALTA IN (${parametros.join(', ')})
      AND A.ESTADO IN ('GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP')
      AND LTRIM(RTRIM(ISNULL(P.C_ESTADIO, ''))) <> '9'
      AND NULLIF(LTRIM(RTRIM(D.CODIGO_PROVEEDOR)), '') IS NOT NULL
      AND (D.TIPO_PRODUCTO_DETALLE = 'MODULO'
        OR (D.TIPO_PRODUCTO_DETALLE = 'PAR_SUELTO' AND D.CODIGO_CLASIFICACION = '1'))
    GROUP BY D.CODIGO_PROVEEDOR
    ORDER BY MAX(D.DETALLE_PROVEEDOR);
  `);
  return resultado.recordset;
}

/* ============================================================
   PRODUCTOS DISPONIBLES POR ALTA + PROVEEDOR

   REGLAS:
   - Alta MODULO      -> solo detalle MODULO.
   - Alta PAR_SUELTO  -> solo PAR_SUELTO clasificación 1 (PRIMERA).
   - Producto debe existir en PRODUCTOS y no tener una baja explícita en Presea.
   - CODIGO_ALFA es la identidad utilizada para enlazar con ERP.
   ============================================================ */
async function obtenerProductosDisponibles(idAlta, codigoProveedor, idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_ALTA', sql.Int, idAlta)
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .input('CODIGO_PROVEEDOR', sql.VarChar(30), codigoProveedor)
    .query(`
      SELECT
        P.ID_PRODUCTO, P.ID_EMPRESA, P.CODIGO_ALFA,
        P.CODIGO_ERP, COALESCE(P.CODIGO_EAN, P.EAN) AS CODIGO_EAN,
        P.ACTIVO,
        A.ID_ALTA, A.CODIGO_ALTA,
        A.TIPO_PRODUCTO AS TIPO_PRODUCTO_ALTA,
        A.CODIGO_ANO, A.CODIGO_TEMPORADA,
        D.ID_DETALLE, D.TIPO_PRODUCTO_DETALLE,
        D.CODIGO_MODELO, D.DETALLE_MODELO,
        D.CODIGO_COLOR, D.DETALLE_COLOR,
        D.DETALLE_PRODUCTO,
        D.CODIGO_TALLE, D.DETALLE_TALLE,
        D.CODIGO_MODULO, D.DETALLE_MODULO,
        D.PARES,
        D.CODIGO_EDAD, D.DETALLE_EDAD, D.SEXO,
        D.CODIGO_CLASIFICACION, D.DETALLE_CLASIFICACION,
        D.CODIGO_PROVEEDOR, D.DETALLE_PROVEEDOR
      FROM dbo.ALTAS_PRODUCTOS_DETALLE D
      INNER JOIN dbo.ALTAS_PRODUCTOS A
        ON A.ID_EMPRESA = D.ID_EMPRESA
       AND A.ID_ALTA = D.ID_ALTA
      INNER JOIN dbo.PRODUCTOS P
        ON P.ID_EMPRESA = D.ID_EMPRESA
       AND P.CODIGO_ALFA = D.CODIGO_ALFA
      WHERE D.ID_EMPRESA = @ID_EMPRESA
        AND D.ID_ALTA = @ID_ALTA
        AND D.CODIGO_PROVEEDOR = @CODIGO_PROVEEDOR
        AND A.ESTADO IN ('GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP')
        AND LTRIM(RTRIM(ISNULL(P.C_ESTADIO, ''))) <> '9'
        AND (
          D.TIPO_PRODUCTO_DETALLE = 'MODULO'
          OR (
            D.TIPO_PRODUCTO_DETALLE = 'PAR_SUELTO'
            AND D.CODIGO_CLASIFICACION = '1'
            AND NOT EXISTS (
              SELECT 1 FROM dbo.ALTAS_PRODUCTOS_DETALLE DM
              INNER JOIN dbo.PRODUCTOS PM
                ON PM.ID_EMPRESA=DM.ID_EMPRESA AND PM.CODIGO_ALFA=DM.CODIGO_ALFA
              WHERE DM.ID_EMPRESA=D.ID_EMPRESA AND DM.ID_ALTA=D.ID_ALTA
                AND DM.CODIGO_PROVEEDOR=D.CODIGO_PROVEEDOR
                AND DM.TIPO_PRODUCTO_DETALLE='MODULO'
                AND LTRIM(RTRIM(ISNULL(PM.C_ESTADIO, ''))) <> '9'
            )
          )
        )
      ORDER BY
        D.DETALLE_MODELO, D.DETALLE_COLOR,
        D.DETALLE_MODULO, D.DETALLE_TALLE, P.CODIGO_ALFA;
    `);
  return resultado.recordset;
}

async function obtenerProductosDisponiblesPorAltas(idsAltas, codigoProveedor, idEmpresa) {
  const ids = [...new Set(idsAltas.map(Number))];
  const pool = await getConnection();
  const request = pool.request()
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .input('CODIGO_PROVEEDOR', sql.VarChar(30), codigoProveedor);
  const parametros = ids.map((id, indice) => {
    const nombre = `ID_ALTA_${indice}`;
    request.input(nombre, sql.Int, id);
    return `@${nombre}`;
  });

  const resultado = await request.query(`
    SELECT P.ID_PRODUCTO, P.ID_EMPRESA, P.CODIGO_ALFA,
      P.CODIGO_ERP, COALESCE(P.CODIGO_EAN, P.EAN) AS CODIGO_EAN, P.ACTIVO,
      A.ID_ALTA, A.CODIGO_ALTA, A.TIPO_PRODUCTO AS TIPO_PRODUCTO_ALTA,
      A.CODIGO_ANO, A.CODIGO_TEMPORADA,
      D.ID_DETALLE, D.TIPO_PRODUCTO_DETALLE,
      D.CODIGO_MODELO, D.DETALLE_MODELO,
      D.CODIGO_COLOR, D.DETALLE_COLOR, D.DETALLE_PRODUCTO,
      D.CODIGO_TALLE, D.DETALLE_TALLE,
      D.CODIGO_MODULO, D.DETALLE_MODULO, D.PARES,
      D.CODIGO_EDAD, D.DETALLE_EDAD, D.SEXO,
      D.CODIGO_CLASIFICACION, D.DETALLE_CLASIFICACION,
      D.CODIGO_PROVEEDOR, D.DETALLE_PROVEEDOR
    FROM dbo.ALTAS_PRODUCTOS_DETALLE D
    INNER JOIN dbo.ALTAS_PRODUCTOS A
      ON A.ID_EMPRESA = D.ID_EMPRESA AND A.ID_ALTA = D.ID_ALTA
    INNER JOIN dbo.PRODUCTOS P
      ON P.ID_EMPRESA = D.ID_EMPRESA AND P.CODIGO_ALFA = D.CODIGO_ALFA
    WHERE D.ID_EMPRESA = @ID_EMPRESA
      AND D.ID_ALTA IN (${parametros.join(', ')})
      AND D.CODIGO_PROVEEDOR = @CODIGO_PROVEEDOR
      AND A.ESTADO IN ('GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP')
      AND LTRIM(RTRIM(ISNULL(P.C_ESTADIO, ''))) <> '9'
      AND (D.TIPO_PRODUCTO_DETALLE = 'MODULO'
        OR (D.TIPO_PRODUCTO_DETALLE = 'PAR_SUELTO' AND D.CODIGO_CLASIFICACION = '1'
          AND NOT EXISTS (
            SELECT 1 FROM dbo.ALTAS_PRODUCTOS_DETALLE DM
            INNER JOIN dbo.PRODUCTOS PM
              ON PM.ID_EMPRESA=DM.ID_EMPRESA AND PM.CODIGO_ALFA=DM.CODIGO_ALFA
            WHERE DM.ID_EMPRESA=D.ID_EMPRESA AND DM.ID_ALTA=D.ID_ALTA
              AND DM.CODIGO_PROVEEDOR=D.CODIGO_PROVEEDOR
              AND DM.TIPO_PRODUCTO_DETALLE='MODULO'
              AND LTRIM(RTRIM(ISNULL(PM.C_ESTADIO, ''))) <> '9'
          )))
    ORDER BY A.ID_ALTA, D.DETALLE_MODELO, D.DETALLE_COLOR,
      D.DETALLE_MODULO, D.DETALLE_TALLE, P.CODIGO_ALFA;
  `);
  return resultado.recordset;
}

async function obtenerProductosDisponiblesPedido(idPedido, codigoProveedor, idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_PEDIDO', sql.BigInt, idPedido)
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .input('CODIGO_PROVEEDOR', sql.VarChar(30), codigoProveedor)
    .query(`
      SELECT P.ID_PRODUCTO, P.ID_EMPRESA, P.CODIGO_ALFA,
        P.CODIGO_ERP, COALESCE(P.CODIGO_EAN, P.EAN) AS CODIGO_EAN, P.ACTIVO,
        A.ID_ALTA, A.CODIGO_ALTA, A.TIPO_PRODUCTO AS TIPO_PRODUCTO_ALTA,
        PA.MODO_SELECCION,
        A.CODIGO_ANO, A.CODIGO_TEMPORADA,
        D.ID_DETALLE, D.TIPO_PRODUCTO_DETALLE,
        D.CODIGO_MODELO, D.DETALLE_MODELO,
        D.CODIGO_COLOR, D.DETALLE_COLOR, D.DETALLE_PRODUCTO,
        D.CODIGO_TALLE, D.DETALLE_TALLE,
        D.CODIGO_MODULO, D.DETALLE_MODULO, D.PARES,
        D.CODIGO_EDAD, D.DETALLE_EDAD, D.SEXO,
        D.CODIGO_CLASIFICACION, D.DETALLE_CLASIFICACION,
        D.CODIGO_PROVEEDOR, D.DETALLE_PROVEEDOR
      FROM dbo.PEDIDOS_ALTAS PA
      INNER JOIN dbo.ALTAS_PRODUCTOS A
        ON A.ID_EMPRESA = PA.ID_EMPRESA AND A.ID_ALTA = PA.ID_ALTA
      INNER JOIN dbo.ALTAS_PRODUCTOS_DETALLE D
        ON D.ID_EMPRESA = PA.ID_EMPRESA AND D.ID_ALTA = PA.ID_ALTA
      INNER JOIN dbo.PRODUCTOS P
        ON P.ID_EMPRESA = D.ID_EMPRESA AND P.CODIGO_ALFA = D.CODIGO_ALFA
      WHERE PA.ID_EMPRESA = @ID_EMPRESA
        AND PA.ID_PEDIDO = @ID_PEDIDO
        AND D.CODIGO_PROVEEDOR = @CODIGO_PROVEEDOR
        AND A.ESTADO IN ('GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP')
        AND LTRIM(RTRIM(ISNULL(P.C_ESTADIO, ''))) <> '9'
        AND ((PA.MODO_SELECCION = 'MODULO' AND D.TIPO_PRODUCTO_DETALLE = 'MODULO')
          OR (PA.MODO_SELECCION = 'PAR_SUELTO'
            AND D.TIPO_PRODUCTO_DETALLE = 'PAR_SUELTO'
            AND D.CODIGO_CLASIFICACION = '1'))
      ORDER BY A.ID_ALTA, D.DETALLE_MODELO, D.DETALLE_COLOR,
        D.DETALLE_MODULO, D.DETALLE_TALLE, P.CODIGO_ALFA;
    `);
  return resultado.recordset;
}

async function obtenerResumenProductosAltas(idsAltas, idEmpresa) {
  const ids = [...new Set(idsAltas.map(Number))];
  const pool = await getConnection();
  const request = pool.request().input('ID_EMPRESA', sql.Int, idEmpresa);
  const parametros = ids.map((id, indice) => {
    const nombre = `ID_ALTA_RESUMEN_${indice}`;
    request.input(nombre, sql.Int, id);
    return `@${nombre}`;
  });
  const resultado = await request.query(`
    SELECT
      A.ID_ALTA, A.CODIGO_ALTA, A.TIPO_PRODUCTO AS TIPO_PRODUCTO_ALTA,
      P.ID_PRODUCTO, D.CODIGO_ALFA, D.TIPO_PRODUCTO_DETALLE,
      D.CODIGO_MODELO, D.DETALLE_MODELO,
      D.CODIGO_COLOR, D.DETALLE_COLOR, D.DETALLE_PRODUCTO,
      D.CODIGO_TALLE, D.DETALLE_TALLE,
      D.CODIGO_MODULO, D.DETALLE_MODULO, D.PARES,
      D.CODIGO_PROVEEDOR, D.DETALLE_PROVEEDOR
    FROM dbo.ALTAS_PRODUCTOS_DETALLE D
    INNER JOIN dbo.ALTAS_PRODUCTOS A
      ON A.ID_EMPRESA=D.ID_EMPRESA AND A.ID_ALTA=D.ID_ALTA
    INNER JOIN dbo.PRODUCTOS P
      ON P.ID_EMPRESA=D.ID_EMPRESA AND P.CODIGO_ALFA=D.CODIGO_ALFA
    WHERE D.ID_EMPRESA=@ID_EMPRESA
      AND D.ID_ALTA IN (${parametros.join(', ')})
      AND A.ESTADO IN ('GENERADO_OK_EN_ERP', 'SIN_NOVEDADES_ERP')
      AND ISNULL(D.GENERADO_AUTOMATICO, 0)=0
      AND LTRIM(RTRIM(ISNULL(P.C_ESTADIO, ''))) <> '9'
    ORDER BY A.ID_ALTA, D.DETALLE_MODELO, D.DETALLE_COLOR,
      D.DETALLE_MODULO, D.DETALLE_TALLE, D.ID_DETALLE;`);
  return resultado.recordset;
}

async function obtenerResumenModelosAlta(idAlta, idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_ALTA', sql.Int, idAlta)
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .query(`
      SELECT
        D.CODIGO_MODELO, D.DETALLE_MODELO,
        D.CODIGO_PROVEEDOR, D.DETALLE_PROVEEDOR,
        D.CODIGO_COLOR, D.DETALLE_COLOR,
        D.TIPO_PRODUCTO_DETALLE,
        D.CODIGO_MODULO, D.DETALLE_MODULO,
        D.CODIGO_TALLE, D.DETALLE_TALLE,
        D.PARES
      FROM dbo.ALTAS_PRODUCTOS_DETALLE D
      WHERE D.ID_EMPRESA = @ID_EMPRESA
        AND D.ID_ALTA = @ID_ALTA
        AND ISNULL(D.GENERADO_AUTOMATICO, 0) = 0
      ORDER BY D.DETALLE_MODELO, D.DETALLE_COLOR,
        D.DETALLE_MODULO, D.DETALLE_TALLE, D.ID_DETALLE;
    `);
  return resultado.recordset;
}

/* ============================================================
   BUSCAR PEDIDO ACTIVO DUPLICADO
   - La combinación Alta + Proveedor + Número de Orden debe ser
     única mientras el pedido no esté ANULADO.
   - Un pedido ANULADO no bloquea una nueva creación posterior.
   ============================================================ */
async function buscarPedidoDuplicadoActivo(idAlta, codigoProveedor, numeroOrden, idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_ALTA', sql.Int, idAlta)
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .input('CODIGO_PROVEEDOR', sql.VarChar(30), codigoProveedor)
    .input('NUMERO_ORDEN', sql.VarChar(50), numeroOrden)
    .query(`
      SELECT TOP 1
        ID_PEDIDO, ID_EMPRESA, CODIGO_PEDIDO,
        ESTADO, NUMERO_ORDEN, CODIGO_PROVEEDOR
      FROM dbo.PEDIDOS
      WHERE ID_EMPRESA = @ID_EMPRESA
        AND ID_ALTA = @ID_ALTA
        AND CODIGO_PROVEEDOR = @CODIGO_PROVEEDOR
        AND NUMERO_ORDEN = @NUMERO_ORDEN
        AND ESTADO <> 'ANULADO'
      ORDER BY ID_PEDIDO DESC;
    `);
  return resultado.recordset[0] || null;
}


/* ============================================================
   CREAR CABECERA DE PEDIDO
   - Operación transaccional.
   - Inserta primero para obtener ID_PEDIDO IDENTITY.
   - Luego genera CODIGO_PEDIDO mediante la función recibida.
   - Si algo falla, hace ROLLBACK completo.
   ============================================================ */
async function crearPedido(datos, generarCodigoPedido) {
  if (typeof generarCodigoPedido !== 'function') {
    throw new Error('No se recibió el generador de CODIGO_PEDIDO.');
  }

  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    /*
     * Segunda validación dentro de la transacción.
     * Evita que dos solicitudes simultáneas creen el mismo pedido.
     */
    const duplicadoResult = await new sql.Request(transaction)
      .input('ID_EMPRESA_DUP', sql.Int, datos.ID_EMPRESA)
      .input('ID_ALTA_DUP', sql.Int, datos.ID_ALTA)
      .input('TIPO_PEDIDO_DUP', sql.VarChar(20), datos.TIPO_PEDIDO)
      .input('CODIGO_MARCA_DUP', sql.VarChar(5), datos.CODIGO_MARCA)
      .input('CODIGO_PROVEEDOR_DUP', sql.VarChar(30), datos.CODIGO_PROVEEDOR)
      .input('NUMERO_ORDEN_DUP', sql.VarChar(50), datos.NUMERO_ORDEN)
      .query(`
        SELECT TOP 1
          ID_PEDIDO,
          CODIGO_PEDIDO,
          ESTADO
        FROM dbo.PEDIDOS WITH (UPDLOCK, HOLDLOCK)
        WHERE
          ID_EMPRESA = @ID_EMPRESA_DUP
          AND TIPO_PEDIDO = @TIPO_PEDIDO_DUP
          AND ((@TIPO_PEDIDO_DUP = 'PRODUCTOS' AND ID_ALTA = @ID_ALTA_DUP)
            OR (@TIPO_PEDIDO_DUP = 'SERVICIOS' AND CODIGO_MARCA = @CODIGO_MARCA_DUP))
          AND CODIGO_PROVEEDOR = @CODIGO_PROVEEDOR_DUP
          AND NUMERO_ORDEN = @NUMERO_ORDEN_DUP
          AND ESTADO <> 'ANULADO';
      `);

    const duplicado = duplicadoResult.recordset[0] || null;

    if (duplicado) {
      const referencia = duplicado.CODIGO_PEDIDO || `ID ${duplicado.ID_PEDIDO}`;
      throw new Error(
        `Ya existe un pedido activo para esta Alta, proveedor y número de orden (${referencia}).`
      );
    }

    const insertado = await new sql.Request(transaction)
      .input('ID_EMPRESA', sql.Int, datos.ID_EMPRESA)
      .input('ID_ALTA', sql.Int, datos.ID_ALTA)
      .input('TIPO_PEDIDO', sql.VarChar(20), datos.TIPO_PEDIDO)
      .input('CODIGO_MARCA', sql.VarChar(5), datos.CODIGO_MARCA)
      .input('DETALLE_MARCA', sql.VarChar(100), datos.DETALLE_MARCA)
      .input('CODIGO_PROVEEDOR', sql.VarChar(30), datos.CODIGO_PROVEEDOR)
      .input('DETALLE_PROVEEDOR', sql.VarChar(150), datos.DETALLE_PROVEEDOR)
      .input('NUMERO_ORDEN', sql.VarChar(50), datos.NUMERO_ORDEN)
      .input('MONEDA', sql.VarChar(10), datos.MONEDA)
      .input('OBSERVACIONES', sql.VarChar(500), datos.OBSERVACIONES)
      .input('SERVICIO_DESCRIPCION', sql.VarChar(200), datos.SERVICIO_DESCRIPCION)
      .input('SERVICIO_CANTIDAD', sql.Decimal(18, 4), datos.SERVICIO_CANTIDAD)
      .input('SERVICIO_PRECIO', sql.Decimal(18, 4), datos.SERVICIO_PRECIO)
      .input('USUARIO_CREACION', sql.VarChar(100), datos.USUARIO_CREACION)
      .query(`
        INSERT INTO dbo.PEDIDOS
        (
          CODIGO_PEDIDO,
          ID_EMPRESA,
          ID_ALTA,
          TIPO_PEDIDO,
          CODIGO_MARCA,
          DETALLE_MARCA,
          CODIGO_PROVEEDOR,
          DETALLE_PROVEEDOR,
          NUMERO_ORDEN,
          MONEDA,
          ESTADO,
          OBSERVACIONES,
          SERVICIO_DESCRIPCION,
          SERVICIO_CANTIDAD,
          SERVICIO_PRECIO,
          FECHA_CREACION,
          USUARIO_CREACION,
          FECHA_ACTUALIZACION
        )
        OUTPUT INSERTED.ID_PEDIDO
        VALUES
        (
          NULL,
          @ID_EMPRESA,
          @ID_ALTA,
          @TIPO_PEDIDO,
          @CODIGO_MARCA,
          @DETALLE_MARCA,
          @CODIGO_PROVEEDOR,
          @DETALLE_PROVEEDOR,
          @NUMERO_ORDEN,
          @MONEDA,
          'BORRADOR',
          @OBSERVACIONES,
          @SERVICIO_DESCRIPCION,
          @SERVICIO_CANTIDAD,
          @SERVICIO_PRECIO,
          SYSDATETIME(),
          @USUARIO_CREACION,
          SYSDATETIME()
        );
      `);

    const idPedido = Number(insertado.recordset[0]?.ID_PEDIDO);

    if (!Number.isInteger(idPedido) || idPedido <= 0) {
      throw new Error('SQL Server no devolvió un ID_PEDIDO válido.');
    }

    for (const idAlta of (datos.IDS_ALTAS || [])) {
      await new sql.Request(transaction)
        .input('ID_EMPRESA_ALTA', sql.Int, datos.ID_EMPRESA)
        .input('ID_PEDIDO_ALTA', sql.BigInt, idPedido)
        .input('ID_ALTA_REL', sql.Int, idAlta)
        .input('CODIGO_PROVEEDOR_MODO', sql.VarChar(30), datos.CODIGO_PROVEEDOR)
        .query(`
          INSERT INTO dbo.PEDIDOS_ALTAS (ID_EMPRESA, ID_PEDIDO, ID_ALTA, MODO_SELECCION)
          SELECT @ID_EMPRESA_ALTA, @ID_PEDIDO_ALTA, @ID_ALTA_REL,
            CASE WHEN EXISTS (
              SELECT 1
              FROM dbo.ALTAS_PRODUCTOS_DETALLE D
              INNER JOIN dbo.PRODUCTOS PR
                ON PR.ID_EMPRESA=D.ID_EMPRESA AND PR.CODIGO_ALFA=D.CODIGO_ALFA
              WHERE D.ID_EMPRESA=A.ID_EMPRESA AND D.ID_ALTA=A.ID_ALTA
                AND D.CODIGO_PROVEEDOR=@CODIGO_PROVEEDOR_MODO
                AND D.TIPO_PRODUCTO_DETALLE='MODULO'
                AND LTRIM(RTRIM(ISNULL(PR.C_ESTADIO, ''))) <> '9'
            ) THEN 'MODULO' ELSE 'PAR_SUELTO' END
          FROM dbo.ALTAS_PRODUCTOS A
          WHERE A.ID_EMPRESA = @ID_EMPRESA_ALTA AND A.ID_ALTA = @ID_ALTA_REL;
        `);
    }

    const codigoPedido = generarCodigoPedido({
      idPedido,
      codigoProveedor: datos.CODIGO_PROVEEDOR,
      numeroOrden: datos.NUMERO_ORDEN,
      codigoAlta: datos.CODIGO_ALTA,
    });

    const actualizado = await new sql.Request(transaction)
      .input('ID_EMPRESA', sql.Int, datos.ID_EMPRESA)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('CODIGO_PEDIDO', sql.VarChar(100), codigoPedido)
      .query(`
        UPDATE dbo.PEDIDOS
        SET
          CODIGO_PEDIDO = @CODIGO_PEDIDO,
          FECHA_ACTUALIZACION = SYSDATETIME()
        OUTPUT INSERTED.*
        WHERE
          ID_EMPRESA = @ID_EMPRESA
          AND ID_PEDIDO = @ID_PEDIDO
          AND ESTADO = 'BORRADOR';
      `);

    const pedido = actualizado.recordset[0] || null;

    if (!pedido) {
      throw new Error('No se pudo completar CODIGO_PEDIDO.');
    }

    await transaction.commit();
    return pedido;
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (_) {
      // Conservamos el error original.
    }

    if (error?.number === 2601 || error?.number === 2627) {
      if (String(error.message || '').includes('UX_PEDIDOS_ALTA_PROVEEDOR_ORDEN_ACTIVO')) {
        throw new Error(
          'Ya existe un pedido activo para esta Alta, proveedor y número de orden.'
        );
      }
    }

    throw error;
  }
}




/* ============================================================
   LISTAR PEDIDOS
   - Incluye Alta y totales calculados del detalle.
   ============================================================ */
async function listarPedidos(idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .query(`
      SELECT
        P.ID_PEDIDO, P.ID_EMPRESA, P.CODIGO_PEDIDO, P.ID_ALTA, P.TIPO_PEDIDO,
        A.CODIGO_ALTA,
        COALESCE(P.CODIGO_MARCA, A.CODIGO_MARCA) AS CODIGO_MARCA,
        COALESCE(P.DETALLE_MARCA, A.DETALLE_MARCA) AS DETALLE_MARCA,
        A.CODIGO_RUBRO, A.DETALLE_RUBRO,
        A.TIPO_PRODUCTO AS TIPO_PRODUCTO_ALTA,
        A.CODIGO_TEMPORADA, A.DETALLE_TEMPORADA, A.CODIGO_ANO,
        (
          SELECT TOP 1
            CASE
              WHEN NULLIF(LTRIM(RTRIM(DL.LICENCIA)), '') IS NULL THEN 'SIN LICENCIA'
              ELSE LTRIM(RTRIM(DL.LICENCIA))
            END
          FROM dbo.ALTAS_PRODUCTOS_DETALLE DL
          WHERE DL.ID_EMPRESA = A.ID_EMPRESA
            AND DL.ID_ALTA = A.ID_ALTA
          ORDER BY DL.ID_DETALLE
        ) AS LICENCIA_ALTA,
        P.CODIGO_PROVEEDOR, P.DETALLE_PROVEEDOR,
        P.NUMERO_ORDEN, P.MONEDA, P.ESTADO, P.OBSERVACIONES,
        P.FECHA_CREACION, P.USUARIO_CREACION,
        P.FECHA_VALIDACION, P.USUARIO_VALIDACION,
        P.FECHA_SINCRONIZACION,
        P.FECHA_ANULACION, P.USUARIO_ANULACION, P.MOTIVO_ANULACION,
        MAX(BUSQUEDA_PRODUCTOS.PRODUCTOS_BUSQUEDA) AS PRODUCTOS_BUSQUEDA,
        COUNT(D.ID_PEDIDO_DETALLE) AS CANTIDAD_PRODUCTOS,
        (
          SELECT COUNT(*) FROM dbo.PEDIDOS_DETALLE DI
          INNER JOIN dbo.PRODUCTOS PI
            ON PI.ID_EMPRESA = DI.ID_EMPRESA AND PI.ID_PRODUCTO = DI.ID_PRODUCTO
          WHERE DI.ID_EMPRESA = P.ID_EMPRESA AND DI.ID_PEDIDO = P.ID_PEDIDO
            AND LTRIM(RTRIM(ISNULL(PI.C_ESTADIO, ''))) = '9'
        ) AS CANTIDAD_PRODUCTOS_INHABILITADOS,
        COALESCE(SUM(CAST(D.CANTIDAD_PARES AS BIGINT)), 0) AS TOTAL_PARES,
        COALESCE(SUM(D.TOTAL_FOB), 0) AS TOTAL_FOB,
        COALESCE(SUM(CAST(D.CANTIDAD_PARES AS DECIMAL(18,4)) * D.ADICIONAL), 0) AS TOTAL_ADICIONALES,
        COALESCE(SUM(D.TOTAL_PRODUCTO), 0) +
          COALESCE(P.SERVICIO_CANTIDAD * P.SERVICIO_PRECIO, 0) AS TOTAL_PEDIDO,
        COALESCE(P.SERVICIO_CANTIDAD * P.SERVICIO_PRECIO, 0) AS TOTAL_SERVICIO,
        COALESCE(EXP.CANTIDAD_EXPORTACIONES, 0) AS CANTIDAD_EXPORTACIONES,
        COALESCE(EXP.TIENE_PEDIDO_EXCEL, 0) AS TIENE_PEDIDO_EXCEL,
        COALESCE(EXP.TIENE_MASTER_DATA_APP, 0) AS TIENE_MASTER_DATA_APP,
        COALESCE(EXP.TIENE_PREC_FOB, 0) AS TIENE_PREC_FOB,
        COALESCE(EXP.TIENE_PEDIDO_NACIONAL, 0) AS TIENE_PEDIDO_NACIONAL,
        COMEX.ESTADO AS ESTADO_COMEX,
        COMEX.ORIGEN AS ORIGEN_CONFIRMACION_COMEX,
        COMEX.FECHA_CONFIRMACION AS FECHA_CONFIRMACION_COMEX,
        COMEX.USUARIO_CONFIRMACION AS USUARIO_CONFIRMACION_COMEX,
        PRESEA.ESTADO AS ESTADO_PRESEA,
        PRESEA.FECHA_CONFIRMACION AS FECHA_CONFIRMACION_PRESEA,
        PRESEA.USUARIO_CONFIRMACION AS USUARIO_CONFIRMACION_PRESEA,
        CASE
          WHEN COALESCE(EXP.CANTIDAD_EXPORTACIONES, 0) = 0 THEN 'NO_EXPORTADO'
          WHEN (P.CODIGO_PROVEEDOR = 'PB9999'
             OR UPPER(LTRIM(RTRIM(ISNULL(P.DETALLE_PROVEEDOR, '')))) LIKE '%NACIONAL%')
           AND COALESCE(EXP.TIENE_PEDIDO_NACIONAL, 0) = 1 THEN 'COMPLETO'
          WHEN P.TIPO_PEDIDO = 'SERVICIOS'
           AND COALESCE(EXP.TIENE_PEDIDO_EXCEL, 0) = 1 THEN 'COMPLETO'
          WHEN COALESCE(EXP.TIENE_PEDIDO_EXCEL, 0) = 1
           AND COALESCE(EXP.TIENE_MASTER_DATA_APP, 0) = 1
           AND COALESCE(EXP.TIENE_PREC_FOB, 0) = 1 THEN 'COMPLETO'
          ELSE 'PARCIAL'
        END AS ESTADO_EXPORTACION
      FROM dbo.PEDIDOS P
      LEFT JOIN dbo.ALTAS_PRODUCTOS A
        ON A.ID_EMPRESA = P.ID_EMPRESA AND A.ID_ALTA = P.ID_ALTA
      LEFT JOIN dbo.PEDIDOS_DETALLE D
        ON D.ID_EMPRESA = P.ID_EMPRESA AND D.ID_PEDIDO = P.ID_PEDIDO
      OUTER APPLY (
        SELECT STRING_AGG(
          CONVERT(NVARCHAR(MAX), CONCAT(
            ISNULL(DB.CODIGO_ALFA, ''), ' ',
            ISNULL(DB.CODIGO_ERP, ''), ' ',
            ISNULL(DB.CODIGO_EAN, ''), ' ',
            ISNULL(DB.CODIGO_MODELO, ''), ' ',
            ISNULL(DB.DETALLE_MODELO, ''), ' ',
            ISNULL(DB.CODIGO_COLOR, ''), ' ',
            ISNULL(DB.DETALLE_COLOR, ''), ' ',
            ISNULL(DB.DETALLE_PRODUCTO, ''), ' ',
            ISNULL(DB.CODIGO_TALLE, ''), ' ',
            ISNULL(DB.DETALLE_TALLE, ''), ' ',
            ISNULL(DB.CODIGO_MODULO, ''), ' ',
            ISNULL(DB.DETALLE_MODULO, '')
          )), N' '
        ) AS PRODUCTOS_BUSQUEDA
        FROM dbo.PEDIDOS_DETALLE DB
        WHERE DB.ID_EMPRESA = P.ID_EMPRESA
          AND DB.ID_PEDIDO = P.ID_PEDIDO
      ) BUSQUEDA_PRODUCTOS
      OUTER APPLY (
        SELECT
          COUNT(*) AS CANTIDAD_EXPORTACIONES,
          MAX(CASE WHEN E.TIPO_EXPORTACION = 'PEDIDO_EXCEL' THEN 1 ELSE 0 END) AS TIENE_PEDIDO_EXCEL,
          MAX(CASE WHEN E.TIPO_EXPORTACION = 'MASTER_DATA_APP' THEN 1 ELSE 0 END) AS TIENE_MASTER_DATA_APP,
          MAX(CASE WHEN E.TIPO_EXPORTACION = 'PREC_FOB' THEN 1 ELSE 0 END) AS TIENE_PREC_FOB
          ,MAX(CASE WHEN E.TIPO_EXPORTACION = 'PEDIDO_NACIONAL' THEN 1 ELSE 0 END) AS TIENE_PEDIDO_NACIONAL
        FROM dbo.PEDIDOS_EXPORTACIONES E
        WHERE E.ID_EMPRESA = P.ID_EMPRESA
          AND E.ID_PEDIDO = P.ID_PEDIDO
          AND E.ESTADO = 'OK'
      ) EXP
      OUTER APPLY (
        SELECT TOP 1
          C.ESTADO, C.ORIGEN, C.FECHA_CONFIRMACION, C.USUARIO_CONFIRMACION
        FROM dbo.PEDIDOS_CONFIRMACIONES_COMEX C
        WHERE C.ID_EMPRESA = P.ID_EMPRESA
          AND C.ID_PEDIDO = P.ID_PEDIDO
        ORDER BY C.ID_CONFIRMACION_COMEX DESC
      ) COMEX
      OUTER APPLY (
        SELECT TOP 1 C.ESTADO, C.FECHA_CONFIRMACION, C.USUARIO_CONFIRMACION
        FROM dbo.PEDIDOS_CONFIRMACIONES_PRESEA C
        WHERE C.ID_EMPRESA = P.ID_EMPRESA AND C.ID_PEDIDO = P.ID_PEDIDO
        ORDER BY C.ID_CONFIRMACION_PRESEA DESC
      ) PRESEA
      WHERE P.ID_EMPRESA = @ID_EMPRESA
      GROUP BY
        P.ID_PEDIDO, P.ID_EMPRESA, P.CODIGO_PEDIDO, P.ID_ALTA, P.TIPO_PEDIDO,
        P.CODIGO_MARCA, P.DETALLE_MARCA,
        A.ID_EMPRESA, A.ID_ALTA,
        A.CODIGO_ALTA, A.CODIGO_MARCA, A.DETALLE_MARCA,
        A.CODIGO_RUBRO, A.DETALLE_RUBRO, A.TIPO_PRODUCTO,
        A.CODIGO_TEMPORADA, A.DETALLE_TEMPORADA, A.CODIGO_ANO,
        P.CODIGO_PROVEEDOR, P.DETALLE_PROVEEDOR,
        P.NUMERO_ORDEN, P.MONEDA, P.ESTADO, P.OBSERVACIONES,
        P.SERVICIO_DESCRIPCION, P.SERVICIO_CANTIDAD, P.SERVICIO_PRECIO,
        P.FECHA_CREACION, P.USUARIO_CREACION, P.FECHA_VALIDACION,
        P.USUARIO_VALIDACION, P.FECHA_SINCRONIZACION,
        P.FECHA_ANULACION, P.USUARIO_ANULACION, P.MOTIVO_ANULACION,
        EXP.CANTIDAD_EXPORTACIONES, EXP.TIENE_PEDIDO_EXCEL,
        EXP.TIENE_MASTER_DATA_APP, EXP.TIENE_PREC_FOB,
        EXP.TIENE_PEDIDO_NACIONAL,
        COMEX.ESTADO, COMEX.ORIGEN, COMEX.FECHA_CONFIRMACION,
        COMEX.USUARIO_CONFIRMACION,
        PRESEA.ESTADO, PRESEA.FECHA_CONFIRMACION, PRESEA.USUARIO_CONFIRMACION
      ORDER BY P.ID_PEDIDO DESC;
    `);
  return resultado.recordset;
}

/* ============================================================
   OBTENER PEDIDO POR ID
   - Incluye datos básicos del Alta para validar el detalle.
   ============================================================ */
async function obtenerPedidoPorId(idPedido, idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_PEDIDO', sql.BigInt, idPedido)
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .query(`
      SELECT TOP 1
        P.*,
        E.RAZON_SOCIAL,
        A.CODIGO_ALTA,
        COALESCE(P.CODIGO_MARCA, A.CODIGO_MARCA) AS CODIGO_MARCA,
        COALESCE(P.DETALLE_MARCA, A.DETALLE_MARCA) AS DETALLE_MARCA,
        A.CODIGO_ANO,
        A.CODIGO_TEMPORADA,
        A.TIPO_PRODUCTO AS TIPO_PRODUCTO_ALTA,
        A.ESTADO AS ESTADO_ALTA,
        COMEX.ESTADO AS ESTADO_COMEX,
        COMEX.ORIGEN AS ORIGEN_CONFIRMACION_COMEX,
        COMEX.FECHA_CONFIRMACION AS FECHA_CONFIRMACION_COMEX,
        COMEX.USUARIO_CONFIRMACION AS USUARIO_CONFIRMACION_COMEX,
        PRESEA.ESTADO AS ESTADO_PRESEA,
        PRESEA.FECHA_CONFIRMACION AS FECHA_CONFIRMACION_PRESEA,
        PRESEA.USUARIO_CONFIRMACION AS USUARIO_CONFIRMACION_PRESEA
      FROM dbo.PEDIDOS P
      LEFT JOIN dbo.ALTAS_PRODUCTOS A
        ON A.ID_EMPRESA = P.ID_EMPRESA
       AND A.ID_ALTA = P.ID_ALTA
      INNER JOIN dbo.EMPRESAS E
        ON E.ID_EMPRESA = P.ID_EMPRESA
      OUTER APPLY (
        SELECT TOP 1
          C.ESTADO, C.ORIGEN, C.FECHA_CONFIRMACION, C.USUARIO_CONFIRMACION
        FROM dbo.PEDIDOS_CONFIRMACIONES_COMEX C
        WHERE C.ID_EMPRESA = P.ID_EMPRESA
          AND C.ID_PEDIDO = P.ID_PEDIDO
        ORDER BY C.ID_CONFIRMACION_COMEX DESC
      ) COMEX
      OUTER APPLY (
        SELECT TOP 1 C.ESTADO, C.FECHA_CONFIRMACION, C.USUARIO_CONFIRMACION
        FROM dbo.PEDIDOS_CONFIRMACIONES_PRESEA C
        WHERE C.ID_EMPRESA = P.ID_EMPRESA AND C.ID_PEDIDO = P.ID_PEDIDO
        ORDER BY C.ID_CONFIRMACION_PRESEA DESC
      ) PRESEA
      WHERE P.ID_EMPRESA = @ID_EMPRESA
        AND P.ID_PEDIDO = @ID_PEDIDO;
    `);
  return resultado.recordset[0] || null;
}

async function actualizarServicioPedido(idPedido, idEmpresa, descripcion, cantidad, precio) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_PEDIDO', sql.BigInt, idPedido)
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .input('SERVICIO_DESCRIPCION', sql.VarChar(200), descripcion)
    .input('SERVICIO_CANTIDAD', sql.Decimal(18, 4), cantidad)
    .input('SERVICIO_PRECIO', sql.Decimal(18, 4), precio)
    .query(`
      UPDATE dbo.PEDIDOS
      SET SERVICIO_DESCRIPCION = @SERVICIO_DESCRIPCION,
          SERVICIO_CANTIDAD = @SERVICIO_CANTIDAD,
          SERVICIO_PRECIO = @SERVICIO_PRECIO,
          FECHA_ACTUALIZACION = SYSDATETIME()
      OUTPUT INSERTED.*
      WHERE ID_EMPRESA = @ID_EMPRESA
        AND ID_PEDIDO = @ID_PEDIDO
        AND ESTADO = 'BORRADOR';
    `);
  if (!resultado.recordset[0]) {
    throw new Error('El servicio sólo puede modificarse mientras el Pedido está en BORRADOR.');
  }
  return resultado.recordset[0];
}

async function obtenerAltasPorPedido(idPedido, idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_PEDIDO', sql.BigInt, idPedido)
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .query(`
      SELECT A.ID_ALTA, A.CODIGO_ALTA, A.CODIGO_MARCA, A.DETALLE_MARCA,
        A.CODIGO_RUBRO, A.DETALLE_RUBRO, A.TIPO_PRODUCTO,
        PA.MODO_SELECCION,
        A.CODIGO_ANO, A.CODIGO_TEMPORADA, A.DETALLE_TEMPORADA, A.ESTADO,
        (
          SELECT COUNT(DISTINCT PR.ID_PRODUCTO)
          FROM dbo.ALTAS_PRODUCTOS_DETALLE DP
          INNER JOIN dbo.PRODUCTOS PR
            ON PR.ID_EMPRESA = DP.ID_EMPRESA AND PR.CODIGO_ALFA = DP.CODIGO_ALFA
          WHERE DP.ID_EMPRESA = PA.ID_EMPRESA AND DP.ID_ALTA = PA.ID_ALTA
            AND DP.CODIGO_PROVEEDOR = P.CODIGO_PROVEEDOR
            AND LTRIM(RTRIM(ISNULL(PR.C_ESTADIO, ''))) <> '9'
            AND ((PA.MODO_SELECCION = 'MODULO' AND DP.TIPO_PRODUCTO_DETALLE = 'MODULO')
              OR (PA.MODO_SELECCION = 'PAR_SUELTO'
                AND DP.TIPO_PRODUCTO_DETALLE = 'PAR_SUELTO'
                AND DP.CODIGO_CLASIFICACION = '1'))
        ) AS CANTIDAD_PRODUCTOS_PEDIDO,
        (
          SELECT TOP 1 CASE
            WHEN NULLIF(LTRIM(RTRIM(D.LICENCIA)), '') IS NULL THEN 'SIN LICENCIA'
            ELSE LTRIM(RTRIM(D.LICENCIA))
          END
          FROM dbo.ALTAS_PRODUCTOS_DETALLE D
          WHERE D.ID_EMPRESA = A.ID_EMPRESA AND D.ID_ALTA = A.ID_ALTA
          ORDER BY D.ID_DETALLE
        ) AS LICENCIA_ALTA
      FROM dbo.PEDIDOS_ALTAS PA
      INNER JOIN dbo.PEDIDOS P
        ON P.ID_EMPRESA = PA.ID_EMPRESA AND P.ID_PEDIDO = PA.ID_PEDIDO
      INNER JOIN dbo.ALTAS_PRODUCTOS A
        ON A.ID_EMPRESA = PA.ID_EMPRESA AND A.ID_ALTA = PA.ID_ALTA
      WHERE PA.ID_EMPRESA = @ID_EMPRESA AND PA.ID_PEDIDO = @ID_PEDIDO
      ORDER BY PA.ID_ALTA;
    `);
  return resultado.recordset;
}

async function asociarAltaPedido(idPedido, idAlta, idEmpresa) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin();
    const pedidoResult = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('ID_EMPRESA', sql.Int, idEmpresa)
      .query(`SELECT TOP 1 ESTADO FROM dbo.PEDIDOS WITH (UPDLOCK, HOLDLOCK)
        WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO;`);
    const pedido = pedidoResult.recordset[0];
    if (!pedido) throw new Error('Pedido no encontrado.');
    if (pedido.ESTADO !== 'BORRADOR') throw new Error(`El pedido está en estado ${pedido.ESTADO}. Solamente se puede modificar en BORRADOR.`);

    await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('ID_ALTA', sql.Int, idAlta)
      .input('ID_EMPRESA', sql.Int, idEmpresa)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.PEDIDOS_ALTAS WITH (UPDLOCK, HOLDLOCK)
          WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO AND ID_ALTA=@ID_ALTA)
        BEGIN
          INSERT dbo.PEDIDOS_ALTAS (ID_EMPRESA, ID_PEDIDO, ID_ALTA, MODO_SELECCION)
          SELECT @ID_EMPRESA, @ID_PEDIDO, @ID_ALTA,
            CASE WHEN EXISTS (
              SELECT 1
              FROM dbo.ALTAS_PRODUCTOS_DETALLE D
              INNER JOIN dbo.PRODUCTOS PR
                ON PR.ID_EMPRESA=D.ID_EMPRESA AND PR.CODIGO_ALFA=D.CODIGO_ALFA
              INNER JOIN dbo.PEDIDOS P
                ON P.ID_EMPRESA=@ID_EMPRESA AND P.ID_PEDIDO=@ID_PEDIDO
              WHERE D.ID_EMPRESA=A.ID_EMPRESA AND D.ID_ALTA=A.ID_ALTA
                AND D.CODIGO_PROVEEDOR=P.CODIGO_PROVEEDOR
                AND D.TIPO_PRODUCTO_DETALLE='MODULO'
                AND LTRIM(RTRIM(ISNULL(PR.C_ESTADIO, ''))) <> '9'
            ) THEN 'MODULO' ELSE 'PAR_SUELTO' END
          FROM dbo.ALTAS_PRODUCTOS A
          WHERE A.ID_EMPRESA=@ID_EMPRESA AND A.ID_ALTA=@ID_ALTA;
        END;
        UPDATE dbo.PEDIDOS SET FECHA_ACTUALIZACION=SYSDATETIME()
        WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO;`);
    await transaction.commit();
    return { ID_PEDIDO: idPedido, ID_ALTA: idAlta };
  } catch (error) {
    try { await transaction.rollback(); } catch (_) {}
    throw error;
  }
}

async function actualizarModoSeleccionAltaPedido(idPedido, idAlta, idEmpresa, modoSeleccion) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin();
    const estado = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('ID_ALTA', sql.Int, idAlta)
      .input('ID_EMPRESA', sql.Int, idEmpresa)
      .input('MODO_SELECCION', sql.VarChar(20), modoSeleccion)
      .query(`
        SELECT TOP 1 P.ESTADO, PA.MODO_SELECCION
        FROM dbo.PEDIDOS P WITH (UPDLOCK, HOLDLOCK)
        INNER JOIN dbo.PEDIDOS_ALTAS PA WITH (UPDLOCK, HOLDLOCK)
          ON PA.ID_EMPRESA=P.ID_EMPRESA AND PA.ID_PEDIDO=P.ID_PEDIDO
        WHERE P.ID_EMPRESA=@ID_EMPRESA AND P.ID_PEDIDO=@ID_PEDIDO
          AND PA.ID_ALTA=@ID_ALTA;

        SELECT COUNT(*) AS CANTIDAD
        FROM dbo.PEDIDOS_DETALLE WITH (UPDLOCK, HOLDLOCK)
        WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO AND ID_ALTA=@ID_ALTA;

        SELECT COUNT(*) AS CANTIDAD
        FROM dbo.ALTAS_PRODUCTOS_DETALLE D
        INNER JOIN dbo.PRODUCTOS PR
          ON PR.ID_EMPRESA=D.ID_EMPRESA AND PR.CODIGO_ALFA=D.CODIGO_ALFA
        WHERE D.ID_EMPRESA=@ID_EMPRESA AND D.ID_ALTA=@ID_ALTA
          AND LTRIM(RTRIM(ISNULL(PR.C_ESTADIO, ''))) <> '9'
          AND ((@MODO_SELECCION='MODULO' AND D.TIPO_PRODUCTO_DETALLE='MODULO')
            OR (@MODO_SELECCION='PAR_SUELTO' AND D.TIPO_PRODUCTO_DETALLE='PAR_SUELTO'
              AND D.CODIGO_CLASIFICACION='1'));
      `);
    const asociacion = estado.recordsets[0]?.[0];
    const cargados = Number(estado.recordsets[1]?.[0]?.CANTIDAD || 0);
    const disponibles = Number(estado.recordsets[2]?.[0]?.CANTIDAD || 0);
    if (!asociacion) throw new Error('El Alta no está asociada a este pedido.');
    if (asociacion.ESTADO !== 'BORRADOR') throw new Error(`El pedido está en estado ${asociacion.ESTADO}. Solamente se puede modificar en BORRADOR.`);
    if (cargados > 0) throw new Error(`No se puede cambiar la modalidad porque el Alta tiene ${cargados} producto(s) cargado(s) en el pedido.`);
    if (!disponibles) throw new Error('El Alta no tiene productos habilitados en Presea para la modalidad seleccionada.');

    await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('ID_ALTA', sql.Int, idAlta)
      .input('ID_EMPRESA', sql.Int, idEmpresa)
      .input('MODO_SELECCION', sql.VarChar(20), modoSeleccion)
      .query(`
        UPDATE dbo.PEDIDOS_ALTAS SET MODO_SELECCION=@MODO_SELECCION
        WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO AND ID_ALTA=@ID_ALTA;
        UPDATE dbo.PEDIDOS SET FECHA_ACTUALIZACION=SYSDATETIME()
        WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO;
      `);
    await transaction.commit();
    return { ID_PEDIDO: idPedido, ID_ALTA: idAlta, MODO_SELECCION: modoSeleccion };
  } catch (error) {
    try { await transaction.rollback(); } catch (_) {}
    throw error;
  }
}

async function quitarAltaPedido(idPedido, idAlta, idEmpresa) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin();
    const pedidoResult = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('ID_ALTA', sql.Int, idAlta)
      .input('ID_EMPRESA', sql.Int, idEmpresa)
      .query(`
        SELECT TOP 1 ID_ALTA, ESTADO FROM dbo.PEDIDOS WITH (UPDLOCK, HOLDLOCK)
        WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO;

        SELECT COUNT(*) CANTIDAD FROM dbo.PEDIDOS_ALTAS WITH (UPDLOCK, HOLDLOCK)
        WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO;

        SELECT COUNT(*) CANTIDAD FROM dbo.PEDIDOS_DETALLE WITH (UPDLOCK, HOLDLOCK)
        WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO AND ID_ALTA=@ID_ALTA;

        SELECT COUNT(*) CANTIDAD FROM dbo.PEDIDOS_ALTAS
        WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO AND ID_ALTA=@ID_ALTA;`);
    const pedido = pedidoResult.recordsets[0]?.[0];
    const cantidadAltas = Number(pedidoResult.recordsets[1]?.[0]?.CANTIDAD || 0);
    const productosAlta = Number(pedidoResult.recordsets[2]?.[0]?.CANTIDAD || 0);
    const asociada = Number(pedidoResult.recordsets[3]?.[0]?.CANTIDAD || 0);
    if (!pedido) throw new Error('Pedido no encontrado.');
    if (pedido.ESTADO !== 'BORRADOR') throw new Error(`El pedido está en estado ${pedido.ESTADO}. Solamente se puede modificar en BORRADOR.`);
    if (!asociada) throw new Error('El Alta no está asociada a este pedido.');
    if (productosAlta > 0) throw new Error(`No se puede quitar el Alta porque tiene ${productosAlta} producto(s) cargado(s) en el pedido.`);
    if (cantidadAltas <= 1) throw new Error('El Pedido debe conservar al menos un Alta asociada.');

    await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('ID_ALTA', sql.Int, idAlta)
      .input('ID_EMPRESA', sql.Int, idEmpresa)
      .query(`
        DELETE dbo.PEDIDOS_ALTAS
        WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO AND ID_ALTA=@ID_ALTA;

        IF EXISTS (SELECT 1 FROM dbo.PEDIDOS
          WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO AND ID_ALTA=@ID_ALTA)
        BEGIN
          UPDATE dbo.PEDIDOS
          SET ID_ALTA=(SELECT TOP 1 ID_ALTA FROM dbo.PEDIDOS_ALTAS
            WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO ORDER BY ID_ALTA),
              FECHA_ACTUALIZACION=SYSDATETIME()
          WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO;
        END
        ELSE
          UPDATE dbo.PEDIDOS SET FECHA_ACTUALIZACION=SYSDATETIME()
          WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO;`);
    await transaction.commit();
    return { ID_PEDIDO: idPedido, ID_ALTA: idAlta };
  } catch (error) {
    try { await transaction.rollback(); } catch (_) {}
    throw error;
  }
}

/* ============================================================
   BUSCAR PRODUCTO DENTRO DEL PEDIDO
   ============================================================ */
async function buscarProductoEnPedido(idPedido, idProducto) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input('ID_PEDIDO', sql.BigInt, idPedido)
    .input('ID_PRODUCTO', sql.BigInt, idProducto)
    .query(`
      SELECT TOP 1 *
      FROM dbo.PEDIDOS_DETALLE
      WHERE
        ID_PEDIDO = @ID_PEDIDO
        AND ID_PRODUCTO = @ID_PRODUCTO;
    `);

  return resultado.recordset[0] || null;
}

/* ============================================================
   AGREGAR PRODUCTO AL PEDIDO
   - Solo permite insertar si la cabecera continúa BORRADOR.
   - SQL conserva además el UNIQUE(ID_PEDIDO, ID_PRODUCTO).
   ============================================================ */
async function agregarProductoPedido(datos) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    const pedidoResult = await new sql.Request(transaction)
      .input('ID_EMPRESA', sql.Int, datos.ID_EMPRESA)
      .input('ID_PEDIDO', sql.BigInt, datos.ID_PEDIDO)
      .query(`
        SELECT TOP 1
          ID_PEDIDO,
          ID_ALTA,
          CODIGO_PROVEEDOR,
          ESTADO
        FROM dbo.PEDIDOS WITH (UPDLOCK, HOLDLOCK)
        WHERE ID_EMPRESA = @ID_EMPRESA AND ID_PEDIDO = @ID_PEDIDO;
      `);

    const pedido = pedidoResult.recordset[0] || null;

    if (!pedido) {
      throw new Error('Pedido no encontrado.');
    }

    if (pedido.ESTADO !== 'BORRADOR') {
      throw new Error(
        `No se pueden agregar productos porque el pedido está en estado ${pedido.ESTADO}.`
      );
    }

    const existente = await new sql.Request(transaction)
      .input('ID_EMPRESA', sql.Int, datos.ID_EMPRESA)
      .input('ID_PEDIDO', sql.BigInt, datos.ID_PEDIDO)
      .input('ID_PRODUCTO', sql.BigInt, datos.ID_PRODUCTO)
      .query(`
        SELECT TOP 1 ID_PEDIDO_DETALLE
        FROM dbo.PEDIDOS_DETALLE
        WHERE
          ID_EMPRESA = @ID_EMPRESA
          AND ID_PEDIDO = @ID_PEDIDO
          AND ID_PRODUCTO = @ID_PRODUCTO;
      `);

    if (existente.recordset.length > 0) {
      throw new Error('El producto ya fue agregado a este pedido.');
    }

    const insertado = await new sql.Request(transaction)
      .input('ID_EMPRESA', sql.Int, datos.ID_EMPRESA)
      .input('ID_PEDIDO', sql.BigInt, datos.ID_PEDIDO)
      .input('ID_ALTA', sql.Int, datos.ID_ALTA)
      .input('ID_PRODUCTO', sql.BigInt, datos.ID_PRODUCTO)
      .input('TIPO_PRODUCTO', sql.VarChar(15), datos.TIPO_PRODUCTO)
      .input('CODIGO_ALFA', sql.VarChar(30), datos.CODIGO_ALFA)
      .input('CODIGO_ERP', sql.VarChar(30), datos.CODIGO_ERP)
      .input('CODIGO_EAN', sql.VarChar(20), datos.CODIGO_EAN)
      .input('CODIGO_MODELO', sql.VarChar(30), datos.CODIGO_MODELO)
      .input('DETALLE_MODELO', sql.VarChar(100), datos.DETALLE_MODELO)
      .input('CODIGO_COLOR', sql.VarChar(20), datos.CODIGO_COLOR)
      .input('DETALLE_COLOR', sql.VarChar(100), datos.DETALLE_COLOR)
      .input('DETALLE_PRODUCTO', sql.VarChar(150), datos.DETALLE_PRODUCTO)
      .input('CODIGO_TALLE', sql.VarChar(20), datos.CODIGO_TALLE)
      .input('DETALLE_TALLE', sql.VarChar(50), datos.DETALLE_TALLE)
      .input('CODIGO_MODULO', sql.VarChar(20), datos.CODIGO_MODULO)
      .input('DETALLE_MODULO', sql.VarChar(100), datos.DETALLE_MODULO)
      .input('DETALLE_EDAD', sql.VarChar(50), datos.DETALLE_EDAD)
      .input('PARES_MODULO', sql.Int, datos.PARES_MODULO)
      .input('CANTIDAD_PARES', sql.Int, datos.CANTIDAD_PARES)
      .input('CANTIDAD_MODULOS', sql.Int, datos.CANTIDAD_MODULOS)
      .input('PRECIO_FOB_PAR', sql.Decimal(18, 4), datos.PRECIO_FOB_PAR)
      .input('TOTAL_FOB', sql.Decimal(18, 4), datos.TOTAL_FOB)
      .input('ADICIONAL', sql.Decimal(18, 4), datos.ADICIONAL)
      .input('TOTAL_PRODUCTO', sql.Decimal(18, 4), datos.TOTAL_PRODUCTO)
      .input('OBSERVACIONES', sql.VarChar(500), datos.OBSERVACIONES)
      .query(`
        INSERT INTO dbo.PEDIDOS_DETALLE
        (
          ID_EMPRESA,
          ID_PEDIDO,
          ID_ALTA,
          ID_PRODUCTO,
          TIPO_PRODUCTO,
          CODIGO_ALFA,
          CODIGO_ERP,
          CODIGO_EAN,
          CODIGO_MODELO,
          DETALLE_MODELO,
          CODIGO_COLOR,
          DETALLE_COLOR,
          DETALLE_PRODUCTO,
          CODIGO_TALLE,
          DETALLE_TALLE,
          CODIGO_MODULO,
          DETALLE_MODULO,
          DETALLE_EDAD,
          PARES_MODULO,
          CANTIDAD_PARES,
          CANTIDAD_MODULOS,
          PRECIO_FOB_PAR,
          TOTAL_FOB,
          ADICIONAL,
          TOTAL_PRODUCTO,
          OBSERVACIONES,
          FECHA_CREACION,
          FECHA_ACTUALIZACION
        )
        OUTPUT INSERTED.*
        VALUES
        (
          @ID_EMPRESA,
          @ID_PEDIDO,
          @ID_ALTA,
          @ID_PRODUCTO,
          @TIPO_PRODUCTO,
          @CODIGO_ALFA,
          @CODIGO_ERP,
          @CODIGO_EAN,
          @CODIGO_MODELO,
          @DETALLE_MODELO,
          @CODIGO_COLOR,
          @DETALLE_COLOR,
          @DETALLE_PRODUCTO,
          @CODIGO_TALLE,
          @DETALLE_TALLE,
          @CODIGO_MODULO,
          @DETALLE_MODULO,
          @DETALLE_EDAD,
          @PARES_MODULO,
          @CANTIDAD_PARES,
          @CANTIDAD_MODULOS,
          @PRECIO_FOB_PAR,
          @TOTAL_FOB,
          @ADICIONAL,
          @TOTAL_PRODUCTO,
          @OBSERVACIONES,
          SYSDATETIME(),
          SYSDATETIME()
        );
      `);

    await new sql.Request(transaction)
      .input('ID_EMPRESA', sql.Int, datos.ID_EMPRESA)
      .input('ID_PEDIDO', sql.BigInt, datos.ID_PEDIDO)
      .query(`
        UPDATE dbo.PEDIDOS
        SET FECHA_ACTUALIZACION = SYSDATETIME()
        WHERE ID_EMPRESA = @ID_EMPRESA AND ID_PEDIDO = @ID_PEDIDO;
      `);

    await transaction.commit();
    return insertado.recordset[0] || null;
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (_) {
      // Conservamos el error original.
    }

    throw error;
  }
}



/* ============================================================
   LISTAR DETALLE DEL PEDIDO
   ============================================================ */
async function listarDetallePedido(idPedido, idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_PEDIDO', sql.BigInt, idPedido)
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .query(`
      SELECT PD.*, A.CODIGO_ANO, A.CODIGO_TEMPORADA, A.CODIGO_ALTA,
        ORIGEN.LICENCIA, ORIGEN.SEXO, ORIGEN.DETALLE_GRUPO, ORIGEN.DETALLE_SUBGRUPO,
        ORIGEN.DETALLE_LINEA, ORIGEN.DETALLE_DEPORTE, PR.C_ESTADIO,
        CASE WHEN LTRIM(RTRIM(ISNULL(PR.C_ESTADIO, ''))) = '9'
          THEN CONVERT(BIT, 1) ELSE CONVERT(BIT, 0) END AS INHABILITADO_PRESEA
      FROM dbo.PEDIDOS_DETALLE PD
      INNER JOIN dbo.PEDIDOS P
        ON P.ID_EMPRESA = PD.ID_EMPRESA AND P.ID_PEDIDO = PD.ID_PEDIDO
      LEFT JOIN dbo.ALTAS_PRODUCTOS A
        ON A.ID_EMPRESA = PD.ID_EMPRESA AND A.ID_ALTA = COALESCE(PD.ID_ALTA, P.ID_ALTA)
      LEFT JOIN dbo.PRODUCTOS PR
        ON PR.ID_EMPRESA = PD.ID_EMPRESA AND PR.ID_PRODUCTO = PD.ID_PRODUCTO
      OUTER APPLY
      (
        SELECT TOP 1 D.LICENCIA, D.SEXO, D.DETALLE_GRUPO, D.DETALLE_SUBGRUPO,
          D.DETALLE_LINEA, D.DETALLE_DEPORTE
        FROM dbo.ALTAS_PRODUCTOS_DETALLE D
        WHERE D.ID_EMPRESA = PD.ID_EMPRESA
          AND D.ID_ALTA = A.ID_ALTA
          AND D.CODIGO_ALFA = PD.CODIGO_ALFA
        ORDER BY CASE WHEN D.CODIGO_PROVEEDOR = P.CODIGO_PROVEEDOR THEN 0 ELSE 1 END, D.ID_DETALLE DESC
      ) ORIGEN
      WHERE PD.ID_EMPRESA = @ID_EMPRESA
        AND PD.ID_PEDIDO = @ID_PEDIDO
      ORDER BY PD.ID_PEDIDO_DETALLE;
    `);
  return resultado.recordset;
}

/* ============================================================
   OBTENER UN RENGLON DEL PEDIDO
   ============================================================ */
async function obtenerDetallePedidoPorId(idPedido, idPedidoDetalle) {
  const pool = await getConnection();

  const resultado = await pool
    .request()
    .input('ID_PEDIDO', sql.BigInt, idPedido)
    .input('ID_PEDIDO_DETALLE', sql.BigInt, idPedidoDetalle)
    .query(`
      SELECT TOP 1 *
      FROM dbo.PEDIDOS_DETALLE
      WHERE
        ID_PEDIDO = @ID_PEDIDO
        AND ID_PEDIDO_DETALLE = @ID_PEDIDO_DETALLE;
    `);

  return resultado.recordset[0] || null;
}

/* ============================================================
   ACTUALIZAR RENGLON DEL PEDIDO
   - Solo modifica valores comerciales/cantidades.
   - El snapshot del producto no se altera.
   - Bloquea la cabecera para garantizar BORRADOR.
   ============================================================ */
async function actualizarDetallePedido(datos) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    const pedidoResult = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, datos.ID_PEDIDO)
      .query(`
        SELECT TOP 1 ID_PEDIDO, ESTADO
        FROM dbo.PEDIDOS WITH (UPDLOCK, HOLDLOCK)
        WHERE ID_PEDIDO = @ID_PEDIDO;
      `);

    const pedido = pedidoResult.recordset[0] || null;

    if (!pedido) {
      throw new Error('Pedido no encontrado.');
    }

    if (pedido.ESTADO !== 'BORRADOR') {
      throw new Error(
        `No se puede modificar el producto porque el pedido está en estado ${pedido.ESTADO}.`
      );
    }

    const actualizado = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, datos.ID_PEDIDO)
      .input('ID_PEDIDO_DETALLE', sql.BigInt, datos.ID_PEDIDO_DETALLE)
      .input('PARES_MODULO', sql.Int, datos.PARES_MODULO)
      .input('CANTIDAD_PARES', sql.Int, datos.CANTIDAD_PARES)
      .input('CANTIDAD_MODULOS', sql.Int, datos.CANTIDAD_MODULOS)
      .input('PRECIO_FOB_PAR', sql.Decimal(18, 4), datos.PRECIO_FOB_PAR)
      .input('TOTAL_FOB', sql.Decimal(18, 4), datos.TOTAL_FOB)
      .input('ADICIONAL', sql.Decimal(18, 4), datos.ADICIONAL)
      .input('TOTAL_PRODUCTO', sql.Decimal(18, 4), datos.TOTAL_PRODUCTO)
      .input('OBSERVACIONES', sql.VarChar(500), datos.OBSERVACIONES)
      .query(`
        UPDATE dbo.PEDIDOS_DETALLE
        SET
          PARES_MODULO = @PARES_MODULO,
          CANTIDAD_PARES = @CANTIDAD_PARES,
          CANTIDAD_MODULOS = @CANTIDAD_MODULOS,
          PRECIO_FOB_PAR = @PRECIO_FOB_PAR,
          TOTAL_FOB = @TOTAL_FOB,
          ADICIONAL = @ADICIONAL,
          TOTAL_PRODUCTO = @TOTAL_PRODUCTO,
          OBSERVACIONES = @OBSERVACIONES,
          FECHA_ACTUALIZACION = SYSDATETIME()
        OUTPUT INSERTED.*
        WHERE
          ID_PEDIDO = @ID_PEDIDO
          AND ID_PEDIDO_DETALLE = @ID_PEDIDO_DETALLE;
      `);

    const detalle = actualizado.recordset[0] || null;

    if (!detalle) {
      throw new Error('El producto no existe dentro del pedido.');
    }

    await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, datos.ID_PEDIDO)
      .query(`
        UPDATE dbo.PEDIDOS
        SET FECHA_ACTUALIZACION = SYSDATETIME()
        WHERE ID_PEDIDO = @ID_PEDIDO;
      `);

    await transaction.commit();
    return detalle;
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (_) {
      // Conservamos el error original.
    }

    throw error;
  }
}

/* ============================================================
   ELIMINAR RENGLON DEL PEDIDO
   - Solo BORRADOR.
   ============================================================ */
async function eliminarDetallePedido(idPedido, idPedidoDetalle) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    const pedidoResult = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .query(`
        SELECT TOP 1 ID_PEDIDO, ESTADO
        FROM dbo.PEDIDOS WITH (UPDLOCK, HOLDLOCK)
        WHERE ID_PEDIDO = @ID_PEDIDO;
      `);

    const pedido = pedidoResult.recordset[0] || null;

    if (!pedido) {
      throw new Error('Pedido no encontrado.');
    }

    if (pedido.ESTADO !== 'BORRADOR') {
      throw new Error(
        `No se puede eliminar el producto porque el pedido está en estado ${pedido.ESTADO}.`
      );
    }

    const eliminado = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('ID_PEDIDO_DETALLE', sql.BigInt, idPedidoDetalle)
      .query(`
        DELETE FROM dbo.PEDIDOS_DETALLE
        OUTPUT DELETED.*
        WHERE
          ID_PEDIDO = @ID_PEDIDO
          AND ID_PEDIDO_DETALLE = @ID_PEDIDO_DETALLE;
      `);

    const detalle = eliminado.recordset[0] || null;

    if (!detalle) {
      throw new Error('El producto no existe dentro del pedido.');
    }

    await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .query(`
        UPDATE dbo.PEDIDOS
        SET FECHA_ACTUALIZACION = SYSDATETIME()
        WHERE ID_PEDIDO = @ID_PEDIDO;
      `);

    await transaction.commit();
    return detalle;
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (_) {
      // Conservamos el error original.
    }

    throw error;
  }
}


/* ============================================================
   VALIDAR PEDIDO
   - Última comprobación dentro de una transacción.
   - Bloquea la cabecera mientras valida y cambia el estado.
   - Un pedido sin detalle o con datos comerciales inválidos
     nunca puede pasar a VALIDADO.
   ============================================================ */
async function marcarPedidoValidado(idPedido, usuarioValidacion) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    const pedidoResult = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .query(`
        SELECT TOP 1
          ID_PEDIDO,
          ID_ALTA,
          TIPO_PEDIDO,
          CODIGO_MARCA,
          CODIGO_PROVEEDOR,
          NUMERO_ORDEN,
          MONEDA,
          ESTADO,
          SERVICIO_DESCRIPCION,
          SERVICIO_CANTIDAD,
          SERVICIO_PRECIO
        FROM dbo.PEDIDOS WITH (UPDLOCK, HOLDLOCK)
        WHERE ID_PEDIDO = @ID_PEDIDO;
      `);

    const pedido = pedidoResult.recordset[0] || null;

    if (!pedido) {
      throw new Error('Pedido no encontrado.');
    }

    if (pedido.ESTADO !== 'BORRADOR') {
      throw new Error(
        `El pedido está en estado ${pedido.ESTADO}. Solamente se pueden validar pedidos BORRADOR.`
      );
    }

    const esServicios = String(pedido.TIPO_PEDIDO || '').trim().toUpperCase() === 'SERVICIOS';

    if (!esServicios && !pedido.ID_ALTA) {
      throw new Error('La cabecera del pedido no posee un Alta válida.');
    }

    if (esServicios) {
      if (!String(pedido.CODIGO_MARCA || '').trim()) throw new Error('El pedido de servicios no posee marca.');
      if (!String(pedido.SERVICIO_DESCRIPCION || '').trim()) throw new Error('El pedido de servicios no posee descripción.');
      if (!(Number(pedido.SERVICIO_CANTIDAD) > 0)) throw new Error('La cantidad del servicio debe ser mayor a cero.');
      if (!(Number(pedido.SERVICIO_PRECIO) >= 0)) throw new Error('El precio del servicio debe ser mayor o igual a cero.');
    }

    if (!String(pedido.CODIGO_PROVEEDOR || '').trim()) {
      throw new Error('La cabecera del pedido no posee proveedor.');
    }

    if (!String(pedido.NUMERO_ORDEN || '').trim()) {
      throw new Error('La cabecera del pedido no posee número de orden.');
    }

    if (!String(pedido.MONEDA || '').trim()) {
      throw new Error('La cabecera del pedido no posee moneda.');
    }

    const detalleResult = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .query(`
        SELECT
          PD.ID_PEDIDO_DETALLE,
          PD.ID_PRODUCTO,
          PD.CODIGO_ALFA,
          PD.DETALLE_PRODUCTO,
          PD.TIPO_PRODUCTO,
          PD.PARES_MODULO,
          PD.CANTIDAD_PARES,
          PD.CANTIDAD_MODULOS,
          PD.PRECIO_FOB_PAR,
          PD.TOTAL_FOB,
          PD.ADICIONAL,
          PD.TOTAL_PRODUCTO,
          PR.ID_PRODUCTO AS ID_PRODUCTO_ERP,
          PR.C_ESTADIO
        FROM dbo.PEDIDOS_DETALLE PD WITH (HOLDLOCK)
        LEFT JOIN dbo.PRODUCTOS PR
          ON PR.ID_PRODUCTO = PD.ID_PRODUCTO
        WHERE PD.ID_PEDIDO = @ID_PEDIDO
        ORDER BY ID_PEDIDO_DETALLE;
      `);

    const detalles = detalleResult.recordset || [];

    if (detalles.length === 0 && !esServicios) {
      throw new Error('El pedido no contiene productos para validar.');
    }

    for (const detalle of detalles) {
      const tipo = String(detalle.TIPO_PRODUCTO || '').trim().toUpperCase();
      const codigoAlfa = String(detalle.CODIGO_ALFA || '').trim();
      const detalleProducto = String(detalle.DETALLE_PRODUCTO || '').trim();
      const cantidadPares = Number(detalle.CANTIDAD_PARES);
      const precioFobPar = Number(detalle.PRECIO_FOB_PAR);
      const adicional = Number(detalle.ADICIONAL);
      const totalFob = Number(detalle.TOTAL_FOB);
      const totalProducto = Number(detalle.TOTAL_PRODUCTO);

      if (!detalle.ID_PRODUCTO_ERP) {
        throw new Error(
          `El producto ${codigoAlfa || detalle.ID_PRODUCTO} ya no existe en PRODUCTOS.`
        );
      }

      if (String(detalle.C_ESTADIO || '').trim() === '9') {
        throw new Error(
          `El producto ${codigoAlfa || detalle.ID_PRODUCTO} está inhabilitado en Presea y no puede validarse.`
        );
      }

      if (!codigoAlfa) {
        throw new Error(`El detalle ${detalle.ID_PEDIDO_DETALLE} no posee CODIGO_ALFA.`);
      }

      if (!detalleProducto) {
        throw new Error(`El producto ${codigoAlfa} no posee descripción.`);
      }

      if (!Number.isInteger(cantidadPares) || cantidadPares <= 0) {
        throw new Error(
          `El detalle ${detalle.ID_PEDIDO_DETALLE} posee una cantidad de pares inválida.`
        );
      }

      if (!Number.isFinite(precioFobPar) || precioFobPar <= 0) {
        throw new Error(
          `El detalle ${detalle.ID_PEDIDO_DETALLE} debe tener un precio FOB por par mayor a cero.`
        );
      }

      if (!Number.isFinite(adicional) || adicional < 0) {
        throw new Error(
          `El detalle ${detalle.ID_PEDIDO_DETALLE} posee un adicional inválido.`
        );
      }

      if (tipo === 'MODULO') {
        const paresModulo = Number(detalle.PARES_MODULO);
        const cantidadModulos = Number(detalle.CANTIDAD_MODULOS);

        if (!Number.isInteger(paresModulo) || paresModulo <= 0) {
          throw new Error(
            `El detalle ${detalle.ID_PEDIDO_DETALLE} posee PARES_MODULO inválido.`
          );
        }

        if (!Number.isInteger(cantidadModulos) || cantidadModulos <= 0) {
          throw new Error(
            `El detalle ${detalle.ID_PEDIDO_DETALLE} posee CANTIDAD_MODULOS inválida.`
          );
        }

        if (cantidadPares !== cantidadModulos * paresModulo) {
          throw new Error(
            `El detalle ${detalle.ID_PEDIDO_DETALLE} no respeta la relación pares/módulos.`
          );
        }
      } else if (tipo === 'PAR_SUELTO') {
        if (detalle.CANTIDAD_MODULOS !== null) {
          throw new Error(
            `El detalle ${detalle.ID_PEDIDO_DETALLE} es PAR_SUELTO y no debe tener CANTIDAD_MODULOS.`
          );
        }
      } else {
        throw new Error(
          `El detalle ${detalle.ID_PEDIDO_DETALLE} posee un tipo de producto inválido.`
        );
      }

      const esperadoFob = Math.round((cantidadPares * precioFobPar + Number.EPSILON) * 10000) / 10000;
      const esperadoAdicional = Math.round((cantidadPares * adicional + Number.EPSILON) * 10000) / 10000;
      const esperadoTotal = Math.round((esperadoFob + esperadoAdicional + Number.EPSILON) * 10000) / 10000;

      if (Math.abs(totalFob - esperadoFob) > 0.0001) {
        throw new Error(
          `El TOTAL_FOB del detalle ${detalle.ID_PEDIDO_DETALLE} no coincide con cantidad × FOB.`
        );
      }

      if (Math.abs(totalProducto - esperadoTotal) > 0.0001) {
        throw new Error(
          `El TOTAL_PRODUCTO del detalle ${detalle.ID_PEDIDO_DETALLE} no coincide con FOB + (cantidad × adicional por par).`
        );
      }
    }

    const actualizado = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('USUARIO_VALIDACION', sql.VarChar(100), usuarioValidacion)
      .query(`
        UPDATE dbo.PEDIDOS
        SET
          ESTADO = 'VALIDADO',
          FECHA_VALIDACION = SYSDATETIME(),
          USUARIO_VALIDACION = @USUARIO_VALIDACION,
          FECHA_ACTUALIZACION = SYSDATETIME()
        OUTPUT INSERTED.*
        WHERE
          ID_PEDIDO = @ID_PEDIDO
          AND ESTADO = 'BORRADOR';
      `);

    const pedidoValidado = actualizado.recordset[0] || null;

    if (!pedidoValidado) {
      throw new Error('No se pudo validar el pedido.');
    }

    await transaction.commit();
    return pedidoValidado;
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (_) {
      // Conservamos el error original.
    }

    throw error;
  }
}


/* ============================================================
   ANULAR PEDIDO
   - Permitido desde BORRADOR o VALIDADO.
   - SINCRONIZADO no puede anularse.
   - ANULADO no puede volver a anularse.
   - El motivo es obligatorio y se persiste junto con auditoría.
   ============================================================ */
async function marcarPedidoAnulado(
  idPedido,
  usuarioAnulacion,
  motivoAnulacion
) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();

    const pedidoResult = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .query(`
        SELECT TOP 1
          ID_PEDIDO,
          ID_ALTA,
          CODIGO_PROVEEDOR,
          NUMERO_ORDEN,
          MONEDA,
          ESTADO
        FROM dbo.PEDIDOS WITH (UPDLOCK, HOLDLOCK)
        WHERE ID_PEDIDO = @ID_PEDIDO;
      `);

    const pedido = pedidoResult.recordset[0] || null;

    if (!pedido) {
      throw new Error('Pedido no encontrado.');
    }

    if (pedido.ESTADO === 'SINCRONIZADO') {
      throw new Error('Un pedido SINCRONIZADO no puede ser anulado.');
    }

    if (pedido.ESTADO === 'ANULADO') {
      throw new Error('El pedido ya se encuentra ANULADO.');
    }

    if (!['BORRADOR', 'VALIDADO'].includes(pedido.ESTADO)) {
      throw new Error(
        `El pedido está en estado ${pedido.ESTADO} y no puede ser anulado.`
      );
    }

    const actualizado = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('USUARIO_ANULACION', sql.VarChar(100), usuarioAnulacion)
      .input('MOTIVO_ANULACION', sql.VarChar(500), motivoAnulacion)
      .query(`
        UPDATE dbo.PEDIDOS
        SET
          ESTADO = 'ANULADO',
          FECHA_ANULACION = SYSDATETIME(),
          USUARIO_ANULACION = @USUARIO_ANULACION,
          MOTIVO_ANULACION = @MOTIVO_ANULACION,
          FECHA_ACTUALIZACION = SYSDATETIME()
        OUTPUT INSERTED.*
        WHERE
          ID_PEDIDO = @ID_PEDIDO
          AND ESTADO IN ('BORRADOR', 'VALIDADO');
      `);

    const pedidoAnulado = actualizado.recordset[0] || null;

    if (!pedidoAnulado) {
      throw new Error('No se pudo anular el pedido.');
    }

    await transaction.commit();
    return pedidoAnulado;
  } catch (error) {
    try {
      await transaction.rollback();
    } catch (_) {
      // Conservamos el error original.
    }

    throw error;
  }
}


/* ============================================================
   DATOS MASTER_DATA_APP DEL PEDIDO
   - Devuelve solo los productos incluidos en el pedido.
   - Recupera snapshots del Alta + datos ERP + curva maestra.
   ============================================================ */
async function obtenerDatosMasterPedido(idPedido, idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_PEDIDO', sql.BigInt, idPedido)
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .query(`
      SELECT
        PD.ID_PEDIDO_DETALLE, PD.TIPO_PRODUCTO, PD.CODIGO_ALFA,
        PD.CODIGO_ERP AS CODIGO_ERP_PEDIDO,
        PD.CODIGO_MODELO, PD.DETALLE_MODELO,
        PD.CODIGO_COLOR, PD.DETALLE_COLOR, PD.DETALLE_PRODUCTO,
        PD.CODIGO_TALLE, PD.DETALLE_TALLE,
        PD.CODIGO_MODULO AS CODIGO_MODULO_PEDIDO,
        PD.DETALLE_MODULO AS DETALLE_MODULO_PEDIDO,
        PD.DETALLE_EDAD, PD.PARES_MODULO, PD.CANTIDAD_PARES,
        PD.CANTIDAD_MODULOS, PD.PRECIO_FOB_PAR, PD.TOTAL_FOB,
        PD.ADICIONAL, PD.TOTAL_PRODUCTO, PD.ID_ALTA,
        P.CODIGO_PROVEEDOR, P.DETALLE_PROVEEDOR,
        A.CODIGO_ANO, A.CODIGO_TEMPORADA, A.DETALLE_TEMPORADA,
        A.CODIGO_MARCA, A.DETALLE_MARCA,
        D.LICENCIA, D.CODIGO_GRUPO, D.DETALLE_GRUPO,
        D.CODIGO_SUBGRUPO, D.DETALLE_SUBGRUPO,
        D.CODIGO_LINEA, D.DETALLE_LINEA,
        D.CODIGO_DEPORTE, D.DETALLE_DEPORTE,
        D.CODIGO_EDAD, D.SEXO,
        D.CODIGO_CLASIFICACION, D.DETALLE_CLASIFICACION,
        D.CODIGO_PAIS, D.DETALLE_PAIS,
        PR.CODIGO AS CODIGO_INTERNO_PRODUCTO,
        PR.CODIGO_ERP AS CODIGO_ERP_PRODUCTO,
        TM.*
      FROM dbo.PEDIDOS_DETALLE PD
      INNER JOIN dbo.PEDIDOS P
        ON P.ID_EMPRESA = PD.ID_EMPRESA AND P.ID_PEDIDO = PD.ID_PEDIDO
      INNER JOIN dbo.ALTAS_PRODUCTOS A
        ON A.ID_EMPRESA = PD.ID_EMPRESA AND A.ID_ALTA = COALESCE(PD.ID_ALTA, P.ID_ALTA)
      INNER JOIN dbo.ALTAS_PRODUCTOS_DETALLE D
        ON D.ID_EMPRESA = PD.ID_EMPRESA
       AND D.ID_ALTA = COALESCE(PD.ID_ALTA, P.ID_ALTA)
       AND D.CODIGO_ALFA = PD.CODIGO_ALFA
       AND D.CODIGO_PROVEEDOR = P.CODIGO_PROVEEDOR
      INNER JOIN dbo.PRODUCTOS PR
        ON PR.ID_EMPRESA = PD.ID_EMPRESA AND PR.ID_PRODUCTO = PD.ID_PRODUCTO
      LEFT JOIN dbo.MAESTRO_TALLES_MODULOS TM
        ON TM.ID_EMPRESA = PD.ID_EMPRESA
       AND TM.CODIGO_MODULO = PD.CODIGO_MODULO
      WHERE PD.ID_EMPRESA = @ID_EMPRESA
        AND PD.ID_PEDIDO = @ID_PEDIDO
      ORDER BY PD.ID_PEDIDO_DETALLE;
    `);
  return resultado.recordset;
}



/* ============================================================
   REGISTRAR EXPORTACION DE PEDIDO
   - Una exportación no cambia el estado del Pedido.
   - Se permiten múltiples exportaciones del mismo tipo.
   ============================================================ */
async function registrarExportacionPedido(datos) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_EMPRESA', sql.Int, datos.ID_EMPRESA)
    .input('ID_PEDIDO', sql.BigInt, datos.ID_PEDIDO)
    .input('TIPO_EXPORTACION', sql.VarChar(30), datos.TIPO_EXPORTACION)
    .input('NOMBRE_ARCHIVO', sql.VarChar(255), datos.NOMBRE_ARCHIVO)
    .input('USUARIO_EXPORTACION', sql.VarChar(100), datos.USUARIO_EXPORTACION || 'SISTEMA')
    .input('CANTIDAD_REGISTROS', sql.Int, datos.CANTIDAD_REGISTROS)
    .input('ESTADO', sql.VarChar(20), datos.ESTADO || 'OK')
    .input('OBSERVACIONES', sql.VarChar(500), datos.OBSERVACIONES || null)
    .query(`
      INSERT INTO dbo.PEDIDOS_EXPORTACIONES
      (
        ID_EMPRESA, ID_PEDIDO, TIPO_EXPORTACION, NOMBRE_ARCHIVO,
        FECHA_EXPORTACION, USUARIO_EXPORTACION,
        CANTIDAD_REGISTROS, ESTADO, OBSERVACIONES
      )
      OUTPUT INSERTED.*
      VALUES
      (
        @ID_EMPRESA, @ID_PEDIDO, @TIPO_EXPORTACION, @NOMBRE_ARCHIVO,
        SYSDATETIME(), @USUARIO_EXPORTACION,
        @CANTIDAD_REGISTROS, @ESTADO, @OBSERVACIONES
      );
    `);
  return resultado.recordset[0] || null;
}


/* ============================================================
   LISTAR EXPORTACIONES DE UN PEDIDO
   ============================================================ */
async function listarExportacionesPedido(idPedido, idEmpresa) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_PEDIDO', sql.BigInt, idPedido)
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .query(`
      SELECT
        ID_EXPORTACION, ID_EMPRESA, ID_PEDIDO, TIPO_EXPORTACION,
        NOMBRE_ARCHIVO, FECHA_EXPORTACION, USUARIO_EXPORTACION,
        CANTIDAD_REGISTROS, ESTADO, OBSERVACIONES
      FROM dbo.PEDIDOS_EXPORTACIONES
      WHERE ID_EMPRESA = @ID_EMPRESA
        AND ID_PEDIDO = @ID_PEDIDO
      ORDER BY ID_EXPORTACION DESC;
    `);
  return resultado.recordset;
}

async function reabrirPedidoValidado(idPedido, idEmpresa, motivo, usuario) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();
    const resultado = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('ID_EMPRESA', sql.Int, idEmpresa)
      .input('MOTIVO', sql.VarChar(500), motivo)
      .input('USUARIO', sql.VarChar(100), usuario)
      .query(`
        DECLARE @ESTADO_ANTERIOR VARCHAR(20);
        DECLARE @EXPORTACIONES_OBSOLETAS INT = 0;

        SELECT @ESTADO_ANTERIOR = ESTADO
        FROM dbo.PEDIDOS WITH (UPDLOCK, HOLDLOCK)
        WHERE ID_EMPRESA = @ID_EMPRESA AND ID_PEDIDO = @ID_PEDIDO;

        IF @ESTADO_ANTERIOR IS NULL
          THROW 51000, 'Pedido no encontrado.', 1;

        IF UPPER(@ESTADO_ANTERIOR) <> 'VALIDADO'
          THROW 51000, 'Solo se puede reabrir un pedido VALIDADO.', 1;

        IF EXISTS (
          SELECT 1 FROM dbo.PEDIDOS_CONFIRMACIONES_COMEX WITH (UPDLOCK, HOLDLOCK)
          WHERE ID_EMPRESA = @ID_EMPRESA AND ID_PEDIDO = @ID_PEDIDO AND ESTADO = 'CONFIRMADO'
        ) OR EXISTS (
          SELECT 1 FROM dbo.PEDIDOS_CONFIRMACIONES_PRESEA WITH (UPDLOCK, HOLDLOCK)
          WHERE ID_EMPRESA = @ID_EMPRESA AND ID_PEDIDO = @ID_PEDIDO AND ESTADO = 'CONFIRMADO'
        )
          THROW 51000, 'El pedido ya fue confirmado en COMEX o Presea y no puede reabrirse.', 1;

        UPDATE dbo.PEDIDOS_EXPORTACIONES
        SET ESTADO = 'ERROR',
            OBSERVACIONES = LEFT(CONCAT(
              CASE WHEN NULLIF(LTRIM(RTRIM(OBSERVACIONES)), '') IS NULL THEN '' ELSE CONCAT(OBSERVACIONES, ' | ') END,
              'OBSOLETO POR REAPERTURA: ', @MOTIVO, ' [', @USUARIO, ']'
            ), 500)
        WHERE ID_EMPRESA = @ID_EMPRESA AND ID_PEDIDO = @ID_PEDIDO AND ESTADO = 'OK';

        SET @EXPORTACIONES_OBSOLETAS = @@ROWCOUNT;

        UPDATE dbo.PEDIDOS
        SET ESTADO = 'BORRADOR',
            FECHA_VALIDACION = NULL,
            USUARIO_VALIDACION = NULL,
            FECHA_ACTUALIZACION = SYSDATETIME()
        WHERE ID_EMPRESA = @ID_EMPRESA AND ID_PEDIDO = @ID_PEDIDO;

        INSERT dbo.PEDIDOS_REAPERTURAS
          (ID_EMPRESA, ID_PEDIDO, ESTADO_ANTERIOR, MOTIVO, USUARIO, EXPORTACIONES_OBSOLETAS)
        VALUES
          (@ID_EMPRESA, @ID_PEDIDO, @ESTADO_ANTERIOR, @MOTIVO, @USUARIO, @EXPORTACIONES_OBSOLETAS);

        SELECT P.*, @EXPORTACIONES_OBSOLETAS AS EXPORTACIONES_OBSOLETAS
        FROM dbo.PEDIDOS P
        WHERE P.ID_EMPRESA = @ID_EMPRESA AND P.ID_PEDIDO = @ID_PEDIDO;
      `);

    await transaction.commit();
    return resultado.recordset[0] || null;
  } catch (error) {
    try { await transaction.rollback(); } catch {}
    throw error;
  }
}

/* ============================================================
   CONFIRMAR IMPACTO EN COMEX
   - Hoy se registra manualmente.
   - ORIGEN permite reemplazar este paso por una API sin cambiar
     el contrato que consume la interfaz.
   - Es idempotente: una segunda confirmacion devuelve la existente.
   ============================================================ */
async function confirmarPedidoComex(idPedido, idEmpresa, usuarioConfirmacion, origen = 'MANUAL', respuestaExterna = null) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);

  try {
    await transaction.begin();
    const pedidoResult = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('ID_EMPRESA', sql.Int, idEmpresa)
      .query(`
        SELECT TOP 1 ID_PEDIDO, ESTADO
        FROM dbo.PEDIDOS WITH (UPDLOCK, HOLDLOCK)
        WHERE ID_EMPRESA = @ID_EMPRESA AND ID_PEDIDO = @ID_PEDIDO;
      `);
    const pedido = pedidoResult.recordset[0] || null;
    if (!pedido) throw new Error('Pedido no encontrado.');
    if (String(pedido.ESTADO).toUpperCase() !== 'VALIDADO') {
      throw new Error('Solo se puede confirmar en COMEX un pedido VALIDADO.');
    }

    const resultado = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('ID_EMPRESA', sql.Int, idEmpresa)
      .input('USUARIO_CONFIRMACION', sql.VarChar(100), usuarioConfirmacion)
      .input('ORIGEN', sql.VarChar(20), origen)
      .input('RESPUESTA_EXTERNA', sql.NVarChar(sql.MAX), respuestaExterna)
      .query(`
        IF NOT EXISTS (
          SELECT 1 FROM dbo.PEDIDOS_CONFIRMACIONES_COMEX WITH (UPDLOCK, HOLDLOCK)
          WHERE ID_EMPRESA = @ID_EMPRESA AND ID_PEDIDO = @ID_PEDIDO
        )
        BEGIN
          INSERT INTO dbo.PEDIDOS_CONFIRMACIONES_COMEX
            (ID_EMPRESA, ID_PEDIDO, ESTADO, ORIGEN, USUARIO_CONFIRMACION, RESPUESTA_EXTERNA)
          VALUES
            (@ID_EMPRESA, @ID_PEDIDO, 'CONFIRMADO', @ORIGEN, @USUARIO_CONFIRMACION, @RESPUESTA_EXTERNA);
        END;

        SELECT TOP 1 *
        FROM dbo.PEDIDOS_CONFIRMACIONES_COMEX
        WHERE ID_EMPRESA = @ID_EMPRESA AND ID_PEDIDO = @ID_PEDIDO
        ORDER BY ID_CONFIRMACION_COMEX DESC;
      `);

    await transaction.commit();
    return resultado.recordset[0] || null;
  } catch (error) {
    try { await transaction.rollback(); } catch (_) {}
    throw error;
  }
}

async function confirmarPedidoPresea(idPedido, idEmpresa, usuarioConfirmacion) {
  const pool = await getConnection();
  const transaction = new sql.Transaction(pool);
  try {
    await transaction.begin();
    const pedidoResult = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('ID_EMPRESA', sql.Int, idEmpresa)
      .query(`SELECT TOP 1 ID_PEDIDO, ESTADO, CODIGO_PROVEEDOR, DETALLE_PROVEEDOR
              FROM dbo.PEDIDOS WITH (UPDLOCK, HOLDLOCK)
              WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO;`);
    const pedido = pedidoResult.recordset[0] || null;
    if (!pedido) throw new Error('Pedido no encontrado.');
    const esNacional = String(pedido.CODIGO_PROVEEDOR || '').trim().toUpperCase() === 'PB9999' ||
      String(pedido.DETALLE_PROVEEDOR || '').trim().toUpperCase().includes('NACIONAL');
    if (!esNacional) {
      throw new Error('La confirmación en Presea corresponde únicamente a proveedores nacionales.');
    }
    if (String(pedido.ESTADO).toUpperCase() !== 'VALIDADO') {
      throw new Error('Solo se puede confirmar en Presea un pedido VALIDADO.');
    }
    const resultado = await new sql.Request(transaction)
      .input('ID_PEDIDO', sql.BigInt, idPedido)
      .input('ID_EMPRESA', sql.Int, idEmpresa)
      .input('USUARIO_CONFIRMACION', sql.VarChar(100), usuarioConfirmacion)
      .query(`
        IF NOT EXISTS (SELECT 1 FROM dbo.PEDIDOS_CONFIRMACIONES_PRESEA WITH (UPDLOCK, HOLDLOCK)
                       WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO)
          INSERT dbo.PEDIDOS_CONFIRMACIONES_PRESEA
            (ID_EMPRESA,ID_PEDIDO,ESTADO,USUARIO_CONFIRMACION)
          VALUES (@ID_EMPRESA,@ID_PEDIDO,'CONFIRMADO',@USUARIO_CONFIRMACION);
        SELECT TOP 1 * FROM dbo.PEDIDOS_CONFIRMACIONES_PRESEA
        WHERE ID_EMPRESA=@ID_EMPRESA AND ID_PEDIDO=@ID_PEDIDO
        ORDER BY ID_CONFIRMACION_PRESEA DESC;`);
    await transaction.commit();
    return resultado.recordset[0] || null;
  } catch (error) {
    try { await transaction.rollback(); } catch (_) {}
    throw error;
  }
}


/* ============================================================
   DESTINOS DE EXPORTACION DEL PEDIDO POR EMPRESA / MARCA
   - No reutiliza la configuracion FTP de Altas.
   - No aplica ningun destino por defecto.
   ============================================================ */
async function obtenerConfiguracionExportacionPedido(idEmpresa, codigoMarca) {
  const pool = await getConnection();
  const resultado = await pool.request()
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .input('CODIGO_MARCA', sql.VarChar(30), String(codigoMarca || '').trim())
    .query(`
      SELECT TOP 1
        C.ID_PEDIDO_EXPORT_CONFIG,
        C.ID_EMPRESA_MARCA,
        EM.ID_EMPRESA,
        EM.CODIGO_MARCA,
        C.RUTA_PEDIDO_EXCEL,
        C.RUTA_MASTER_DATA_APP,
        C.RUTA_PREC_FOB,
        C.ACTIVA,
        C.FECHA_ACTUALIZACION
      FROM dbo.PEDIDOS_EXPORT_CONFIG C
      INNER JOIN dbo.EMPRESAS_MARCAS EM
        ON EM.ID_EMPRESA_MARCA = C.ID_EMPRESA_MARCA
      WHERE EM.ID_EMPRESA = @ID_EMPRESA
        AND EM.CODIGO_MARCA = @CODIGO_MARCA
        AND EM.ACTIVA = 1;
    `);
  return resultado.recordset[0] || null;
}

module.exports = {
  obtenerOpcionesPedidoServicios,
  listarPedidos,
  obtenerAltasDisponibles,
  obtenerAltaDisponiblePorId,
  obtenerProveedoresPorAlta,
  obtenerProveedoresPorAltas,
  obtenerProductosDisponibles,
  obtenerProductosDisponiblesPorAltas,
  obtenerProductosDisponiblesPedido,
  obtenerResumenProductosAltas,
  obtenerResumenModelosAlta,
  buscarPedidoDuplicadoActivo,
  crearPedido,
  actualizarServicioPedido,
  obtenerPedidoPorId,
  obtenerAltasPorPedido,
  asociarAltaPedido,
  quitarAltaPedido,
  actualizarModoSeleccionAltaPedido,
  buscarProductoEnPedido,
  agregarProductoPedido,
  listarDetallePedido,
  obtenerDetallePedidoPorId,
  actualizarDetallePedido,
  eliminarDetallePedido,
  marcarPedidoValidado,
  marcarPedidoAnulado,
  obtenerDatosMasterPedido,
  registrarExportacionPedido,
  listarExportacionesPedido,
  reabrirPedidoValidado,
  confirmarPedidoComex,
  confirmarPedidoPresea,
  obtenerConfiguracionExportacionPedido,
};
