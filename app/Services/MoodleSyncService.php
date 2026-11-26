<?php

namespace App\Services;

use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use RuntimeException;

class MoodleSyncService
{
    /**
     * Ejecuta una llamada oficial al endpoint REST de Moodle:
     * {url_base}/webservice/rest/server.php
     */
    public function call(string $urlBase, string $token, string $wsFunction, array $params = []): array
    {
        $endpoint = rtrim(trim($urlBase), '/') . '/webservice/rest/server.php';

        $payload = array_merge($params, [
            'wstoken'            => trim($token),
            'wsfunction'         => $wsFunction,
            'moodlewsrestformat' => 'json',
        ]);

        try {
            $response = Http::asForm()
                ->timeout(20)
                ->withoutVerifying()
                ->post($endpoint, $payload);
        } catch (\Throwable $e) {
            throw new RuntimeException("No se pudo conectar con Moodle ({$endpoint}): " . $e->getMessage());
        }

        if (!$response->successful()) {
            throw new RuntimeException("Moodle devolvió HTTP {$response->status()} al invocar {$wsFunction}.");
        }

        $json = $response->json();
        if (!is_array($json)) {
            throw new RuntimeException("Moodle no devolvió JSON válido en {$wsFunction}. Verifique que el protocolo REST esté habilitado.");
        }

        if (isset($json['exception'])) {
            $msg = $json['message'] ?? $json['exception'];
            $errCode = $json['errorcode'] ?? '';
            throw new RuntimeException("Error de Moodle ({$wsFunction}" . ($errCode ? " · {$errCode}" : '') . "): {$msg}");
        }

        return $json;
    }

    /**
     * Prueba la conectividad con Moodle usando core_webservice_get_site_info.
     */
    public function testConnection(object $entorno): array
    {
        if (empty($entorno->ws_token)) {
            throw new RuntimeException('Este entorno no tiene configurado un Token Web Service (wstoken).');
        }

        $info = $this->call($entorno->url_base, $entorno->ws_token, 'core_webservice_get_site_info');
        $release = $info['release'] ?? $entorno->version_moodle;
        $sitename = $info['sitename'] ?? $entorno->nombre;
        $versionCorta = mb_substr((string) $release, 0, 20);

        DB::table('entornos_moodle')->where('id', $entorno->id)->update([
            'version_moodle'      => $versionCorta,
            'estado_conexion'     => 'ACTIVO',
            'ultima_sinc'         => now(),
            'ultimo_mensaje_sinc' => mb_substr("Conexión OK · {$sitename} (Moodle {$release})", 0, 250),
            'updated_at'          => now(),
        ]);

        return [
            'sitename'        => $sitename,
            'release'         => $release,
            'username'        => $info['username'] ?? '',
            'fullname'        => $info['fullname'] ?? '',
            'siteurl'         => $info['siteurl'] ?? $entorno->url_base,
            'functions_count' => isset($info['functions']) && is_array($info['functions']) ? count($info['functions']) : 0,
        ];
    }

