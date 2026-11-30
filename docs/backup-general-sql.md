# Backup de todas las bases con las tareas existentes

Se amplía el proceso de App Productos. `backup-productos-app.ps1` continúa siendo la entrada de las cuatro tareas de `\ProductosApp\`, pero, sin indicar `-BaseDatos`, delega en `backup-instancia-sql.ps1` y descubre las bases de la instancia en cada ejecución.

## Alcance y horarios

- FULL a las 02:00: bases de usuario online y bases `master`, `model`, `msdb`.
- DIFF a las 08:00, 14:00 y 20:00: bases de usuario online.
- `tempdb` no se respalda. Los snapshots y las bases que no están ONLINE se registran como omitidos.
- Las nuevas bases se incluyen automáticamente. Si se solicita DIFF y no existe un FULL propio utilizable en ambos destinos, se genera primero un FULL para esa base.
- Los horarios son los del servidor Windows, igual que las tareas existentes. Comprobar `Get-TimeZone`.

Se reutilizan los nombres, horarios y carpeta de tareas; no se crea un segundo plan paralelo. Si las tareas actuales llaman al script estándar sin `-BaseDatos`, basta actualizar los archivos. Si alguna tarea fue personalizada, verificar su acción antes de actualizarla con el instalador.

## Puesta en marcha en el servidor SQL

1. Actualizar **C:\productos-app**, no la app de Facturas, con el procedimiento habitual de App Productos.
2. Revisar el inventario, sin generar archivos ni backups:

   ```powershell
   cd C:\productos-app
   .\scripts\backup-instancia-sql.ps1 -SoloInventario
   Get-ScheduledTask -TaskPath '\ProductosApp\' |
       Where-Object TaskName -Like 'Backup SQL *' |
       Select-Object TaskName, State
   ```

3. La cuenta Windows de las tareas debe ser `sysadmin` en **esa instancia SQL**, tener escritura en los destinos y acceso al recurso de red. Se utiliza autenticación integrada; no se copia la contraseña SQL de ninguna app. La cuenta del servicio SQL necesita escritura en la carpeta local. Ejecutar en la misma máquina que aloja SQL. Para otra instancia usar `-Instancia`; las tareas instaladas actualmente usan `.\SQLEXPRESS`.
4. Ejecutar un primer FULL manual y revisar que todas las bases terminen OK:

   ```powershell
   .\scripts\backup-productos-app.ps1 -Tipo FULL
   ```

   Este comando crea backups reales y copias de red. El archivo de log está en `C:\SQLBackups\logs\instancia_AAAAMMDD.log`; también se escribe un resumen JSON por ejecución. Un fallo en una base no impide intentar las demás y el proceso devuelve código 1 si hubo errores.
5. Si ya están instaladas las cuatro tareas, conservan su programación. Solo si hay que reinstalarlas o actualizar su configuración:

   ```powershell
   .\scripts\instalar-tareas-backup-sql.ps1
   ```

   Solicita las credenciales Windows y actualiza las mismas cuatro tareas. El límite nuevo es de seis horas y se evita iniciar dos copias simultáneas. El bloqueo SQL evita el solapamiento incluso entre tareas distintas.

## Destinos y retención

Por defecto, se guarda cada base en `C:\SQLBackups\NOMBRE_BASE`. La copia externa conserva el recurso ya utilizado por App Productos: `\\192.168.106.79\sistemas_otros\Bckp_APP_PRODUCTOS\NOMBRE_BASE`. No se cambia ni se crea un recurso compartido nuevo. Nombres de base incompatibles con Windows se convierten en un identificador seguro.

Cada backup tiene nombre único, manifiesto JSON con GUID del backup, FULL de referencia, tamaño y SHA256. Se ejecuta `RESTORE VERIFYONLY WITH CHECKSUM`; después se copia a un archivo temporal en la red, se compara SHA256 y se publica con su nombre definitivo. Esto verifica el archivo, pero no sustituye una prueba periódica de restauración en una instancia aparte.

La retención es de 14 días local y 30 días externa. Solo se eliminan archivos gestionados por este proceso con un manifiesto válido. Se conserva el FULL necesario para cada DIFF retenido y el FULL más reciente. Si faltan metadatos de una cadena, no se purga esa carpeta. Los backups anteriores sin manifiesto, incluidos los antiguos de PRODUCTOS_APP, se conservan para revisión manual.

Si otro proceso crea un FULL y cambia la base de los diferenciales, se detecta el GUID y se crea un FULL propio antes de seguir. No se altera el modelo de recuperación de las bases. En bases con recuperación FULL/BULK_LOGGED, este plan no sustituye los backups de log requeridos para recuperación a un instante y mantenimiento del log.

El comando histórico `-BaseDatos PRODUCTOS_APP` continúa disponible para respaldar una sola base con el flujo anterior. La ampliación general usa por defecto `-BaseDatos '*'` y debe ser el flujo de las tareas comunes.

Este plan respalda bases SQL. Las imágenes, Excels originales y archivos `.env` que estén fuera de SQL necesitan su copia de archivos aparte.

Referencias: [Microsoft: programación en SQL Express](https://learn.microsoft.com/en-us/troubleshoot/sql/admin/schedule-automate-backup-database), [bases del sistema](https://learn.microsoft.com/en-us/sql/relational-databases/backup-restore/back-up-and-restore-of-system-databases-sql-server), [GUID base de diferenciales](https://learn.microsoft.com/en-us/sql/relational-databases/system-catalog-views/sys-master-files-transact-sql).
