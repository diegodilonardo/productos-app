const test = require('node:test');
const assert = require('node:assert/strict');
const service = require('../src/services/altasMaestros.service');
const repository = require('../src/repositories/altasMaestros.repository');
const maestrosRepository = require('../src/repositories/maestros.repository');
const fs = require('fs');
const path = require('path');
const XLSX = require('xlsx');

repository.buscarNombreDuplicado = async () => null;
repository.buscarCodigoEnMaestro = async () => null;
repository.listarModulosMaestroCompartido = async () => [];
repository.listarSolicitudesModulosCompartidas = async () => [];

test('genera códigos alfanuméricos con el largo del maestro', () => {
  assert.equal(service.codigoBase36(0, 2), '00');
  assert.equal(service.codigoBase36(35, 2), '0Z');
  assert.equal(service.codigoBase36(36, 2), '10');
});

test('la conciliación confirma colores y curvas además de modelos', () => {
  const fuente = fs.readFileSync(path.join(process.cwd(), 'src/repositories/altasMaestros.repository.js'), 'utf8');
  assert.match(fuente, /A\.TIPO='COLOR' AND EXISTS[\s\S]*MAESTRO_COLORES/);
  assert.match(fuente, /A\.TIPO='MODULO' AND EXISTS[\s\S]*MAESTRO_TALLES_MODULOS/);
  assert.match(fuente, /alcanceMaestro\('C', 'A\.ID_EMPRESA'\)/);
  assert.match(fuente, /alcanceMaestro\('T', 'A\.ID_EMPRESA'\)/);
  assert.match(fuente, /T\.PARES[\s\S]*JSON_VALUE\(A\.DATOS_JSON,'\$\.pares'\)/);
  assert.match(fuente, /columnasDistribucionModulo[\s\S]*'T31','T32','T33'/);
  assert.match(fuente, /ISNULL\(T\.\$\{columna\},0\)[\s\S]*\$\.distribucion\.\$\{columna\}/);
});

test('VICBOR, GYD y BAGUNZA comparten el alcance de maestros y MIDING queda separado', () => {
  const repositorySource = fs.readFileSync(path.join(process.cwd(), 'src/repositories/altasMaestros.repository.js'), 'utf8');
  assert.match(repositorySource, /CODIGO_EMPRESA\)\) IN \('0','70000','15000'\)/);
  assert.doesNotMatch(repositorySource, /CODIGO_EMPRESA\)\) IN \('0','70000','15000','3000'\)/);
  assert.match(repositorySource, /E_ALCANCE\.ID_EMPRESA=E_ORIGEN\.ID_EMPRESA/);
});

test('un color exige y guarda la marca de destino sin modificar el DBI', async () => {
  const original = repository.crear;
  repository.crear = async datos => datos;
  try {
    const registro = await service.crear({ idEmpresa:1, usuario:'DIEGO', cuerpo:{tipo:'COLOR',codigo:'0F',nombre:'ORQUIDEA',marca:'ATOMIK',rubro:'CALZADO'} });
    assert.equal(registro.marca, 'ATOMIK');
    assert.equal(registro.rubro, 'CALZADO');
    await assert.rejects(
      service.crear({ idEmpresa:1, usuario:'DIEGO', cuerpo:{tipo:'COLOR',codigo:'0G',nombre:'OTRO'} }),
      /marca y el rubro de destino/
    );
    assert.deepEqual(service.definicionesDbi.COLOR.map({CODIGO:'0F',NOMBRE:'ORQUIDEA',MARCA:'ATOMIK',RUBRO:'CALZADO'}), {CODIGO:'0F',DET_COLOR:'ORQUIDEA'});
  } finally { repository.crear = original; }
});

test('sugiere el primer código libre sin repetir maestro ni solicitud', async () => {
  const original = repository.codigosOcupados;
  repository.codigosOcupados = async () => ['00', '01', '02'];
  try { assert.equal(await service.sugerirCodigo(1, 'COLOR'), '03'); }
  finally { repository.codigosOcupados = original; }
});

test('un código de maestro anulado puede reutilizarse conservando su historial', () => {
  const repositorySource = fs.readFileSync(
    path.join(process.cwd(), 'src/repositories/altasMaestros.repository.js'),
    'utf8'
  );

  assert.match(
    repositorySource,
    /AND ESTADO='ANULADO'[\s\S]*SET @REACTIVADO = 1/
  );
  assert.match(
    repositorySource,
    /'ANULADO','PENDIENTE_ENVIO'[\s\S]*Código reutilizado mediante una nueva solicitud/
  );
  assert.match(
    repositorySource,
    /ARCHIVO_DBI=NULL[\s\S]*FECHA_CONFIRMACION_ERP=NULL/
  );
  assert.match(
    repositorySource,
    /IF NOT EXISTS \(SELECT 1 FROM @RESULTADO\)[\s\S]*INSERT dbo\.ALTAS_MAESTROS/
  );
});

test('los códigos activos e inactivos de Presea quedan siempre reservados', () => {
  const repositorySource = fs.readFileSync(path.join(process.cwd(), 'src/repositories/altasMaestros.repository.js'), 'utf8');
  assert.match(repositorySource, /SELECT \$\{def\.codigo\} CODIGO FROM dbo\.\$\{def\.tabla\} M WHERE \$\{alcanceMaestro\('M'\)\}/);
  assert.doesNotMatch(repositorySource, /SELECT \$\{def\.codigo\} CODIGO FROM dbo\.\$\{def\.tabla\} WHERE ID_EMPRESA=@ID_EMPRESA AND ACTIVO=1/);
  assert.match(repositorySource, /TIPO=@TIPO AND ESTADO <> 'ANULADO'/);
});

test('valida nuevamente contra todo el maestro antes de crear y exportar', () => {
  const repositorySource = fs.readFileSync(path.join(process.cwd(), 'src/repositories/altasMaestros.repository.js'), 'utf8');
  const serviceSource = fs.readFileSync(path.join(process.cwd(), 'src/services/altasMaestros.service.js'), 'utf8');
  assert.match(repositorySource, /async function buscarCodigoEnMaestro/);
  assert.match(repositorySource, /WHERE \$\{alcanceMaestro\('M'\)\}[\s\S]*UPPER\(LTRIM\(RTRIM\(\$\{def\.codigo\}\)\)\)/);
  assert.match(serviceSource, /ya existe en el maestro de Presea \(\$\{estado\}\).*sobrescribiría/);
  assert.match(serviceSource, /No se enviaron los DBI:[\s\S]*podría ser sobrescrito/);
});

