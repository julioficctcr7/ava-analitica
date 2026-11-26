<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration {
    public function up(): void
    {
        Schema::table('entornos_moodle', function (Blueprint $table) {
            if (!Schema::hasColumn('entornos_moodle', 'ws_token')) {
                $table->string('ws_token', 120)->nullable()->after('url_base');
            }
            if (!Schema::hasColumn('entornos_moodle', 'ultimo_mensaje_sinc')) {
                $table->string('ultimo_mensaje_sinc', 255)->nullable()->after('ultima_sinc');
            }
        });

        Schema::table('aulas_apertura', function (Blueprint $table) {
            if (!Schema::hasColumn('aulas_apertura', 'moodle_course_id')) {
                $table->unsignedBigInteger('moodle_course_id')->nullable()->after('entorno_id');
                $table->index(['entorno_id', 'moodle_course_id'], 'idx_aulas_entorno_moodle_course');
            }
        });
    }

    public function down(): void
    {
        Schema::table('aulas_apertura', function (Blueprint $table) {
            if (Schema::hasColumn('aulas_apertura', 'moodle_course_id')) {
                $table->dropIndex('idx_aulas_entorno_moodle_course');
                $table->dropColumn('moodle_course_id');
            }
        });

        Schema::table('entornos_moodle', function (Blueprint $table) {
            $cols = [];
            if (Schema::hasColumn('entornos_moodle', 'ws_token')) {
                $cols[] = 'ws_token';
            }
            if (Schema::hasColumn('entornos_moodle', 'ultimo_mensaje_sinc')) {
                $cols[] = 'ultimo_mensaje_sinc';
            }
            if (!empty($cols)) {
                $table->dropColumn($cols);
            }
        });
    }
};
