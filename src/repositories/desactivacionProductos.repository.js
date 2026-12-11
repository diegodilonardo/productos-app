const { getConnection, sql } = require('../config/database');

async function reservarBaja({ ruta, idEnvio, idEmpresa, productos, precios }) {
    const pool = await getConnection();
    await pool.request()
        .input('RUTA', sql.VarChar(255), ruta)
        .input('ENVIO', sql.UniqueIdentifier, idEnvio)
        .input('EMPRESA', sql.Int, idEmpresa)
        .input('PRODUCTOS', sql.NVarChar(sql.MAX), JSON.stringify(productos))
        .input('PRODBASE', sql.NVarChar(sql.MAX), JSON.stringify(precios))
        .query(`
            INSERT dbo.BAJAS_PRODUCTOS_PENDIENTES (RUTA_FTP, ID_ENVIO, ID_EMPRESA, PRODUCTOS, PRODBASE)
            VALUES (@RUTA, @ENVIO, @EMPRESA, @PRODUCTOS, @PRODBASE);
        `);
}

async function obtenerBaja(ruta, idEmpresa) {
    const pool = await getConnection();
    const resultado = await pool.request()
        .input('RUTA', sql.VarChar(255), ruta)
        .input('EMPRESA', sql.Int, idEmpresa)
        .query(`
            SELECT B.ID_ENVIO, B.ENVIADO, B.PRODUCTOS, B.PRODBASE,
                CONVERT(BIT, CASE WHEN NOT EXISTS (
                    SELECT 1
                    FROM OPENJSON(B.PRODUCTOS) C
                    WHERE NOT EXISTS (
                        SELECT 1 FROM dbo.PRODUCTOS P
                        WHERE P.ID_EMPRESA = B.ID_EMPRESA AND P.CODIGO_ALFA = C.value
                          AND LTRIM(RTRIM(P.C_ESTADIO)) = '9'
                    )
                ) THEN 1 ELSE 0 END) AS STOCK_APLICADO
            FROM dbo.BAJAS_PRODUCTOS_PENDIENTES B
            WHERE B.RUTA_FTP = @RUTA AND B.ID_EMPRESA = @EMPRESA;
        `);
    const pendiente = resultado.recordset[0];
    if (pendiente && JSON.parse(pendiente.PRODBASE)[0]?.ACTIVACION) {
        throw Object.assign(new Error('Hay una activación pendiente en Presea para esta carpeta.'), { status: 409 });
    }
    return pendiente;
}

async function actualizarReserva(idEnvio, enviada) {
    const pool = await getConnection();
    const consulta = enviada
        ? 'UPDATE dbo.BAJAS_PRODUCTOS_PENDIENTES SET ENVIADO = 1 WHERE ID_ENVIO = @ENVIO;'
        : 'DELETE dbo.BAJAS_PRODUCTOS_PENDIENTES WHERE ID_ENVIO = @ENVIO;';
    await pool.request().input('ENVIO', sql.UniqueIdentifier, idEnvio).query(consulta);
}

async function listarProductosConBajaPendiente(idEmpresa) {
    const pool = await getConnection();
    const { recordset } = await pool.request().input('EMPRESA', sql.Int, idEmpresa).query(`
        IF OBJECT_ID('dbo.BAJAS_PRODUCTOS_PENDIENTES', 'U') IS NOT NULL
            SELECT DISTINCT C.value AS CODIGO_ALFA, JSON_VALUE(B.PRODBASE, '$[0].ACTIVACION') AS ACTIVACION
            FROM dbo.BAJAS_PRODUCTOS_PENDIENTES B
            CROSS APPLY OPENJSON(B.PRODUCTOS) C
            WHERE B.ID_EMPRESA = @EMPRESA;
    `);
    return recordset || [];
}

async function reservarReenvio(idAnterior, idNuevo) {
    const pool = await getConnection();
    const resultado = await pool.request()
        .input('ANTERIOR', sql.UniqueIdentifier, idAnterior)
        .input('NUEVO', sql.UniqueIdentifier, idNuevo)
        .query(`
            UPDATE dbo.BAJAS_PRODUCTOS_PENDIENTES SET ID_ENVIO = @NUEVO, ENVIADO = 0
            WHERE ID_ENVIO = @ANTERIOR AND ENVIADO = 1;
        `);
    return resultado.rowsAffected[0] === 1;
}