test('rechaza crear una solicitud con un código inactivo existente en Presea', async () => {
  const originalBuscarCodigo = repository.buscarCodigoEnMaestro;
  const originalCrear = repository.crear;
  repository.buscarCodigoEnMaestro = async () => ({ CODIGO: 'A4', ACTIVO: false });
  repository.crear = async () => { throw new Error('No debe guardar la solicitud.'); };
  try {
    await assert.rejects(
      () => service.crear({ idEmpresa: 3, usuario: 'DIEGO', cuerpo: { tipo: 'MODULO', codigo: 'A4', rubro: 'CALZADO', datos: { distribucion: { T32: 1 } } } }),
      error => error.status === 409 && /ya existe en el maestro de Presea \(inactivo\)/.test(error.message) && /sobrescribiría/.test(error.message)
    );
  } finally {
    repository.buscarCodigoEnMaestro = originalBuscarCodigo;
    repository.crear = originalCrear;
  }
});

test('rechaza nombres de colores y modelos que ya existen', async () => {
  const originalCrear = repository.crear;
  const originalBuscar = repository.buscarNombreDuplicado;
  repository.crear = async datos => datos;
  repository.buscarNombreDuplicado = async ({ tipo }) => tipo === 'COLOR'
    ? { CODIGO: '0F', NOMBRE: 'ORQUIDEA', ORIGEN: 'MAESTRO' }
    : { CODIGO: '150378', NOMBRE: 'WKC550 I27', ORIGEN: 'SOLICITUD' };
  try {
    await assert.rejects(
      () => service.crear({ idEmpresa: 1, usuario: 'DIEGO', cuerpo: { tipo: 'COLOR', codigo: '0G', nombre: ' Orquidea ', marca: 'WAKE', rubro: 'CALZADO' } }),
      error => error.status === 409 && /maestro sincronizado de Presea/.test(error.message) && /código 0F/.test(error.message)
    );
    await assert.rejects(
      () => service.crear({ idEmpresa: 1, usuario: 'DIEGO', cuerpo: { tipo: 'MODELO', codigo: '150379', nombre: 'WKC550 I27', marca: 'WAKE', rubro: 'CALZADO', licencia: 'SIN LICENCIA', disciplina: 'SIN DISCIPLINA', cProveedor: 'PB0001' } }),
      error => error.status === 409 && /Alta de Maestros/.test(error.message) && /WAKE \/ CALZADO/.test(error.message) && /150378/.test(error.message)
    );
  } finally {
    repository.crear = originalCrear;
    repository.buscarNombreDuplicado = originalBuscar;
  }
});

test('la búsqueda de duplicados contempla maestros activos y solicitudes no anuladas', () => {
  const fuente = fs.readFileSync(path.join(process.cwd(), 'src/repositories/altasMaestros.repository.js'), 'utf8');
  assert.match(fuente, /MAESTRO_COLORES[\s\S]*ACTIVO=1[\s\S]*DETALLE_COLOR/);
  assert.match(fuente, /MAESTRO_MODELOS[\s\S]*ACTIVO=1[\s\S]*DETALLE_MODELO/);
  assert.match(fuente, /TIPO='COLOR' AND ESTADO<>'ANULADO'/);
  assert.match(fuente, /TIPO='MODELO' AND ESTADO<>'ANULADO'/);
  assert.match(fuente, /MARCA_MODELO[\s\S]*@MARCA[\s\S]*RUBRO_MODELO[\s\S]*@RUBRO/);
});

test('los módulos de todas las empresas comienzan en A0 y continúan la serie alfanumérica', async () => {
  const original = repository.codigosOcupados;
  try {
    repository.codigosOcupados = async () => [];
    assert.equal(await service.sugerirCodigo(1, 'MODULO'), 'A0');
    assert.equal(await service.sugerirCodigo(4, 'MODULO'), 'A0');
    repository.codigosOcupados = async () => ['A0', 'A1', 'A2'];
    assert.equal(await service.sugerirCodigo(2, 'MODULO'), 'A3');
    repository.codigosOcupados = async () => ['A0', ...Array.from({ length: 35 }, (_, indice) => service.codigoBase36(Number.parseInt('A1', 36) + indice, 2))];
    assert.equal(await service.sugerirCodigo(3, 'MODULO'), 'B0');
  } finally { repository.codigosOcupados = original; }
});

