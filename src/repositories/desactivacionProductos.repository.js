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
    return resultado.recordset[0];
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
            SELECT DISTINCT C.value AS CODIGO_ALFA
            FROM dbo.BAJAS_PRODUCTOS_PENDIENTES B
            CROSS APPLY OPENJSON(B.PRODUCTOS) C
            WHERE B.ID_EMPRESA = @EMPRESA AND B.ENVIADO = 1;
    `);
    return (recordset || []).map(fila => fila.CODIGO_ALFA);
}

module.exports = { reservarBaja, obtenerBaja, actualizarReserva, listarProductosConBajaPendiente };
