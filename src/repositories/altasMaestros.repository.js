const { getConnection, sql } = require('../config/database');

const maestros = {
  COLOR: { tabla: 'MAESTRO_COLORES', codigo: 'CODIGO_COLOR' },
  MODELO: { tabla: 'MAESTRO_MODELOS', codigo: 'CODIGO_MODELO' },
  MODULO: { tabla: 'MAESTRO_TALLES_MODULOS', codigo: 'CODIGO_MODULO' }
};

const columnasDistribucionModulo = [
  'T15','T16','T17','T18','T19','T20','T21','T22','T23','T24','T25','T26','T27','T28','T29','T30',
  'T31','T32','T33','T34','T35','T36','T37','T38','T385','T39','T395','T40','T405','T41','T415','T42',
  'T425','T43','T435','T44','T445','T45','T455','T46','T47','T48','T49','T50',
  'T_XS','T_S','T_M','T_L','T_XL','T_2XL','T_3XL'
];

const coincidenciaDistribucionModulo = columnasDistribucionModulo
  .map(columna => `ISNULL(T.${columna},0)=ISNULL(TRY_CONVERT(INT,JSON_VALUE(A.DATOS_JSON,'$.distribucion.${columna}')),0)`)
  .join('\n              AND ');

// VICBOR, INDUSTRIAS GYD y BAGUNZA consumen el mismo maestro físico de Presea.
// MIDING conserva un maestro independiente. El alcance se resuelve por código de
// empresa para no depender de IDs internos entre ambientes.
function alcanceMaestro(alias, idEmpresa = '@ID_EMPRESA') {
  return `${alias}.ID_EMPRESA IN (
    SELECT E_ALCANCE.ID_EMPRESA
    FROM dbo.EMPRESAS E_ORIGEN
    INNER JOIN dbo.EMPRESAS E_ALCANCE
      ON E_ALCANCE.ID_EMPRESA=E_ORIGEN.ID_EMPRESA
      OR (
        LTRIM(RTRIM(E_ORIGEN.CODIGO_EMPRESA)) IN ('0','70000','15000')
        AND LTRIM(RTRIM(E_ALCANCE.CODIGO_EMPRESA)) IN ('0','70000','15000')
      )
    WHERE E_ORIGEN.ID_EMPRESA=${idEmpresa}
  )`;
}

async function listar(idEmpresa) {
  const pool = await getConnection();
  const r = await pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`
    SELECT * FROM dbo.ALTAS_MAESTROS
    WHERE ID_EMPRESA=@ID_EMPRESA AND ESTADO <> 'ANULADO'
    ORDER BY FECHA_CREACION DESC, ID_ALTA_MAESTRO DESC`);
  return r.recordset;
}