test('respeta exactamente la estructura DBI de colores y modelos de Presea', () => {
  assert.deepEqual(service.definicionesDbi.COLOR.campos.map(x => [x.nombre, x.tipo, x.largo]), [['CODIGO', 'C', 2], ['DET_COLOR', 'C', 30]]);
  assert.deepEqual(service.definicionesDbi.MODELO.campos.map(x => [x.nombre, x.tipo, x.largo]), [['COD_MODELO', 'C', 6], ['MODELO', 'C', 50], ['C_PROVEEDO', 'C', 6], ['LICENCIA', 'C', 20], ['MARCA', 'C', 20], ['RUBRO', 'C', 20]]);
  assert.deepEqual(service.definicionesDbi.MODELO.map({ CODIGO: 'AF0001', NOMBRE: 'REMERA', C_PROVEEDO: 'PB0001', LICENCIA: 'SIN LICENCIA', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA' }), { COD_MODELO: 'AF0001', MODELO: 'REMERA', C_PROVEEDO: 'PB0001', LICENCIA: '', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA' });
});

test('resuelve la configuración relativa de maestros contra el FTP compartido', () => {
  assert.equal(service.resolverRutaDestinoMaestros('ALTAS_MAESTROS\\VICBOR'), '/ALTAS_MAESTROS/VICBOR');
  assert.equal(service.resolverRutaDestinoMaestros('/ALTAS_MAESTROS/VICBOR'), '/ALTAS_MAESTROS/VICBOR');
  assert.equal(service.resolverRutaDestinoMaestros('\\\\ftpserver02\\ftpvicbor\\ALTAS_MAESTROS\\VICBOR'), '/ALTAS_MAESTROS/VICBOR');
  assert.throws(() => service.resolverRutaDestinoMaestros('carpeta-local\\VICBOR'), /ALTAS_MAESTROS/);
});

test('concilia modelos existentes en Presea y muestra quién realizó el alta', async () => {
  const originalConciliar = repository.conciliarModelosRegistrados;
  const originalListar = repository.listar;
  const llamadas = [];
  repository.conciliarModelosRegistrados = async (empresa, usuario) => { llamadas.push([empresa, usuario]); return 1; };
  repository.listar = async () => [{ CODIGO: 'AF0001', ESTADO: 'CONFIRMADO_ERP', USUARIO_CREACION: 'DIEGO' }];
  try {
    const registros = await service.listar(1, 'DIEGO', { todasMarcas: true, todosRubros: true, todasLicencias: true });
    assert.deepEqual(llamadas, [[1, 'DIEGO']]);
    assert.equal(registros[0].ESTADO, 'CONFIRMADO_ERP');
  } finally {
    repository.conciliarModelosRegistrados = originalConciliar;
    repository.listar = originalListar;
  }
  const repositorySource = fs.readFileSync(path.join(process.cwd(), 'src/repositories/altasMaestros.repository.js'), 'utf8');
  const vista = fs.readFileSync(path.join(process.cwd(), 'views/altas-maestros/index.hbs'), 'utf8');
  const frontend = fs.readFileSync(path.join(process.cwd(), 'public/js/altas-maestros.js'), 'utf8');
  assert.match(repositorySource, /MAESTRO_MODELOS[\s\S]*CONFIRMADO_ERP/);
  assert.match(vista, /<th>Licencia<\/th><th>Creado por<\/th>/);
  assert.match(frontend, /USUARIO_CREACION/);
  assert.match(frontend, /REGISTRADO EN PRESEA/);
  assert.match(frontend, /FALTANTE EN PRESEA/);
  assert.match(repositorySource, /'CONFIRMADO_ERP','FALTANTE_PRESEA'/);
  assert.match(repositorySource, /A\.ESTADO IN \('ENVIADO_PRESEA','FALTANTE_PRESEA'\)/);
});

test('solo permite eliminar solicitudes de maestros pendientes y conserva la trazabilidad', async () => {
  const original = repository.anularPendiente;
  const llamadas = [];
  repository.anularPendiente = async (...args) => { llamadas.push(args); return { ID_ALTA_MAESTRO: 8, ESTADO: 'ANULADO' }; };
  try {
    const registro = await service.eliminarPendiente({ idEmpresa: 2, idAltaMaestro: '8', usuario: 'DIEGO' });
    assert.equal(registro.ID_ALTA_MAESTRO, 8);
    assert.deepEqual(llamadas, [[2, 8, 'DIEGO']]);
    await assert.rejects(() => service.eliminarPendiente({ idEmpresa: 2, idAltaMaestro: 'x', usuario: 'DIEGO' }), /no es válida/);
  } finally { repository.anularPendiente = original; }

  const repositorySource = fs.readFileSync(path.join(process.cwd(), 'src/repositories/altasMaestros.repository.js'), 'utf8');
  const rutas = fs.readFileSync(path.join(process.cwd(), 'src/routes/altasMaestros.routes.js'), 'utf8');
  const frontend = fs.readFileSync(path.join(process.cwd(), 'public/js/altas-maestros.js'), 'utf8');
  assert.match(repositorySource, /ID_EMPRESA=@ID_EMPRESA[\s\S]*ID_ALTA_MAESTRO=@ID_ALTA_MAESTRO[\s\S]*ESTADO='PENDIENTE_ENVIO'/);
  assert.match(repositorySource, /'PENDIENTE_ENVIO','ANULADO'/);
  assert.match(rutas, /router\.delete\('\/:id', requerirEscrituraEmpresa/);
  assert.match(frontend, /ESTADO \|\| ''\)\.toUpperCase\(\) !== 'PENDIENTE_ENVIO'/);
  assert.match(frontend, /El código volverá a quedar disponible/);
});

test('crea módulos por rubro y calcula su distribución', async () => {
  const originalCrear = repository.crear;
  const originalSolicitudes = repository.listarSolicitudesModulosCompartidas;
  const originalModulos = repository.listarModulosMaestroCompartido;
  let guardado;
  repository.crear = async datos => { guardado = datos; return datos; };
  repository.listarSolicitudesModulosCompartidas = async () => [];
  repository.listarModulosMaestroCompartido = async () => [];
  try {
    await service.crear({ idEmpresa: 1, usuario: 'DIEGO', cuerpo: { tipo: 'MODULO', codigo: '0A', rubro: 'CALZADO', datos: { distribucion: { T35: 1, T36: 2, T37: 1 } } } });
    assert.equal(guardado.nombre, '35 AL 37 X 4 (1,2,1)');
    assert.deepEqual(JSON.parse(guardado.datosJson), { rubro: 'CALZADO', distribucion: { T35: 1, T36: 2, T37: 1 }, pares: 4 });
    await service.crear({ idEmpresa: 2, usuario: 'DIEGO', cuerpo: { tipo: 'MODULO', codigo: '0B', rubro: 'ACCESORIOS', datos: { distribucion: { T01: 12 } } } });
    assert.deepEqual(JSON.parse(guardado.datosJson), { rubro: 'ACCESORIOS', distribucion: { T01: 12 }, pares: 12 });
    await assert.rejects(() => service.crear({ idEmpresa: 1, usuario: 'DIEGO', cuerpo: { tipo: 'MODULO', codigo: '0B', rubro: 'INDUMENTARIA', datos: { distribucion: { T35: 1 } } } }), /no corresponde a INDUMENTARIA/);
  } finally {
    repository.crear = originalCrear;
    repository.listarSolicitudesModulosCompartidas = originalSolicitudes;
    repository.listarModulosMaestroCompartido = originalModulos;
  }
});

test('un módulo repetido informa el código y tallado existentes', async () => {
  const originalSolicitudes = repository.listarSolicitudesModulosCompartidas;
  const originalModulos = repository.listarModulosMaestroCompartido;
  try {
    repository.listarSolicitudesModulosCompartidas = async () => [];
    repository.listarModulosMaestroCompartido = async () => [{
      CODIGO_MODULO: 'C0',
      DETALLE_MODULO: '35 AL 37 X 4 (1,2,1)',
      T35: 1,
      T36: 2,
      T37: 1,
    }];

    await assert.rejects(
      () => service.crear({
        idEmpresa: 1,
        usuario: 'DIEGO',
        cuerpo: {
          tipo: 'MODULO',
          codigo: 'C1',
          rubro: 'CALZADO',
          datos: { distribucion: { T35: 1, T36: 2, T37: 1 } },
        },
      }),
      /código C0 — 35 AL 37 X 4 \(1,2,1\)/
    );

    repository.listarModulosMaestroCompartido = async () => [];
    repository.listarSolicitudesModulosCompartidas = async () => [{
      TIPO: 'MODULO',
      ESTADO: 'ENVIADO_PRESEA',
      CODIGO: 'C2',
      NOMBRE: '35 AL 37 X 4 (1,2,1)',
      DATOS_JSON: JSON.stringify({ distribucion: { T35: 1, T36: 2, T37: 1 }, pares: 4 }),
    }];

    await assert.rejects(
      () => service.crear({
        idEmpresa: 1,
        usuario: 'DIEGO',
        cuerpo: {
          tipo: 'MODULO',
          codigo: 'C3',
          rubro: 'CALZADO',
          datos: { distribucion: { T35: 1, T36: 2, T37: 1 } },
        },
      }),
      /Alta de Maestros vigente[\s\S]*código C2/
    );
  } finally {
    repository.listarSolicitudesModulosCompartidas = originalSolicitudes;
    repository.listarModulosMaestroCompartido = originalModulos;
  }
});

test('el DBI de módulos respeta la estructura real de Presea', () => {
  const definicion = service.definicionesDbi.MODULO;
  assert.equal(definicion.archivo, 'TALLES_MODULOS.DBI');
  assert.equal(definicion.campos.length, 101);
  assert.deepEqual(definicion.campos.slice(0, 6).map(x => [x.nombre, x.tipo, x.largo]), [['CODIGO','C',2],['NOMBRE','C',50],['_3M','N',2],['_6M','N',2],['_9M','N',2],['_12M','N',2]]);
  assert.deepEqual(definicion.campos.at(-1), { nombre: 'TALLE_COMP', tipo: 'L', largo: 1 });
  const fila = definicion.map({ CODIGO: '0A', NOMBRE: '35 AL 37 X 4', DATOS_JSON: JSON.stringify({ distribucion: { T35: 1, T36: 2, T37: 1 }, pares: 4 }) });
  assert.equal(fila.CODIGO, '0A');
  assert.equal(fila.T35, 1);
  assert.equal(fila.T36, 2);
  assert.equal(fila.PARES, 4);
});

test('la pantalla permite editar cantidades de módulos por rubro', () => {
  const vista = fs.readFileSync(path.join(process.cwd(), 'views/altas-maestros/index.hbs'), 'utf8');
  const frontend = fs.readFileSync(path.join(process.cwd(), 'public/js/altas-maestros.js'), 'utf8');
  assert.match(vista, /id="rubroModulo"/);
  assert.match(vista, /value="CALZADO"/);
  assert.match(vista, /value="INDUMENTARIA"/);
  assert.match(vista, /id="paresModuloTotal"/);
  assert.match(frontend, /tallesModuloPorRubro/);
  assert.match(frontend, /cantidad-talle-modulo/);
  assert.match(frontend, /actualizarTotalModulo/);
});

test('sugiere modelo dentro de la numeración de empresa, marca, rubro y licencia', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: 'AB0000', MARCA: 'AT', RUBRO: '01', LICENCIA: 'MARVEL' },
    { CODIGO: 'AB0001', MARCA: 'AT', RUBRO: '01', LICENCIA: 'MARVEL' },
    { CODIGO: 'CD0000', MARCA: 'AT', RUBRO: '02', LICENCIA: 'MARVEL' }
  ];
  try { assert.equal(await service.sugerirCodigoModelo(1, { marca: 'AT', rubro: '01', licencia: 'MARVEL' }), 'AB0002'); }
  finally { repository.listarModelosParaSugerencia = original; }
});

