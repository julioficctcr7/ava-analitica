<?php

namespace Tests\Feature;

use Database\Seeders\DedteSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class DedteApiTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DedteSeeder::class);
    }

    public function test_login_rbac_menu_dinamico_y_modulos_completos(): void
    {
        // 1. Login fallido (validación y bitácora)
        $bad = $this->postJson('/api/auth/login', [
            'email'    => 'admin@dedte.uagrm.edu.bo',
            'password' => 'clave-mala',
        ]);
        $bad->assertStatus(401);

        // 2. Login ADMIN -> recibe menú completo (10 módulos)
        $admin = $this->postJson('/api/auth/login', [
            'email'    => 'admin@dedte.uagrm.edu.bo',
            'password' => '12345678',
        ]);
        $admin->assertStatus(200)->assertJsonPath('usuario.rol_codigo', 'ADMIN');
        $this->assertCount(10, $admin->json('menu'));
        $adminToken = $admin->json('token');

        // 3. Login DOCENTE -> recibe menú reducido (5 módulos) y 403 en /api/admin
        $doc = $this->postJson('/api/auth/login', [
            'email'    => 'docente@dedte.uagrm.edu.bo',
            'password' => '12345678',
        ]);
        $doc->assertStatus(200)->assertJsonPath('usuario.rol_codigo', 'DOCENTE');
        $this->assertCount(5, $doc->json('menu'));
        $docToken = $doc->json('token');

        $this->withHeader('Authorization', "Bearer {$docToken}")
            ->getJson('/api/admin')
            ->assertStatus(403);

        // 4. Dashboard KPIs (21 asignaturas, 802 estudiantes), Búsqueda Global, Visitas Footer, Pagos y Bitácora
        $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->getJson('/api/dashboard')
            ->assertStatus(200)
            ->assertJsonPath('kpis.total_aulas', 21)
            ->assertJsonPath('kpis.total_inscritos', 802)
            ->assertJsonPath('kpis.total_aprobados', 446)
            ->assertJsonPath('kpis.total_reprobados', 356);

        $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->getJson('/api/buscar?q=INF110')
            ->assertStatus(200)
            ->assertJsonCount(4, 'resultados');

        $this->postJson('/api/visitas/registrar', ['ruta' => '/dashboard', 'titulo' => 'Dashboard'])
            ->assertStatus(200)
            ->assertJsonPath('visitas', 2);

        $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->getJson('/api/pagos')
            ->assertStatus(200)
            ->assertJsonCount(2, 'metodos')
            ->assertJsonCount(1, 'planes');

        $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->getJson('/api/bitacora')
            ->assertStatus(200)
            ->assertJsonPath('resumen.logins_fallidos', 1)
            ->assertJsonPath('resumen.accesos_denegados', 1);

        // 5. CRUD completo de Roles RBAC, Usuarios y Módulos (Apertura, Monitoreo, Riesgo)
        $adminInfo = $this->withHeader('Authorization', "Bearer {$adminToken}")->getJson('/api/admin');
        $adminInfo->assertStatus(200);
        $permIds = collect($adminInfo->json('permisos'))->take(2)->pluck('id')->all();

        $rolRes = $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->postJson('/api/admin/roles', [
                'codigo'      => 'UAGD',
                'nombre'      => 'Coordinador UAGD Carrera',
                'descripcion' => 'Rol de seguimiento por carrera',
                'permiso_ids' => $permIds,
            ]);
        $rolRes->assertStatus(201);
        $rolId = $rolRes->json('id');

        $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->putJson("/api/admin/roles/{$rolId}", [
                'codigo'      => 'UAGD',
                'nombre'      => 'Coordinador UAGD Actualizado',
                'descripcion' => 'Permisos actualizados',
                'permiso_ids' => [$permIds[0]],
            ])->assertStatus(200);

        $uRes = $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->postJson('/api/admin/usuarios', [
                'ci'       => '9911223',
                'nombre'   => 'Prueba',
                'apellido' => 'RBAC',
                'email'    => 'rbac@dedte.uagrm.edu.bo',
                'password' => '12345678',
                'rol_id'   => $rolId,
            ]);
        $uRes->assertStatus(201);
        $uId = $uRes->json('id');

        $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->putJson("/api/admin/usuarios/{$uId}", [
                'ci'       => '9911223',
                'nombre'   => 'Prueba Editada',
                'apellido' => 'RBAC',
                'email'    => 'rbac@dedte.uagrm.edu.bo',
                'rol_id'   => $rolId,
                'estado'   => 'ACTIVO',
            ])->assertStatus(200);

        $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->deleteJson("/api/admin/usuarios/{$uId}")
            ->assertStatus(200);

        $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->deleteJson("/api/admin/roles/{$rolId}")
            ->assertStatus(200);
    }

    public function test_sincronizacion_moodle_rest_en_tiempo_real(): void
    {
        $adminToken = $this->postJson('/api/auth/login', [
            'email'    => 'admin@dedte.uagrm.edu.bo',
            'password' => '12345678',
        ])->json('token');

        $entRes = $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->postJson('/api/entornos', [
                'codigo'          => 'MOODLE-LAB',
                'nombre'          => 'Moodle 5.1.7+ Laboratorio Cloud',
                'tipo'            => 'VIRTUAL',
                'url_base'        => 'https://moodle-test.uagrm.edu.bo',
                'ws_token'        => 'tokentest1234567890abcdef',
                'version_moodle'  => '5.1',
                'estado_conexion' => 'ACTIVO',
            ]);
        $entRes->assertStatus(201);
        $entId = $entRes->json('id');

        $now = time();
        $notaEst2 = 45; // Inicialmente en 2da instancia; luego subirá a 88

        Http::fake(function ($request) use ($now, &$notaEst2) {
            $fn = $request['wsfunction'] ?? '';
            if ($fn === 'core_webservice_get_site_info') {
                return Http::response([
                    'sitename'  => 'Moodle Prueba UAGRM',
                    'release'   => '5.1.7+ (Build: 20260928)',
                    'username'  => 'admin',
                    'fullname'  => 'Admin Moodle',
                    'functions' => [['name' => 'core_course_get_courses']],
                ]);
            }
            if ($fn === 'core_course_get_courses') {
                return Http::response([
                    ['id' => 1, 'shortname' => 'SITE', 'fullname' => 'Portada'],
                    ['id' => 10, 'shortname' => 'INF513-SA', 'fullname' => 'Tecnología Web', 'format' => 'tiles'],
                ]);
            }
            if ($fn === 'core_enrol_get_enrolled_users') {
                return Http::response([
                    ['id' => 2, 'username' => 'ebalcazar', 'fullname' => 'Ing. Evans Balcazar', 'roles' => [['shortname' => 'editingteacher']]],
                    ['id' => 101, 'username' => 'est1', 'fullname' => 'Julio Quispe', 'lastaccess' => $now - 3600, 'roles' => [['shortname' => 'student']]],
                    ['id' => 102, 'username' => 'est2', 'fullname' => 'Kelly Duran', 'lastaccess' => $now - 7200, 'roles' => [['shortname' => 'student']]],
                    ['id' => 103, 'username' => 'est3', 'fullname' => 'Carlos Perez', 'lastaccess' => $now - (25 * 86400), 'roles' => [['shortname' => 'student']]],
                ]);
            }
            if ($fn === 'gradereport_user_get_grade_items') {
                return Http::response([
                    'usergrades' => [
                        ['userid' => 101, 'gradeitems' => [['itemtype' => 'course', 'graderaw' => 85, 'grademax' => 100]]],
                        ['userid' => 102, 'gradeitems' => [['itemtype' => 'course', 'graderaw' => $notaEst2, 'grademax' => 100]]],
                        ['userid' => 103, 'gradeitems' => [['itemtype' => 'course', 'graderaw' => 30, 'grademax' => 100]]],
                    ],
                ]);
            }
            return Http::response([], 404);
        });

        // 1ra sincronización: 1 aprobado (85), 2 reprobados (45, 30) -> prom 53.33
        $sync1 = $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->postJson("/api/entornos/{$entId}/sync-moodle");
        $sync1->assertStatus(200)
            ->assertJsonPath('cursos_sinc', 1)
            ->assertJsonPath('total_estudiantes', 3)
            ->assertJsonPath('total_aprobados', 1)
            ->assertJsonPath('total_reprobados', 2);

        // Docente califica en vivo en Moodle: est2 sube de 45 a 88 -> 2da sincronización refleja el cambio al instante
        $notaEst2 = 88;
        $sync2 = $this->withHeader('Authorization', "Bearer {$adminToken}")
            ->postJson('/api/sync-moodle-activos');
        $sync2->assertStatus(200)
            ->assertJsonPath('sincronizados', 1)
            ->assertJsonPath('resultados.0.total_aprobados', 2)
            ->assertJsonPath('resultados.0.total_reprobados', 1);
    }
}
