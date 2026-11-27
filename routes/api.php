<?php

use App\Http\Controllers\Api\AuthController;
use App\Http\Controllers\Api\DedteController;
use App\Http\Controllers\Api\PagosController;
use Illuminate\Support\Facades\Route;

// Rutas públicas (con límite de peticiones)
Route::post('/auth/login', [AuthController::class, 'login'])->middleware('throttle:login');
Route::post('/visitas/registrar', [DedteController::class, 'registrarVisita'])->middleware('throttle:visitas');

// Rutas protegidas por API Token + Matriz RBAC
Route::middleware('api.auth')->group(function () {
    Route::get('/auth/me', [AuthController::class, 'me']);
    Route::post('/auth/logout', [AuthController::class, 'logout']);
    Route::get('/buscar', [DedteController::class, 'busquedaGlobal']);

    // CU6 & CU8: Dashboard y Estadísticas
    Route::get('/dashboard', [DedteController::class, 'dashboard'])->middleware('permiso:dashboard.ver');
    // La sincronización escribe en la BD: requiere permiso de edición de entornos, no solo de lectura del dashboard
    Route::post('/sync-moodle-activos', [DedteController::class, 'syncMoodleActivos'])->middleware('permiso:entornos.editar');

    // CU2: Entornos Moodle
    Route::get('/entornos', [DedteController::class, 'entornosIndex'])->middleware('permiso:entornos.ver');
    Route::post('/entornos', [DedteController::class, 'entornosStore'])->middleware('permiso:entornos.editar');
    Route::put('/entornos/{id}', [DedteController::class, 'entornosUpdate'])->middleware('permiso:entornos.editar');
    Route::delete('/entornos/{id}', [DedteController::class, 'entornosDestroy'])->middleware('permiso:entornos.editar');
    Route::post('/entornos/{id}/test-moodle', [DedteController::class, 'entornosTestMoodle'])->middleware('permiso:entornos.editar');
    Route::post('/entornos/{id}/sync-moodle', [DedteController::class, 'entornosSyncMoodle'])->middleware('permiso:entornos.editar');

    // CU3: Apertura e Infraestructura
    Route::get('/apertura', [DedteController::class, 'aperturaIndex'])->middleware('permiso:apertura.ver');
    Route::get('/docentes', [DedteController::class, 'docentesIndex'])->middleware('permiso:apertura.editar');
    Route::post('/apertura', [DedteController::class, 'aperturaStore'])->middleware('permiso:apertura.editar');
    Route::put('/apertura/{id}', [DedteController::class, 'aperturaUpdate'])->middleware('permiso:apertura.editar');
    Route::delete('/apertura/{id}', [DedteController::class, 'aperturaDestroy'])->middleware('permiso:apertura.editar');

    // CU4: Monitoreo Académico
    Route::get('/monitoreo', [DedteController::class, 'monitoreoIndex'])->middleware('permiso:monitoreo.ver');
    Route::post('/monitoreo', [DedteController::class, 'monitoreoStore'])->middleware('permiso:monitoreo.editar');
    Route::put('/monitoreo/{id}', [DedteController::class, 'monitoreoUpdate'])->middleware('permiso:monitoreo.editar');
    Route::delete('/monitoreo/{id}', [DedteController::class, 'monitoreoDestroy'])->middleware('permiso:monitoreo.editar');
    // Seguimiento del aprendizaje por estudiante (lista de cotejo); el DOCENTE solo ve sus aulas
    Route::get('/aulas/{id}/seguimiento', [DedteController::class, 'seguimientoAula'])->middleware('permiso:monitoreo.ver');

    // CU5: Deserción y Semáforos
    Route::get('/riesgo', [DedteController::class, 'riesgoIndex'])->middleware('permiso:riesgo.ver');
    Route::post('/riesgo', [DedteController::class, 'riesgoStore'])->middleware('permiso:riesgo.editar');
    Route::put('/riesgo/{id}', [DedteController::class, 'riesgoUpdate'])->middleware('permiso:riesgo.editar');
    Route::delete('/riesgo/{id}', [DedteController::class, 'riesgoDestroy'])->middleware('permiso:riesgo.editar');

    // CU7: Históricos Semestrales
    Route::get('/historicos', [DedteController::class, 'historicosIndex'])->middleware('permiso:historicos.ver');

    // Auditoría y Bitácora
    Route::get('/bitacora', [DedteController::class, 'bitacoraIndex'])->middleware('permiso:bitacora.ver');

    // CU1: Administración (Usuarios, Roles/RBAC y Parámetros)
    Route::get('/admin', [DedteController::class, 'adminData'])->middleware('permiso:admin.gestionar');
    Route::post('/admin/usuarios', [DedteController::class, 'usuarioStore'])->middleware('permiso:admin.gestionar');
    Route::put('/admin/usuarios/{id}', [DedteController::class, 'usuarioUpdate'])->middleware('permiso:admin.gestionar');
    Route::delete('/admin/usuarios/{id}', [DedteController::class, 'usuarioDestroy'])->middleware('permiso:admin.gestionar');
    Route::post('/admin/roles', [DedteController::class, 'rolStore'])->middleware('permiso:admin.gestionar');
    Route::put('/admin/roles/{id}', [DedteController::class, 'rolUpdate'])->middleware('permiso:admin.gestionar');
    Route::delete('/admin/roles/{id}', [DedteController::class, 'rolDestroy'])->middleware('permiso:admin.gestionar');
    Route::put('/admin/parametros/{id}', [DedteController::class, 'parametroUpdate'])->middleware('permiso:admin.gestionar');

    // Requisito #10: Módulo de Pagos Electrónicos
    Route::get('/pagos', [PagosController::class, 'index'])->middleware('permiso:pagos.gestionar');
    Route::post('/pagos/metodos', [PagosController::class, 'storeMetodo'])->middleware('permiso:pagos.gestionar');
    Route::post('/pagos/planes', [PagosController::class, 'storePlan'])->middleware('permiso:pagos.gestionar');
    Route::post('/pagos/transacciones', [PagosController::class, 'pagar'])->middleware('permiso:pagos.gestionar');
});