test('otras marcas continúan el máximo de la serie correspondiente a marca y rubro', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: '470510', MARCA: '47 STREET', RUBRO: 'ACCESORIO', LICENCIA: null },
    { CODIGO: '470517', MARCA: '47 STREET', RUBRO: 'CALZADO', LICENCIA: null },
    { CODIGO: 'KV103', MARCA: 'KEVINGSTON', RUBRO: 'CALZADO', LICENCIA: null },
    { CODIGO: 'MT0471', MARCA: 'MONTAGNE', RUBRO: 'CALZADO', LICENCIA: null },
    { CODIGO: 'MTOO7', MARCA: 'MONTAGNE', RUBRO: 'CALZADO', LICENCIA: null },
    { CODIGO: 'MC1275', MARCA: 'MASSIMO', RUBRO: 'ACCESORIOS', LICENCIA: null }
  ];
  try {
    assert.equal(await service.sugerirCodigoModelo(2, { marca: '47 STREET', rubro: 'ACCESORIO', licencia: 'SIN LICENCIA' }), '470511');
    assert.equal(await service.sugerirCodigoModelo(2, { marca: '47 STREET', rubro: 'CALZADO', licencia: 'SIN LICENCIA' }), '470518');
    assert.equal(await service.sugerirCodigoModelo(2, { marca: 'KEVINGSTON', rubro: 'CALZADO', licencia: 'SIN LICENCIA' }), 'KV104');
    assert.equal(await service.sugerirCodigoModelo(2, { marca: 'MONTAGNE', rubro: 'CALZADO', licencia: 'SIN LICENCIA' }), 'MT0472');
    assert.equal(await service.sugerirCodigoModelo(3, { marca: 'MASSIMO', rubro: 'ACCESORIOS', licencia: 'SIN LICENCIA' }), 'MC1276');
  } finally { repository.listarModelosParaSugerencia = original; }
});

