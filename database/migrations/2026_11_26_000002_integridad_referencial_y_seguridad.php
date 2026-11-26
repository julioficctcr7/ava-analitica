<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Integridad referencial y control de acceso por docente.
 *
 * - menu_items.permiso_codigo pasa a ser clave foránea de permisos.codigo:
 *   un ítem del menú dinámico ya no puede apuntar a un permiso inexistente.
 * - parametros_sistema.actualizado_por registra qué usuario cambió cada umbral
 *   (auditoría de los parámetros que deciden el semáforo de riesgo).
 * - aulas_apertura.docente_id vincula cada aula con la cuenta del docente
 *   responsable, para que el rol DOCENTE vea solo sus aulas.
 */
return new class extends Migration {
    public function up(): void
    {
        Schema::table('menu_items', function (Blueprint $table) {
            $table->foreign('permiso_codigo')
                ->references('codigo')->on('permisos')
                ->cascadeOnUpdate()
                ->cascadeOnDelete();
        });

        Schema::table('parametros_sistema', function (Blueprint $table) {
            if (!Schema::hasColumn('parametros_sistema', 'actualizado_por')) {
                $table->foreignId('actualizado_por')->nullable()
                    ->constrained('usuarios_dedte')->nullOnDelete();
            }
        });

        Schema::table('aulas_apertura', function (Blueprint $table) {
            if (!Schema::hasColumn('aulas_apertura', 'docente_id')) {
                $table->foreignId('docente_id')->nullable()
                    ->constrained('usuarios_dedte')->nullOnDelete();
            }
        });
    }

    public function down(): void
    {
        Schema::table('aulas_apertura', function (Blueprint $table) {
            if (Schema::hasColumn('aulas_apertura', 'docente_id')) {
                $table->dropConstrainedForeignId('docente_id');
            }
        });

        Schema::table('parametros_sistema', function (Blueprint $table) {
            if (Schema::hasColumn('parametros_sistema', 'actualizado_por')) {
                $table->dropConstrainedForeignId('actualizado_por');
            }
        });

        Schema::table('menu_items', function (Blueprint $table) {
            $table->dropForeign(['permiso_codigo']);
        });
    }
};