async function conciliarModelosRegistrados(idEmpresa, usuario = 'SISTEMA') {
  const pool = await getConnection();
  const r = await pool.request()
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .input('USUARIO', sql.VarChar(100), usuario)
    .query(`
      DECLARE @CONFIRMADOS TABLE (ID_ALTA_MAESTRO INT, ESTADO_ANTERIOR VARCHAR(25));
      DECLARE @FALTANTES TABLE (ID_ALTA_MAESTRO INT);

      UPDATE A
      SET ESTADO='FALTANTE_PRESEA'
      OUTPUT INSERTED.ID_ALTA_MAESTRO INTO @FALTANTES(ID_ALTA_MAESTRO)
      FROM dbo.ALTAS_MAESTROS A
      WHERE A.ID_EMPRESA=@ID_EMPRESA
        AND A.ESTADO='CONFIRMADO_ERP'
        AND NOT (
          (A.TIPO='MODELO' AND EXISTS (
            SELECT 1 FROM dbo.MAESTRO_MODELOS M
            WHERE ${alcanceMaestro('M', 'A.ID_EMPRESA')}
              AND M.ACTIVO=1
              AND UPPER(LTRIM(RTRIM(M.CODIGO_MODELO)))=UPPER(LTRIM(RTRIM(A.CODIGO)))
          ))
          OR (A.TIPO='COLOR' AND EXISTS (
            SELECT 1 FROM dbo.MAESTRO_COLORES C
            WHERE ${alcanceMaestro('C', 'A.ID_EMPRESA')}
              AND C.ACTIVO=1
              AND UPPER(LTRIM(RTRIM(C.CODIGO_COLOR)))=UPPER(LTRIM(RTRIM(A.CODIGO)))
          ))
          OR (A.TIPO='MODULO' AND EXISTS (
            SELECT 1 FROM dbo.MAESTRO_TALLES_MODULOS T
            WHERE ${alcanceMaestro('T', 'A.ID_EMPRESA')}
              AND T.ACTIVO=1
              AND UPPER(LTRIM(RTRIM(T.CODIGO_MODULO)))=UPPER(LTRIM(RTRIM(A.CODIGO)))
              AND ISNULL(T.PARES,0)=ISNULL(TRY_CONVERT(INT,JSON_VALUE(A.DATOS_JSON,'$.pares')),0)
              AND ${coincidenciaDistribucionModulo}
          ))
        );

      INSERT dbo.ALTAS_MAESTROS_HISTORIAL
        (ID_ALTA_MAESTRO,ESTADO_ANTERIOR,ESTADO_NUEVO,OBSERVACION,USUARIO)
      SELECT ID_ALTA_MAESTRO,'CONFIRMADO_ERP','FALTANTE_PRESEA',
        'Código previamente confirmado que ya no aparece activo en el maestro sincronizado de Presea',@USUARIO
      FROM @FALTANTES;

      UPDATE A
      SET ESTADO='CONFIRMADO_ERP', FECHA_CONFIRMACION_ERP=SYSDATETIME()
      OUTPUT INSERTED.ID_ALTA_MAESTRO, DELETED.ESTADO INTO @CONFIRMADOS(ID_ALTA_MAESTRO,ESTADO_ANTERIOR)
      FROM dbo.ALTAS_MAESTROS A
      WHERE A.ID_EMPRESA=@ID_EMPRESA
        AND A.ESTADO IN ('ENVIADO_PRESEA','FALTANTE_PRESEA')
        AND (
          (A.TIPO='MODELO' AND EXISTS (
          SELECT 1 FROM dbo.MAESTRO_MODELOS M
          WHERE ${alcanceMaestro('M', 'A.ID_EMPRESA')}
            AND M.ACTIVO=1
            AND UPPER(LTRIM(RTRIM(M.CODIGO_MODELO)))=UPPER(LTRIM(RTRIM(A.CODIGO)))
            AND (ISNULL(JSON_VALUE(A.DATOS_JSON,'$.actualizarNombre'),'false') <> 'true'
                 OR (UPPER(LTRIM(RTRIM(M.DETALLE_MODELO)))=UPPER(LTRIM(RTRIM(A.NOMBRE)))
                     AND UPPER(LTRIM(RTRIM(M.RUBRO_MODELO)))=UPPER(LTRIM(RTRIM(A.RUBRO)))
                     AND (UPPER(LTRIM(RTRIM(M.C_PROVEEDO)))=UPPER(LTRIM(RTRIM(A.C_PROVEEDO)))
                          OR EXISTS (SELECT 1 FROM dbo.MAESTRO_PROVEEDORES P
                            WHERE P.CODIGO=A.C_PROVEEDO
                              AND NULLIF(LTRIM(RTRIM(P.PRESEA)),'')=LTRIM(RTRIM(M.C_PROVEEDO))))))
          ))
          OR (A.TIPO='COLOR' AND EXISTS (
            SELECT 1 FROM dbo.MAESTRO_COLORES C
            WHERE ${alcanceMaestro('C', 'A.ID_EMPRESA')}
              AND C.ACTIVO=1
              AND UPPER(LTRIM(RTRIM(C.CODIGO_COLOR)))=UPPER(LTRIM(RTRIM(A.CODIGO)))
          ))
          OR (A.TIPO='MODULO' AND EXISTS (
            SELECT 1 FROM dbo.MAESTRO_TALLES_MODULOS T
            WHERE ${alcanceMaestro('T', 'A.ID_EMPRESA')}
              AND T.ACTIVO=1
              AND UPPER(LTRIM(RTRIM(T.CODIGO_MODULO)))=UPPER(LTRIM(RTRIM(A.CODIGO)))
              AND ISNULL(T.PARES,0)=ISNULL(TRY_CONVERT(INT,JSON_VALUE(A.DATOS_JSON,'$.pares')),0)
              AND ${coincidenciaDistribucionModulo}
          ))
        );

      INSERT dbo.ALTAS_MAESTROS_HISTORIAL
        (ID_ALTA_MAESTRO,ESTADO_ANTERIOR,ESTADO_NUEVO,OBSERVACION,USUARIO)
      SELECT ID_ALTA_MAESTRO,ESTADO_ANTERIOR,'CONFIRMADO_ERP',
        'Código encontrado en el maestro sincronizado de Presea',@USUARIO
      FROM @CONFIRMADOS;

      SELECT COUNT(*) CANTIDAD FROM @CONFIRMADOS;`);
  return Number(r.recordset[0]?.CANTIDAD || 0);
}

