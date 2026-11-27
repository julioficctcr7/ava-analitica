<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Relevamiento DEDTE (entrevista, Res. ICU 053/2023 y reporte RendimientoAcadVirtual):
 *  - CU3: las aulas las habilita la DTIC desde la programacion academica; el sistema CONTROLA la apertura
 *    (visible, docente matriculado, formato mosaico, carpeta pedagogica, ultimo acceso del docente).
 *  - CU4/CU5: cortes por fecha con origen (MOODLE o MANUAL) e indicadores del reporte oficial
 *    (#REP_0, promedio de reprobados y promedio de reprobados sin ceros).
 *  - Seguimiento del aprendizaje: actividades del aula y avance de cada estudiante (lista de cotejo).
 */
return new class extends Migration {
    public function up(): void
    {
        Schema::table('aulas_apertura', function (Blueprint $table) {
            $table->string('origen', 10)->default('LOCAL');               // MOODLE (sincronizada) o LOCAL (registro manual)
            $table->boolean('moodle_visible')->nullable();
            $table->boolean('docente_matriculado')->nullable();
            $table->boolean('formato_mosaico')->nullable();
            $table->boolean('carpeta_presente')->nullable();
            $table->timestamp('docente_ultimo_acceso')->nullable();
            $table->string('verificacion', 255)->nullable();               // resultado automatico del control de apertura
            $table->string('observacion', 255)->nullable();                // observacion manual del analista
            $table->timestamp('verificado_en')->nullable();
        });
        DB::table('aulas_apertura')->whereNotNull('moodle_course_id')->update(['origen' => 'MOODLE']);

        Schema::table('monitoreo_academico', function (Blueprint $table) {
            $table->string('origen', 10)->default('MANUAL');
            $table->integer('rep_cero')->default(0);                          // #REP_0: reprobados con nota cero
            $table->decimal('promedio_reprobados', 5, 2)->default(0);         // NPRMRE
            $table->decimal('promedio_reprob_sin_cero', 5, 2)->default(0);    // NPRRS0
            $table->index(['aula_id', 'fecha_corte'], 'idx_monitoreo_aula_fecha');
        });

        Schema::table('evaluacion_riesgo', function (Blueprint $table) {
            $table->string('origen', 10)->default('MANUAL');
            $table->index(['aula_id', 'fecha_evaluacion'], 'idx_riesgo_aula_fecha');
        });

        Schema::create('actividades_aula', function (Blueprint $table) {
            $table->id();
            $table->foreignId('aula_id')->constrained('aulas_apertura')->cascadeOnDelete();
            $table->unsignedBigInteger('cmid');
            $table->string('nombre', 200);
            $table->string('modulo', 30);
            $table->string('seccion', 150)->nullable();
            $table->integer('orden')->default(0);
            $table->boolean('con_finalizacion')->default(false);
            $table->timestamps();
            $table->unique(['aula_id', 'cmid']);
        });

        Schema::create('estudiantes_aula', function (Blueprint $table) {
            $table->id();
            $table->foreignId('aula_id')->constrained('aulas_apertura')->cascadeOnDelete();
            $table->unsignedBigInteger('moodle_user_id');
            $table->string('nombre', 150);
            $table->timestamp('ultimo_acceso')->nullable();
            $table->integer('dias_sin_acceso')->nullable();
            $table->decimal('nota_final', 6, 2)->nullable();
            $table->decimal('nota_diagnostica', 6, 2)->nullable();
            $table->integer('actividades_completadas')->default(0);
            $table->integer('actividades_total')->default(0);
            $table->decimal('avance_pct', 5, 2)->default(0);
            $table->integer('retos_entregados')->default(0);
            $table->integer('retos_total')->default(0);
            $table->string('estado', 20)->default('AL_DIA');                // AL_DIA, EN_RIESGO, SIN_INGRESO
            $table->string('motivo', 255)->nullable();
            $table->json('finalizacion')->nullable();                         // {cmid: estado} para la lista de cotejo
            $table->timestamps();
            $table->unique(['aula_id', 'moodle_user_id']);
        });

        // Parametros nuevos (el reglamento remite a la norma presencial: se dejan configurables)
        $now = now();
        foreach ([
            ['NOTA_APROBACION', '51', 'Nota minima de aprobacion sobre 100 (norma presencial UAGRM)'],
            ['NOTA_SEGUNDA_INSTANCIA', '40', 'Nota minima para habilitar segunda instancia (40 a 50 puntos)'],
            ['DIAS_ALERTA_ESTUDIANTE', '14', 'Dias sin ingresar al aula para marcar al estudiante en riesgo (Moodle usa 2 semanas)'],
            ['DIAS_ALERTA_DOCENTE', '14', 'Dias sin ingresar al aula para alertar al docente (entrevista DEDTE: 2 semanas)'],
            ['NOTA_MINIMA_DIAGNOSTICA', '80', 'Nota minima de la evaluacion de conocimientos previos para avanzar'],
        ] as [$clave, $valor, $desc]) {
            if (!DB::table('parametros_sistema')->where('clave', $clave)->exists()) {
                DB::table('parametros_sistema')->insert(['clave' => $clave, 'valor' => $valor, 'descripcion' => $desc, 'created_at' => $now, 'updated_at' => $now]);
            }
        }

        // Codigo real de la Facultad de Ciencias Juridicas (categorias de Moodle UAGRM): FCJPSRRII
        DB::table('aulas_apertura')->where('facultad', 'FCJPSRRI')->update(['facultad' => 'FCJPSRRII']);
        DB::table('historicos_semestrales')->where('facultad', 'FCJPSRRI')->update(['facultad' => 'FCJPSRRII']);
        DB::table('aulas_apertura')->where('carrera', 'like', '%(FCJPSRRI)%')
            ->update(['carrera' => DB::raw("REPLACE(carrera, '(FCJPSRRI)', '(FCJPSRRII)')")]);
    }

    public function down(): void
    {
        Schema::dropIfExists('estudiantes_aula');
        Schema::dropIfExists('actividades_aula');
        Schema::table('evaluacion_riesgo', function (Blueprint $table) {
            $table->dropIndex('idx_riesgo_aula_fecha');
            $table->dropColumn('origen');
        });
        Schema::table('monitoreo_academico', function (Blueprint $table) {
            $table->dropIndex('idx_monitoreo_aula_fecha');
            $table->dropColumn(['origen', 'rep_cero', 'promedio_reprobados', 'promedio_reprob_sin_cero']);
        });
        Schema::table('aulas_apertura', function (Blueprint $table) {
            $table->dropColumn(['origen', 'moodle_visible', 'docente_matriculado', 'formato_mosaico', 'carpeta_presente',
                'docente_ultimo_acceso', 'verificacion', 'observacion', 'verificado_en']);
        });
        DB::table('parametros_sistema')->whereIn('clave', ['NOTA_APROBACION', 'NOTA_SEGUNDA_INSTANCIA', 'DIAS_ALERTA_ESTUDIANTE', 'DIAS_ALERTA_DOCENTE', 'NOTA_MINIMA_DIAGNOSTICA'])->delete();
    }
};
