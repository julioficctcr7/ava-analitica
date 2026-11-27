<?php

namespace App\Console\Commands;

use App\Services\MoodleSyncService;
use Illuminate\Console\Command;
use Illuminate\Support\Facades\DB;

/**
 * Sincroniza desde la consola los entornos Moodle activos con token.
 * Sirve para la tarea programada (tiempo real) y para verificar la integracion en el servidor:
 *   php artisan dedte:sincronizar            (todos los entornos activos con token)
 *   php artisan dedte:sincronizar --entorno=MOODLE-PRUEBA
 */
class SincronizarMoodle extends Command
{
    protected $signature = 'dedte:sincronizar {--entorno= : Codigo del entorno a sincronizar}';

    protected $description = 'Sincroniza aulas, notas, actividades y avance de estudiantes desde Moodle (Web Services REST)';

    public function handle(MoodleSyncService $moodle): int
    {
        $q = DB::table('entornos_moodle')->whereNotNull('ws_token')->where('ws_token', '!=', '');
        if ($codigo = $this->option('entorno')) {
            $q->where('codigo', $codigo);
        } else {
            $q->where('estado_conexion', 'ACTIVO');
        }
        $entornos = $q->get();
        if ($entornos->isEmpty()) {
            $this->warn('No hay entornos Moodle activos con token configurado.');
            return self::SUCCESS;
        }

        $errores = 0;
        foreach ($entornos as $ent) {
            try {
                $r = $moodle->syncEntorno($ent);
                $this->info("{$ent->codigo}: {$r['message']}");
                foreach ($r['cursos'] as $c) {
                    $this->line(sprintf(
                        '  [%s] %s-%s · %s · %s · %d insc · %d aprob · REP_0 %d · %d en riesgo · %d actividades · %s',
                        $c['gestion'], $c['sigla'], $c['grupo'], $c['facultad'], $c['estado_apertura'],
                        $c['inscritos'], $c['aprobados'], $c['rep_cero'], $c['estudiantes_riesgo'], $c['actividades'], $c['verificacion']
                    ));
                }
                foreach ($r['avisos'] as $aviso) {
                    $this->warn("  Aviso: {$aviso}");
                }
                DB::table('bitacora_auditoria')->insert([
                    'usuario_id' => null, 'accion' => 'SYNC_MOODLE_CONSOLA', 'metodo' => 'CLI',
                    'detalle' => mb_substr("{$ent->codigo}: {$r['message']}", 0, 255),
                    'ip' => '127.0.0.1', 'recurso' => 'artisan dedte:sincronizar', 'exito' => true,
                    'created_at' => now(), 'updated_at' => now(),
                ]);
            } catch (\Throwable $e) {
                $errores++;
                $this->error("{$ent->codigo}: {$e->getMessage()}");
            }
        }

        return $errores > 0 ? self::FAILURE : self::SUCCESS;
    }
}
