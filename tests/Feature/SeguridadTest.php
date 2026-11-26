<?php

namespace Tests\Feature;

use Database\Seeders\DedteSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/**
 * Pruebas de las correcciones de seguridad e integridad (26/11/2026).
 */
class SeguridadTest extends TestCase
{
    use RefreshDatabase;

    protected function setUp(): void
    {
        parent::setUp();
        $this->seed(DedteSeeder::class);
    }

    private function token(string $email): string
    {
        return $this->postJson('/api/auth/login', ['email' => $email, 'password' => '12345678'])
            ->assertStatus(200)->json('token');
    }

    private function como(string $token)
    {
        return $this->withHeader('Authorization', "Bearer {$token}");
    }

    public function test_token_vencido_es_rechazado_y_eliminado(): void
    {
        $token = $this->token('analista@dedte.uagrm.edu.bo');
        DB::table('api_tokens')->where('token_hash', hash('sha256', $token))->update(['expires_at' => now()->subMinute()]);

        $this->como($token)->getJson('/api/auth/me')->assertStatus(401);
        $this->assertDatabaseMissing('api_tokens', ['token_hash' => hash('sha256', $token)]);
    }

    public function test_login_limita_intentos_por_minuto(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/api/auth/login', ['email' => 'directivo@dedte.uagrm.edu.bo', 'password' => 'mala-' . $i])->assertStatus(401);
        }
        $this->postJson('/api/auth/login', ['email' => 'directivo@dedte.uagrm.edu.bo', 'password' => '12345678'])->assertStatus(429);
    }

    public function test_no_se_puede_pagar_con_metodo_o_plan_de_otro_usuario(): void
    {
        $admin = DB::table('usuarios_dedte')->where('email', 'admin@dedte.uagrm.edu.bo')->value('id');
        $metodoAdmin = DB::table('metodos_pago')->where('usuario_id', $admin)->value('id');
        $planAdmin = DB::table('planes_pago')->where('usuario_id', $admin)->value('id');
        $tokenDoc = $this->token('docente@dedte.uagrm.edu.bo');

        $this->como($tokenDoc)->postJson('/api/pagos/transacciones', [
            'metodo_pago_id' => $metodoAdmin, 'concepto' => 'Intento', 'monto' => 50,
        ])->assertStatus(403);

        $propio = $this->como($tokenDoc)->postJson('/api/pagos/metodos', [
            'tipo' => 'TARJETA', 'etiqueta' => 'Mi tarjeta', 'ultimos_digitos' => '1234', 'titular' => 'Elena Suarez', 'vencimiento' => '10/29',
        ])->assertStatus(201)->json('id');

        $this->como($tokenDoc)->postJson('/api/pagos/transacciones', [
            'metodo_pago_id' => $propio, 'plan_pago_id' => $planAdmin, 'concepto' => 'Cuota ajena', 'monto' => 50,
        ])->assertStatus(403);

        $this->assertSame(1, (int) DB::table('planes_pago')->where('id', $planAdmin)->value('cuotas_pagadas'));
    }

    public function test_tarjeta_solo_guarda_cuatro_digitos(): void
    {
        $token = $this->token('analista@dedte.uagrm.edu.bo');
        $this->como($token)->postJson('/api/pagos/metodos', [
            'tipo' => 'TARJETA', 'etiqueta' => 'Visa', 'ultimos_digitos' => '4111111111', 'titular' => 'Carla', 'vencimiento' => '12/28',
        ])->assertStatus(422)->assertJsonValidationErrors('ultimos_digitos');
    }

    public function test_busqueda_global_respeta_permisos_y_alcance_docente(): void
    {
        $tokenDoc = $this->token('docente@dedte.uagrm.edu.bo');
        $res = $this->como($tokenDoc)->getJson('/api/buscar?q=suarez')->assertStatus(200)->json('resultados');
        $tipos = array_column($res, 'tipo');
        $this->assertNotContains('Usuario (CU1)', $tipos, 'El rol DOCENTE no debe ver usuarios en la búsqueda');

        // Un aula que no es suya no aparece
        $this->como($tokenDoc)->getJson('/api/buscar?q=FIS100')->assertStatus(200)->assertJsonCount(0, 'resultados');

        // El comodín % se busca como texto literal
        $tokenAdmin = $this->token('admin@dedte.uagrm.edu.bo');
        $this->como($tokenAdmin)->getJson('/api/buscar?q=%25%25')->assertStatus(200)->assertJsonCount(0, 'resultados');
    }

    public function test_docente_solo_ve_sus_aulas(): void
    {
        $tokenDoc = $this->token('docente@dedte.uagrm.edu.bo');
        $aulas = $this->como($tokenDoc)->getJson('/api/apertura')->assertStatus(200)->json();
        $this->assertCount(1, $aulas);
        $this->assertSame('SIS100', $aulas[0]['sigla']);

        $this->como($tokenDoc)->getJson('/api/dashboard')->assertStatus(200)->assertJsonPath('kpis.total_aulas', 1);
        $this->assertCount(1, $this->como($tokenDoc)->getJson('/api/monitoreo')->json());
        $this->assertCount(1, $this->como($tokenDoc)->getJson('/api/riesgo')->json());
    }

    public function test_sincronizar_moodle_requiere_permiso_de_edicion(): void
    {
        $tokenDoc = $this->token('docente@dedte.uagrm.edu.bo');
        $this->como($tokenDoc)->postJson('/api/sync-moodle-activos')->assertStatus(403);
    }

    public function test_dashboard_no_duplica_aulas_con_varios_cortes(): void
    {
        $aula = DB::table('aulas_apertura')->first();
        DB::table('monitoreo_academico')->insert([
            'aula_id' => $aula->id, 'inscritos' => 10, 'activos' => 10, 'aprobados' => 5, 'reprobados' => 5,
            'promedio_notas' => 60, 'densidad_pct' => 28.57, 'fecha_corte' => now()->toDateString(),
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $token = $this->token('admin@dedte.uagrm.edu.bo');
        $this->como($token)->getJson('/api/dashboard')->assertStatus(200)->assertJsonPath('kpis.total_aulas', 21);
    }

    public function test_monitoreo_valida_aprobados_mas_reprobados(): void
    {
        $token = $this->token('analista@dedte.uagrm.edu.bo');
        $aula = DB::table('aulas_apertura')->value('id');
        $this->como($token)->postJson('/api/monitoreo', [
            'aula_id' => $aula, 'inscritos' => 30, 'activos' => 25, 'aprobados' => 25, 'reprobados' => 10, 'promedio_notas' => 70,
        ])->assertStatus(422)->assertJsonValidationErrors('aprobados');
    }

    public function test_parametros_validados_por_tipo_y_auditados(): void
    {
        $token = $this->token('admin@dedte.uagrm.edu.bo');
        $amarillo = DB::table('parametros_sistema')->where('clave', 'UMBRAL_RIESGO_AMARILLO')->value('id');

        $this->como($token)->putJson("/api/admin/parametros/{$amarillo}", ['valor' => 'abc'])->assertStatus(422);
        $this->como($token)->putJson("/api/admin/parametros/{$amarillo}", ['valor' => '40'])->assertStatus(422); // >= ROJO (25)
        $this->como($token)->putJson("/api/admin/parametros/{$amarillo}", ['valor' => '12.5'])->assertStatus(200);

        $admin = DB::table('usuarios_dedte')->where('email', 'admin@dedte.uagrm.edu.bo')->value('id');
        $this->assertDatabaseHas('parametros_sistema', ['id' => $amarillo, 'valor' => '12.5', 'actualizado_por' => $admin]);
    }

    public function test_siempre_queda_un_admin_activo(): void
    {
        $token = $this->token('admin@dedte.uagrm.edu.bo');
        $yo = DB::table('usuarios_dedte')->where('email', 'admin@dedte.uagrm.edu.bo')->first();
        $otro = DB::table('usuarios_dedte')->where('email', 'kelly@dedte.uagrm.edu.bo')->first();

        // No puede desactivarse a sí mismo
        $this->como($token)->putJson("/api/admin/usuarios/{$yo->id}", [
            'ci' => $yo->ci, 'nombre' => $yo->nombre, 'apellido' => $yo->apellido, 'email' => $yo->email,
            'rol_id' => $yo->rol_id, 'estado' => 'INACTIVO',
        ])->assertStatus(422);

        // Puede desactivar al otro ADMIN (quedan admins activos) y sus sesiones se cierran
        $tokenOtro = $this->token('kelly@dedte.uagrm.edu.bo');
        $this->como($token)->putJson("/api/admin/usuarios/{$otro->id}", [
            'ci' => $otro->ci, 'nombre' => $otro->nombre, 'apellido' => $otro->apellido, 'email' => strtoupper($otro->email),
            'rol_id' => $otro->rol_id, 'estado' => 'INACTIVO',
        ])->assertStatus(200);
        $this->assertDatabaseMissing('api_tokens', ['token_hash' => hash('sha256', $tokenOtro)]);
        $this->assertDatabaseHas('usuarios_dedte', ['id' => $otro->id, 'email' => $otro->email]);

        // Un usuario con pagos registrados no se elimina (se desactiva)
        $dir = DB::table('usuarios_dedte')->where('email', 'directivo@dedte.uagrm.edu.bo')->value('id');
        $metodo = DB::table('metodos_pago')->insertGetId([
            'usuario_id' => $dir, 'tipo' => 'QR', 'etiqueta' => 'QR', 'titular' => 'Evans', 'activo' => true,
            'created_at' => now(), 'updated_at' => now(),
        ]);
        DB::table('pagos_transacciones')->insert([
            'usuario_id' => $dir, 'metodo_pago_id' => $metodo, 'concepto' => 'Pago', 'tipo_pago' => 'UNICO',
            'numero_cuota' => 1, 'monto' => 10, 'referencia' => 'DEDTE-TEST0001', 'estado' => 'PAGADO',
            'created_at' => now(), 'updated_at' => now(),
        ]);
        $this->como($token)->deleteJson("/api/admin/usuarios/{$dir}")->assertStatus(422);
        $this->assertDatabaseHas('usuarios_dedte', ['id' => $dir]);
    }

    public function test_menu_items_requiere_permiso_existente(): void
    {
        $this->expectException(\Illuminate\Database\QueryException::class);
        DB::statement('PRAGMA foreign_keys = ON');
        DB::table('menu_items')->insert([
            'titulo' => 'Fantasma', 'ruta' => '/x', 'icono' => 'X', 'permiso_codigo' => 'no.existe', 'orden' => 99,
        ]);
    }
}