async function codigosOcupados(idEmpresa, tipo, { incluirHistoricoEnzo = false } = {}) {
  const def = maestros[tipo];
  const pool = await getConnection();
  const r = await pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).input('TIPO', sql.VarChar(20), tipo).query(`
    SELECT ${def.codigo} CODIGO FROM dbo.${def.tabla} M WHERE ${alcanceMaestro('M')}
    UNION SELECT CODIGO FROM dbo.ALTAS_MAESTROS A WHERE ${alcanceMaestro('A')} AND TIPO=@TIPO AND ESTADO <> 'ANULADO'
    ${incluirHistoricoEnzo ? `
      UNION SELECT CODIGO_MODELO FROM dbo.ALTAS_PRODUCTOS_DETALLE WHERE ID_EMPRESA=@ID_EMPRESA
      UNION
      SELECT SUBSTRING(CODIGO_ALFA, PATINDEX('%EN[0-9][0-9][0-9][0-9]%', CODIGO_ALFA), 6)
      FROM dbo.PRODUCTOS
      WHERE ID_EMPRESA=@ID_EMPRESA AND CODIGO_ALFA LIKE '%EN[0-9][0-9][0-9][0-9]%'
    ` : ''}`);
  return r.recordset.map(x => String(x.CODIGO || '').trim().toUpperCase());
}

async function buscarCodigoEnMaestro(idEmpresa, tipo, codigo) {
  const def = maestros[tipo];
  if (!def) return null;
  const pool = await getConnection();
  const r = await pool.request()
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .input('CODIGO', sql.VarChar(20), codigo)
    .query(`
      SELECT TOP 1 ${def.codigo} CODIGO, ACTIVO
      FROM dbo.${def.tabla} M
      WHERE ${alcanceMaestro('M')}
        AND UPPER(LTRIM(RTRIM(${def.codigo})))=UPPER(LTRIM(RTRIM(@CODIGO)));`);
  return r.recordset[0] || null;
}

async function listarModulosMaestroCompartido(idEmpresa) {
  const pool = await getConnection();
  const r = await pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`
    SELECT M.*
    FROM dbo.MAESTRO_TALLES_MODULOS M
    WHERE ${alcanceMaestro('M')} AND M.ACTIVO=1;`);
  return r.recordset;
}

async function listarSolicitudesModulosCompartidas(idEmpresa) {
  const pool = await getConnection();
  const r = await pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`
    SELECT A.*
    FROM dbo.ALTAS_MAESTROS A
    WHERE ${alcanceMaestro('A')}
      AND A.TIPO='MODULO'
      AND A.ESTADO<>'ANULADO';`);
  return r.recordset;
}

async function listarModelosParaSugerencia(idEmpresa) {
  const pool = await getConnection();
  const r = await pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`
    SELECT CODIGO_MODELO CODIGO, MARCA_MODELO MARCA, RUBRO_MODELO RUBRO, LICENCIA,
      CONVERT(BIT,0) REUTILIZABLE, CONVERT(NVARCHAR(MAX),NULL) DATOS_JSON
    FROM dbo.MAESTRO_MODELOS M WHERE ${alcanceMaestro('M')} AND ACTIVO=1
    UNION ALL
    SELECT CODIGO, MARCA, RUBRO, LICENCIA, CONVERT(BIT,0) REUTILIZABLE, DATOS_JSON
    FROM dbo.ALTAS_MAESTROS A
    WHERE ${alcanceMaestro('A')} AND TIPO='MODELO' AND ESTADO <> 'ANULADO'
    UNION ALL
    SELECT A.CODIGO, A.MARCA, A.RUBRO, A.LICENCIA, CONVERT(BIT,1) REUTILIZABLE, A.DATOS_JSON
    FROM dbo.ALTAS_MAESTROS A
    WHERE ${alcanceMaestro('A')} AND A.TIPO='MODELO' AND A.ESTADO='ANULADO'
      AND NOT EXISTS (
        SELECT 1 FROM dbo.MAESTRO_MODELOS M
        WHERE ${alcanceMaestro('M', 'A.ID_EMPRESA')} AND M.ACTIVO=1
          AND UPPER(LTRIM(RTRIM(M.CODIGO_MODELO)))=UPPER(LTRIM(RTRIM(A.CODIGO)))
      )
      AND NOT EXISTS (
        SELECT 1 FROM dbo.ALTAS_MAESTROS V
        WHERE ${alcanceMaestro('V', 'A.ID_EMPRESA')} AND V.TIPO=A.TIPO AND V.ESTADO<>'ANULADO'
          AND UPPER(LTRIM(RTRIM(V.CODIGO)))=UPPER(LTRIM(RTRIM(A.CODIGO)))
      );`);
  return r.recordset;
}