test('VANTEK inicia y continúa la numeración de modelos con el prefijo VK', async () => {
  const original = repository.listarModelosParaSugerencia;
  try {
    repository.listarModelosParaSugerencia = async () => [];
    assert.equal(
      await service.sugerirCodigoModelo(2, { marca: 'VANTEK', rubro: 'CALZADO', licencia: 'SIN LICENCIA' }),
      'VK0001'
    );

    repository.listarModelosParaSugerencia = async () => [
      { CODIGO: 'VK0001', MARCA: 'VANTEK', RUBRO: 'CALZADO', LICENCIA: null },
      { CODIGO: 'VK0003', MARCA: 'VANTEK', RUBRO: 'CALZADO', LICENCIA: null }
    ];
    assert.equal(
      await service.sugerirCodigoModelo(2, { marca: 'VANTEK', rubro: 'CALZADO', licencia: 'SIN LICENCIA' }),
      'VK0004'
    );
  } finally {
    repository.listarModelosParaSugerencia = original;
  }
});

test('un rubro nuevo continúa la numeración general comprobable de la marca', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: '140214', MARCA: 'MARCEL', RUBRO: 'CALZADO', LICENCIA: null },
    { CODIGO: '140215', MARCA: 'MARCEL', RUBRO: 'CALZADO', LICENCIA: null },
    { CODIGO: '140160', MARCA: 'MARCEL', RUBRO: 'ACCESORIOS', LICENCIA: null }
  ];
  try {
    assert.equal(
      await service.sugerirCodigoModelo(3, { marca: 'MARCEL', rubro: 'POP', licencia: 'SIN LICENCIA' }),
      '140216'
    );
  } finally {
    repository.listarModelosParaSugerencia = original;
  }
});

test('MASSIMO y WAKE también continúan su serie general cuando incorporan un rubro nuevo', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: 'MC1310', MARCA: 'MASSIMO', RUBRO: 'CALZADO', LICENCIA: null },
    { CODIGO: 'MC1311', MARCA: 'MASSIMO', RUBRO: 'CALZADO', LICENCIA: null },
    { CODIGO: '150379', MARCA: 'WAKE', RUBRO: 'CALZADO', LICENCIA: null },
    { CODIGO: '150380', MARCA: 'WAKE', RUBRO: 'CALZADO', LICENCIA: null }
  ];
  try {
    assert.equal(
      await service.sugerirCodigoModelo(3, { marca: 'MASSIMO', rubro: 'POP', licencia: 'SIN LICENCIA' }),
      'MC1312'
    );
    assert.equal(
      await service.sugerirCodigoModelo(3, { marca: 'WAKE', rubro: 'POP', licencia: 'SIN LICENCIA' }),
      '150381'
    );
  } finally {
    repository.listarModelosParaSugerencia = original;
  }
});

test('prioriza un modelo anulado disponible antes de continuar la numeración', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: 'MC1305', MARCA: 'MASSIMO', RUBRO: 'CALZADO', LICENCIA: 'SIN LICENCIA' },
    { CODIGO: 'MC1307', MARCA: 'MASSIMO', RUBRO: 'CALZADO', LICENCIA: 'SIN LICENCIA' },
    { CODIGO: 'MC1308', MARCA: 'MASSIMO', RUBRO: 'CALZADO', LICENCIA: 'SIN LICENCIA' },
    { CODIGO: 'MC1306', MARCA: 'MASSIMO', RUBRO: 'CALZADO', LICENCIA: 'SIN LICENCIA', DATOS_JSON: '{}', REUTILIZABLE: true }
  ];
  try {
    assert.equal(await service.sugerirCodigoModelo(3, { marca: 'MASSIMO', rubro: 'CALZADO', licencia: 'SIN LICENCIA' }), 'MC1306');
  } finally {
    repository.listarModelosParaSugerencia = original;
  }
});

test('una licencia no reutiliza anulados de otra serie vigente', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: 'CAK000', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: 'KIMBERLEY' },
    { CODIGO: 'CAT084', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: 'TALLERES' },
    { CODIGO: 'KB0000', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: 'KIMBERLEY', DATOS_JSON: '{}', REUTILIZABLE: true }
  ];
  try {
    assert.equal(
      await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'INDUMENTARIA', licencia: 'KIMBERLEY' }),
      'CAK001'
    );
  } finally {
    repository.listarModelosParaSugerencia = original;
  }
});

test('una licencia nueva admite un prefijo libre de dos o tres caracteres', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [{ CODIGO: 'AB0000', MARCA: 'ATOMIK', RUBRO: '01', LICENCIA: 'MARVEL' }];
  try {
    await assert.rejects(() => service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: '01', licencia: 'NUEVA', nuevaLicencia: true, prefijo: 'AB' }), /ya están utilizados/);
    assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: '01', licencia: 'NUEVA', nuevaLicencia: true, prefijo: 'XY' }), 'XY0000');
    assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: '01', licencia: 'NUEVA', nuevaLicencia: true, prefijo: 'XYZ' }), 'XYZ000');
  } finally { repository.listarModelosParaSugerencia = original; }
});

test('continúa después del mayor correlativo de la licencia aunque existan huecos', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: 'VS0001', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: 'VELEZ SARSFIELD' },
    { CODIGO: 'VS0031', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: 'VELEZ SARSFIELD' },
    { CODIGO: 'VS0093', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: 'VELEZ SARSFIELD' }
  ];
  try { assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'INDUMENTARIA', licencia: 'VELEZ SARSFIELD' }), 'VS0094'); }
  finally { repository.listarModelosParaSugerencia = original; }
});

