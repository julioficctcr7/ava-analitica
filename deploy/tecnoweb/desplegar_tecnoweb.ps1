# desplegar_tecnoweb.ps1 - Empaqueta el Proyecto 2 y lo instala en el servidor de la materia.
#
#   Sitio:  https://www.tecnoweb.org.bo/inf513/grupo11sa/proyecto2
#   BD:     db.tecnoweb.org.bo / db_grupo11sa / esquema proyecto2
#
# Uso (PowerShell, desde cualquier carpeta):
#   powershell -ExecutionPolicy Bypass -File deploy\tecnoweb\desplegar_tecnoweb.ps1
#   powershell -ExecutionPolicy Bypass -File deploy\tecnoweb\desplegar_tecnoweb.ps1 -SoloPaquete   # solo arma el .tar.gz
#   powershell -ExecutionPolicy Bypass -File deploy\tecnoweb\desplegar_tecnoweb.ps1 -UsarPaquete   # sube el .tar.gz ya armado
#   powershell -ExecutionPolicy Bypass -File deploy\tecnoweb\desplegar_tecnoweb.ps1 -SoloPermisos  # solo permisos (ACL) y verificacion
#   powershell -ExecutionPolicy Bypass -File deploy\tecnoweb\desplegar_tecnoweb.ps1 -SoloVerificar # pruebas en el servidor (sitio, API, BD, Moodle)
# Ejecutelo en una terminal donde ssh pueda leer el teclado (PowerShell o la Terminal de la app abierta por usted).
#
# Pasos: 1) compila React (npm run build)  2) copia el proyecto sin node_modules, .git ni .env
#        3) instala vendor/ de produccion (composer --no-dev)  4) arma proyecto2_paquete.tar.gz
#        5) lo sube por scp con instalar_tecnoweb.sh  6) ejecuta la instalacion por ssh
# La contrasena SSH de grupo11sa se escribe dos veces (scp y ssh) y la de PostgreSQL una vez
# (solo en la primera instalacion). Ninguna contrasena se guarda en estos scripts.
param(
    [string]$Servidor = 'grupo11sa@www.tecnoweb.org.bo',
    [switch]$SoloPaquete,
    [switch]$SinBuild,
    [switch]$UsarPaquete,  # sube e instala el proyecto2_paquete.tar.gz ya armado (no compila ni ejecuta composer)
    [switch]$SoloPermisos, # no reinstala: solo vuelve a aplicar los permisos (ACL) y verifica el sitio
    [switch]$SoloVerificar # no reinstala: pruebas del sitio, la API, la BD y la sincronizacion con Moodle
)
$ErrorActionPreference = 'Stop'
$raiz = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
$aqui = $PSScriptRoot
$tmp = Join-Path $env:TEMP 'dedte_proyecto2_paquete'
$paquete = Join-Path $aqui 'proyecto2_paquete.tar.gz'

function Paso($t) { Write-Host "`n== $t ==" -ForegroundColor Cyan }

if ($SoloVerificar) {
    Paso "Subir el instalador ($Servidor) - escriba la contrasena SSH"
    & scp (Join-Path $aqui 'instalar_tecnoweb.sh') "${Servidor}:~/"
    if ($LASTEXITCODE -ne 0) { throw 'Fallo scp' }
    Paso 'Pruebas en el servidor - escriba la contrasena SSH'
    & ssh -t $Servidor 'bash ~/instalar_tecnoweb.sh --solo-verificar'
    return
}

if ($SoloPermisos) {
    Paso "Subir el instalador ($Servidor) - escriba la contrasena SSH"
    & scp (Join-Path $aqui 'instalar_tecnoweb.sh') "${Servidor}:~/"
    if ($LASTEXITCODE -ne 0) { throw 'Fallo scp' }
    Paso 'Aplicar permisos y verificar - escriba la contrasena SSH'
    & ssh -t $Servidor 'bash ~/instalar_tecnoweb.sh --solo-permisos'
    if ($LASTEXITCODE -ne 0) { throw 'No se pudieron aplicar los permisos (vea los mensajes de arriba)' }
    return
}

if ($UsarPaquete) {
    if (-not (Test-Path $paquete)) { throw "No existe $paquete; ejecute el script sin -UsarPaquete" }
    '{0} ({1:N1} MB, armado el {2})' -f $paquete, ((Get-Item $paquete).Length / 1MB), (Get-Item $paquete).LastWriteTime | Write-Host
} else {
    Paso '1. Compilar el frontend React (Vite)'
    if (-not $SinBuild) {
        Push-Location $raiz
        try { & npm.cmd run build; if ($LASTEXITCODE -ne 0) { throw 'Fallo npm run build' } } finally { Pop-Location }
    }
    if (-not (Test-Path (Join-Path $raiz 'public\build\manifest.json'))) { throw 'No existe public\build\manifest.json' }

    Paso '2. Copiar el proyecto a una carpeta temporal'
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
    $excluirDirs = @('node_modules', 'vendor', '.git', '.github', 'deploy', '.idea', '.vscode') | ForEach-Object { Join-Path $raiz $_ }
    & robocopy $raiz $tmp /E /NFL /NDL /NJH /NJS /NP /XD $excluirDirs /XF '.env' 'database.sqlite' '*.log' '.phpunit.result.cache' | Out-Null
    if ($LASTEXITCODE -ge 8) { throw "robocopy fallo ($LASTEXITCODE)" }
    # Sin caches ni sesiones de la maquina de desarrollo
    foreach ($d in 'storage\framework\cache\data', 'storage\framework\sessions', 'storage\framework\views', 'storage\logs') {
        $p = Join-Path $tmp $d
        if (Test-Path $p) { Get-ChildItem $p -Force | Where-Object { $_.Name -ne '.gitignore' } | Remove-Item -Recurse -Force }
    }
    Get-ChildItem (Join-Path $tmp 'bootstrap\cache') -Filter '*.php' -ErrorAction SilentlyContinue | Remove-Item -Force

    Paso '3. Dependencias PHP de produccion (composer --no-dev)'
    & composer install --working-dir $tmp --no-dev --optimize-autoloader --no-interaction --no-progress
    if ($LASTEXITCODE -ne 0) { throw 'Fallo composer install' }
    Get-ChildItem (Join-Path $tmp 'bootstrap\cache') -Filter '*.php' -ErrorAction SilentlyContinue | Remove-Item -Force

    Paso '4. Armar el paquete'
    if (Test-Path $paquete) { Remove-Item $paquete -Force }
    & tar -czf $paquete -C $tmp .
    if ($LASTEXITCODE -ne 0) { throw 'Fallo tar' }
    Remove-Item $tmp -Recurse -Force
    '{0} ({1:N1} MB)' -f $paquete, ((Get-Item $paquete).Length / 1MB) | Write-Host
}
if ($SoloPaquete) { return }

Paso "5. Subir al servidor ($Servidor) - escriba la contrasena SSH"
& scp $paquete (Join-Path $aqui 'instalar_tecnoweb.sh') "${Servidor}:~/"
if ($LASTEXITCODE -ne 0) { throw 'Fallo scp' }

Paso '6. Instalar en el servidor - escriba la contrasena SSH (y la de PostgreSQL si es la primera vez)'
& ssh -t $Servidor 'bash ~/instalar_tecnoweb.sh ~/proyecto2_paquete.tar.gz'
if ($LASTEXITCODE -ne 0) { throw 'La instalacion en el servidor fallo (vea los mensajes de arriba)' }
Write-Host "`nListo: https://www.tecnoweb.org.bo/inf513/grupo11sa/proyecto2" -ForegroundColor Green