async function buscarNombreDuplicado({ idEmpresa, tipo, nombre, codigoExcluir = '', marca = '', rubro = '' }) {
  if (!['COLOR', 'MODELO'].includes(tipo)) return null;
  const pool = await getConnection();
  const r = await pool.request()
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .input('TIPO', sql.VarChar(20), tipo)
    .input('NOMBRE', sql.VarChar(100), nombre)
    .input('CODIGO_EXCLUIR', sql.VarChar(20), codigoExcluir)
    .input('MARCA', sql.VarChar(20), marca)
    .input('RUBRO', sql.VarChar(20), rubro)
    .query(`
      DECLARE @NOMBRE_NORMALIZADO VARCHAR(100) = UPPER(LTRIM(RTRIM(@NOMBRE)));

      IF @TIPO='COLOR'
      BEGIN
        SELECT TOP 1 CODIGO, NOMBRE, ORIGEN
        FROM (
          SELECT CODIGO_COLOR CODIGO, DETALLE_COLOR NOMBRE, 'MAESTRO' ORIGEN
          FROM dbo.MAESTRO_COLORES C
          WHERE ${alcanceMaestro('C')} AND ACTIVO=1
            AND UPPER(LTRIM(RTRIM(DETALLE_COLOR)))=@NOMBRE_NORMALIZADO
            AND UPPER(LTRIM(RTRIM(CODIGO_COLOR)))<>UPPER(LTRIM(RTRIM(@CODIGO_EXCLUIR)))
          UNION ALL
          SELECT CODIGO, NOMBRE, 'SOLICITUD' ORIGEN
          FROM dbo.ALTAS_MAESTROS A
          WHERE ${alcanceMaestro('A')} AND TIPO='COLOR' AND ESTADO<>'ANULADO'
            AND UPPER(LTRIM(RTRIM(NOMBRE)))=@NOMBRE_NORMALIZADO
            AND UPPER(LTRIM(RTRIM(CODIGO)))<>UPPER(LTRIM(RTRIM(@CODIGO_EXCLUIR)))
        ) DUPLICADOS;
      END
      ELSE
      BEGIN
        SELECT TOP 1 CODIGO, NOMBRE, ORIGEN
        FROM (
          SELECT CODIGO_MODELO CODIGO, DETALLE_MODELO NOMBRE, 'MAESTRO' ORIGEN
          FROM dbo.MAESTRO_MODELOS M
          WHERE ${alcanceMaestro('M')} AND ACTIVO=1
            AND UPPER(LTRIM(RTRIM(DETALLE_MODELO)))=@NOMBRE_NORMALIZADO
            AND UPPER(LTRIM(RTRIM(MARCA_MODELO)))=UPPER(LTRIM(RTRIM(@MARCA)))
            AND UPPER(LTRIM(RTRIM(RUBRO_MODELO)))=UPPER(LTRIM(RTRIM(@RUBRO)))
            AND UPPER(LTRIM(RTRIM(CODIGO_MODELO)))<>UPPER(LTRIM(RTRIM(@CODIGO_EXCLUIR)))
          UNION ALL
          SELECT CODIGO, NOMBRE, 'SOLICITUD' ORIGEN
          FROM dbo.ALTAS_MAESTROS A
          WHERE ${alcanceMaestro('A')} AND TIPO='MODELO' AND ESTADO<>'ANULADO'
            AND UPPER(LTRIM(RTRIM(NOMBRE)))=@NOMBRE_NORMALIZADO
            AND UPPER(LTRIM(RTRIM(MARCA)))=UPPER(LTRIM(RTRIM(@MARCA)))
            AND UPPER(LTRIM(RTRIM(RUBRO)))=UPPER(LTRIM(RTRIM(@RUBRO)))
            AND UPPER(LTRIM(RTRIM(CODIGO)))<>UPPER(LTRIM(RTRIM(@CODIGO_EXCLUIR)))
        ) DUPLICADOS;
      END`);
  return r.recordset[0] || null;
}

