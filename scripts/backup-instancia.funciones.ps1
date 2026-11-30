function Cadena-ConexionBackup([string]$Instancia) {
 $cs=New-Object Data.SqlClient.SqlConnectionStringBuilder
 # PowerShell adapta este objeto como diccionario: usar las claves SQL reales.
 $cs['Data Source']=$Instancia
 $cs['Initial Catalog']='master'
 $cs['Integrated Security']=$true
 $cs['TrustServerCertificate']=$true
 $cs['Connect Timeout']=15
 $cs['Application Name']='Backup general App Productos'
 return $cs.get_ConnectionString()
}
function Nombre-CarpetaBase([string]$Nombre) {
 if($Nombre -match '^[A-Za-z0-9_-]{1,100}$' -and $Nombre -notmatch '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$'){return $Nombre}
 $sha=[Security.Cryptography.SHA256]::Create()
 try{return 'base_'+([BitConverter]::ToString($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($Nombre)))).Replace('-','').Substring(0,24)}finally{$sha.Dispose()}
}
function Tipo-BackupBase([string]$Tipo,[int]$Id,[bool]$TieneBase) {
 if($Id -eq 2){return 'OMITIR'}
 if($Id -le 4){if($Tipo -eq 'FULL'){return 'FULL'};return 'OMITIR'}
 if($Tipo -eq 'DIFF' -and $TieneBase){return 'DIFF'}
 return 'FULL'
}
function Manifiestos-Backup([string]$Carpeta,[string]$Base,[string]$Instancia='') {
 foreach($f in Get-ChildItem -LiteralPath $Carpeta -Filter '*.bak.json' -File){
  try{$m=Get-Content -LiteralPath $f.FullName -Raw | ConvertFrom-Json
   if(($Instancia -and $m.Instancia -ne $Instancia) -or $m.Version -ne 1 -or $m.Base -ne $Base -or $m.Tipo -notin @('FULL','DIFF') -or $f.Name -notmatch '_(FULL|DIFF)_\d{8}_\d{6}_[a-f0-9]{32}\.bak\.json$'){continue}
   [pscustomobject]@{Datos=$m;Manifiesto=$f.FullName;Archivo=$f.FullName.Substring(0,$f.FullName.Length-5);Fecha=[datetime]::Parse($m.Creado).ToUniversalTime()}
  }catch{Write-Warning "Manifiesto no utilizable: $($f.Name). Se conserva."}
 }
}
function Plan-Retencion($Copias,[datetime]$Limite) {
 $copiasLista=@($Copias);$fulls=@($copiasLista | Where-Object {$_.Datos.Tipo -eq 'FULL'} | Sort-Object Fecha -Descending)
 $retener=@($copiasLista | Where-Object {$_.Fecha -ge $Limite})
 $protegidos=@($retener | Where-Object {$_.Datos.Tipo -eq 'DIFF'} | ForEach-Object {$_.Datos.BaseGuid})
 if($fulls.Count){$protegidos+= $fulls[0].Datos.Guid}
 # Si faltan metadatos de alguna base diferencial retenida, no purgar esta carpeta.
 foreach($guid in @($protegidos | Select-Object -Unique)){if(-not @($fulls | Where-Object {$_.Datos.Guid -eq $guid}).Count){return}}
 $copiasLista | Where-Object {$_.Fecha -lt $Limite -and ($_.Datos.Tipo -ne 'FULL' -or $_.Datos.Guid -notin $protegidos)} | Sort-Object @{Expression={if($_.Datos.Tipo -eq 'DIFF'){0}else{1}}},Fecha
}
function Limpiar-Backups([string]$Carpeta,[string]$Base,[int]$Dias,[string]$Instancia='') {
 $raiz=[IO.Path]::GetFullPath($Carpeta).TrimEnd('\')+'\'
 foreach($m in @(Plan-Retencion @(Manifiestos-Backup $Carpeta $Base $Instancia) ([datetime]::UtcNow.AddDays(-$Dias)))){
  foreach($ruta in @($m.Archivo,$m.Manifiesto)){
   $absoluta=[IO.Path]::GetFullPath($ruta)
   if(-not $absoluta.StartsWith($raiz,[StringComparison]::OrdinalIgnoreCase) -or [IO.Path]::GetDirectoryName($absoluta).TrimEnd('\') -ne $raiz.TrimEnd('\')){throw 'Ruta de retención fuera de la carpeta de backups.'}
   if(Test-Path -LiteralPath $absoluta){$item=Get-Item -LiteralPath $absoluta;if($item.Attributes -band [IO.FileAttributes]::ReparsePoint){throw 'Se encontró un enlace en la retención.'};Remove-Item -LiteralPath $absoluta -Force}
  }
 }
}