async function finalizarReenvio(idEnvio, precios) {
    const pool = await getConnection();
    await pool.request()
        .input('ENVIO', sql.UniqueIdentifier, idEnvio)
        .input('PRECIOS', sql.NVarChar(sql.MAX), precios ? JSON.stringify(precios) : null)
        .query(`
            UPDATE dbo.BAJAS_PRODUCTOS_PENDIENTES
            SET ENVIADO = 1, PRODBASE = COALESCE(@PRECIOS, PRODBASE)
            WHERE ID_ENVIO = @ENVIO;
        `);
}

async function liberarBajaConfirmada(idEnvio, activar = false) {
    const pool = await getConnection();
    const resultado = await pool.request().input('ENVIO', sql.UniqueIdentifier, idEnvio)
        .input('ACTIVAR', sql.Bit, activar)
        .query(`
            DELETE B
            OUTPUT DELETED.ID_ENVIO, DELETED.ID_EMPRESA, DELETED.PRODUCTOS, DELETED.PRODBASE, SYSDATETIME()
            INTO dbo.BAJAS_PRODUCTOS_CONFIRMADAS (ID_ENVIO, ID_EMPRESA, PRODUCTOS, PRODBASE, FECHA_CONFIRMACION)
            FROM dbo.BAJAS_PRODUCTOS_PENDIENTES B
            WHERE B.ID_ENVIO = @ENVIO AND B.ENVIADO = 1
              AND ISNULL(JSON_VALUE(B.PRODBASE, '$[0].ACTIVACION'), 'false') = CASE WHEN @ACTIVAR=1 THEN 'true' ELSE 'false' END
              AND NOT EXISTS (
                  SELECT 1 FROM OPENJSON(B.PRODUCTOS) C
                  WHERE NOT EXISTS (
                      SELECT 1 FROM dbo.PRODUCTOS P
                      WHERE P.ID_EMPRESA = B.ID_EMPRESA AND P.CODIGO_ALFA = C.value
                        AND ((@ACTIVAR=0 AND LTRIM(RTRIM(P.C_ESTADIO)) = '9')
                          OR (@ACTIVAR=1 AND LTRIM(RTRIM(ISNULL(P.C_ESTADIO, ''))) = ''))
                  )
              );
        `);
    return resultado.rowsAffected[0] === 1;
}

async function listarEnviosParaConciliar(idEmpresa) {
    const pool = await getConnection();
    const { recordset } = await pool.request().input('EMPRESA', sql.Int, idEmpresa).query(`
        IF OBJECT_ID('dbo.BAJAS_PRODUCTOS_PENDIENTES', 'U') IS NOT NULL
           AND OBJECT_ID('dbo.BAJAS_PRODUCTOS_CONFIRMADAS', 'U') IS NOT NULL
            SELECT ID_ENVIO, RUTA_FTP, PRODUCTOS, PRODBASE
            FROM dbo.BAJAS_PRODUCTOS_PENDIENTES
            WHERE ID_EMPRESA = @EMPRESA AND ENVIADO = 1;
    `);
    return recordset || [];
}

async function listarProductosConProdbaseConfirmado(idEmpresa) {
    const pool = await getConnection();
    const { recordset } = await pool.request().input('EMPRESA', sql.Int, idEmpresa).query(`
        IF OBJECT_ID('dbo.BAJAS_PRODUCTOS_CONFIRMADAS', 'U') IS NOT NULL
            SELECT CODIGO_ALFA, FECHA FROM (
                SELECT C.value AS CODIGO_ALFA, B.FECHA_CONFIRMACION AS FECHA,
                    JSON_VALUE(B.PRODBASE, '$[0].ACTIVACION') AS ACTIVACION,
                    ROW_NUMBER() OVER (PARTITION BY C.value ORDER BY B.FECHA_CONFIRMACION DESC) AS ORDEN
                FROM dbo.BAJAS_PRODUCTOS_CONFIRMADAS B
                CROSS APPLY OPENJSON(B.PRODUCTOS) C
                WHERE B.ID_EMPRESA = @EMPRESA
            ) ultimos WHERE ORDEN = 1 AND ISNULL(ACTIVACION, 'false') <> 'true';
    `);
    return recordset || [];
}

module.exports = {
    reservarBaja, obtenerBaja, actualizarReserva, listarProductosConBajaPendiente,
    reservarReenvio, finalizarReenvio, liberarBajaConfirmada,
    listarProductosConProdbaseConfirmado,
    listarEnviosParaConciliar,
};