    /**
     * Sincroniza cursos reales, matrícula, actividad y calificaciones en tiempo real desde Moodle.
     */
    public function syncEntorno(object $entorno): array
    {
        if (empty($entorno->ws_token)) {
            throw new RuntimeException('Este entorno no tiene configurado un Token Web Service (wstoken).');
        }

        $siteInfo = $this->testConnection($entorno);
        $courses = $this->call($entorno->url_base, $entorno->ws_token, 'core_course_get_courses');

        $gestion = DB::table('parametros_sistema')->where('clave', 'GESTION_ACTUAL')->value('valor') ?? '2026-2';
        $umbralAmarillo = (float) (DB::table('parametros_sistema')->where('clave', 'UMBRAL_DESERCION_AMARILLO')->value('valor') ?? 12);
        $umbralRojo     = (float) (DB::table('parametros_sistema')->where('clave', 'UMBRAL_DESERCION_ROJO')->value('valor') ?? 25);

        $now = time();
        $cursosSync = 0;
        $totalEstudiantes = 0;
        $totalAprobados = 0;
        $totalReprobados = 0;
        $sumaPromedios = 0.0;
        $cursosConNotas = 0;
        $detalleCursos = [];

        foreach ($courses as $course) {
            $courseId = (int) ($course['id'] ?? 0);
            if ($courseId <= 1) {
                continue; // Ignorar el curso portada del sitio (id=1)
            }

            $shortname = trim((string) ($course['shortname'] ?? "CRS-{$courseId}"));
            $fullname  = trim((string) ($course['fullname'] ?? $shortname));
            $formato   = trim((string) ($course['format'] ?? 'topics'));

            // Extraer sigla y grupo desde shortname (ej. "INF513-SA" => sigla="INF513", grupo="SA")
            $sigla = strtoupper(mb_substr($shortname, 0, 20));
            $grupo = 'A';
            if (preg_match('/^([A-Za-z0-9]+)[\-\s_]+([A-Za-z0-9]{1,8})$/', $shortname, $m)) {
                $sigla = strtoupper(mb_substr($m[1], 0, 20));
                $grupo = strtoupper(mb_substr($m[2], 0, 10));
            }

            // 1. Obtener usuarios matriculados (docentes + estudiantes)
            $enrolled = [];
            try {
                $enrolled = $this->call($entorno->url_base, $entorno->ws_token, 'core_enrol_get_enrolled_users', [
                    'courseid' => $courseId,
                ]);
            } catch (\Throwable $e) {
                // Si el curso no permite consultar inscritos, continuar con 0
                $enrolled = [];
            }

            $docenteNombre = 'Docente Moodle';
            $docenteCodigo = "DOC-M{$courseId}";
            $docenteEmail = null;
            $estudiantes = [];

            foreach ($enrolled as $user) {
                $roles = collect($user['roles'] ?? [])->pluck('shortname')->map(fn ($r) => strtolower((string) $r))->all();
                $esDocente = in_array('editingteacher', $roles, true)
                    || in_array('teacher', $roles, true)
                    || in_array('manager', $roles, true);

                if ($esDocente) {
                    if ($docenteNombre === 'Docente Moodle') {
                        $docenteNombre = trim((string) ($user['fullname'] ?? ($user['username'] ?? 'Docente Moodle')));
                        $docenteCodigo = mb_substr((string) ($user['username'] ?? "DOC-{$user['id']}"), 0, 30);
                        $docenteEmail = isset($user['email']) ? strtolower(trim((string) $user['email'])) : null;
                    }
                    continue;
                }

                // Considerar estudiante si tiene rol student o no tiene rol de docente
                if (empty($roles) || in_array('student', $roles, true)) {
                    $estudiantes[(int) $user['id']] = $user;
                }
            }

            $inscritos = count($estudiantes);
            $activos = 0;
            $al7 = 0;
            $al14 = 0;
            $al21 = 0;

            foreach ($estudiantes as $est) {
                $last = (int) ($est['lastcourseaccess'] ?? $est['lastaccess'] ?? 0);
                if ($last <= 0) {
                    $al7++;
                    $al14++;
                    $al21++;
                } else {
                    $dias = ($now - $last) / 86400;
                    if ($dias <= 14) {
                        $activos++;
                    }
                    if ($dias > 7) {
                        $al7++;
                    }
                    if ($dias > 14) {
                        $al14++;
                    }
                    if ($dias > 21) {
                        $al21++;
                    }
                }
            }

            // 2. Obtener calificaciones reales del libro de notas de Moodle
            $notasPorUsuario = [];
            if ($inscritos > 0) {
                try {
                    $gradeReport = $this->call($entorno->url_base, $entorno->ws_token, 'gradereport_user_get_grade_items', [
                        'courseid' => $courseId,
                    ]);
                    foreach (($gradeReport['usergrades'] ?? []) as $ug) {
                        $uid = (int) ($ug['userid'] ?? 0);
                        if (!isset($estudiantes[$uid])) {
                            continue;
                        }

                        $notaCurso = null;
                        $itemsNorm = [];

                        foreach (($ug['gradeitems'] ?? []) as $item) {
                            $raw = $item['graderaw'] ?? null;
                            $max = (float) ($item['grademax'] ?? 100);
                            if ($raw === null || $raw === '' || $max <= 0) {
                                continue;
                            }
                            $pct = round(((float) $raw / $max) * 100, 2);

                            if (($item['itemtype'] ?? '') === 'course') {
                                $notaCurso = $pct;
                            } else {
                                $itemsNorm[] = $pct;
                            }
                        }

                        if ($notaCurso !== null) {
                            $notasPorUsuario[$uid] = $notaCurso;
                        } elseif (!empty($itemsNorm)) {
                            $notasPorUsuario[$uid] = round(array_sum($itemsNorm) / count($itemsNorm), 2);
                        }
                    }
                } catch (\Throwable $e) {
                    // Si el token aún no tiene gradereport_user_get_grade_items, queda en sin_nota sin romper el sync
                }
            }

            $aprobados = 0;
            $reprobados = 0;
            $segundaInst = 0;
            $sinNota = 0;
            $notasTodas = [];
            $notasAprob = [];

            foreach (array_keys($estudiantes) as $uid) {
                if (!array_key_exists($uid, $notasPorUsuario)) {
                    $sinNota++;
                    continue;
                }
                $nota = $notasPorUsuario[$uid];
                $notasTodas[] = $nota;
                if ($nota >= 51) {
                    $aprobados++;
                    $notasAprob[] = $nota;
                } else {
                    $reprobados++;
                    if ($nota >= 40) {
                        $segundaInst++;
                    }
                }
            }

            $promNotas = !empty($notasTodas) ? round(array_sum($notasTodas) / count($notasTodas), 2) : 0.0;
            $promAprob = !empty($notasAprob) ? round(array_sum($notasAprob) / count($notasAprob), 2) : 0.0;
            $densidad  = $inscritos > 0 ? round(($activos * 100) / $inscritos, 2) : 0.0;

            $retiros = $al21;
            $tasaDesercion = $inscritos > 0 ? round(($retiros * 100) / $inscritos, 2) : 0.0;
            $calificados = count($notasTodas);
            $tasaAprobCurso = $calificados > 0 ? ($aprobados * 100) / $calificados : 100;

            if ($tasaDesercion >= $umbralRojo || ($calificados > 0 && $tasaAprobCurso < 50)) {
                $semaforo = 'ROJO';
                $obs = "Alerta en vivo Moodle ({$siteInfo['sitename']}): deserción {$tasaDesercion}%, aprobación {$aprobados}/{$calificados}.";
            } elseif ($tasaDesercion >= $umbralAmarillo || ($calificados > 0 && $tasaAprobCurso < 70)) {
                $semaforo = 'AMARILLO';
                $obs = "Seguimiento preventivo Moodle ({$siteInfo['sitename']}): promedio {$promNotas} pts.";
            } else {
                $semaforo = 'VERDE';
                $obs = "Sincronizado en tiempo real desde Moodle {$siteInfo['release']} ({$calificados} calificados).";
            }

            // 3. Upsert en aulas_apertura
            $aula = DB::table('aulas_apertura')
                ->where('entorno_id', $entorno->id)
                ->where('moodle_course_id', $courseId)
                ->first();

            if (!$aula) {
                $aula = DB::table('aulas_apertura')
                    ->where('entorno_id', $entorno->id)
                    ->where('gestion', $gestion)
                    ->where('sigla', $sigla)
                    ->where('grupo', $grupo)
                    ->first();
            }

            // Inferir Facultad y Carrera UAGRM según sigla si es un aula nueva
            $facDefault = 'FICCT';
            $carDefault = '187-3 Ingeniería Informática (FICCT)';
            if (preg_match('/^(CPA|ECO|MAT100)/', $sigla)) {
                $facDefault = 'FCCASGCF';
                $carDefault = '105-5 Contaduría Pública (FCCASGCF)';
            } elseif (preg_match('/^(DER)/', $sigla)) {
                $facDefault = 'FCJPSRRI';
                $carDefault = '157-1 Derecho (FCJPSRRI)';
            } elseif (preg_match('/^(TSO)/', $sigla)) {
                $facDefault = 'FCJPSRRI';
                $carDefault = '159-2 Trabajo Social (FCJPSRRI)';
            } elseif (preg_match('/^(SIS)/', $sigla)) {
                $facDefault = 'FICCT';
                $carDefault = '187-4 Ingeniería en Sistemas (FICCT)';
            }

            $aulaPayload = [
                'entorno_id'         => $entorno->id,
                'moodle_course_id'   => $courseId,
                'gestion'            => $gestion,
                'facultad'           => $aula->facultad ?? $facDefault,
                'carrera'            => $aula->carrera ?? $carDefault,
                'nivel'              => $aula->nivel ?? 1,
                'sigla'              => $sigla,
                'grupo'              => $grupo,
                'materia'            => mb_substr($fullname, 0, 150),
                'docente_codigo'     => $docenteCodigo,
                'docente_nombre'     => mb_substr($docenteNombre, 0, 150),
                'formato_curso'      => mb_substr($formato === 'tiles' ? 'Mosaico 5.1' : ucfirst($formato) . ' (Moodle)', 0, 40),
                'carpeta_pedagogica' => 'Auditada',
                'estado_apertura'    => 'APERTURADA',
                'tareas_semanales'   => $aula->tareas_semanales ?? 3,
                'fecha_apertura'     => $aula->fecha_apertura ?? now()->toDateString(),
                'updated_at'         => now(),
            ];

            // Si el docente de Moodle tiene cuenta DOCENTE en el sistema (mismo correo), se vincula el aula
            if ($docenteEmail) {
                $docenteId = DB::table('usuarios_dedte as u')->join('roles as r', 'r.id', '=', 'u.rol_id')
                    ->where('u.email', $docenteEmail)->where('r.codigo', 'DOCENTE')->value('u.id');
                if ($docenteId) {
                    $aulaPayload['docente_id'] = $docenteId;
                }
            }

            if ($aula) {
                DB::table('aulas_apertura')->where('id', $aula->id)->update($aulaPayload);
                $aulaId = $aula->id;
            } else {
                $aulaPayload['created_at'] = now();
                $aulaId = DB::table('aulas_apertura')->insertGetId($aulaPayload);
            }

            // 4. Upsert en monitoreo_academico
            $mon = DB::table('monitoreo_academico')->where('aula_id', $aulaId)->first();
            $monPayload = [
                'aula_id'            => $aulaId,
                'inscritos'          => $inscritos,
                'activos'            => $activos,
                'aprobados'          => $aprobados,
                'reprobados'         => $reprobados,
                'segunda_instancia'  => $segundaInst,
                'sin_nota'           => $sinNota,
                'promedio_notas'     => $promNotas,
                'promedio_aprobados' => $promAprob,
                'densidad_pct'       => $densidad,
                'fecha_corte'        => now()->toDateString(),
                'updated_at'         => now(),
            ];
            if ($mon) {
                DB::table('monitoreo_academico')->where('id', $mon->id)->update($monPayload);
            } else {
                $monPayload['created_at'] = now();
                DB::table('monitoreo_academico')->insert($monPayload);
            }

            // 5. Upsert en evaluacion_riesgo
            $riesgo = DB::table('evaluacion_riesgo')->where('aula_id', $aulaId)->first();
            $riesgoPayload = [
                'aula_id'          => $aulaId,
                'total_inscritos'  => $inscritos,
                'retiros'          => $retiros,
                'retiros_formales' => 0,
                'en_mora'          => 0,
                'alertas_7d'       => $al7,
                'alertas_14d'      => $al14,
                'alertas_21d'      => $al21,
                'tasa_desercion'   => $tasaDesercion,
                'semaforo'         => $semaforo,
                'observacion'      => mb_substr($obs, 0, 255),
                'fecha_evaluacion' => now()->toDateString(),
                'updated_at'       => now(),
            ];
            if ($riesgo) {
                DB::table('evaluacion_riesgo')->where('id', $riesgo->id)->update($riesgoPayload);
            } else {
                $riesgoPayload['created_at'] = now();
                DB::table('evaluacion_riesgo')->insert($riesgoPayload);
            }

            $cursosSync++;
            $totalEstudiantes += $inscritos;
            $totalAprobados += $aprobados;
            $totalReprobados += $reprobados;
            if ($calificados > 0) {
                $sumaPromedios += $promNotas;
                $cursosConNotas++;
            }

            $detalleCursos[] = [
                'moodle_course_id' => $courseId,
                'sigla'            => $sigla,
                'grupo'            => $grupo,
                'materia'          => $fullname,
                'inscritos'        => $inscritos,
                'aprobados'        => $aprobados,
                'reprobados'       => $reprobados,
                'promedio_notas'   => $promNotas,
                'semaforo'         => $semaforo,
            ];
        }

        $promGlobal = $cursosConNotas > 0 ? round($sumaPromedios / $cursosConNotas, 2) : 0.0;
        $resumenMsg = "Sincronizado OK · {$cursosSync} cursos, {$totalEstudiantes} est., {$totalAprobados} aprob., prom {$promGlobal} pts";

        DB::table('entornos_moodle')->where('id', $entorno->id)->update([
            'ultima_sinc'         => now(),
            'ultimo_mensaje_sinc' => mb_substr($resumenMsg, 0, 250),
            'updated_at'          => now(),
        ]);

        return [
            'entorno_id'        => $entorno->id,
            'codigo'            => $entorno->codigo,
            'sitename'          => $siteInfo['sitename'],
            'release'           => $siteInfo['release'],
            'cursos_sinc'       => $cursosSync,
            'total_estudiantes' => $totalEstudiantes,
            'total_aprobados'   => $totalAprobados,
            'total_reprobados'  => $totalReprobados,
            'promedio_global'   => $promGlobal,
            'sincronizado_en'   => now()->format('H:i:s'),
            'cursos'            => $detalleCursos,
            'message'           => $resumenMsg,
        ];
    }
}