test('Newells conserva el prefijo NOB y continúa del 009 al 010', async () => {
  const original = repository.listarModelosParaSugerencia;
  const serie = { MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: 'NEWELLS OLD BOYS' };
  repository.listarModelosParaSugerencia = async () => [
    { ...serie, CODIGO: 'NOB009' },
    { ...serie, CODIGO: 'NOB00A', REUTILIZABLE: true },
    { ...serie, CODIGO: 'NOB00B' },
    { ...serie, RUBRO: 'CALZADO', CODIGO: 'NB0100' },
  ];
  try {
    assert.equal(await service.sugerirCodigoModelo(1, {
      marca: serie.MARCA, rubro: serie.RUBRO, licencia: serie.LICENCIA,
    }), 'NOB010');
  } finally { repository.listarModelosParaSugerencia = original; }
});

test('Talleres conserva CAT y continúa el correlativo numérico', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: 'CAT001', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: 'TALLERES' },
    { CODIGO: 'CAT076', MARCA: 'ATOMIK', RUBRO: 'ACCESORIOS', LICENCIA: 'TALLERES' }
  ];
  try { assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'INDUMENTARIA', licencia: 'TALLERES' }), 'CAT077'); }
  finally { repository.listarModelosParaSugerencia = original; }
});

test('indumentaria sin licencia utiliza la serie I de cinco números', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: 'I00027', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: null },
    { CODIGO: 'I00029', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: null }
  ];
  try { assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'INDUMENTARIA', licencia: 'SIN LICENCIA' }), 'I00327'); }
  finally { repository.listarModelosParaSugerencia = original; }
});

test('calzado sin licencia continúa la serie numérica de seis posiciones', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: '505498', MARCA: 'ATOMIK', RUBRO: 'CALZADO', LICENCIA: null },
    { CODIGO: '505500', MARCA: 'ATOMIK', RUBRO: 'CALZADO', LICENCIA: null },
    { CODIGO: 'I00030', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: null },
    { CODIGO: '600000', MARCA: 'OTRA', RUBRO: 'CALZADO', LICENCIA: null }
  ];
  try { assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'CALZADO', licencia: 'SIN LICENCIA' }), '135184'); }
  finally { repository.listarModelosParaSugerencia = original; }
});

test('accesorios sin disciplina y POP usan sus series habilitadas', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: 'A00001', MARCA: 'ATOMIK', RUBRO: 'ACCESORIOS', LICENCIA: null },
    { CODIGO: 'P00001', MARCA: 'ATOMIK', RUBRO: 'POP', LICENCIA: null }
  ];
  try {
    assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'ACCESORIOS', licencia: 'SIN LICENCIA', disciplina: 'SIN DISCIPLINA' }), '135184');
    assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'POP', licencia: 'SIN LICENCIA' }), 'P00002');
  } finally { repository.listarModelosParaSugerencia = original; }
});

test('disciplina define las series de indumentaria y accesorios sin licencia', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: 'AF0001', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: null },
    { CODIGO: 'A00001', MARCA: 'ATOMIK', RUBRO: 'ACCESORIOS', LICENCIA: null },
    { CODIGO: 'BK0000', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: null }
  ];
  try {
    assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'INDUMENTARIA', licencia: 'SIN LICENCIA', disciplina: 'FUTBOL' }), 'AF0002');
    assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'ACCESORIOS', licencia: 'SIN LICENCIA', disciplina: 'COLEGIAL' }), 'A00002');
    assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'INDUMENTARIA', licencia: 'SIN LICENCIA', disciplina: 'BASKET', prefijoDisciplina: 'BK' }), 'BK0001');
  } finally { repository.listarModelosParaSugerencia = original; }
});

test('fútbol comienza en AF0001 cuando la serie todavía está libre', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [];
  try {
    assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'INDUMENTARIA', licencia: 'SIN LICENCIA', disciplina: 'FUTBOL' }), 'AF0001');
  } finally { repository.listarModelosParaSugerencia = original; }
});

test('la pantalla incorpora el maestro de disciplinas a la asignación de modelos', () => {
  const vista = fs.readFileSync(path.join(process.cwd(), 'views/altas-maestros/index.hbs'), 'utf8');
  const js = fs.readFileSync(path.join(process.cwd(), 'public/js/altas-maestros.js'), 'utf8');
  assert.match(vista, /id="disciplinaModelo"/);
  assert.match(vista, /id="disciplinaModelosMasivos"/);
  assert.match(vista, /value="DISCIPLINAS"/);
  assert.match(js, /api\('\/api\/maestros\/deportes'\)/);
  assert.match(js, /prefijoDisciplina/);
});

test('San Lorenzo comparte la misma serie entre rubros', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: 'SL0189', MARCA: 'ATOMIK', RUBRO: 'CALZADO', LICENCIA: 'SAN LORENZO' }
  ];
  try { assert.equal(await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'ACCESORIOS', licencia: 'SAN LORENZO' }), 'SL0190'); }
  finally { repository.listarModelosParaSugerencia = original; }
});

test('las licencias configuradas con guiones bajos conservan su numeración', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: 'SL0190', MARCA: 'ATOMIK', RUBRO: 'ACCESORIOS', LICENCIA: 'SAN LORENZO' },
    { CODIGO: 'VS0094', MARCA: 'ATOMIK', RUBRO: 'INDUMENTARIA', LICENCIA: 'VELEZ SARSFIELD' }
  ];
  try {
    assert.equal(
      await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'CALZADO', licencia: 'SAN_LORENZO' }),
      'SL0191'
    );
    assert.equal(
      await service.sugerirCodigoModelo(1, { marca: 'ATOMIK', rubro: 'CALZADO', licencia: 'VELEZ_SARSFIELD' }),
      'VS0095'
    );
  } finally {
    repository.listarModelosParaSugerencia = original;
  }
});

test('el selector incluye licencias configuradas aunque todavía no tengan modelos', () => {
  const fuente = fs.readFileSync(path.join(process.cwd(), 'src/repositories/maestros.repository.js'), 'utf8');
  assert.match(fuente, /FROM dbo\.ALTAS_MAESTROS_DESTINOS D/);
  assert.match(fuente, /D\.ID_EMPRESA = @ID_EMPRESA/);
  assert.match(fuente, /D\.ACTIVO = 1/);
  assert.match(fuente, /REPLACE\(LTRIM\(RTRIM\(D\.LICENCIA\)\), '_', ' '\)/);
});