async function crear(datos) {
  const pool = await getConnection();
  const r = await pool.request()
    .input('ID_EMPRESA', sql.Int, datos.idEmpresa).input('TIPO', sql.VarChar(20), datos.tipo)
    .input('CODIGO', sql.VarChar(20), datos.codigo).input('NOMBRE', sql.VarChar(100), datos.nombre)
    .input('C_PROVEEDO', sql.VarChar(50), datos.cProveedor || null).input('LICENCIA', sql.VarChar(20), datos.licencia || null)
    .input('MARCA', sql.VarChar(20), datos.marca || null).input('RUBRO', sql.VarChar(20), datos.rubro || null)
    .input('DATOS_JSON', sql.NVarChar(sql.MAX), datos.datosJson || null).input('USUARIO', sql.VarChar(100), datos.usuario)
    .query(`
      SET XACT_ABORT ON;
      BEGIN TRANSACTION;

      DECLARE @RESULTADO TABLE (ID_ALTA_MAESTRO INT);
      DECLARE @REACTIVADO BIT = 0;

      UPDATE dbo.ALTAS_MAESTROS WITH (UPDLOCK, HOLDLOCK)
      SET
        NOMBRE=@NOMBRE,
        C_PROVEEDO=@C_PROVEEDO,
        LICENCIA=@LICENCIA,
        MARCA=@MARCA,
        RUBRO=@RUBRO,
        DATOS_JSON=@DATOS_JSON,
        ESTADO='PENDIENTE_ENVIO',
        ARCHIVO_DBI=NULL,
        USUARIO_CREACION=@USUARIO,
        FECHA_CREACION=SYSDATETIME(),
        USUARIO_ENVIO=NULL,
        FECHA_ENVIO=NULL,
        FECHA_CONFIRMACION_ERP=NULL
      OUTPUT INSERTED.ID_ALTA_MAESTRO
        INTO @RESULTADO(ID_ALTA_MAESTRO)
      WHERE ID_EMPRESA=@ID_EMPRESA
        AND TIPO=@TIPO
        AND CODIGO=@CODIGO
        AND ESTADO='ANULADO';

      IF EXISTS (SELECT 1 FROM @RESULTADO)
      BEGIN
        SET @REACTIVADO = 1;

        INSERT dbo.ALTAS_MAESTROS_HISTORIAL
          (ID_ALTA_MAESTRO,ESTADO_ANTERIOR,ESTADO_NUEVO,OBSERVACION,USUARIO)
        SELECT ID_ALTA_MAESTRO,'ANULADO','PENDIENTE_ENVIO',
          'Código reutilizado mediante una nueva solicitud',@USUARIO
        FROM @RESULTADO;
      END;

      IF NOT EXISTS (SELECT 1 FROM @RESULTADO)
      BEGIN
        INSERT dbo.ALTAS_MAESTROS
          (ID_EMPRESA,TIPO,CODIGO,NOMBRE,C_PROVEEDO,LICENCIA,MARCA,RUBRO,DATOS_JSON,ESTADO,USUARIO_CREACION)
        OUTPUT INSERTED.ID_ALTA_MAESTRO
          INTO @RESULTADO(ID_ALTA_MAESTRO)
        VALUES
          (@ID_EMPRESA,@TIPO,@CODIGO,@NOMBRE,@C_PROVEEDO,@LICENCIA,@MARCA,@RUBRO,@DATOS_JSON,'PENDIENTE_ENVIO',@USUARIO);
      END;

      SELECT A.*, @REACTIVADO AS REACTIVADO
      FROM dbo.ALTAS_MAESTROS A
      INNER JOIN @RESULTADO R
        ON R.ID_ALTA_MAESTRO=A.ID_ALTA_MAESTRO;

      COMMIT TRANSACTION;`);
  return r.recordset[0];
}

