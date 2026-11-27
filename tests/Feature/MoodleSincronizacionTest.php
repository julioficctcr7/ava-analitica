<?php

namespace Tests\Feature;

use App\Services\MoodleSyncService;
use Database\Seeders\DedteSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\Request as HttpRequest;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

/**
 * Sincronizacion con un Moodle simulado que usa las convenciones reales de la UAGRM
 * (relevamiento DEDTE): nombre corto "[2-2026] DER100-DV", categorias Facultad -> Carrera "157-1 Derecho (FCJPSRRII)",
 * formato mosaico, carpeta pedagogica, evaluacion diagnostica (minimo 80) y retos.
 */
class MoodleSincronizacionTest extends TestCase
{
    use RefreshDatabase;

    private int $entornoId;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DedteSeeder::class);
        $this->entornoId = DB::table('entornos_moodle')->insertGetId([
            'codigo' => 'MOODLE-PRUEBA', 'nombre' => 'MOODLE-TEST', 'tipo' => 'VIRTUAL', 'url_base' => 'https://moodle.prueba.test',
            'ws_token' => 'token-de-prueba', 'version_moodle' => '5.1', 'estado_conexion' => 'ACTIVO',
            'ultima_sinc' => now(), 'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->fakeMoodle();
    }

    private function fakeMoodle(): void
    {
        $ahora = time();
        $dia = 86400;
        $usuario = fn ($id, $rol, $ultimo, $email = null) => [
            'id' => $id, 'fullname' => "Usuario {$id}", 'username' => "u{$id}", 'email' => $email ?? "u{$id}@uagrm.edu.bo",
            'roles' => [['shortname' => $rol]], 'lastcourseaccess' => $ultimo,
        ];
        $nota = fn ($uid, array $items) => ['userid' => $uid, 'gradeitems' => $items];
        $item = fn ($tipo, $raw, $cmid = null, $modulo = null, $nombre = '') => [
            'itemtype' => $tipo, 'itemmodule' => $modulo, 'cmid' => $cmid, 'itemname' => $nombre, 'graderaw' => $raw, 'grademax' => 100,
        ];

        $datos = [
            'core_webservice_get_site_info' => ['sitename' => 'UAGRM - Entorno de Pruebas DEDTE', 'release' => '5.1.3+ (Build: 20260220)', 'functions' => []],
            'core_course_get_categories' => [
                ['id' => 5, 'name' => 'Facultad de Ciencias Jurídicas (FCJPSRRII)', 'parent' => 0],
                ['id' => 9, 'name' => '157-1 Derecho (FCJPSRRII)', 'parent' => 5],
            ],
            'core_course_get_courses' => [
                ['id' => 1, 'shortname' => 'UAGRM-TEST', 'fullname' => 'Portada', 'format' => 'site'],
                ['id' => 110, 'shortname' => '[2-2026] DER100-DV', 'fullname' => '[2-2026] INTRODUCCION AL DERECHO - DV',
                    'categoryid' => 9, 'format' => 'tiles', 'visible' => 1, 'startdate' => $ahora - 30 * $dia],
                ['id' => 111, 'shortname' => '[2-2026] INF110-SA', 'fullname' => '[2-2026] INTRODUCCION A LA INFORMATICA - SA',
                    'categoryid' => 77, 'format' => 'topics', 'visible' => 1, 'startdate' => $ahora - 30 * $dia],
            ],
            'core_enrol_get_enrolled_users' => [
                110 => [
                    $usuario(10, 'editingteacher', $ahora - 3 * $dia, 'docente@dedte.uagrm.edu.bo'),
                    $usuario(21, 'student', $ahora - 1 * $dia),
                    $usuario(22, 'student', $ahora - 20 * $dia),
                    $usuario(23, 'student', 0),
                    $usuario(24, 'student', $ahora - 2 * $dia),
                ],
                111 => [
                    $usuario(11, 'editingteacher', $ahora - 30 * $dia),
                    $usuario(31, 'student', $ahora - 1 * $dia),
                    $usuario(32, 'student', $ahora - 1 * $dia),
                ],
            ],
            'core_course_get_contents' => [
                110 => [['name' => 'Inicio', 'modules' => [
                    ['id' => 500, 'name' => 'Avisos', 'modname' => 'label', 'completion' => 0],
                    ['id' => 501, 'name' => 'Carpeta pedagógica', 'modname' => 'book', 'completion' => 1],
                    ['id' => 502, 'name' => 'Evaluación de conocimientos previos', 'modname' => 'quiz', 'completion' => 2],
                    ['id' => 503, 'name' => 'Reto 1', 'modname' => 'assign', 'completion' => 1],
                ]]],
                111 => [['name' => 'Unidad 1', 'modules' => [
                    ['id' => 601, 'name' => 'Tarea 1', 'modname' => 'assign', 'completion' => 1],
                ]]],
            ],
            'gradereport_user_get_grade_items' => [
                110 => ['usergrades' => [
                    $nota(21, [$item('course', 80), $item('mod', 90, 502, 'quiz', 'Evaluación de conocimientos previos')]),
                    $nota(22, [$item('course', 0)]),
                    $nota(24, [$item('course', 45), $item('mod', 60, 502, 'quiz', 'Evaluación de conocimientos previos')]),
                ]],
                111 => ['usergrades' => [
                    $nota(31, [$item('course', 60)]),
                    $nota(32, [$item('course', 70)]),
                ]],
            ],
            'core_completion_get_activities_completion_status' => [
                21 => [501 => 1, 502 => 2, 503 => 1],
                24 => [501 => 1],
            ],
        ];

        Http::fake(function (HttpRequest $request) use ($datos) {
            $p = $request->data();
            $fn = $p['wsfunction'] ?? '';
            $curso = (int) ($p['courseid'] ?? 0);
            $resp = match ($fn) {
                'core_enrol_get_enrolled_users', 'core_course_get_contents', 'gradereport_user_get_grade_items' => $datos[$fn][$curso] ?? [],
                'core_completion_get_activities_completion_status' => ['statuses' => collect($datos[$fn][(int) ($p['userid'] ?? 0)] ?? [])
                    ->map(fn ($estado, $cmid) => ['cmid' => $cmid, 'state' => $estado, 'tracking' => 1])->values()->all()],
                default => $datos[$fn] ?? ['exception' => 'moodle_exception', 'errorcode' => 'invalidfunction', 'message' => 'Función no simulada'],
            };
            return Http::response($resp, 200);
        });
    }

    private function token(string $email): string
    {
        return $this->postJson('/api/auth/login', ['email' => $email, 'password' => '12345678'])->assertStatus(200)->json('token');
    }

    private function sincronizar(): array
    {
        return $this->withHeader('Authorization', 'Bearer ' . $this->token('admin@dedte.uagrm.edu.bo'))
            ->postJson("/api/entornos/{$this->entornoId}/sync-moodle")->assertStatus(200)->json();
    }

    public function test_interpreta_nombres_reales_de_la_uagrm(): void
    {
        $c = MoodleSyncService::parsearCurso('[1-2026] DER100-DV', '[1-2026] INTRODUCCION AL DERECHO - DV', '2026-2');
        $this->assertSame(['gestion' => '2026-1', 'sigla' => 'DER100', 'grupo' => 'DV', 'materia' => 'INTRODUCCION AL DERECHO'], $c);

        $c = MoodleSyncService::parsearCurso('INF513-SA', 'Tecnología Web', '2026-2');
        $this->assertSame(['2026-2', 'INF513', 'SA'], [$c['gestion'], $c['sigla'], $c['grupo']]);

        $c = MoodleSyncService::parsearCurso('GUIAE-DV', '[DERECHO] Guía estudiantil', '2026-2');
        $this->assertSame(['GUIAE', 'DV', 'Guía estudiantil'], [$c['sigla'], $c['grupo'], $c['materia']]);

        $cats = [5 => ['id' => 5, 'name' => 'Facultad de Ciencias Jurídicas (FCJPSRRII)', 'parent' => 0], 9 => ['id' => 9, 'name' => '157-1 Derecho (FCJPSRRII)', 'parent' => 5]];
        $this->assertSame(['facultad' => 'FCJPSRRII', 'carrera' => '157-1 Derecho (FCJPSRRII)'], MoodleSyncService::parsearCategoria($cats, 9));
    }

    public function test_sincroniza_aula_control_de_apertura_e_indicadores_dedte(): void
    {
        $res = $this->sincronizar();
        $this->assertSame(2, $res['cursos_sinc']);
        $this->assertSame([], $res['avisos']);

        $der = DB::table('aulas_apertura')->where('moodle_course_id', 110)->first();
        $this->assertSame(['2026-2', 'DER100', 'DV', 'INTRODUCCION AL DERECHO', 'FCJPSRRII', '157-1 Derecho (FCJPSRRII)', 'MOODLE', 'APERTURADA'],
            [$der->gestion, $der->sigla, $der->grupo, $der->materia, $der->facultad, $der->carrera, $der->origen, $der->estado_apertura]);
        $this->assertTrue((bool) $der->carpeta_presente);
        $this->assertTrue((bool) $der->formato_mosaico);
        $this->assertSame('Apertura conforme', $der->verificacion);
        // El docente de Moodle tiene cuenta DOCENTE con el mismo correo: se vincula el aula
        $this->assertSame(DB::table('usuarios_dedte')->where('email', 'docente@dedte.uagrm.edu.bo')->value('id'), $der->docente_id);

        // Reporte oficial: 4 inscritos, notas 80 / 0 / 45 / sin nota
        $mon = DB::table('monitoreo_academico')->where('aula_id', $der->id)->first();
        $this->assertSame([4, 1, 2, 1, 1, 1], [(int) $mon->inscritos, (int) $mon->aprobados, (int) $mon->reprobados, (int) $mon->rep_cero, (int) $mon->sin_nota, (int) $mon->segunda_instancia]);
        $this->assertEquals(22.5, (float) $mon->promedio_reprobados);
        $this->assertEquals(45.0, (float) $mon->promedio_reprob_sin_cero);
        $this->assertSame('MOODLE', $mon->origen);

        // Aula sin mosaico ni carpeta y con el docente 30 dias sin ingresar; facultad inferida (categoria desconocida)
        $inf = DB::table('aulas_apertura')->where('moodle_course_id', 111)->first();
        $this->assertSame(['OBSERVADA', 'FICCT'], [$inf->estado_apertura, $inf->facultad]);
        $this->assertStringContainsString('Formato distinto a mosaico', $inf->verificacion);
        $this->assertStringContainsString('Sin carpeta pedagógica', $inf->verificacion);
        $this->assertStringContainsString('Docente sin ingresar hace 30 días', $inf->verificacion);
    }

    public function test_seguimiento_por_estudiante_y_lista_de_cotejo(): void
    {
        $this->sincronizar();
        $der = DB::table('aulas_apertura')->where('moodle_course_id', 110)->value('id');
        $est = DB::table('estudiantes_aula')->where('aula_id', $der)->get()->keyBy('moodle_user_id');

        $this->assertSame('AL_DIA', $est[21]->estado);
        $this->assertEquals(100.0, (float) $est[21]->avance_pct); // 3 de 3 actividades con finalizacion
        $this->assertSame([1, 1], [(int) $est[21]->retos_entregados, (int) $est[21]->retos_total]);
        $this->assertEquals(90.0, (float) $est[21]->nota_diagnostica);
        $this->assertSame('EN_RIESGO', $est[22]->estado);
        $this->assertStringContainsString('Sin ingresar hace 20 días', $est[22]->motivo);
        $this->assertSame('SIN_INGRESO', $est[23]->estado);
        $this->assertSame('EN_RIESGO', $est[24]->estado);
        $this->assertStringContainsString('Diagnóstica 60 < 80', $est[24]->motivo);
        $this->assertSame(3, DB::table('actividades_aula')->where('aula_id', $der)->count()); // la etiqueta "Avisos" no cuenta

        // Admin ve el seguimiento; el docente titular ve su aula pero no la ajena
        $admin = $this->token('admin@dedte.uagrm.edu.bo');
        $r = $this->withHeader('Authorization', "Bearer {$admin}")->getJson("/api/aulas/{$der}/seguimiento")->assertStatus(200)->json();
        $this->assertSame([4, 1, 2, 1], [$r['resumen']['estudiantes'], $r['resumen']['al_dia'], $r['resumen']['en_riesgo'], $r['resumen']['sin_ingreso']]);
        $this->assertSame(1, $r['resumen']['diag_bajo_minimo']);

        $doc = $this->token('docente@dedte.uagrm.edu.bo');
        $this->withHeader('Authorization', "Bearer {$doc}")->getJson("/api/aulas/{$der}/seguimiento")->assertStatus(200);
        $inf = DB::table('aulas_apertura')->where('moodle_course_id', 111)->value('id');
        $this->withHeader('Authorization', "Bearer {$doc}")->getJson("/api/aulas/{$inf}/seguimiento")->assertStatus(403);
    }

    public function test_un_corte_por_dia_y_sin_carga_manual_en_aulas_de_moodle(): void
    {
        $this->sincronizar();
        $this->sincronizar();
        $der = DB::table('aulas_apertura')->where('moodle_course_id', 110)->value('id');
        $this->assertSame(1, DB::table('monitoreo_academico')->where('aula_id', $der)->count());
        $this->assertSame(1, DB::table('evaluacion_riesgo')->where('aula_id', $der)->count());

        // Un corte de otro dia se conserva (historial) y el nuevo corte es el que usa el Centro de Control
        DB::table('monitoreo_academico')->where('aula_id', $der)->update(['fecha_corte' => now()->subDay()->toDateString()]);
        $this->sincronizar();
        $this->assertSame(2, DB::table('monitoreo_academico')->where('aula_id', $der)->count());

        $admin = $this->token('admin@dedte.uagrm.edu.bo');
        $this->withHeader('Authorization', "Bearer {$admin}")->postJson('/api/monitoreo', [
            'aula_id' => $der, 'inscritos' => 10, 'activos' => 5, 'aprobados' => 5, 'reprobados' => 5, 'promedio_notas' => 50,
        ])->assertStatus(422);
        $this->withHeader('Authorization', "Bearer {$admin}")->deleteJson("/api/apertura/{$der}")->assertStatus(422);
        // En un aula de Moodle solo se controla el estado y la observacion
        $this->withHeader('Authorization', "Bearer {$admin}")->putJson("/api/apertura/{$der}", ['estado_apertura' => 'CERRADA', 'observacion' => 'Fin de gestión'])
            ->assertStatus(200);
        $this->assertSame('CERRADA', DB::table('aulas_apertura')->where('id', $der)->value('estado_apertura'));

        $dash = $this->withHeader('Authorization', "Bearer {$admin}")->getJson("/api/dashboard?entorno_id={$this->entornoId}")->assertStatus(200)->json();
        $this->assertSame(1, $dash['kpis']['total_rep_cero']);
        $this->assertSame(1, $dash['kpis']['docentes_inactivos']);
        $this->assertSame('INF110', $dash['alertas_docentes'][0]['sigla']);
        $this->assertSame(3, $dash['kpis']['estudiantes_riesgo']);
    }
}