test('todas las marcas habilitan y seleccionan sin licencia aunque el rubro todavía no tenga modelos', () => {
  const js = fs.readFileSync(path.join(process.cwd(), 'public/js/altas-maestros.js'), 'utf8');
  assert.match(js, /CODIGO_LICENCIA: '__SIN_LICENCIA__'/);
  assert.match(js, /licenciaModelo'\)\.value = '__SIN_LICENCIA__'/);
});

test('una licencia vacía se interpreta como sin licencia al sugerir modelos', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [
    { CODIGO: 'P00002', MARCA: 'MARCEL', RUBRO: 'POP', LICENCIA: null }
  ];
  try {
    assert.equal(
      await service.sugerirCodigoModelo(3, { marca: 'MARCEL', rubro: 'POP', licencia: '' }),
      'P00003'
    );
  } finally {
    repository.listarModelosParaSugerencia = original;
  }
});

test('el template asigna códigos distintos a todos los modelos del lote', async () => {
  const original = repository.listarModelosParaSugerencia;
  repository.listarModelosParaSugerencia = async () => [{ CODIGO: 'A00001', MARCA: 'ATOMIK', RUBRO: 'ACCESORIOS', LICENCIA: null }];
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet([
    { NOMBRE_MODELO: 'BOLSO UNO', PROVEEDOR: 'PROVEEDOR UNO' },
    { NOMBRE_MODELO: 'BOLSO DOS', PROVEEDOR: 'PROVEEDOR DOS' }
  ]), 'Modelos');
  try {
    const resultado = await service.previsualizarModelos({ idEmpresa: 1, buffer: XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }), contexto: { marca: 'ATOMIK', rubro: 'ACCESORIOS', licencia: 'SIN LICENCIA' }, proveedores: [{ CODIGO: 'PB0001', NVA_RAZON_SOCIAL: 'PROVEEDOR UNO' }, { CODIGO: 'PB0002', NVA_RAZON_SOCIAL: 'PROVEEDOR DOS' }] });
    assert.equal(resultado.listos, 2);
    assert.deepEqual(resultado.filas.map(x => x.codigo), ['135184', '135185']);
    assert.deepEqual(resultado.filas.map(x => x.cProveedor), ['PB0001', 'PB0002']);
  } finally { repository.listarModelosParaSugerencia = original; }
});

test('la carga masiva rechaza nombres repetidos antes de guardar parcialmente el lote', async () => {
  const originalCrear = repository.crear;
  const originalProveedores = maestrosRepository.buscarProveedores;
  let creados = 0;
  repository.crear = async datos => { creados += 1; return datos; };
  maestrosRepository.buscarProveedores = async () => [{ CODIGO: 'PB0001', NVA_RAZON_SOCIAL: 'PROVEEDOR UNO' }];
  const comunes = { estado: 'LISTO', marca: 'WAKE', rubro: 'CALZADO', licencia: 'SIN LICENCIA', disciplina: 'SIN DISCIPLINA', proveedorNombre: 'PROVEEDOR UNO', cProveedor: 'PB0001' };
  try {
    await assert.rejects(
      () => service.crearModelosMasivos({ idEmpresa: 3, usuario: 'DIEGO', filas: [
        { ...comunes, fila: 2, codigo: '150400', nombre: 'MODELO REPETIDO' },
        { ...comunes, fila: 3, codigo: '150401', nombre: ' modelo   repetido ' }
      ] }),
      error => error.status === 409 && /repetido dentro del archivo/.test(error.message)
    );
    assert.equal(creados, 0);
  } finally {
    repository.crear = originalCrear;
    maestrosRepository.buscarProveedores = originalProveedores;
  }
});

test('la pantalla permite descargar, previsualizar y confirmar la carga masiva', () => {
  const vista = fs.readFileSync(path.join(process.cwd(), 'views/altas-maestros/index.hbs'), 'utf8');
  const rutas = fs.readFileSync(path.join(process.cwd(), 'src/routes/altasMaestros.routes.js'), 'utf8');
  assert.match(vista, /id="btnDescargarTemplateModelos"/);
  assert.match(vista, /id="tablaVistaPreviaModelos"/);
  assert.match(vista, /id="btnConfirmarModelosMasivos"/);
  assert.match(vista, /id="marcaModelosMasivos"/);
  assert.match(vista, /id="rubroModelosMasivos"/);
  assert.match(vista, /id="licenciaModelosMasivos"/);
  assert.match(rutas, /\/modelos\/vista-previa/);
  assert.match(rutas, /\/modelos\/confirmar/);
  assert.match(rutas, /\/modelos\/template/);
});

test('el selector usa el código PBXXXX del maestro de proveedores', () => {
  const js = fs.readFileSync(path.join(process.cwd(), 'public/js/altas-maestros.js'), 'utf8');
  assert.match(js, /String\(x\.CODIGO \|\| ''\)/);
  assert.match(js, /\^PB\[A-Z0-9\]\{4\}\$/);
  assert.doesNotMatch(js, /x\.PRESEA \|\| x\.CODIGO/);
});

test('rechaza proveedores que no tengan código PBXXXX', async () => {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet([{ NOMBRE_MODELO: 'MODELO PRUEBA', PROVEEDOR: '1234' }]), 'Modelos');
  const resultado = await service.previsualizarModelos({ idEmpresa: 1, buffer: XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }), contexto: { marca: 'ATOMIK', rubro: 'ACCESORIOS', licencia: 'SIN LICENCIA' }, proveedores: [{ CODIGO: 'PB0001', NVA_RAZON_SOCIAL: 'PROVEEDOR UNO' }] });
  assert.equal(resultado.listos, 0);
  assert.match(resultado.filas[0].error, /nombre exacto del maestro/);
});