async function anularPendiente(idEmpresa, idAltaMaestro, usuario) {
  const pool = await getConnection();
  const r = await pool.request()
    .input('ID_EMPRESA', sql.Int, idEmpresa)
    .input('ID_ALTA_MAESTRO', sql.Int, idAltaMaestro)
    .input('USUARIO', sql.VarChar(100), usuario)
    .query(`
      DECLARE @ANULADOS TABLE (ID_ALTA_MAESTRO INT, TIPO VARCHAR(20), CODIGO VARCHAR(20), NOMBRE VARCHAR(100));

      UPDATE dbo.ALTAS_MAESTROS
      SET ESTADO='ANULADO'
      OUTPUT INSERTED.ID_ALTA_MAESTRO, INSERTED.TIPO, INSERTED.CODIGO, INSERTED.NOMBRE
        INTO @ANULADOS(ID_ALTA_MAESTRO,TIPO,CODIGO,NOMBRE)
      WHERE ID_EMPRESA=@ID_EMPRESA
        AND ID_ALTA_MAESTRO=@ID_ALTA_MAESTRO
        AND ESTADO='PENDIENTE_ENVIO'
        AND ISNULL(JSON_VALUE(DATOS_JSON,'$.actualizarNombre'),'false') <> 'true';

      INSERT dbo.ALTAS_MAESTROS_HISTORIAL
        (ID_ALTA_MAESTRO,ESTADO_ANTERIOR,ESTADO_NUEVO,OBSERVACION,USUARIO)
      SELECT ID_ALTA_MAESTRO,'PENDIENTE_ENVIO','ANULADO','Solicitud eliminada antes de su envío a Presea',@USUARIO
      FROM @ANULADOS;

      SELECT * FROM @ANULADOS;`);
  return r.recordset[0] || null;
}

const modeloSinTrazabilidad = `
  NOT EXISTS (SELECT 1 FROM dbo.ALTAS_PRODUCTOS_DETALLE D
    WHERE D.ID_EMPRESA=A.ID_EMPRESA AND D.CODIGO_MODELO=A.CODIGO)
  AND NOT EXISTS (SELECT 1 FROM dbo.PRODUCTOS P
    WHERE P.ID_EMPRESA=A.ID_EMPRESA AND (
      SUBSTRING(P.CODIGO_ALFA,5,6)=RIGHT('000000'+A.CODIGO,6)
      OR RTRIM(SUBSTRING(P.CODIGO_ALFA,5,6))=A.CODIGO
      OR (LEN(P.CODIGO_ALFA)=14 AND LEN(A.CODIGO)=5 AND SUBSTRING(P.CODIGO_ALFA,5,5)=A.CODIGO)
    ))
`;

async function editarNombreModelo(idEmpresa, id, nombre, rubro, proveedor, usuario) {
  const pool = await getConnection();
  const resultado = await pool.request().input('empresa', sql.Int, idEmpresa).input('id', sql.Int, id)
    .input('nombre', sql.VarChar(100), nombre).input('rubro', sql.VarChar(20), rubro)
    .input('proveedor', sql.VarChar(6), proveedor).input('usuario', sql.VarChar(100), usuario).query(`
      SET XACT_ABORT ON;
      BEGIN TRAN;
      DECLARE @cambio TABLE (id INT, anterior VARCHAR(100), rubroAnterior VARCHAR(50), proveedorAnterior VARCHAR(50), estado VARCHAR(40));
      UPDATE A SET NOMBRE=@nombre, RUBRO=@rubro, C_PROVEEDO=@proveedor, ESTADO='PENDIENTE_ENVIO',
        DATOS_JSON=CASE WHEN A.ESTADO='CONFIRMADO_ERP'
          THEN JSON_MODIFY(COALESCE(A.DATOS_JSON,'{}'),'$.actualizarNombre',CONVERT(BIT,1))
          ELSE A.DATOS_JSON END
      OUTPUT INSERTED.ID_ALTA_MAESTRO, DELETED.NOMBRE, DELETED.RUBRO, DELETED.C_PROVEEDO, DELETED.ESTADO INTO @cambio
      FROM dbo.ALTAS_MAESTROS A
      WHERE A.ID_EMPRESA=@empresa AND A.ID_ALTA_MAESTRO=@id AND A.TIPO='MODELO'
        AND A.ESTADO IN ('PENDIENTE_ENVIO','CONFIRMADO_ERP')
        AND ${modeloSinTrazabilidad};
      INSERT dbo.ALTAS_MAESTROS_HISTORIAL(ID_ALTA_MAESTRO,ESTADO_ANTERIOR,ESTADO_NUEVO,OBSERVACION,USUARIO)
      SELECT id,estado,'PENDIENTE_ENVIO',CONCAT('Modelo: ',anterior,' → ',@nombre,' | Rubro: ',rubroAnterior,' → ',@rubro,' | Proveedor: ',proveedorAnterior,' → ',@proveedor),@usuario FROM @cambio;
      COMMIT;
      SELECT id FROM @cambio;
    `);
  return resultado.recordset.length === 1;
}

