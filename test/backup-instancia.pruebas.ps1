$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '..\scripts\backup-instancia.funciones.ps1')
function Afirmar([bool]$Condicion,[string]$Mensaje){if(-not $Condicion){throw $Mensaje}}
Afirmar ((Tipo-BackupBase 'FULL' 1 $false) -eq 'FULL') 'master debe tener FULL'
Afirmar ((Tipo-BackupBase 'DIFF' 1 $true) -eq 'OMITIR') 'master no admite DIFF en este plan'
Afirmar ((Tipo-BackupBase 'FULL' 2 $false) -eq 'OMITIR') 'tempdb debe excluirse'
Afirmar ((Tipo-BackupBase 'DIFF' 7 $false) -eq 'FULL') 'Una base nueva requiere FULL'
Afirmar ((Tipo-BackupBase 'DIFF' 7 $true) -eq 'DIFF') 'La base con FULL propio admite DIFF'
Afirmar ((Nombre-CarpetaBase 'FC_VERSATO_APP') -eq 'FC_VERSATO_APP') 'Conservar nombres legibles'
Afirmar ((Nombre-CarpetaBase '..\otra') -match '^base_[A-F0-9]{24}$') 'No permitir traversal por nombre de base'
Afirmar ((Nombre-CarpetaBase 'CON') -match '^base_') 'Evitar nombres reservados de Windows'
$limite=[datetime]'2026-11-15T00:00:00Z'
$copias=@(
 [pscustomobject]@{Fecha=[datetime]'2026-11-01';Datos=@{Tipo='FULL';Guid='a';BaseGuid=$null}},
 [pscustomobject]@{Fecha=[datetime]'2026-11-02';Datos=@{Tipo='FULL';Guid='b';BaseGuid=$null}},
 [pscustomobject]@{Fecha=[datetime]'2026-11-20';Datos=@{Tipo='FULL';Guid='c';BaseGuid=$null}},
 [pscustomobject]@{Fecha=[datetime]'2026-11-16';Datos=@{Tipo='DIFF';Guid='d';BaseGuid='a'}},
 [pscustomobject]@{Fecha=[datetime]'2026-11-03';Datos=@{Tipo='DIFF';Guid='e';BaseGuid='b'}}
)
$borrar=@(Plan-Retencion $copias $limite | ForEach-Object {$_.Datos.Guid})
Afirmar ($borrar.Count -eq 2 -and 'b' -in $borrar -and 'e' -in $borrar) 'No borrar FULL necesario para un diferencial retenido'
$sinBase=@($copias | Where-Object {$_.Datos.Guid -ne 'a'})
Afirmar (@(Plan-Retencion $sinBase $limite).Count -eq 0) 'Sin metadatos completos no se debe purgar'
Afirmar (@(Plan-Retencion @() $limite).Count -eq 0) 'La retencion vacia no debe fallar'
Write-Output 'Plan FULL/DIFF, nombres seguros y retencion de dependencias: OK'