test('marca las filas con nombre o proveedor vacío antes de guardar', async () => {
  const libro = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(libro, XLSX.utils.json_to_sheet([
    { NOMBRE_MODELO: '', PROVEEDOR: 'PB0001' },
    { NOMBRE_MODELO: 'MODELO SIN PROVEEDOR', PROVEEDOR: '' }
  ]), 'Modelos');
  const resultado = await service.previsualizarModelos({ idEmpresa: 1, buffer: XLSX.write(libro, { type: 'buffer', bookType: 'xlsx' }), contexto: { marca: 'ATOMIK', rubro: 'ACCESORIOS', licencia: 'SIN LICENCIA' }, proveedores: [{ CODIGO: 'PB0001', NVA_RAZON_SOCIAL: 'PB0001' }] });
  assert.equal(resultado.listos, 0);
  assert.match(resultado.filas[0].error, /nombre del modelo/);
  assert.match(resultado.filas[1].error, /proveedor de la fila/);
});

test('el template contiene el nombre exacto del proveedor y conserva su código PBXXXX', async () => {
  const original = maestrosRepository.buscarProveedores;
  maestrosRepository.buscarProveedores = async () => [
    { CODIGO: 'PB0001', NVA_RAZON_SOCIAL: 'PROVEEDOR UNO' },
    { CODIGO: '1234', NVA_RAZON_SOCIAL: 'NO VALIDO' }
  ];
  try {
    const archivo = await service.generarTemplateModelos(1);
    const libro = new (require('exceljs').Workbook)();
    await libro.xlsx.load(archivo);
    const hoja = libro.getWorksheet('Modelos');
    assert.equal(hoja.getCell('A1').value, 'NOMBRE_MODELO');
    assert.equal(hoja.getCell('B1').value, 'PROVEEDOR');
    assert.equal(hoja.getCell('B2').dataValidation.type, 'list');
    assert.equal(libro.getWorksheet('Proveedores').getCell('A2').value, 'PROVEEDOR UNO');
    assert.equal(libro.getWorksheet('Proveedores').getCell('B2').value, 'PB0001');
    assert.equal(libro.getWorksheet('Proveedores').getCell('A3').value, null);
  } finally { maestrosRepository.buscarProveedores = original; }
});

test('permite descargar la asignación antes de guardar las solicitudes', () => {
  const filas = [{ fila: 2, codigo: 'A00002', nombre: 'BOLSO UNO', marca: 'ATOMIK', rubro: 'ACCESORIOS', licencia: 'SIN LICENCIA', proveedorNombre: 'PROVEEDOR UNO', cProveedor: 'PB0001', estado: 'LISTO', error: '' }];
  const archivo = service.generarExcelVistaPreviaModelos(filas);
  const libro = XLSX.read(archivo, { type: 'buffer' });
  const datos = XLSX.utils.sheet_to_json(libro.Sheets[libro.SheetNames[0]]);
  assert.equal(datos[0].CODIGO_ASIGNADO, 'A00002');
  assert.equal(datos[0].NOMBRE_MODELO, 'BOLSO UNO');
  assert.equal(datos[0].PROVEEDOR, 'PROVEEDOR UNO');
  assert.equal(datos[0].CODIGO_PROVEEDOR, 'PB0001');
  const vista = fs.readFileSync(path.join(process.cwd(), 'views/altas-maestros/index.hbs'), 'utf8');
  const rutas = fs.readFileSync(path.join(process.cwd(), 'src/routes/altasMaestros.routes.js'), 'utf8');
  assert.match(vista, /id="btnDescargarVistaPreviaModelos"/);
  assert.match(rutas, /\/modelos\/descargar-vista-previa/);
});

test('la vista previa permite modificar solamente el nombre del modelo', () => {
  const js = fs.readFileSync(path.join(process.cwd(), 'public/js/altas-maestros.js'), 'utf8');
  assert.match(js, /class="form-control form-control-sm text-uppercase nombre-modelo-vista-previa"/);
  assert.match(js, /vistaPreviaModelos\[indice\]\.nombre = nombre/);
  assert.match(js, /tablaVistaPreviaModelos'\)\.addEventListener\('input', actualizarNombreModeloVistaPrevia\)/);
  assert.doesNotMatch(js, /class="[^"\n]*codigo-modelo-vista-previa/);
});

test('el envío a Presea informa al usuario y diferencia visualmente sus estados', () => {
  const vista = fs.readFileSync(path.join(process.cwd(), 'views/altas-maestros/index.hbs'), 'utf8');
  const js = fs.readFileSync(path.join(process.cwd(), 'public/js/altas-maestros.js'), 'utf8');
  assert.match(vista, /id="modalEnvioMaestros"/);
  assert.match(vista, /Archivo\s+enviado a Presea/);
  assert.match(js, /mostrarConfirmacionEnvioMaestros\(d\)/);
  assert.match(js, /TBL_MODELOS\.DBI/);
  assert.match(js, /PENDIENTE_ENVIO: \{ etiqueta: 'PENDIENTE DE ENVÍO', clase: 'text-bg-warning' \}/);
  assert.match(js, /ENVIADO_PRESEA: \{ etiqueta: 'ENVIADO A PRESEA', clase: 'text-bg-primary' \}/);
  assert.match(js, /CONFIRMADO_ERP: \{ etiqueta: 'REGISTRADO EN PRESEA', clase: 'text-bg-success' \}/);
  assert.match(js, /ERROR_ENVIO: \{ etiqueta: 'ERROR DE ENVÍO', clase: 'text-bg-danger' \}/);
});

test('una solicitud individual se revisa antes de quedar pendiente de envío', () => {
  const vista = fs.readFileSync(path.join(process.cwd(), 'views/altas-maestros/index.hbs'), 'utf8');
  const js = fs.readFileSync(path.join(process.cwd(), 'public/js/altas-maestros.js'), 'utf8');
  assert.match(vista, /id="modalConfirmarSolicitudMaestro"/);
  assert.match(vista, /La solicitud quedará\s+pendiente de envío a Presea/);
  assert.match(vista, /id="btnConfirmarSolicitudMaestro"/);
  assert.match(js, /function mostrarConfirmacionSolicitudMaestro/);
  assert.match(js, /async function confirmarSolicitudMaestro/);
  assert.match(js, /solicitudMaestroPorConfirmar = cuerpoSolicitudMaestro\(\)/);
  assert.match(js, /JSON\.stringify\(solicitudMaestroPorConfirmar\)/);
});