async function puedeReenviarNombre(idEmpresa, id) {
  const pool = await getConnection();
  const r = await pool.request().input('empresa', sql.Int, idEmpresa).input('id', sql.Int, id).query(`
    SELECT 1 AS permitido FROM dbo.ALTAS_MAESTROS A
    WHERE A.ID_EMPRESA=@empresa AND A.ID_ALTA_MAESTRO=@id AND ${modeloSinTrazabilidad}
  `);
  return r.recordset.length === 1;
}

async function obtenerPendientesYConfiguracion(idEmpresa) {
  const pool = await getConnection();
  const [pendientes, configuracion, destinos, enviados] = await Promise.all([
    pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`SELECT * FROM dbo.ALTAS_MAESTROS WHERE ID_EMPRESA=@ID_EMPRESA AND ESTADO='PENDIENTE_ENVIO' ORDER BY TIPO,CODIGO`),
    pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`SELECT RUTA_DESTINO FROM dbo.ALTAS_MAESTROS_CONFIGURACION WHERE ID_EMPRESA=@ID_EMPRESA AND ACTIVO=1`),
    pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`SELECT MARCA,LICENCIA,RUBRO,RUTA_DESTINO FROM dbo.ALTAS_MAESTROS_DESTINOS WHERE ID_EMPRESA=@ID_EMPRESA AND ACTIVO=1`),
    pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`
      SELECT COUNT(*) AS CANTIDAD, MIN(ID_ALTA_MAESTRO) AS PRIMER_ID
      FROM dbo.ALTAS_MAESTROS
      WHERE ID_EMPRESA=@ID_EMPRESA AND ESTADO='ENVIADO_PRESEA'
    `)
  ]);
  return { registros: pendientes.recordset, rutaDestino: configuracion.recordset[0]?.RUTA_DESTINO || null, destinos: destinos.recordset, enviadosSinConfirmar: enviados.recordset[0] };
}


async function marcarEnviados(idEmpresa, ids, archivos, usuario) {
  if (!ids.length) return;
  const pool = await getConnection();
  const request = pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).input('USUARIO', sql.VarChar(100), usuario).input('IDS', sql.VarChar(sql.MAX), ids.join(','));
  await request.query(`
    UPDATE dbo.ALTAS_MAESTROS SET ESTADO='ENVIADO_PRESEA', USUARIO_ENVIO=@USUARIO, FECHA_ENVIO=SYSDATETIME(),
      ARCHIVO_DBI=CASE TIPO WHEN 'COLOR' THEN 'TBL_COLORES.DBI' WHEN 'MODELO' THEN 'TBL_MODELOS.DBI' ELSE 'TALLES_MODULOS.DBI' END
    WHERE ID_EMPRESA=@ID_EMPRESA AND ESTADO='PENDIENTE_ENVIO' AND ID_ALTA_MAESTRO IN (SELECT TRY_CONVERT(INT,value) FROM STRING_SPLIT(@IDS,','));
    INSERT dbo.ALTAS_MAESTROS_HISTORIAL(ID_ALTA_MAESTRO,ESTADO_ANTERIOR,ESTADO_NUEVO,OBSERVACION,USUARIO)
    SELECT TRY_CONVERT(INT,value),'PENDIENTE_ENVIO','ENVIADO_PRESEA','DBI enviado a la carpeta configurada',@USUARIO FROM STRING_SPLIT(@IDS,',');`);
}

