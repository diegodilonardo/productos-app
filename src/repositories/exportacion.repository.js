const {
    getConnection,
    sql
} = require('../config/database');

const JOIN_MAESTRO_MODULO_POR_EMPRESA =
    'M.ID_EMPRESA = P.ID_EMPRESA AND M.CODIGO_MODULO = P.CODIGO_MODULO';

async function completarRelacionesReutilizadas(idAlta, relaciones, prueba = false) {
    const pool = await getConnection();
    const talles = [...Array.from({ length: 36 }, (_, i) => String(i + 15)), '38.5', '39.5', '40.5', '41.5', '42.5', '43.5', '44.5', '45.5', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
    const valores = talles.map(talle => {
        const columna = /^\d+(\.\d+)?$/.test(talle) ? `T${talle.replace('.', '')}` : `T_${talle}`;
        return `('${talle}', '${columna}', M.${columna})`;
    }).join(',');
    const resultado = await pool.request().input('ID_ALTA', sql.Int, idAlta).query(`
        SELECT P.ID_DETALLE ID_MODULO, P.CODIGO_ALFA COD_ALFA_MODULO,
            P.DETALLE_PRODUCTO DETALLE_PRODUCTO_MODULO, P.CODIGO_MODULO,
            H.ID_DETALLE ID_INSUMO, H.CODIGO_ALFA COD_ALFA_INSUMO,
            H.DETALLE_PRODUCTO DETALLE_PRODUCTO_INSUMO,
            H.CODIGO_TALLE CODIGO_TALLE_INSUMO, H.DETALLE_TALLE DETALLE_TALLE_INSUMO,
            H.ESTADO_VALIDACION ESTADO_INSUMO, T.CANTIDAD AS CANTIDAD_RELACION, M.*
        FROM dbo.ALTAS_PRODUCTOS_DETALLE P
        JOIN dbo.ALTAS_PRODUCTOS A ON A.ID_ALTA=P.ID_ALTA
        JOIN dbo.MAESTRO_TALLES_MODULOS M ON ${JOIN_MAESTRO_MODULO_POR_EMPRESA}
        CROSS APPLY (VALUES ${valores}) T(TALLE,COLUMNA,CANTIDAD)
        CROSS APPLY (
            SELECT TOP 1 D.* FROM dbo.ALTAS_PRODUCTOS_DETALLE D
            JOIN dbo.ALTAS_PRODUCTOS AH ON AH.ID_ALTA=D.ID_ALTA
            WHERE D.ID_ALTA<>P.ID_ALTA AND D.ID_EMPRESA=P.ID_EMPRESA
              AND AH.CODIGO_MARCA=A.CODIGO_MARCA AND AH.CODIGO_RUBRO=A.CODIGO_RUBRO
              AND AH.CODIGO_ANO=A.CODIGO_ANO AND AH.CODIGO_TEMPORADA=A.CODIGO_TEMPORADA
              AND AH.ESTADO<>'ANULADO'
              AND D.CODIGO_MODELO=P.CODIGO_MODELO AND D.CODIGO_COLOR=P.CODIGO_COLOR
              AND D.CODIGO_CLASIFICACION='1'
              AND UPPER(REPLACE(ISNULL(D.TIPO_PRODUCTO_DETALLE,''),' ','_'))='PAR_SUELTO'
              AND (D.CODIGO_TALLE IN (T.TALLE,T.COLUMNA,
                   CASE T.TALLE WHEN '2XL' THEN '2X' WHEN '3XL' THEN '3X' END)
                   OR D.DETALLE_TALLE IN (T.TALLE,
                   CASE T.TALLE WHEN '2XL' THEN '2X' WHEN '3XL' THEN '3X' END))
              AND D.ESTADO_VALIDACION IN ('EXISTE_ERP','EXPORTADO')
            ORDER BY CASE WHEN D.ESTADO_VALIDACION='EXISTE_ERP' THEN 0 ELSE 1 END, D.ID_DETALLE
        ) H
        WHERE P.ID_ALTA=@ID_ALTA AND T.CANTIDAD>0
          AND UPPER(REPLACE(ISNULL(P.TIPO_PRODUCTO_DETALLE,''),' ','_'))='MODULO'
          ${prueba ? '' : "AND P.ESTADO_VALIDACION='VALIDO'"}
        ORDER BY P.ID_DETALLE,H.ID_DETALLE;`);
    const claveTalle = r => `${r.COD_ALFA_MODULO}|${r.DETALLE_TALLE_INSUMO || r.CODIGO_TALLE_INSUMO}`;
    const claves = new Set(relaciones.map(claveTalle));
    for (const relacion of resultado.recordset) {
        const clave = claveTalle(relacion);
        if (!claves.has(clave)) { relaciones.push(relacion); claves.add(clave); }
    }
    return relaciones;
}


/* ============================================================
   OBTENER PRIMERAS Y SEGUNDAS REUTILIZADAS POR MODULOS NUEVOS

   Cuando un módulo usa sueltos creados por un Alta anterior, esos
   productos no se duplican dentro del Alta actual. Esta consulta
   recupera ambas partes de cada pareja para volver a emitirlas en
   PRIMERAS_SEGUNDAS.DBI.
   ============================================================ */

async function obtenerPrimerasSegundasReutilizadas(idAlta, prueba = false) {
    const pool = await getConnection();
    const talles = [...Array.from({ length: 36 }, (_, i) => String(i + 15)), '38.5', '39.5', '40.5', '41.5', '42.5', '43.5', '44.5', '45.5', 'XS', 'S', 'M', 'L', 'XL', '2XL', '3XL'];
    const valores = talles.map(talle => {
        const columna = /^\d+(\.\d+)?$/.test(talle) ? `T${talle.replace('.', '')}` : `T_${talle}`;
        return `('${talle}', M.${columna})`;
    }).join(',');

    const resultado = await pool.request().input('ID_ALTA', sql.Int, idAlta).query(`
        WITH PAREJAS AS (
            SELECT H1.ID_DETALLE AS ID_PRIMERA, H2.ID_DETALLE AS ID_SEGUNDA
            FROM dbo.ALTAS_PRODUCTOS_DETALLE P
            JOIN dbo.ALTAS_PRODUCTOS A ON A.ID_ALTA = P.ID_ALTA
            JOIN dbo.MAESTRO_TALLES_MODULOS M ON ${JOIN_MAESTRO_MODULO_POR_EMPRESA}
            CROSS APPLY (VALUES ${valores}) T(TALLE, CANTIDAD)
            CROSS APPLY (
                SELECT TOP 1 D.ID_DETALLE
                FROM dbo.ALTAS_PRODUCTOS_DETALLE D
                JOIN dbo.ALTAS_PRODUCTOS AH ON AH.ID_ALTA = D.ID_ALTA
                WHERE D.ID_ALTA <> P.ID_ALTA
                  AND D.ID_EMPRESA = P.ID_EMPRESA
                  AND AH.CODIGO_MARCA = A.CODIGO_MARCA
                  AND AH.CODIGO_RUBRO = A.CODIGO_RUBRO
                  AND AH.CODIGO_ANO = A.CODIGO_ANO
                  AND AH.CODIGO_TEMPORADA = A.CODIGO_TEMPORADA
                  AND AH.ESTADO <> 'ANULADO'
                  AND D.CODIGO_MODELO = P.CODIGO_MODELO
                  AND D.CODIGO_COLOR = P.CODIGO_COLOR
                  AND D.CODIGO_CLASIFICACION = '1'
                  AND UPPER(REPLACE(ISNULL(D.TIPO_PRODUCTO_DETALLE, ''), ' ', '_')) = 'PAR_SUELTO'
                  AND (D.CODIGO_TALLE IN (T.TALLE,
                       CASE T.TALLE WHEN '2XL' THEN '2X' WHEN '3XL' THEN '3X' END)
                       OR D.DETALLE_TALLE IN (T.TALLE,
                       CASE T.TALLE WHEN '2XL' THEN '2X' WHEN '3XL' THEN '3X' END))
                  AND D.ESTADO_VALIDACION IN ('EXISTE_ERP', 'EXPORTADO')
                ORDER BY CASE WHEN D.ESTADO_VALIDACION = 'EXISTE_ERP' THEN 0 ELSE 1 END,
                         D.ID_DETALLE
            ) H1
            CROSS APPLY (
                SELECT TOP 1 D.ID_DETALLE
                FROM dbo.ALTAS_PRODUCTOS_DETALLE D
                JOIN dbo.ALTAS_PRODUCTOS AH ON AH.ID_ALTA = D.ID_ALTA
                WHERE D.ID_ALTA <> P.ID_ALTA
                  AND D.ID_EMPRESA = P.ID_EMPRESA
                  AND AH.CODIGO_MARCA = A.CODIGO_MARCA
                  AND AH.CODIGO_RUBRO = A.CODIGO_RUBRO
                  AND AH.CODIGO_ANO = A.CODIGO_ANO
                  AND AH.CODIGO_TEMPORADA = A.CODIGO_TEMPORADA
                  AND AH.ESTADO <> 'ANULADO'
                  AND D.CODIGO_MODELO = P.CODIGO_MODELO
                  AND D.CODIGO_COLOR = P.CODIGO_COLOR
                  AND D.CODIGO_CLASIFICACION = '2'
                  AND UPPER(REPLACE(ISNULL(D.TIPO_PRODUCTO_DETALLE, ''), ' ', '_')) = 'PAR_SUELTO'
                  AND (D.CODIGO_TALLE IN (T.TALLE,
                       CASE T.TALLE WHEN '2XL' THEN '2X' WHEN '3XL' THEN '3X' END)
                       OR D.DETALLE_TALLE IN (T.TALLE,
                       CASE T.TALLE WHEN '2XL' THEN '2X' WHEN '3XL' THEN '3X' END))
                  AND D.ESTADO_VALIDACION IN ('EXISTE_ERP', 'EXPORTADO')
                ORDER BY CASE WHEN D.ESTADO_VALIDACION = 'EXISTE_ERP' THEN 0 ELSE 1 END,
                         D.ID_DETALLE
            ) H2
            WHERE P.ID_ALTA = @ID_ALTA
              AND T.CANTIDAD > 0
              AND UPPER(REPLACE(ISNULL(P.TIPO_PRODUCTO_DETALLE, ''), ' ', '_')) = 'MODULO'
              ${prueba ? '' : "AND P.ESTADO_VALIDACION = 'VALIDO'"}
        )
        SELECT D.*
        FROM dbo.ALTAS_PRODUCTOS_DETALLE D
        WHERE D.ID_DETALLE IN (
            SELECT ID_PRIMERA FROM PAREJAS
            UNION
            SELECT ID_SEGUNDA FROM PAREJAS
        )
        ORDER BY D.CODIGO_MODELO, D.CODIGO_COLOR, D.CODIGO_TALLE,
                 D.CODIGO_CLASIFICACION;
    `);

    return resultado.recordset;
}


/* ============================================================
   OBTENER ALTA PARA EXPORTACION
   ============================================================ */

async function obtenerAltaParaExportacion(
    idAlta
) {

    const pool =
        await getConnection();


    const resultado =
        await pool
            .request()

            .input(
                'ID_ALTA',
                sql.Int,
                idAlta
            )

            .query(`
                SELECT
                    *
                FROM dbo.ALTAS_PRODUCTOS
                WHERE
                    ID_ALTA = @ID_ALTA;
            `);


    return resultado.recordset[0] || null;
}


/* ============================================================
   OBTENER DETALLES PARA EXPORTACION
   ============================================================ */

async function obtenerDetallesParaExportacion(
    idAlta
) {

    const pool =
        await getConnection();


    const resultado =
        await pool
            .request()

            .input(
                'ID_ALTA',
                sql.Int,
                idAlta
            )

            .query(`
                SELECT
                    *
                FROM dbo.ALTAS_PRODUCTOS_DETALLE

                WHERE
                    ID_ALTA = @ID_ALTA

                ORDER BY
                    ID_DETALLE;
            `);


    return resultado.recordset;
}

/* ============================================================
   REGISTRAR EXPORTACION
   ============================================================ */

async function registrarExportacion(
    idAlta,
    detalles,
    registrosERP,
    archivo,
    usuario,
    transaccionLote = null
) {
    const transaction = transaccionLote || new sql.Transaction(await getConnection());
    if (!transaccionLote) await transaction.begin();


    try {

        /* ====================================================
           VALIDAR CANTIDADES
           ==================================================== */

        if (
            !Array.isArray(detalles) ||
            !Array.isArray(registrosERP)
        ) {

            throw new Error(
                'Los detalles y registros ERP deben ser arrays.'
            );
        }


        if (
            detalles.length !==
            registrosERP.length
        ) {

            throw new Error(
                'La cantidad de detalles no coincide ' +
                'con la cantidad de registros exportados.'
            );
        }


        if (
            detalles.length === 0
        ) {

            throw new Error(
                'No existen productos para registrar como exportados.'
            );
        }


        /* ====================================================
           INSERTAR SNAPSHOT DE CADA PRODUCTO EXPORTADO
           ==================================================== */

        for (
            let i = 0;
            i < detalles.length;
            i++
        ) {

            const detalle =
                detalles[i];


            const r =
                registrosERP[i];


            await new sql.Request(
                transaction
            )

                /* =================================================
                   IDENTIFICACION
                   ================================================= */

                .input(
                    'ID_ALTA',
                    sql.Int,
                    idAlta
                )

                .input(
                    'ID_EMPRESA',
                    sql.Int,
                    detalle.ID_EMPRESA
                )

                .input(
                    'ID_DETALLE',
                    sql.Int,
                    detalle.ID_DETALLE
                )


                /* =================================================
                   DATOS PRINCIPALES
                   ================================================= */

                .input(
                    'DETALLE',
                    sql.VarChar(50),
                    r.DETALLE
                )

                .input(
                    'NIVEL',
                    sql.Int,
                    r.NIVEL
                )

                .input(
                    'FECHA_ALTA',
                    sql.Date,
                    r.FECHA_ALTA
                )

                .input(
                    'COD_ALFA',
                    sql.VarChar(30),
                    r.COD_ALFA
                )


                /* =================================================
                   MARCA
                   ================================================= */

                .input(
                    'MARCA',
                    sql.VarChar(10),
                    String(r.MARCA)
                )

                .input(
                    'DMARCA',
                    sql.VarChar(15),
                    r.DMARCA
                )


                /* =================================================
                   SUBGRUPO
                   ================================================= */

                .input(
                    'COD_SUBG',
                    sql.VarChar(10),
                    r.COD_SUBG
                )

                .input(
                    'DSUBG',
                    sql.VarChar(20),
                    r.DSUBG
                )


                /* =================================================
                   TEMPORADA
                   ================================================= */

                .input(
                    'COD_TEM',
                    sql.VarChar(10),
                    r.COD_TEM
                )

                .input(
                    'DCOD_TEM',
                    sql.VarChar(20),
                    r.DCOD_TEM
                )


                /* =================================================
                   GRUPO
                   ================================================= */

                .input(
                    'COD_GRUPOC',
                    sql.VarChar(10),
                    r.COD_GRUPOC
                )

                .input(
                    'DGRUPO',
                    sql.VarChar(20),
                    r.DGRUPO
                )


                /* =================================================
                   SEXO
                   ================================================= */

                .input(
                    'SEXO',
                    sql.VarChar(3),
                    r.SEXO
                )


                /* =================================================
                   CLASIFICACION
                   ================================================= */

                .input(
                    'CLASIFIC',
                    sql.VarChar(10),
                    r.CLASIFIC
                )

                .input(
                    'DCLASIFIC',
                    sql.VarChar(10),
                    r.DCLASIFIC
                )


                /* =================================================
                   COLOR
                   ================================================= */

                .input(
                    'COLORC',
                    sql.VarChar(10),
                    r.COLORC
                )

                .input(
                    'DCOLORC',
                    sql.VarChar(20),
                    r.DCOLORC
                )


                /* =================================================
                   LINEA
                   ================================================= */

                .input(
                    'LINEA',
                    sql.VarChar(10),
                    r.LINEA
                )

                .input(
                    'DET_LINEA',
                    sql.VarChar(20),
                    r.DET_LINEA
                )


                /* =================================================
                   MODELO
                   ================================================= */

                .input(
                    'MODC',
                    sql.VarChar(20),
                    r.MODC
                )

                .input(
                    'DMODC',
                    sql.VarChar(50),
                    r.DMODC
                )

                .input(
                    'NOMB_ART',
                    sql.VarChar(50),
                    r.NOMB_ART
                )


                /* =================================================
                   ORIGEN
                   ================================================= */

                .input(
                    'ORIG_PRO',
                    sql.VarChar(10),
                    r.ORIG_PRO
                )

                .input(
                    'DET_ORIGEN',
                    sql.VarChar(20),
                    r.DET_ORIGEN
                )


                /* =================================================
                   RUBRO
                   ================================================= */

                .input(
                    'RUBROS',
                    sql.VarChar(1),
                    r.RUBROS
                )

                .input(
                    'RUBRO',
                    sql.VarChar(30),
                    r.RUBRO
                )


                /* =================================================
                   TALLE / MODULO
                   ================================================= */

                .input(
                    'TALLC',
                    sql.VarChar(10),
                    r.TALLC
                )

                .input(
                    'DTALLC',
                    sql.VarChar(40),
                    r.DTALLC
                )

                .input(
                    'PARES',
                    sql.Int,
                    r.PARES
                )


                /* =================================================
                   AÑO
                   ================================================= */

                .input(
                    'COD_ANO',
                    sql.VarChar(10),
                    r.COD_ANO
                )


                /* =================================================
                   EDAD
                   ================================================= */

                .input(
                    'COD_EDAD',
                    sql.VarChar(10),
                    r.COD_EDAD
                )

                .input(
                    'EDAD',
                    sql.VarChar(15),
                    r.EDAD
                )


                /* =================================================
                   RUBRO FACTURACION
                   ================================================= */

                .input(
                    'RUBRO_FACT',
                    sql.VarChar(20),
                    r.RUBRO_FACT
                )


                /* =================================================
                   PAIS
                   ================================================= */

                .input(
                    'PAIS',
                    sql.VarChar(10),
                    String(r.PAIS)
                )


                /* =================================================
                   DISCIPLINA
                   ================================================= */

                .input(
                    'COD_DISCIP',
                    sql.VarChar(10),
                    r.COD_DISCIP
                )

                .input(
                    'DISCIPLINA',
                    sql.VarChar(20),
                    r.DISCIPLINA
                )


                /* =================================================
                   LICENCIA
                   ================================================= */

                .input(
                    'LICENCIAS',
                    sql.VarChar(25),
                    r.LICENCIAS || null
                )


                /* =================================================
                   EXPORTACION
                   ================================================= */

                .input(
                    'ARCHIVO_EXPORTADO',
                    sql.VarChar(255),
                    archivo
                )

                .input(
                    'USUARIO_EXPORTACION',
                    sql.VarChar(100),
                    usuario
                )


                /* =================================================
                   INSERT
                   ================================================= */

                .query(`
                    INSERT INTO dbo.ALTAS_PRODUCTOS_EXPORTADOS
                    (
                        ID_ALTA,
                        ID_EMPRESA,
                        ID_DETALLE,

                        DETALLE,
                        NIVEL,
                        FECHA_ALTA,

                        COD_ALFA,

                        MARCA,
                        DMARCA,

                        COD_SUBG,
                        DSUBG,

                        COD_TEM,
                        DCOD_TEM,

                        COD_GRUPOC,
                        DGRUPO,

                        SEXO,

                        CLASIFIC,
                        DCLASIFIC,

                        COLORC,
                        DCOLORC,

                        LINEA,
                        DET_LINEA,

                        MODC,
                        DMODC,

                        NOMB_ART,

                        ORIG_PRO,
                        DET_ORIGEN,

                        RUBROS,
                        RUBRO,

                        TALLC,
                        DTALLC,

                        PARES,

                        COD_ANO,

                        COD_EDAD,
                        EDAD,

                        RUBRO_FACT,

                        PAIS,

                        COD_DISCIP,
                        DISCIPLINA,

                        LICENCIAS,

                        ARCHIVO_EXPORTADO,
                        FECHA_EXPORTACION,
                        USUARIO_EXPORTACION,

                        ESTADO_ERP
                    )

                    VALUES
                    (
                        @ID_ALTA,
                        @ID_EMPRESA,
                        @ID_DETALLE,

                        @DETALLE,
                        @NIVEL,
                        @FECHA_ALTA,

                        @COD_ALFA,

                        @MARCA,
                        @DMARCA,

                        @COD_SUBG,
                        @DSUBG,

                        @COD_TEM,
                        @DCOD_TEM,

                        @COD_GRUPOC,
                        @DGRUPO,

                        @SEXO,

                        @CLASIFIC,
                        @DCLASIFIC,

                        @COLORC,
                        @DCOLORC,

                        @LINEA,
                        @DET_LINEA,

                        @MODC,
                        @DMODC,

                        @NOMB_ART,

                        @ORIG_PRO,
                        @DET_ORIGEN,

                        @RUBROS,
                        @RUBRO,

                        @TALLC,
                        @DTALLC,

                        @PARES,

                        @COD_ANO,

                        @COD_EDAD,
                        @EDAD,

                        @RUBRO_FACT,

                        @PAIS,

                        @COD_DISCIP,
                        @DISCIPLINA,

                        @LICENCIAS,

                        @ARCHIVO_EXPORTADO,
                        SYSDATETIME(),
                        @USUARIO_EXPORTACION,

                        'PENDIENTE_ERP'
                    );
                `);
        }


        /* ====================================================
           MARCAR DETALLES COMO EXPORTADOS
           ==================================================== */

        await new sql.Request(
            transaction
        )

            .input(
                'ID_ALTA',
                sql.Int,
                idAlta
            )

            .query(`
                UPDATE dbo.ALTAS_PRODUCTOS_DETALLE

                SET
                    ESTADO_VALIDACION =
                        'EXPORTADO'

                WHERE
                    ID_ALTA = @ID_ALTA
                    AND ESTADO_VALIDACION = 'VALIDO';
            `);


        /* ====================================================
           MARCAR CABECERA COMO EXPORTADA
           ==================================================== */

        const resultadoAlta =
            await new sql.Request(
                transaction
            )

                .input(
                    'ID_ALTA',
                    sql.Int,
                    idAlta
                )

                .input(
                    'ARCHIVO_EXPORTADO',
                    sql.VarChar(255),
                    archivo
                )

                .input(
                    'USUARIO_EXPORTACION',
                    sql.VarChar(100),
                    usuario
                )

                .query(`
                    UPDATE dbo.ALTAS_PRODUCTOS

                    SET
                        ESTADO =
                            'EXPORTADO',

                        FECHA_EXPORTACION =
                            SYSDATETIME(),

                        USUARIO_EXPORTACION =
                            @USUARIO_EXPORTACION,

                        ARCHIVO_EXPORTADO =
                            @ARCHIVO_EXPORTADO

                    OUTPUT
                        INSERTED.*

                    WHERE
                        ID_ALTA = @ID_ALTA
                        AND ESTADO = 'VALIDADO';
                `);


        /* ====================================================
           CONTROL DE CAMBIO DE ESTADO
           ==================================================== */

        if (
            resultadoAlta.recordset.length ===
            0
        ) {

            throw new Error(
                'No se pudo marcar el alta como EXPORTADO. ' +
                'Verificá que siga en estado VALIDADO.'
            );
        }


        /* ====================================================
           COMMIT
           ==================================================== */

        if (!transaccionLote) await transaction.commit();


        return resultadoAlta.recordset[0];


    } catch (error) {

        /* ====================================================
           ROLLBACK
           ==================================================== */

        try {

            if (!transaccionLote) await transaction.rollback();

        } catch (errorRollback) {

            console.error(
                'Error haciendo rollback de exportación:',
                errorRollback
            );
        }


        throw error;
    }
}



/* ============================================================
   OBTENER RELACIONES MODULO -> PAR SUELTO PRIMERA

   Se usa para generar RELACION.DBI.
   - El padre debe ser un MODULO nuevo/exportable (VALIDO).
   - El hijo debe ser PAR_SUELTO clasificación 1 - PRIMERA.
   - El hijo puede ser VALIDO o EXISTE_ERP.
   - La relación sale de ALTAS_PRODUCTOS_FAMILIAS_DETALLE,
     por lo que respeta familias muchos-a-muchos.
   ============================================================ */

async function obtenerRelacionesModuloPrimera(
    idAlta
) {

    const pool =
        await getConnection();


    const resultado =
        await pool
            .request()

            .input(
                'ID_ALTA',
                sql.Int,
                idAlta
            )

            .query(`
                SELECT
                    P.ID_DETALLE AS ID_MODULO,
                    P.CODIGO_ALFA AS COD_ALFA_MODULO,
                    P.DETALLE_PRODUCTO AS DETALLE_PRODUCTO_MODULO,
                    P.CODIGO_MODULO,

                    H.ID_DETALLE AS ID_INSUMO,
                    H.CODIGO_ALFA AS COD_ALFA_INSUMO,
                    H.DETALLE_PRODUCTO AS DETALLE_PRODUCTO_INSUMO,
                    H.CODIGO_TALLE AS CODIGO_TALLE_INSUMO,
                    H.DETALLE_TALLE AS DETALLE_TALLE_INSUMO,
                    H.ESTADO_VALIDACION AS ESTADO_INSUMO,

                    R.CANTIDAD AS CANTIDAD_RELACION,

                    M.*

                FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE R

                INNER JOIN dbo.ALTAS_PRODUCTOS_DETALLE P
                    ON P.ID_DETALLE = R.ID_DETALLE_PADRE
                    AND P.ID_ALTA = R.ID_ALTA

                INNER JOIN dbo.ALTAS_PRODUCTOS_DETALLE H
                    ON H.ID_DETALLE = R.ID_DETALLE_HIJO
                    AND H.ID_ALTA = R.ID_ALTA

                INNER JOIN dbo.MAESTRO_TALLES_MODULOS M
                    ON ${JOIN_MAESTRO_MODULO_POR_EMPRESA}

                WHERE
                    R.ID_ALTA = @ID_ALTA

                    AND UPPER(
                        REPLACE(
                            REPLACE(
                                ISNULL(
                                    P.TIPO_PRODUCTO_DETALLE,
                                    ''
                                ),
                                ' ',
                                '_'
                            ),
                            '-',
                            '_'
                        )
                    ) = 'MODULO'

                    AND P.ESTADO_VALIDACION = 'VALIDO'

                    AND UPPER(
                        REPLACE(
                            REPLACE(
                                ISNULL(
                                    H.TIPO_PRODUCTO_DETALLE,
                                    ''
                                ),
                                ' ',
                                '_'
                            ),
                            '-',
                            '_'
                        )
                    ) = 'PAR_SUELTO'

                    AND H.CODIGO_CLASIFICACION = '1'

                    AND H.ESTADO_VALIDACION IN (
                        'VALIDO',
                        'EXISTE_ERP'
                    )

                ORDER BY
                    P.ID_DETALLE,
                    H.ID_DETALLE;
            `);


    return completarRelacionesReutilizadas(idAlta, resultado.recordset);
}



/* ============================================================
   PRUEBA SIN IMPACTO:
   OBTENER RELACIONES MODULO -> PRIMERA SIN EXIGIR ESTADO VALIDO

   Solo lectura. Se usa por scripts/probar-exportacion-id.js
   para poder probar lotes ya exportados.
   ============================================================ */

async function obtenerRelacionesModuloPrimeraPrueba(
    idAlta
) {

    const pool =
        await getConnection();


    const resultado =
        await pool
            .request()

            .input(
                'ID_ALTA',
                sql.Int,
                idAlta
            )

            .query(`
                SELECT
                    P.ID_DETALLE AS ID_MODULO,
                    P.CODIGO_ALFA AS COD_ALFA_MODULO,
                    P.DETALLE_PRODUCTO AS DETALLE_PRODUCTO_MODULO,
                    P.CODIGO_MODULO,

                    H.ID_DETALLE AS ID_INSUMO,
                    H.CODIGO_ALFA AS COD_ALFA_INSUMO,
                    H.DETALLE_PRODUCTO AS DETALLE_PRODUCTO_INSUMO,
                    H.CODIGO_TALLE AS CODIGO_TALLE_INSUMO,
                    H.DETALLE_TALLE AS DETALLE_TALLE_INSUMO,
                    H.ESTADO_VALIDACION AS ESTADO_INSUMO,

                    R.CANTIDAD AS CANTIDAD_RELACION,

                    M.*

                FROM dbo.ALTAS_PRODUCTOS_FAMILIAS_DETALLE R

                INNER JOIN dbo.ALTAS_PRODUCTOS_DETALLE P
                    ON P.ID_DETALLE = R.ID_DETALLE_PADRE
                    AND P.ID_ALTA = R.ID_ALTA

                INNER JOIN dbo.ALTAS_PRODUCTOS_DETALLE H
                    ON H.ID_DETALLE = R.ID_DETALLE_HIJO
                    AND H.ID_ALTA = R.ID_ALTA

                INNER JOIN dbo.MAESTRO_TALLES_MODULOS M
                    ON ${JOIN_MAESTRO_MODULO_POR_EMPRESA}

                WHERE
                    R.ID_ALTA = @ID_ALTA

                    AND UPPER(
                        REPLACE(
                            REPLACE(
                                ISNULL(P.TIPO_PRODUCTO_DETALLE, ''),
                                ' ',
                                '_'
                            ),
                            '-',
                            '_'
                        )
                    ) = 'MODULO'

                    AND UPPER(
                        REPLACE(
                            REPLACE(
                                ISNULL(H.TIPO_PRODUCTO_DETALLE, ''),
                                ' ',
                                '_'
                            ),
                            '-',
                            '_'
                        )
                    ) = 'PAR_SUELTO'

                    AND H.CODIGO_CLASIFICACION = '1'

                ORDER BY
                    P.ID_DETALLE,
                    H.ID_DETALLE;
            `);


    return completarRelacionesReutilizadas(idAlta, resultado.recordset, true);
}



/* ============================================================
   CONFIGURACION EXPORTACION POR EMPRESA / MARCA
   ============================================================ */

async function obtenerConfiguracionExportacion(
    idEmpresa,
    codigoMarca
) {

    const pool =
        await getConnection();

    const resultado =
        await pool
            .request()

            .input(
                'ID_EMPRESA',
                sql.Int,
                idEmpresa
            )

            .input(
                'CODIGO_MARCA',
                sql.VarChar(30),
                String(codigoMarca)
            )

            .query(`
                SELECT TOP 1
                    C.ID_EMPRESA_MARCA,
                    C.FTP_RUTA_EXPORTACION,
                    C.FTP_ARCHIVO_PRODUCTOS,
                    C.FTP_ARCHIVO_MODELOS,
                    C.FTP_ARCHIVO_PRIMERAS_SEGUNDAS,
                    C.FTP_ARCHIVO_RELFORMU,
                    C.FTP_ARCHIVO_RELACION,
                    C.ACTIVA
                FROM dbo.EMPRESAS_MARCAS_EXPORT_CONFIG C
                INNER JOIN dbo.EMPRESAS_MARCAS EM
                    ON EM.ID_EMPRESA_MARCA =
                       C.ID_EMPRESA_MARCA
                WHERE
                    EM.ID_EMPRESA =
                        @ID_EMPRESA
                    AND EM.CODIGO_MARCA =
                        @CODIGO_MARCA
                    AND EM.ACTIVA = 1
                    AND C.ACTIVA = 1;
            `);

    return resultado.recordset[0] || null;
}


/* ============================================================
   EXPORTS
   ============================================================ */

module.exports = {

    obtenerAltaParaExportacion,

    obtenerDetallesParaExportacion,

    obtenerRelacionesModuloPrimera,

    obtenerRelacionesModuloPrimeraPrueba,

    obtenerPrimerasSegundasReutilizadas,

    registrarExportacion,

    obtenerConfiguracionExportacion,

    _internals: {
        JOIN_MAESTRO_MODULO_POR_EMPRESA
    }
};
