param(
 [ValidateSet('FULL','DIFF')][string]$Tipo='FULL',
 [string]$Instancia='.\SQLEXPRESS',
 [string]$DirectorioBackup='C:\SQLBackups',
 [string]$DirectorioCopiaExterna='\\192.168.106.79\sistemas_otros\Bckp_APP_PRODUCTOS',
 [ValidateRange(1,3650)][int]$DiasRetencion=14,
 [ValidateRange(1,3650)][int]$DiasRetencionExterna=30,
 [switch]$SoloInventario
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
. (Join-Path $PSScriptRoot 'backup-instancia.funciones.ps1')
function Carpeta-Backup([string]$Ruta){
 if($Ruta -notmatch '^(?:[A-Za-z]:[\\/]|\\\\[^\\]+\\[^\\]+)'){throw 'Las carpetas de backup deben ser absolutas.'}
 $r=[IO.Path]::GetFullPath($Ruta).TrimEnd('\')
 if($r -eq [IO.Path]::GetPathRoot($r).TrimEnd('\')){throw 'No se admite la raíz del disco como carpeta de backup.'}
 if(-not(Test-Path -LiteralPath $r)){New-Item -ItemType Directory -Path $r -Force | Out-Null}
 if((Get-Item -LiteralPath $r).Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'No se admiten enlaces como carpeta de backup.'}
 return $r
}
function Consulta-Sql([string]$Texto,$Parametros=@{}){
 $cmd=$conexion.CreateCommand();$cmd.CommandText=$Texto;$cmd.CommandTimeout=0
 try{foreach($k in $Parametros.Keys){[void]$cmd.Parameters.AddWithValue('@'+$k,$Parametros[$k])};$tabla=New-Object Data.DataTable;$lector=$cmd.ExecuteReader();try{$tabla.Load($lector)}finally{$lector.Dispose()};return ,$tabla}finally{$cmd.Dispose()}
}
function Registro([string]$Texto){$linea=(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')+' '+$Texto;Write-Host $linea;if($script:RutaLog){Add-Content -LiteralPath $script:RutaLog -Value $linea -Encoding UTF8}}
$script:RutaLog=$null;$conexion=$null;$codigo=0
try{
 if(-not $SoloInventario){$raiz=Carpeta-Backup $DirectorioBackup;$logs=Carpeta-Backup (Join-Path $raiz 'logs');$script:RutaLog=Join-Path $logs ('instancia_'+(Get-Date -Format 'yyyyMMdd')+'.log')}
 $cs=New-Object Data.SqlClient.SqlConnectionStringBuilder
 $cs.DataSource=$Instancia;$cs.InitialCatalog='master';$cs.IntegratedSecurity=$true;$cs.TrustServerCertificate=$true;$cs.ConnectTimeout=15;$cs.ApplicationName='Backup general App Productos'
 $conexion=New-Object Data.SqlClient.SqlConnection($cs.ConnectionString);$conexion.Open()
 $servidor=Consulta-Sql "SELECT CONVERT(nvarchar(128),SERVERPROPERTY('ServerName')) Nombre,CONVERT(nvarchar(128),SERVERPROPERTY('MachineName')) Equipo,IS_SRVROLEMEMBER('sysadmin') Administrador"
 if($servidor.Rows[0].Administrador -ne 1){throw 'La cuenta Windows de la tarea debe tener acceso sysadmin a SQL para enumerar y respaldar todas las bases, incluidas las del sistema.'}
 $bases=Consulta-Sql "SELECT database_id Id,name Nombre,state_desc Estado,source_database_id SnapshotDe,recovery_model_desc Recuperacion FROM sys.databases WHERE name<>N'tempdb' ORDER BY CASE WHEN database_id>4 THEN 0 ELSE 1 END,database_id"
 if($SoloInventario){Write-Host ('Instancia: '+$servidor.Rows[0].Nombre);$bases | Format-Table -AutoSize;exit 0}
 if($servidor.Rows[0].Equipo -ine $env:COMPUTERNAME){throw 'Ejecutá este backup en la máquina que aloja SQL Server; el destino local debe ser compartido por SQL y la tarea.'}
 $bloqueo=Consulta-Sql "DECLARE @r int; EXEC @r=sys.sp_getapplock @Resource=N'AppProductos-Backup-General',@LockMode='Exclusive',@LockOwner='Session',@LockTimeout=0; SELECT @r Resultado"
 if($bloqueo.Rows[0].Resultado -lt 0){throw 'Ya hay un backup general en ejecución. No se iniciará otro.'}
 Registro ('Inicio '+$Tipo+' · '+$servidor.Rows[0].Nombre)
 if(-not(Test-Path -LiteralPath $DirectorioCopiaExterna -PathType Container)){throw 'La carpeta de copia externa no está disponible. No se modifican los backups anteriores.'}
 $externa=Carpeta-Backup $DirectorioCopiaExterna
 if($raiz -ieq $externa){throw 'La copia externa debe utilizar una ubicación distinta del backup local.'}
 $resultados=@()
 foreach($base in $bases.Rows){
  if($base.Estado -ne 'ONLINE' -or $base.SnapshotDe -isnot [DBNull]){Registro ('OMITIDA '+$base.Nombre+' · '+$base.Estado+' / snapshot');continue}
  if($Tipo -eq 'DIFF' -and $base.Id -le 4){continue}
  try{
   $carpeta=Carpeta-Backup (Join-Path $raiz (Nombre-CarpetaBase $base.Nombre));$copiaCarpeta=Carpeta-Backup (Join-Path $externa (Nombre-CarpetaBase $base.Nombre))
   $full=$null
   if($Tipo -eq 'DIFF'){
    $referencias=Consulta-Sql 'SELECT DISTINCT differential_base_guid Guid FROM sys.master_files WHERE database_id=@id AND type=0' @{id=$base.Id}
    if($referencias.Rows.Count -eq 1 -and $referencias.Rows[0].Guid -isnot [DBNull]){
     $guid=[string]$referencias.Rows[0].Guid
     foreach($m in @(Manifiestos-Backup $carpeta $base.Nombre $servidor.Rows[0].Nombre | Sort-Object Fecha -Descending)){
      if($m.Datos.Tipo -eq 'FULL' -and $m.Datos.Guid -eq $guid -and (Test-Path -LiteralPath $m.Archivo) -and (Test-Path -LiteralPath (Join-Path $copiaCarpeta ([IO.Path]::GetFileName($m.Archivo))))){$full=$m;break}
     }
    }
   }
   $tipoReal=Tipo-BackupBase $Tipo $base.Id ($null -ne $full)
   if($Tipo -eq 'DIFF' -and $tipoReal -eq 'FULL'){Registro ('No hay FULL propio utilizable para '+$base.Nombre+'. Se creará FULL.')}
   $identificador=[guid]::NewGuid().ToString('N');$nombre=(Nombre-CarpetaBase $base.Nombre)+'_'+$tipoReal+'_'+(Get-Date -Format 'yyyyMMdd_HHmmss')+'_'+$identificador+'.bak'
   $archivo=Join-Path $carpeta $nombre;$destino=Join-Path $copiaCarpeta $nombre
   $db='['+$base.Nombre.Replace(']',']]')+']';$opcion=if($tipoReal -eq 'DIFF'){', DIFFERENTIAL'}else{''}
   Registro ('Backup '+$tipoReal+' de '+$base.Nombre)
   $datos=Consulta-Sql ("BACKUP DATABASE $db TO DISK=@ruta WITH CHECKSUM, NAME=@nombre$opcion; RESTORE VERIFYONLY FROM DISK=@ruta WITH CHECKSUM; SELECT backup_set_uuid Guid,differential_base_guid BaseGuid FROM msdb.dbo.backupset WHERE name=@nombre AND database_name=@base;") @{ruta=$archivo;nombre=$identificador;base=$base.Nombre}
   if($datos.Rows.Count -ne 1){throw 'No se pudo identificar el backup en msdb.'}
   if($tipoReal -eq 'DIFF' -and [string]$datos.Rows[0].BaseGuid -ne $full.Datos.Guid){throw 'Cambió el FULL base durante la copia. No se publica este diferencial.'}
   $info=Get-Item -LiteralPath $archivo;if($info.Length -le 0){throw 'El backup está vacío.'}
   $hash=(Get-FileHash -LiteralPath $archivo -Algorithm SHA256).Hash
   $temporal=$destino+'.tmp';Copy-Item -LiteralPath $archivo -Destination $temporal
   if((Get-FileHash -LiteralPath $temporal -Algorithm SHA256).Hash -ne $hash){throw 'La copia externa no coincide con el backup local.'}
   Move-Item -LiteralPath $temporal -Destination $destino
   $manifest=[ordered]@{Version=1;Base=$base.Nombre;Instancia=$servidor.Rows[0].Nombre;Tipo=$tipoReal;Creado=[datetime]::UtcNow.ToString('o');Guid=[string]$datos.Rows[0].Guid;BaseGuid=if($tipoReal -eq 'DIFF'){[string]$datos.Rows[0].BaseGuid}else{$null};Bytes=$info.Length;SHA256=$hash}
   $json=$manifest | ConvertTo-Json
   Set-Content -LiteralPath ($archivo+'.json') -Value $json -Encoding UTF8
   Set-Content -LiteralPath ($destino+'.json') -Value $json -Encoding UTF8
   Limpiar-Backups $carpeta $base.Nombre $DiasRetencion $servidor.Rows[0].Nombre
   Limpiar-Backups $copiaCarpeta $base.Nombre $DiasRetencionExterna $servidor.Rows[0].Nombre
   Registro ('OK '+$base.Nombre+' · '+$tipoReal+' · '+[math]::Round($info.Length/1MB,2)+' MB')
   $resultados+=[pscustomobject]@{Base=$base.Nombre;Tipo=$tipoReal;Estado='OK';Archivo=$archivo}
  }catch{$codigo=1;Registro ('ERROR '+$base.Nombre+': '+$_.Exception.Message);$resultados+=[pscustomobject]@{Base=$base.Nombre;Tipo=$Tipo;Estado='ERROR';Archivo=$_.Exception.Message}}
 }
 $resultados | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $logs ('resultado_'+(Get-Date -Format 'yyyyMMdd_HHmmss')+'.json')) -Encoding UTF8
 Registro ('Finalizado. Bases correctas: '+@($resultados | Where-Object Estado -eq 'OK').Count+'; con error: '+@($resultados | Where-Object Estado -eq 'ERROR').Count)
}catch{$codigo=1;Registro ('ERROR GENERAL: '+$_.Exception.Message)}finally{if($conexion){$conexion.Dispose()}}
exit $codigo
