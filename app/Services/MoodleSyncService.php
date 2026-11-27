<?php

namespace App\Services;

use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Integracion con Moodle 5.1 por Web Services REST (solo lectura).
 *
 * Segun el relevamiento DEDTE (entrevista y Res. ICU 053/2023, Art. 56) las aulas las habilita la DTIC
 * automaticamente desde la programacion academica: el sistema NO crea cursos, los lee y controla su apertura.
 *
 * Funciones de Moodle que usa (deben estar en el servicio externo del token):
 *   core_webservice_get_site_info, core_course_get_courses, core_enrol_get_enrolled_users,
 *   gradereport_user_get_grade_items                      (obligatorias)
 *   core_course_get_categories, core_course_get_contents,
 *   core_completion_get_activities_completion_status       (opcionales: si faltan, se avisa y se sigue)
 */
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

    // =====================================================================================
    // Convenciones de nombres de la UAGRM
    // =====================================================================================

    /**
     * Nombre corto real "[1-2026] DER100-DV" -> gestion 2026-1, sigla DER100, grupo DV.
     * Tambien acepta "DER100-DV" (sin gestion). El nombre completo "[1-2026] INTRODUCCION AL DERECHO - DV"
     * da la materia sin el prefijo de gestion ni el sufijo de grupo.
     */
    public static function parsearCurso(string $shortname, string $fullname, string $gestionDefecto): array
    {
        $corto = trim($shortname);
        $completo = trim($fullname) !== '' ? trim($fullname) : $corto;
        $gestion = null;
        $sigla = null;
        $grupo = null;

        $patGestion = '/^\[\s*(\d)\s*-\s*(\d{4})\s*\]\s*/u';
        if (preg_match($patGestion, $corto, $m)) {
            $gestion = "{$m[2]}-{$m[1]}";
            $corto = trim(preg_replace($patGestion, '', $corto));
        } elseif (preg_match($patGestion, $completo, $m)) {
            $gestion = "{$m[2]}-{$m[1]}";
        }

        // SIGLA-GRUPO: "DER100-DV", "INF513-SA" o aulas guia como "GUIAE-DV"
        if (preg_match('/^([A-Za-z]{2,8}\d{0,6}[A-Za-z]?)\s*[-_]\s*([A-Za-z0-9]{1,8})$/u', $corto, $m)) {
            $sigla = strtoupper($m[1]);
            $grupo = strtoupper($m[2]);
        } else {
            $limpio = preg_replace('/[^A-Za-z0-9\-]/u', '', $corto);
            $sigla = strtoupper(mb_substr($limpio !== '' ? $limpio : $corto, 0, 20));
            $grupo = 'A';
        }

        $materia = trim(preg_replace($patGestion, '', $completo));
        if ($grupo !== 'A') {
            $materia = trim(preg_replace('/\s*-\s*' . preg_quote($grupo, '/') . '\s*$/iu', '', $materia));
        }
        $materia = trim(preg_replace('/^\[[^\]]*\]\s*/u', '', $materia)); // "[DERECHO] Guía estudiantil"

        return [
            'gestion' => $gestion ?? $gestionDefecto,
            'sigla'   => mb_substr($sigla, 0, 20),
            'grupo'   => mb_substr($grupo, 0, 10),
            'materia' => mb_substr($materia !== '' ? $materia : $completo, 0, 150),
        ];
    }

    /**
     * Categorias UAGRM: Facultad -> Carrera, con la carrera escrita "157-1 Derecho (FCJPSRRII)".
     * Recorre la categoria del curso y sus padres hasta encontrar la carrera y la facultad.
     */
    public static function parsearCategoria(array $categorias, int $categoriaId): array
    {
        $facultad = null;
        $carrera = null;
        $visitadas = 0;
        $id = $categoriaId;
        while ($id > 0 && isset($categorias[$id]) && $visitadas < 10) {
            $nombre = trim(strip_tags((string) ($categorias[$id]['name'] ?? '')));
            if ($carrera === null && preg_match('/^(\d{3}-\d)\s+(.+?)\s*\(([A-Za-z]{3,12})\)\s*$/u', $nombre, $m)) {
                $carrera = $nombre;
                $facultad = $facultad ?? strtoupper($m[3]);
            } elseif ($facultad === null && preg_match('/\(([A-Za-z]{3,12})\)\s*$/u', $nombre, $m)) {
                $facultad = strtoupper($m[1]);
            }
            $id = (int) ($categorias[$id]['parent'] ?? 0);
            $visitadas++;
        }

        return ['facultad' => $facultad, 'carrera' => $carrera];
    }

    /** Respaldo cuando Moodle no expone las categorias: se infiere por la sigla. */
    public static function inferirPorSigla(string $sigla): array
    {
        if (preg_match('/^(CPA|ECO|MAT100)/', $sigla)) {
            return ['facultad' => 'FCCASGCF', 'carrera' => '105-5 Contaduría Pública (FCCASGCF)'];
        }
        if (preg_match('/^DER/', $sigla)) {
            return ['facultad' => 'FCJPSRRII', 'carrera' => '157-1 Derecho (FCJPSRRII)'];
        }
        if (preg_match('/^TSO/', $sigla)) {
            return ['facultad' => 'FCJPSRRII', 'carrera' => '159-2 Trabajo Social (FCJPSRRII)'];
        }
        if (preg_match('/^SIS/', $sigla)) {
            return ['facultad' => 'FICCT', 'carrera' => '187-4 Ingeniería en Sistemas (FICCT)'];
        }
        return ['facultad' => 'FICCT', 'carrera' => '187-3 Ingeniería Informática (FICCT)'];
    }

    private function param(string $clave, $defecto)
    {
        return DB::table('parametros_sistema')->where('clave', $clave)->value('valor') ?? $defecto;
    }

    // =====================================================================================
    // Sincronizacion
    // =====================================================================================

    /**
     * Lee de Moodle los cursos, inscritos, calificaciones, actividades y finalizacion, y actualiza:
     *  - aulas_apertura (control de apertura), monitoreo_academico y evaluacion_riesgo (corte del dia),
     *  - actividades_aula y estudiantes_aula (seguimiento del aprendizaje por estudiante).
     */
    public function syncEntorno(object $entorno): array
    {
        if (empty($entorno->ws_token)) {
            throw new RuntimeException('Este entorno no tiene configurado un Token Web Service (wstoken).');
        }

        $siteInfo = $this->testConnection($entorno);
        $courses = $this->call($entorno->url_base, $entorno->ws_token, 'core_course_get_courses');

        $avisos = [];
        $categorias = [];
        try {
            foreach ($this->call($entorno->url_base, $entorno->ws_token, 'core_course_get_categories') as $c) {
                $categorias[(int) ($c['id'] ?? 0)] = $c;
            }
        } catch (\Throwable $e) {
            $avisos[] = 'core_course_get_categories no está habilitada en el servicio de Moodle: la facultad y la carrera se infieren por la sigla.';
        }

        $gestionActual  = (string) $this->param('GESTION_ACTUAL', '2026-2');
        $notaAprob      = (float) $this->param('NOTA_APROBACION', 51);
        $notaSegunda    = (float) $this->param('NOTA_SEGUNDA_INSTANCIA', 40);
        $diasEst        = (int) $this->param('DIAS_ALERTA_ESTUDIANTE', 14);
        $diasDoc        = (int) $this->param('DIAS_ALERTA_DOCENTE', 14);
        $notaDiagMin    = (float) $this->param('NOTA_MINIMA_DIAGNOSTICA', 80);
        $umbralAmarillo = (float) $this->param('UMBRAL_RIESGO_AMARILLO', 15);
        $umbralRojo     = (float) $this->param('UMBRAL_RIESGO_ROJO', 25);

        $now = time();
        $hoy = now()->toDateString();
        $contenidoDisponible = true;
        $finalizacionDisponible = true;

        $cursosSync = 0;
        $totalEstudiantes = 0;
        $totalAprobados = 0;
        $totalReprobados = 0;
        $estudiantesRiesgo = 0;
        $docentesInactivos = 0;
        $sumaPromedios = 0.0;
        $cursosConNotas = 0;
        $detalleCursos = [];

        foreach ($courses as $course) {
            $courseId = (int) ($course['id'] ?? 0);
            if ($courseId <= 1) {
                continue; // Curso portada del sitio
            }

            $shortname = trim((string) ($course['shortname'] ?? "CRS-{$courseId}"));
            $fullname  = trim((string) ($course['fullname'] ?? $shortname));
            $formato   = trim((string) ($course['format'] ?? 'topics'));
            $curso     = self::parsearCurso($shortname, $fullname, $gestionActual);
            $cat       = self::parsearCategoria($categorias, (int) ($course['categoryid'] ?? 0));

            // ---------- 1. Matriculados: docentes y estudiantes ----------
            $enrolled = [];
            try {
                $enrolled = $this->call($entorno->url_base, $entorno->ws_token, 'core_enrol_get_enrolled_users', ['courseid' => $courseId]);
            } catch (\Throwable $e) {
                $enrolled = [];
            }

            $docentes = [];
            $estudiantes = [];
            foreach ($enrolled as $user) {
                $roles = collect($user['roles'] ?? [])->pluck('shortname')->map(fn ($r) => strtolower((string) $r))->all();
                if (array_intersect(['editingteacher', 'teacher', 'manager'], $roles)) {
                    $docentes[] = $user;
                    continue;
                }
                if (empty($roles) || in_array('student', $roles, true)) {
                    $estudiantes[(int) $user['id']] = $user;
                }
            }
            // Docente titular: el primero con rol editingteacher (o cualquiera con rol docente)
            usort($docentes, function ($a, $b) {
                $ea = collect($a['roles'] ?? [])->pluck('shortname')->contains('editingteacher') ? 0 : 1;
                $eb = collect($b['roles'] ?? [])->pluck('shortname')->contains('editingteacher') ? 0 : 1;
                return $ea <=> $eb;
            });
            $titular = $docentes[0] ?? null;
            $docenteNombre = $titular ? trim((string) ($titular['fullname'] ?? $titular['username'] ?? 'Docente Moodle')) : 'Sin docente matriculado';
            $docenteCodigo = $titular ? mb_substr((string) ($titular['username'] ?? "DOC-{$titular['id']}"), 0, 30) : "SIN-DOC-{$courseId}";
            $docenteEmail  = $titular && isset($titular['email']) ? strtolower(trim((string) $titular['email'])) : null;
            $docenteUltimo = $titular ? (int) ($titular['lastcourseaccess'] ?? $titular['lastaccess'] ?? 0) : 0;

            $inscritos = count($estudiantes);
            $activos = 0;
            $al7 = 0;
            $al14 = 0;
            $al21 = 0;
            foreach ($estudiantes as $est) {
                $last = (int) ($est['lastcourseaccess'] ?? $est['lastaccess'] ?? 0);
                if ($last <= 0) {
                    $al7++; $al14++; $al21++;
                    continue;
                }
                $dias = ($now - $last) / 86400;
                if ($dias <= 14) { $activos++; }
                if ($dias > 7) { $al7++; }
                if ($dias > 14) { $al14++; }
                if ($dias > 21) { $al21++; }
            }

            // ---------- 2. Estructura del aula: actividades, carpeta pedagogica, retos y diagnostica ----------
            $actividades = [];
            $carpeta = null;
            $cmRetos = [];
            $cmTareas = [];
            $cmDiag = [];
            if ($contenidoDisponible) {
                try {
                    $secciones = $this->call($entorno->url_base, $entorno->ws_token, 'core_course_get_contents', ['courseid' => $courseId]);
                    $orden = 0;
                    $carpeta = false;
                    foreach ($secciones as $sec) {
                        foreach (($sec['modules'] ?? []) as $mod) {
                            $modname = (string) ($mod['modname'] ?? '');
                            if (in_array($modname, ['label', 'unilabel', 'qbank'], true)) {
                                continue; // etiquetas y bancos de preguntas no son actividades del estudiante
                            }
                            $cmid = (int) ($mod['id'] ?? 0);
                            $nombre = trim(html_entity_decode(strip_tags((string) ($mod['name'] ?? '')), ENT_QUOTES | ENT_HTML5, 'UTF-8'));
                            $actividades[$cmid] = [
                                'cmid'             => $cmid,
                                'nombre'           => mb_substr($nombre, 0, 200),
                                'modulo'           => mb_substr($modname, 0, 30),
                                'seccion'          => mb_substr(trim(strip_tags((string) ($sec['name'] ?? ''))), 0, 150),
                                'orden'            => ++$orden,
                                'con_finalizacion' => ((int) ($mod['completion'] ?? 0)) > 0,
                            ];
                            if (preg_match('/carpeta\s+pedag/iu', $nombre)) {
                                $carpeta = true;
                            }
                            if ($modname === 'assign') {
                                $cmTareas[] = $cmid;
                                if (preg_match('/\breto/iu', $nombre)) {
                                    $cmRetos[] = $cmid;
                                }
                            }
                            if ($modname === 'quiz' && preg_match('/diagn|conocimientos\s+previos/iu', $nombre)) {
                                $cmDiag[] = $cmid;
                            }
                        }
                    }
                } catch (\Throwable $e) {
                    $contenidoDisponible = false;
                    $carpeta = null;
                    $actividades = [];
                    $avisos[] = 'core_course_get_contents no está habilitada en el servicio de Moodle: no se verifica la carpeta pedagógica ni la lista de actividades.';
                }
            }
            if (empty($cmRetos)) {
                $cmRetos = $cmTareas; // si ninguna tarea se llama "Reto", se cuentan todas las tareas
            }

            // ---------- 3. Calificaciones del libro de notas (escala 0-100) ----------
            $notasPorUsuario = [];
            $diagPorUsuario = [];
            $retosCalificados = [];
            if ($inscritos > 0) {
                try {
                    $gradeReport = $this->call($entorno->url_base, $entorno->ws_token, 'gradereport_user_get_grade_items', ['courseid' => $courseId]);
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
                            $cmidItem = (int) ($item['cmid'] ?? 0);
                            if (($item['itemtype'] ?? '') === 'course') {
                                $notaCurso = $pct;
                                continue;
                            }
                            $itemsNorm[] = $pct;
                            $esDiag = in_array($cmidItem, $cmDiag, true)
                                || (($item['itemmodule'] ?? '') === 'quiz' && preg_match('/diagn|conocimientos\s+previos/iu', (string) ($item['itemname'] ?? '')));
                            if ($esDiag) {
                                $diagPorUsuario[$uid] = $pct;
                            }
                            if ($cmidItem && in_array($cmidItem, $cmRetos, true)) {
                                $retosCalificados[$uid] = ($retosCalificados[$uid] ?? 0) + 1;
                            }
                        }
                        if ($notaCurso !== null) {
                            $notasPorUsuario[$uid] = $notaCurso;
                        } elseif (!empty($itemsNorm)) {
                            $notasPorUsuario[$uid] = round(array_sum($itemsNorm) / count($itemsNorm), 2);
                        }
                    }
                } catch (\Throwable $e) {
                    $avisos[] = 'gradereport_user_get_grade_items no respondió en algún curso: esos estudiantes quedan "sin nota".';
                }
            }

            // ---------- 4. Finalizacion de actividades por estudiante (lista de cotejo) ----------
            $finalizacion = [];
            if ($finalizacionDisponible && $inscritos > 0 && $inscritos <= 400) {
                foreach (array_keys($estudiantes) as $uid) {
                    try {
                        $st = $this->call($entorno->url_base, $entorno->ws_token, 'core_completion_get_activities_completion_status', [
                            'courseid' => $courseId,
                            'userid'   => $uid,
                        ]);
                        foreach (($st['statuses'] ?? []) as $s) {
                            $finalizacion[$uid][(int) ($s['cmid'] ?? 0)] = (int) ($s['state'] ?? 0);
                        }
                    } catch (\Throwable $e) {
                        $finalizacionDisponible = false;
                        $finalizacion = [];
                        $avisos[] = 'core_completion_get_activities_completion_status no está habilitada en el servicio de Moodle: el avance por actividad no se calcula.';
                        break;
                    }
                }
            }
            $totalSeguibles = count(array_filter($actividades, fn ($a) => $a['con_finalizacion']));

            // ---------- 5. Indicadores del reporte oficial DEDTE ----------
            $aprobados = 0; $reprobados = 0; $segundaInst = 0; $sinNota = 0; $repCero = 0;
            $notasTodas = []; $notasAprob = []; $notasReprob = []; $notasReprobSin0 = [];
            foreach (array_keys($estudiantes) as $uid) {
                if (!array_key_exists($uid, $notasPorUsuario)) {
                    $sinNota++;
                    continue;
                }
                $nota = $notasPorUsuario[$uid];
                $notasTodas[] = $nota;
                if ($nota >= $notaAprob) {
                    $aprobados++;
                    $notasAprob[] = $nota;
                } else {
                    $reprobados++;
                    $notasReprob[] = $nota;
                    if ($nota <= 0) {
                        $repCero++;
                    } else {
                        $notasReprobSin0[] = $nota;
                    }
                    if ($nota >= $notaSegunda) {
                        $segundaInst++;
                    }
                }
            }
            $prom = fn (array $v) => !empty($v) ? round(array_sum($v) / count($v), 2) : 0.0;
            $promNotas = $prom($notasTodas);
            $promAprob = $prom($notasAprob);
            $densidad  = $inscritos > 0 ? round(($activos * 100) / $inscritos, 2) : 0.0;

            $retiros = $al21;
            $tasaDesercion = $inscritos > 0 ? round(($retiros * 100) / $inscritos, 2) : 0.0;
            $calificados = count($notasTodas);
            $tasaAprobCurso = $calificados > 0 ? ($aprobados * 100) / $calificados : 100;
            if ($tasaDesercion >= $umbralRojo || ($calificados > 0 && $tasaAprobCurso < 50)) {
                $semaforo = 'ROJO';
                $obs = "Alerta Moodle ({$siteInfo['sitename']}): deserción {$tasaDesercion}%, aprobación {$aprobados}/{$calificados}.";
            } elseif ($tasaDesercion >= $umbralAmarillo || ($calificados > 0 && $tasaAprobCurso < 70)) {
                $semaforo = 'AMARILLO';
                $obs = "Seguimiento preventivo Moodle ({$siteInfo['sitename']}): promedio {$promNotas} pts.";
            } else {
                $semaforo = 'VERDE';
                $obs = "Sincronizado desde Moodle {$siteInfo['release']} ({$calificados} calificados).";
            }

            // ---------- 6. Control de apertura (CU3) ----------
            $visible = ((int) ($course['visible'] ?? 1)) === 1;
            $mosaico = $formato === 'tiles';
            $diasDocente = $docenteUltimo > 0 ? (int) floor(($now - $docenteUltimo) / 86400) : null;
            $faltas = [];
            if (!$visible) { $faltas[] = 'Aula oculta en Moodle'; }
            if (!$titular) { $faltas[] = 'Sin docente matriculado (aula acéfala)'; }
            if (!$mosaico) { $faltas[] = 'Formato distinto a mosaico'; }
            if ($carpeta === false) { $faltas[] = 'Sin carpeta pedagógica'; }
            if ($titular && $diasDocente === null) {
                $faltas[] = 'El docente nunca ingresó al aula';
            } elseif ($titular && $diasDocente >= $diasDoc) {
                $faltas[] = "Docente sin ingresar hace {$diasDocente} días";
            }
            $docenteAlerta = $titular && ($diasDocente === null || $diasDocente >= $diasDoc);
            if ($docenteAlerta) {
                $docentesInactivos++;
            }
            $estadoAuto = !$visible ? 'PENDIENTE' : (($titular && $mosaico && $carpeta !== false) ? 'APERTURADA' : 'OBSERVADA');

            // ---------- 7. Guardar aula ----------
            $aula = DB::table('aulas_apertura')->where('entorno_id', $entorno->id)->where('moodle_course_id', $courseId)->first();
            if (!$aula) {
                $aula = DB::table('aulas_apertura')->where('entorno_id', $entorno->id)->where('gestion', $curso['gestion'])
                    ->where('sigla', $curso['sigla'])->where('grupo', $curso['grupo'])->first();
                if ($aula && $aula->moodle_course_id && (int) $aula->moodle_course_id !== $courseId) {
                    // Otro curso de Moodle ya usa esa sigla y grupo: se distingue por el id del curso
                    $curso['grupo'] = mb_substr($curso['grupo'] . '-' . $courseId, 0, 10);
                    $aula = null;
                }
            }
            $inferido = self::inferirPorSigla($curso['sigla']);
            $aulaPayload = [
                'entorno_id'            => $entorno->id,
                'moodle_course_id'      => $courseId,
                'origen'                => 'MOODLE',
                'gestion'               => $curso['gestion'],
                'facultad'              => $cat['facultad'] ?? $aula->facultad ?? $inferido['facultad'],
                'carrera'               => $cat['carrera'] ?? $aula->carrera ?? $inferido['carrera'],
                'nivel'                 => $aula->nivel ?? 1,
                'sigla'                 => $curso['sigla'],
                'grupo'                 => $curso['grupo'],
                'materia'               => $curso['materia'],
                'docente_codigo'        => $docenteCodigo,
                'docente_nombre'        => mb_substr($docenteNombre, 0, 150),
                'formato_curso'         => mb_substr($mosaico ? 'Mosaico (tiles)' : ucfirst($formato) . ' (Moodle)', 0, 40),
                'carpeta_pedagogica'    => $carpeta === null ? 'Sin verificar' : ($carpeta ? 'Presente' : 'No encontrada'),
                'estado_apertura'       => ($aula && $aula->estado_apertura === 'CERRADA') ? 'CERRADA' : $estadoAuto,
                'moodle_visible'        => $visible,
                'docente_matriculado'   => (bool) $titular,
                'formato_mosaico'       => $mosaico,
                'carpeta_presente'      => $carpeta,
                'docente_ultimo_acceso' => $docenteUltimo > 0 ? Carbon::createFromTimestamp($docenteUltimo) : null,
                'verificacion'          => mb_substr(empty($faltas) ? 'Apertura conforme' : implode('; ', $faltas), 0, 255),
                'verificado_en'         => now(),
                'tareas_semanales'      => $aula->tareas_semanales ?? 3,
                'fecha_apertura'        => $aula->fecha_apertura ?? (!empty($course['startdate']) ? Carbon::createFromTimestamp((int) $course['startdate'])->toDateString() : $hoy),
                'updated_at'            => now(),
            ];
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

            // ---------- 8. Corte del dia (un corte por fecha: se conserva el historial) ----------
            $monPayload = [
                'inscritos'                => $inscritos,
                'activos'                  => $activos,
                'aprobados'                => $aprobados,
                'reprobados'               => $reprobados,
                'segunda_instancia'        => $segundaInst,
                'sin_nota'                 => $sinNota,
                'rep_cero'                 => $repCero,
                'promedio_notas'           => $promNotas,
                'promedio_aprobados'       => $promAprob,
                'promedio_reprobados'      => $prom($notasReprob),
                'promedio_reprob_sin_cero' => $prom($notasReprobSin0),
                'densidad_pct'             => $densidad,
                'updated_at'               => now(),
            ];
            $this->guardarCorte('monitoreo_academico', 'fecha_corte', $aulaId, $hoy, $monPayload);

            $this->guardarCorte('evaluacion_riesgo', 'fecha_evaluacion', $aulaId, $hoy, [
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
                'updated_at'       => now(),
            ]);

            // ---------- 9. Actividades y estudiantes (seguimiento del aprendizaje) ----------
            if ($contenidoDisponible) {
                foreach ($actividades as $act) {
                    DB::table('actividades_aula')->updateOrInsert(
                        ['aula_id' => $aulaId, 'cmid' => $act['cmid']],
                        array_merge($act, ['updated_at' => now(), 'created_at' => now()])
                    );
                }
                DB::table('actividades_aula')->where('aula_id', $aulaId)->whereNotIn('cmid', array_keys($actividades) ?: [0])->delete();
            }

            $riesgoAula = 0;
            foreach ($estudiantes as $uid => $est) {
                $last = (int) ($est['lastcourseaccess'] ?? $est['lastaccess'] ?? 0);
                $dias = $last > 0 ? (int) floor(($now - $last) / 86400) : null;
                $nota = $notasPorUsuario[$uid] ?? null;
                $diag = $diagPorUsuario[$uid] ?? null;
                $estados = $finalizacion[$uid] ?? [];
                if ($totalSeguibles > 0) {
                    // Solo cuentan las actividades del aula que tienen seguimiento de finalizacion
                    $estados = array_intersect_key($estados, array_filter($actividades, fn ($a) => $a['con_finalizacion']));
                }
                $seguibles = $totalSeguibles > 0 ? $totalSeguibles : count($estados);
                $completadas = count(array_filter($estados, fn ($s) => $s >= 1));
                $retosEnt = !empty($estados)
                    ? count(array_filter($cmRetos, fn ($cm) => ($estados[$cm] ?? 0) >= 1))
                    : (int) ($retosCalificados[$uid] ?? 0);

                $estado = 'AL_DIA';
                $motivos = [];
                if ($dias === null) {
                    $estado = 'SIN_INGRESO';
                    $motivos[] = 'Nunca ingresó al aula';
                } elseif ($dias >= $diasEst) {
                    $estado = 'EN_RIESGO';
                    $motivos[] = "Sin ingresar hace {$dias} días";
                }
                if ($diag !== null && $diag < $notaDiagMin) {
                    $estado = $estado === 'AL_DIA' ? 'EN_RIESGO' : $estado;
                    $motivos[] = "Diagnóstica {$diag} < {$notaDiagMin}";
                } elseif ($diag === null && !empty($cmDiag) && $dias !== null) {
                    $motivos[] = 'No rindió la evaluación diagnóstica';
                }
                if ($nota !== null && $nota < $notaAprob) {
                    $motivos[] = "Nota actual {$nota} < {$notaAprob}";
                }
                if ($estado !== 'AL_DIA') {
                    $riesgoAula++;
                }

                DB::table('estudiantes_aula')->updateOrInsert(
                    ['aula_id' => $aulaId, 'moodle_user_id' => $uid],
                    [
                        'nombre'                  => mb_substr(trim((string) ($est['fullname'] ?? ($est['username'] ?? "Estudiante {$uid}"))), 0, 150),
                        'ultimo_acceso'           => $last > 0 ? Carbon::createFromTimestamp($last) : null,
                        'dias_sin_acceso'         => $dias,
                        'nota_final'              => $nota,
                        'nota_diagnostica'        => $diag,
                        'actividades_completadas' => $completadas,
                        'actividades_total'       => $seguibles,
                        'avance_pct'              => $seguibles > 0 ? round(($completadas * 100) / $seguibles, 2) : 0,
                        'retos_entregados'        => $retosEnt,
                        'retos_total'             => count($cmRetos),
                        'estado'                  => $estado,
                        'motivo'                  => mb_substr(implode('; ', $motivos), 0, 255) ?: null,
                        'finalizacion'            => !empty($estados) ? json_encode($estados) : null,
                        'updated_at'              => now(),
                        'created_at'              => now(),
                    ]
                );
            }
            // Estudiantes que ya no estan inscritos en Moodle
            DB::table('estudiantes_aula')->where('aula_id', $aulaId)->whereNotIn('moodle_user_id', array_keys($estudiantes) ?: [0])->delete();
            $estudiantesRiesgo += $riesgoAula;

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
                'gestion'          => $curso['gestion'],
                'sigla'            => $curso['sigla'],
                'grupo'            => $curso['grupo'],
                'materia'          => $curso['materia'],
                'facultad'         => $aulaPayload['facultad'],
                'carrera'          => $aulaPayload['carrera'],
                'inscritos'        => $inscritos,
                'aprobados'        => $aprobados,
                'reprobados'       => $reprobados,
                'rep_cero'         => $repCero,
                'promedio_notas'   => $promNotas,
                'semaforo'         => $semaforo,
                'estado_apertura'  => $aulaPayload['estado_apertura'],
                'verificacion'     => $aulaPayload['verificacion'],
                'estudiantes_riesgo' => $riesgoAula,
                'actividades'      => count($actividades),
            ];
        }

        $promGlobal = $cursosConNotas > 0 ? round($sumaPromedios / $cursosConNotas, 2) : 0.0;
        $resumenMsg = "Sincronizado OK · {$cursosSync} cursos, {$totalEstudiantes} est., {$totalAprobados} aprob., prom {$promGlobal} pts, {$estudiantesRiesgo} est. en riesgo";

        DB::table('entornos_moodle')->where('id', $entorno->id)->update([
            'ultima_sinc'         => now(),
            'ultimo_mensaje_sinc' => mb_substr($resumenMsg, 0, 250),
            'updated_at'          => now(),
        ]);

        return [
            'entorno_id'         => $entorno->id,
            'codigo'             => $entorno->codigo,
            'sitename'           => $siteInfo['sitename'],
            'release'            => $siteInfo['release'],
            'cursos_sinc'        => $cursosSync,
            'total_estudiantes'  => $totalEstudiantes,
            'total_aprobados'    => $totalAprobados,
            'total_reprobados'   => $totalReprobados,
            'estudiantes_riesgo' => $estudiantesRiesgo,
            'docentes_inactivos' => $docentesInactivos,
            'promedio_global'    => $promGlobal,
            'sincronizado_en'    => now()->format('H:i:s'),
            'cursos'             => $detalleCursos,
            'avisos'             => array_values(array_unique($avisos)),
            'message'            => $resumenMsg,
        ];
    }

    /** Un corte por aula y por dia con origen MOODLE: la sincronizacion del mismo dia lo actualiza. */
    private function guardarCorte(string $tabla, string $campoFecha, int $aulaId, string $fecha, array $datos): void
    {
        $fila = DB::table($tabla)->where('aula_id', $aulaId)->where($campoFecha, $fecha)->where('origen', 'MOODLE')->first();
        if ($fila) {
            DB::table($tabla)->where('id', $fila->id)->update($datos);
            return;
        }
        DB::table($tabla)->insert(array_merge($datos, [
            'aula_id'   => $aulaId,
            $campoFecha => $fecha,
            'origen'    => 'MOODLE',
            'created_at' => now(),
        ]));
    }
}