async function listarReglasEan(idEmpresa) {
  const pool = await getConnection();
  const r = await pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`
    SELECT ID_REGLA_EAN, MARCA, RUBRO, LICENCIA, REQUIERE_EAN, USUARIO_ACTUALIZACION, FECHA_ACTUALIZACION
    FROM dbo.REGLAS_REQUERIMIENTO_EAN
    WHERE ID_EMPRESA=@ID_EMPRESA AND ACTIVO=1 AND NOT (MARCA='*' AND RUBRO='*')
    ORDER BY MARCA,RUBRO,LICENCIA;`);
  return r.recordset;
}

async function obtenerConfiguracionEanEmpresa(idEmpresa) {
  const pool = await getConnection();
  const r = await pool.request().input('ID_EMPRESA', sql.Int, idEmpresa).query(`
    SELECT TOP 1 REQUIERE_EAN, USUARIO_ACTUALIZACION, FECHA_ACTUALIZACION
    FROM dbo.REGLAS_REQUERIMIENTO_EAN
    WHERE ID_EMPRESA=@ID_EMPRESA AND MARCA='*' AND RUBRO='*' AND LICENCIA='' AND ACTIVO=1;`);
  return r.recordset[0] || { REQUIERE_EAN: true, USUARIO_ACTUALIZACION: null, FECHA_ACTUALIZACION: null };
}

async function guardarConfiguracionEanEmpresa({ idEmpresa, requiereEan, usuario }) {
  return guardarReglaEan({ idEmpresa, marca: '*', rubro: '*', licencia: '', requiereEan, usuario });
}

async function guardarReglaEan(datos) {
  const pool = await getConnection();
  const r = await pool.request()
    .input('ID_EMPRESA', sql.Int, datos.idEmpresa)
    .input('MARCA', sql.VarChar(50), datos.marca)
    .input('RUBRO', sql.VarChar(50), datos.rubro)
    .input('LICENCIA', sql.VarChar(50), datos.licencia)
    .input('REQUIERE_EAN', sql.Bit, datos.requiereEan)
    .input('USUARIO', sql.VarChar(100), datos.usuario).query(`
      MERGE dbo.REGLAS_REQUERIMIENTO_EAN AS T
      USING (SELECT @ID_EMPRESA ID_EMPRESA,@MARCA MARCA,@RUBRO RUBRO,@LICENCIA LICENCIA) AS S
      ON T.ID_EMPRESA=S.ID_EMPRESA AND T.MARCA=S.MARCA AND T.RUBRO=S.RUBRO AND T.LICENCIA=S.LICENCIA
      WHEN MATCHED THEN UPDATE SET REQUIERE_EAN=@REQUIERE_EAN,ACTIVO=1,USUARIO_ACTUALIZACION=@USUARIO,FECHA_ACTUALIZACION=SYSDATETIME()
      WHEN NOT MATCHED THEN INSERT(ID_EMPRESA,MARCA,RUBRO,LICENCIA,REQUIERE_EAN,USUARIO_ACTUALIZACION)
        VALUES(@ID_EMPRESA,@MARCA,@RUBRO,@LICENCIA,@REQUIERE_EAN,@USUARIO)
      OUTPUT INSERTED.*;`);
  return r.recordset[0];
}

async function eliminarReglaEan(idEmpresa, idRegla, usuario) {
  const pool = await getConnection();
  const r = await pool.request().input('ID_EMPRESA',sql.Int,idEmpresa).input('ID',sql.Int,idRegla).input('USUARIO',sql.VarChar(100),usuario).query(`
    UPDATE dbo.REGLAS_REQUERIMIENTO_EAN SET ACTIVO=0,USUARIO_ACTUALIZACION=@USUARIO,FECHA_ACTUALIZACION=SYSDATETIME()
    OUTPUT INSERTED.* WHERE ID_EMPRESA=@ID_EMPRESA AND ID_REGLA_EAN=@ID AND ACTIVO=1;`);
  return r.recordset[0] || null;
}

module.exports = { editarNombreModelo, puedeReenviarNombre, listar, conciliarModelosRegistrados, codigosOcupados, buscarCodigoEnMaestro, listarModulosMaestroCompartido, listarSolicitudesModulosCompartidas, listarModelosParaSugerencia, buscarNombreDuplicado, crear, anularPendiente, obtenerPendientesYConfiguracion, marcarEnviados, listarReglasEan, obtenerConfiguracionEanEmpresa, guardarConfiguracionEanEmpresa, guardarReglaEan, eliminarReglaEan, alcanceMaestro };
