<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\MoodleSyncService;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\ValidationException;

class DedteController extends Controller
{
    private function tienePermiso(Request $request, string $permiso): bool
    {
        return in_array($permiso, $request->attributes->get('auth_permisos', []), true);
    }

    /** El rol DOCENTE solo consulta las aulas que tiene asignadas (aulas_apertura.docente_id). */
    private function esDocente(Request $request): bool
    {
        return ($request->attributes->get('auth_user')?->rol_codigo) === 'DOCENTE';
    }

    private function alcanceDocente($query, Request $request, string $aliasAula = 'a')
    {
        if ($this->esDocente($request)) {
            $query->where("{$aliasAula}.docente_id", $request->attributes->get('auth_user')->id);
        }
        return $query;
    }

    /** Ultimo corte de monitoreo y ultima evaluacion de riesgo por aula (evita filas duplicadas). */
    private function ultimoPorAula(string $tabla)
    {
        return DB::table($tabla)->selectRaw('MAX(id) as id, aula_id')->groupBy('aula_id');
    }

    private function escaparLike(string $texto): string
    {
        return str_replace(['\\', '%', '_'], ['\\\\', '\\%', '\\_'], $texto);
    }

    private function registrarBitacora(Request $request, string $accion, string $detalle = ''): void
    {
        $u = $request->attributes->get('auth_user');
        DB::table('bitacora_auditoria')->insert([
            'usuario_id'    => $u?->id,
            'email_intento' => $u?->email,
            'accion'        => $accion,
            'recurso'       => '/' . ltrim($request->path(), '/'),
            'metodo'        => $request->method(),
            'ip'            => $request->ip(),
            'exito'         => true,
            'detalle'       => $detalle,
            'created_at'    => now(),
            'updated_at'    => now(),
        ]);
    }

    // ===================== CONTADOR DE VISITAS (FOOTER) =====================
    public function registrarVisita(Request $request)
    {
        $data = $request->validate([
            'ruta'   => ['required', 'string', 'max:120'],
            'titulo' => ['nullable', 'string', 'max:120'],
        ], [
            'ruta.required' => 'La ruta de la página es obligatoria.',
        ]);

        $ruta = $data['ruta'];
        $titulo = $data['titulo'] ?? $ruta;
        $row = DB::table('visitas_pagina')->where('ruta', $ruta)->first();

        if ($row) {
            DB::table('visitas_pagina')->where('id', $row->id)->update([
                'contador'   => $row->contador + 1,
                'titulo'     => $titulo,
                'updated_at' => now(),
            ]);
            $actual = $row->contador + 1;
        } else {
            DB::table('visitas_pagina')->insert([
                'ruta'       => $ruta,
                'titulo'     => $titulo,
                'contador'   => 1,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
            $actual = 1;
        }

        $totalSitio = (int) DB::table('visitas_pagina')->sum('contador');

        return response()->json([
            'ruta'        => $ruta,
            'visitas'     => $actual,
            'total_sitio' => $totalSitio,
        ]);
    }

    // ===================== BÚSQUEDA GLOBAL (HEADER) =====================
    public function busquedaGlobal(Request $request)
    {
        $q = trim((string) $request->query('q', ''));
        if (mb_strlen($q) < 2) {
            return response()->json(['resultados' => []]);
        }

        // Los comodines % y _ escritos por el usuario se buscan como texto literal
        $like = '%' . $this->escaparLike(mb_strtolower($q)) . '%';
        $resultados = [];

        // Cada grupo de resultados solo se devuelve si el rol tiene permiso sobre ese módulo
        // (antes cualquier usuario autenticado veía nombres, correos y CI de los usuarios).
        if ($this->tienePermiso($request, 'apertura.ver')) {
            $aulas = DB::table('aulas_apertura as a')
                ->where(function ($w) use ($like) {
                    $w->whereRaw("LOWER(a.sigla) LIKE ? ESCAPE '\\'", [$like])
                      ->orWhereRaw("LOWER(a.materia) LIKE ? ESCAPE '\\'", [$like])
                      ->orWhereRaw("LOWER(a.docente_nombre) LIKE ? ESCAPE '\\'", [$like])
                      ->orWhereRaw("LOWER(a.facultad) LIKE ? ESCAPE '\\'", [$like]);
                });
            $aulas = $this->alcanceDocente($aulas, $request)->limit(5)->get();
            foreach ($aulas as $a) {
                $resultados[] = ['tipo' => 'Aula (CU3)', 'titulo' => "{$a->sigla}-{$a->grupo} · {$a->materia}", 'subtitulo' => "{$a->facultad} · {$a->docente_nombre}", 'ruta' => '/apertura'];
            }
        }

        if ($this->tienePermiso($request, 'entornos.ver')) {
            $entornos = DB::table('entornos_moodle')
                ->where(function ($w) use ($like) {
                    $w->whereRaw("LOWER(codigo) LIKE ? ESCAPE '\\'", [$like])
                      ->orWhereRaw("LOWER(nombre) LIKE ? ESCAPE '\\'", [$like])
                      ->orWhereRaw("LOWER(tipo) LIKE ? ESCAPE '\\'", [$like]);
                })
                ->limit(4)->get();
            foreach ($entornos as $e) {
                $resultados[] = ['tipo' => 'Entorno Moodle (CU2)', 'titulo' => "{$e->codigo} · {$e->nombre}", 'subtitulo' => "{$e->tipo} · {$e->estado_conexion}", 'ruta' => '/entornos'];
            }
        }

        if ($this->tienePermiso($request, 'admin.gestionar')) {
            $usuarios = DB::table('usuarios_dedte')
                ->where(function ($w) use ($like) {
                    $w->whereRaw("LOWER(nombre) LIKE ? ESCAPE '\\'", [$like])
                      ->orWhereRaw("LOWER(apellido) LIKE ? ESCAPE '\\'", [$like])
                      ->orWhereRaw("LOWER(email) LIKE ? ESCAPE '\\'", [$like])
                      ->orWhereRaw("LOWER(ci) LIKE ? ESCAPE '\\'", [$like]);
                })
                ->limit(4)->get();
            foreach ($usuarios as $u) {
                $resultados[] = ['tipo' => 'Usuario (CU1)', 'titulo' => "{$u->nombre} {$u->apellido}", 'subtitulo' => $u->email, 'ruta' => '/admin'];
            }
        }

        if ($this->tienePermiso($request, 'riesgo.ver')) {
            $riesgos = DB::table('evaluacion_riesgo as r')
                ->join('aulas_apertura as a', 'a.id', '=', 'r.aula_id')
                ->select('r.*', 'a.sigla', 'a.grupo', 'a.materia')
                ->where(function ($w) use ($like) {
                    $w->whereRaw("LOWER(r.semaforo) LIKE ? ESCAPE '\\'", [$like])
                      ->orWhereRaw("LOWER(r.observacion) LIKE ? ESCAPE '\\'", [$like])
                      ->orWhereRaw("LOWER(a.sigla) LIKE ? ESCAPE '\\'", [$like]);
                });
            $riesgos = $this->alcanceDocente($riesgos, $request)->limit(4)->get();
            foreach ($riesgos as $r) {
                $resultados[] = ['tipo' => 'Riesgo (CU5)', 'titulo' => "{$r->sigla}-{$r->grupo} · Semáforo {$r->semaforo}", 'subtitulo' => "Deserción: {$r->tasa_desercion}%", 'ruta' => '/riesgo'];
            }
        }

        return response()->json(['resultados' => $resultados]);
    }

    // ===================== CU6 & CU8: DASHBOARD 360° + FILTROS MULTI-DIMENSIONALES =====================
    public function dashboard(Request $request)
    {
        $facultad  = $request->query('facultad');
        $carrera   = $request->query('carrera');
        $gestion   = $request->query('gestion');
        $nivel     = $request->query('nivel');
        $entornoId = $request->query('entorno_id');

        // Solo el ÚLTIMO corte de monitoreo y la ÚLTIMA evaluación de riesgo de cada aula:
        // con varios cortes por aula, el JOIN directo duplicaba filas e inflaba los KPIs.
        $base = DB::table('aulas_apertura as a')
            ->join('entornos_moodle as e', 'e.id', '=', 'a.entorno_id')
            ->leftJoinSub($this->ultimoPorAula('monitoreo_academico'), 'um', 'um.aula_id', '=', 'a.id')
            ->leftJoin('monitoreo_academico as m', 'm.id', '=', 'um.id')
            ->leftJoinSub($this->ultimoPorAula('evaluacion_riesgo'), 'ur', 'ur.aula_id', '=', 'a.id')
            ->leftJoin('evaluacion_riesgo as r', 'r.id', '=', 'ur.id')
            ->leftJoinSub(
                DB::table('estudiantes_aula')->selectRaw("aula_id, COUNT(*) as est_seguidos, SUM(CASE WHEN estado <> 'AL_DIA' THEN 1 ELSE 0 END) as est_riesgo, AVG(avance_pct) as avance_prom")->groupBy('aula_id'),
                'ea', 'ea.aula_id', '=', 'a.id'
            )
            ->select(
                'a.id', 'a.entorno_id', 'e.codigo as entorno_codigo', 'e.nombre as entorno_nombre',
                'a.gestion', 'a.facultad', 'a.carrera', 'a.nivel', 'a.sigla', 'a.grupo', 'a.materia',
                'a.docente_nombre', 'a.formato_curso', 'a.carpeta_pedagogica', 'a.estado_apertura', 'a.tareas_semanales',
                'a.origen', 'a.moodle_visible', 'a.docente_matriculado', 'a.formato_mosaico', 'a.carpeta_presente',
                'a.docente_ultimo_acceso', 'a.verificacion', 'a.observacion',
                DB::raw('COALESCE(m.rep_cero, 0) as rep_cero'),
                DB::raw('COALESCE(m.promedio_reprobados, 0) as promedio_reprobados'),
                DB::raw('COALESCE(m.promedio_reprob_sin_cero, 0) as promedio_reprob_sin_cero'),
                DB::raw('COALESCE(ea.est_seguidos, 0) as est_seguidos'),
                DB::raw('COALESCE(ea.est_riesgo, 0) as est_riesgo'),
                DB::raw('ROUND(COALESCE(ea.avance_prom, 0), 1) as avance_prom'),
                DB::raw('COALESCE(m.inscritos, 0) as inscritos'),
                DB::raw('COALESCE(m.activos, 0) as activos'),
                DB::raw('COALESCE(m.aprobados, 0) as aprobados'),
                DB::raw('COALESCE(m.reprobados, 0) as reprobados'),
                DB::raw('COALESCE(m.segunda_instancia, 0) as segunda_instancia'),
                DB::raw('COALESCE(m.sin_nota, 0) as sin_nota'),
                DB::raw('COALESCE(m.promedio_notas, 0) as promedio_notas'),
                DB::raw('COALESCE(m.promedio_aprobados, 70) as promedio_aprobados'),
                DB::raw('COALESCE(m.densidad_pct, 0) as densidad_pct'),
                DB::raw('COALESCE(r.retiros, 0) as retiros'),
                DB::raw('COALESCE(r.retiros_formales, 0) as retiros_formales'),
                DB::raw('COALESCE(r.alertas_7d, 0) as alertas_7d'),
                DB::raw('COALESCE(r.alertas_14d, 0) as alertas_14d'),
                DB::raw('COALESCE(r.alertas_21d, 0) as alertas_21d'),
                DB::raw('COALESCE(r.tasa_desercion, 0) as tasa_desercion'),
                DB::raw("COALESCE(r.semaforo, 'VERDE') as semaforo"),
                'r.observacion'
            );

        if ($facultad && $facultad !== 'TODAS') {
            $base->where('a.facultad', $facultad);
        }
        if ($carrera && $carrera !== 'TODAS') {
            $base->where('a.carrera', $carrera);
        }
        if ($gestion && $gestion !== 'TODAS') {
            $base->where('a.gestion', $gestion);
        }
        if ($nivel && $nivel !== 'TODOS') {
            $base->where('a.nivel', (int) $nivel);
        }
        if ($entornoId && $entornoId !== 'TODOS') {
            $base->where('a.entorno_id', (int) $entornoId);
        }
        $this->alcanceDocente($base, $request);

        $materias = $base->orderBy('a.carrera')->orderBy('a.sigla')->orderBy('a.grupo')->get();

        // Alerta de docente: sin ingresar al aula en N dias (entrevista DEDTE: 2 semanas)
        $diasDoc = (int) (DB::table('parametros_sistema')->where('clave', 'DIAS_ALERTA_DOCENTE')->value('valor') ?? 14);
        $alertasDocentes = [];
        foreach ($materias as $m) {
            $m->dias_docente = $m->docente_ultimo_acceso ? (int) now()->diffInDays(\Illuminate\Support\Carbon::parse($m->docente_ultimo_acceso)->startOfDay(), true) : null;
            $m->docente_inactivo = $m->origen === 'MOODLE' && (bool) $m->docente_matriculado && ($m->dias_docente === null || $m->dias_docente >= $diasDoc);
            if ($m->docente_inactivo) {
                $alertasDocentes[] = [
                    'aula_id' => $m->id, 'sigla' => $m->sigla, 'grupo' => $m->grupo, 'materia' => $m->materia,
                    'docente' => $m->docente_nombre, 'dias' => $m->dias_docente,
                ];
            }
        }
        $moodle = $materias->where('origen', 'MOODLE');

        $totalAulas    = $materias->count();
        $totalInsc     = (int) $materias->sum('inscritos');
        $totalAprob    = (int) $materias->sum('aprobados');
        $totalRepro    = (int) $materias->sum('reprobados');
        $total2da      = (int) $materias->sum('segunda_instancia');
        $totalDeserc   = (int) $materias->sum('retiros');
        $totalRetForm  = (int) $materias->sum('retiros_formales');
        $totalAl7      = (int) $materias->sum('alertas_7d');
        $totalAl14     = (int) $materias->sum('alertas_14d');
        $totalAl21     = (int) $materias->sum('alertas_21d');

        $tasaAprob     = $totalInsc > 0 ? round(($totalAprob * 100) / $totalInsc, 2) : 0;
        $tasaRepro     = $totalInsc > 0 ? round(($totalRepro * 100) / $totalInsc, 2) : 0;
        $tasa2da       = $totalInsc > 0 ? round(($total2da * 100) / $totalInsc, 2) : 0;
        $tasaDeserc    = $totalInsc > 0 ? round(($totalDeserc * 100) / $totalInsc, 2) : 0;
        $promGeneral   = $totalAulas > 0 ? round((float) $materias->avg('promedio_notas'), 1) : 0;
        $promAprob     = $totalAulas > 0 ? round((float) $materias->avg('promedio_aprobados'), 1) : 0;
        $cargaMedia    = $totalAulas > 0 ? round($totalInsc / $totalAulas, 1) : 0;
        $aulasSobrec   = $materias->where('inscritos', '>', 40)->count();

        $kpis = [
            'total_aulas'       => $totalAulas,
            'total_entornos'    => DB::table('entornos_moodle')->count(),
            'total_inscritos'   => $totalInsc,
            'total_activos'     => (int) $materias->sum('activos'),
            'total_aprobados'   => $totalAprob,
            'total_reprobados'  => $totalRepro,
            'tasa_aprobacion'   => $tasaAprob,
            'tasa_reprobacion'  => $tasaRepro,
            'segunda_instancia' => $total2da,
            'tasa_segunda_inst' => $tasa2da,
            'total_desercion'   => $totalDeserc,
            'retiros_formales'  => $totalRetForm,
            'tasa_desercion'    => $tasaDeserc,
            'alertas_7d'        => $totalAl7,
            'alertas_14d'       => $totalAl14,
            'alertas_21d'       => $totalAl21,
            'promedio_global'   => $promGeneral,
            'promedio_aprobados'=> $promAprob,
            'carga_media'       => $cargaMedia,
            'aulas_sobrecarga'  => $aulasSobrec,
            'desercion_media'   => $tasaDeserc,
            'semaforo_verde'    => $materias->where('semaforo', 'VERDE')->count(),
            'semaforo_amarillo' => $materias->where('semaforo', 'AMARILLO')->count(),
            'semaforo_rojo'     => $materias->where('semaforo', 'ROJO')->count(),
            // Indicadores del reporte oficial RendimientoAcadVirtual (DEDTE)
            'total_rep_cero'    => (int) $materias->sum('rep_cero'),
            'tasa_rep_cero'     => $totalInsc > 0 ? round(((int) $materias->sum('rep_cero') * 100) / $totalInsc, 2) : 0,
            'total_sin_nota'    => (int) $materias->sum('sin_nota'),
            'tasa_sin_nota'     => $totalInsc > 0 ? round(((int) $materias->sum('sin_nota') * 100) / $totalInsc, 2) : 0,
            'promedio_reprobados'      => round((float) $materias->where('reprobados', '>', 0)->avg('promedio_reprobados'), 1),
            'promedio_reprob_sin_cero' => round((float) $materias->where('reprobados', '>', 0)->avg('promedio_reprob_sin_cero'), 1),
            // Control de apertura (CU3) con datos reales de Moodle
            'aulas_moodle'      => $moodle->count(),
            'aulas_con_docente' => $moodle->where('docente_matriculado', true)->count(),
            'aulas_acefalas'    => $moodle->filter(fn ($m) => $m->docente_matriculado !== null && !$m->docente_matriculado)->count(),
            'aulas_mosaico'     => $moodle->filter(fn ($m) => (bool) $m->formato_mosaico)->count(),
            'aulas_con_carpeta' => $moodle->filter(fn ($m) => (bool) $m->carpeta_presente)->count(),
            'aulas_observadas'  => $materias->where('estado_apertura', 'OBSERVADA')->count(),
            'docentes_inactivos'=> count($alertasDocentes),
            'dias_alerta_docente' => $diasDoc,
            // Seguimiento del aprendizaje por estudiante
            'estudiantes_seguidos' => (int) $materias->sum('est_seguidos'),
            'estudiantes_riesgo'   => (int) $materias->sum('est_riesgo'),
            'avance_promedio'      => round((float) $materias->where('est_seguidos', '>', 0)->avg('avance_prom'), 1),
            'total_pagos_bs'    => round((float) DB::table('pagos_transacciones')
                ->where('estado', 'PAGADO')
                ->when($this->esDocente($request), fn ($q) => $q->where('usuario_id', $request->attributes->get('auth_user')->id))
                ->sum('monto'), 2),
        ];

        // Radar Pentagonal 360° (Diagnóstico en Vivo vs Ideal ICU 053/2023)
        $radar = [
            ['eje' => 'Infraestructura',     'actual' => 100, 'ideal' => 100],
            ['eje' => 'Retención Activa',    'actual' => max(0, round(100 - $tasaDeserc, 1)), 'ideal' => 90],
            ['eje' => 'Calidad de Notas',    'actual' => min(100, round($promAprob, 1)), 'ideal' => 80],
            ['eje' => 'Aulas Mosaico 5.1',   'actual' => 100, 'ideal' => 100],
            ['eje' => 'Tasa Aprobación',     'actual' => $tasaAprob, 'ideal' => 80],
        ];

        // Benchmarking Docente entre Paralelos (materias con la misma sigla y distintos grupos)
        $benchmarking = [];
        foreach ($materias->groupBy('sigla') as $sigla => $grupos) {
            if ($grupos->count() >= 2) {
                $ordenados = $grupos->sortByDesc(fn ($g) => $g->inscritos > 0 ? ($g->aprobados / $g->inscritos) : 0)->values();
                $a = $ordenados[0];
                $b = $ordenados[1];
                $pctA = $a->inscritos > 0 ? round(($a->aprobados * 100) / $a->inscritos, 1) : 0;
                $pctB = $b->inscritos > 0 ? round(($b->aprobados * 100) / $b->inscritos, 1) : 0;
                $benchmarking[] = [
                    'sigla'   => $sigla,
                    'materia' => $a->materia,
                    'brecha'  => round(abs($pctA - $pctB), 1),
                    'grupo_a' => ['grupo' => $a->grupo, 'docente' => $a->docente_nombre, 'aprob_pct' => $pctA, 'prom' => $a->promedio_notas],
                    'grupo_b' => ['grupo' => $b->grupo, 'docente' => $b->docente_nombre, 'aprob_pct' => $pctB, 'prom' => $b->promedio_notas],
                ];
            }
        }

        // Correlación Carga Operativa (tareas/semana) vs % Deserción
        $correlacion = $materias->groupBy('tareas_semanales')->map(function ($g, $tareas) {
            return ['tareas' => (int) $tareas, 'desercion' => round((float) $g->avg('tasa_desercion'), 1), 'aulas' => $g->count()];
        })->sortBy('tareas')->values();

        // Filtros disponibles para los selects
        $filtros = [
            'entornos'   => DB::table('entornos_moodle')->select('id', 'codigo', 'nombre')->orderBy('id')->get(),
            'facultades' => DB::table('aulas_apertura')->distinct()->orderBy('facultad')->pluck('facultad'),
            'carreras'   => DB::table('aulas_apertura')->distinct()->orderBy('carrera')->pluck('carrera'),
            'gestiones'  => DB::table('aulas_apertura')->distinct()->orderByDesc('gestion')->pluck('gestion'),
            'niveles'    => DB::table('aulas_apertura')->distinct()->orderBy('nivel')->pluck('nivel'),
        ];

        $porFacultad = $materias->groupBy('facultad')->map(function ($g, $fac) {
            $insc = (int) $g->sum('inscritos');
            $aprob = (int) $g->sum('aprobados');
            return [
                'facultad'   => $fac,
                'aulas'      => $g->count(),
                'inscritos'  => $insc,
                'aprobados'  => $aprob,
                'promedio'   => round((float) $g->avg('promedio_notas'), 2),
                'desercion'  => round((float) $g->avg('tasa_desercion'), 2),
            ];
        })->values();

        $docenteId = $this->esDocente($request) ? $request->attributes->get('auth_user')->id : null;
        $porEntorno = DB::table('entornos_moodle as e')
            ->leftJoin('aulas_apertura as a', function ($j) use ($docenteId) {
                $j->on('a.entorno_id', '=', 'e.id');
                if ($docenteId) {
                    $j->where('a.docente_id', '=', $docenteId);
                }
            })
            ->leftJoinSub($this->ultimoPorAula('monitoreo_academico'), 'um', 'um.aula_id', '=', 'a.id')
            ->leftJoin('monitoreo_academico as m', 'm.id', '=', 'um.id')
            ->select(
                'e.codigo', 'e.nombre', 'e.tipo', 'e.estado_conexion',
                DB::raw('COUNT(DISTINCT a.id) as aulas'),
                DB::raw('COALESCE(SUM(m.inscritos), 0) as inscritos'),
                DB::raw('ROUND(COALESCE(AVG(m.promedio_notas), 0), 2) as promedio')
            )
            ->groupBy('e.codigo', 'e.nombre', 'e.tipo', 'e.estado_conexion')
            ->get();

        $topVisitas = DB::table('visitas_pagina')->orderByDesc('contador')->limit(6)->get();
        $evolucion  = DB::table('historicos_semestrales')
            ->select('gestion', DB::raw('SUM(total_inscritos) as inscritos'), DB::raw('ROUND(AVG(tasa_aprobacion),2) as aprobacion'), DB::raw('ROUND(AVG(tasa_desercion),2) as desercion'))
            ->groupBy('gestion')->orderBy('gestion')->get();

        return response()->json([
            'kpis'         => $kpis,
            'materias'     => $materias,
            'radar'        => $radar,
            'benchmarking' => $benchmarking,
            'correlacion'  => $correlacion,
            'filtros'      => $filtros,
            'por_facultad' => $porFacultad,
            'por_entorno'  => $porEntorno,
            'top_visitas'  => $topVisitas,
            'evolucion'    => $evolucion,
            'alertas_docentes' => $alertasDocentes,
        ]);
    }

    // ===================== SEGUIMIENTO DEL APRENDIZAJE POR ESTUDIANTE (lista de cotejo) =====================
    public function seguimientoAula(Request $request, int $id)
    {
        $aula = DB::table('aulas_apertura as a')
            ->join('entornos_moodle as e', 'e.id', '=', 'a.entorno_id')
            ->where('a.id', $id)
            ->select('a.*', 'e.codigo as entorno_codigo', 'e.nombre as entorno_nombre', 'e.url_base')
            ->first();
        if (!$aula) {
            return response()->json(['message' => 'El aula seleccionada no existe.'], 404);
        }
        // El docente solo puede ver el seguimiento de sus propias aulas
        if ($this->esDocente($request) && (int) $aula->docente_id !== (int) $request->attributes->get('auth_user')->id) {
            return response()->json(['message' => 'Solo puede ver el seguimiento de las aulas que tiene asignadas.'], 403);
        }
        unset($aula->ws_token);

        $actividades = DB::table('actividades_aula')->where('aula_id', $id)->orderBy('orden')->get();
        $estudiantes = DB::table('estudiantes_aula')->where('aula_id', $id)
            ->orderByRaw("CASE estado WHEN 'SIN_INGRESO' THEN 0 WHEN 'EN_RIESGO' THEN 1 ELSE 2 END")
            ->orderBy('avance_pct')->orderBy('nombre')->get()
            ->map(function ($e) {
                $e->finalizacion = $e->finalizacion ? json_decode($e->finalizacion, true) : null;
                return $e;
            });

        $notaDiag = (float) (DB::table('parametros_sistema')->where('clave', 'NOTA_MINIMA_DIAGNOSTICA')->value('valor') ?? 80);
        $conDiag = $estudiantes->whereNotNull('nota_diagnostica');
        $resumen = [
            'estudiantes'      => $estudiantes->count(),
            'al_dia'           => $estudiantes->where('estado', 'AL_DIA')->count(),
            'en_riesgo'        => $estudiantes->where('estado', 'EN_RIESGO')->count(),
            'sin_ingreso'      => $estudiantes->where('estado', 'SIN_INGRESO')->count(),
            'avance_promedio'  => round((float) $estudiantes->avg('avance_pct'), 1),
            'diag_rendida'     => $conDiag->count(),
            'diag_promedio'    => round((float) $conDiag->avg('nota_diagnostica'), 1),
            'diag_bajo_minimo' => $conDiag->filter(fn ($e) => (float) $e->nota_diagnostica < $notaDiag)->count(),
            'nota_minima_diag' => $notaDiag,
            'retos_total'      => (int) ($estudiantes->max('retos_total') ?? 0),
            'retos_promedio'   => round((float) $estudiantes->avg('retos_entregados'), 1),
            'actividades'      => $actividades->count(),
            'actualizado'      => $estudiantes->max('updated_at'),
        ];

        $this->registrarBitacora($request, 'VER_SEGUIMIENTO', "Aula #{$id} ({$aula->sigla}-{$aula->grupo})");
        return response()->json(['aula' => $aula, 'resumen' => $resumen, 'actividades' => $actividades, 'estudiantes' => $estudiantes]);
    }

    // ===================== CU2: ENTORNOS MOODLE =====================
    public function entornosIndex()
    {
        $rows = DB::table('entornos_moodle')->orderBy('id')->get()->map(function ($e) {
            $token = (string) ($e->ws_token ?? '');
            $e->tiene_token = $token !== '';
            $e->ws_token_preview = $token !== '' ? substr($token, 0, 4) . '••••' . substr($token, -4) : null;
            unset($e->ws_token);
            return $e;
        });
        return response()->json($rows);
    }

    public function entornosStore(Request $request)
    {
        $d = $request->validate([
            'codigo'          => ['required', 'string', 'max:20', 'unique:entornos_moodle,codigo'],
            'nombre'          => ['required', 'string', 'max:100'],
            'tipo'            => ['required', 'in:VIRTUAL,PRESENCIAL,CAPACITACION'],
            'url_base'        => ['required', 'url', 'max:200'],
            'ws_token'        => ['nullable', 'string', 'max:120'],
            'version_moodle'  => ['required', 'string', 'max:20'],
            'estado_conexion' => ['required', 'in:ACTIVO,INACTIVO,MANTENIMIENTO'],
        ], [
            'codigo.required'   => 'El código del entorno es obligatorio.',
            'codigo.unique'     => 'Ya existe un entorno Moodle con ese código.',
            'nombre.required'   => 'El nombre del entorno es obligatorio.',
            'tipo.in'           => 'El tipo debe ser VIRTUAL, PRESENCIAL o CAPACITACION.',
            'url_base.url'      => 'La URL base debe ser una dirección web válida (https://...).',
            'estado_conexion.in'=> 'El estado debe ser ACTIVO, INACTIVO o MANTENIMIENTO.',
        ]);

        $id = DB::table('entornos_moodle')->insertGetId(array_merge($d, [
            'codigo'      => strtoupper($d['codigo']),
            'ws_token'    => isset($d['ws_token']) && trim($d['ws_token']) !== '' ? trim($d['ws_token']) : null,
            'ultima_sinc' => now(),
            'created_at'  => now(),
            'updated_at'  => now(),
        ]));
        $this->registrarBitacora($request, 'CREAR_ENTORNO', "Entorno #{$id} ({$d['codigo']})");
        return response()->json(['message' => 'Entorno Moodle registrado correctamente.', 'id' => $id], 201);
    }

    public function entornosUpdate(Request $request, int $id)
    {
        if (!DB::table('entornos_moodle')->where('id', $id)->exists()) {
            return response()->json(['message' => 'El entorno Moodle no existe.'], 404);
        }
        $d = $request->validate([
            'codigo'          => ['required', 'string', 'max:20', "unique:entornos_moodle,codigo,{$id}"],
            'nombre'          => ['required', 'string', 'max:100'],
            'tipo'            => ['required', 'in:VIRTUAL,PRESENCIAL,CAPACITACION'],
            'url_base'        => ['required', 'url', 'max:200'],
            'ws_token'        => ['nullable', 'string', 'max:120'],
            'version_moodle'  => ['required', 'string', 'max:20'],
            'estado_conexion' => ['required', 'in:ACTIVO,INACTIVO,MANTENIMIENTO'],
        ], [
            'codigo.unique' => 'Ya existe otro entorno Moodle con ese código.',
            'url_base.url'  => 'La URL base debe ser una dirección web válida.',
        ]);

        $update = [
            'codigo'          => strtoupper($d['codigo']),
            'nombre'          => $d['nombre'],
            'tipo'            => $d['tipo'],
            'url_base'        => $d['url_base'],
            'version_moodle'  => $d['version_moodle'],
            'estado_conexion' => $d['estado_conexion'],
            'updated_at'      => now(),
        ];
        if (!empty($d['ws_token']) && trim($d['ws_token']) !== '') {
            $update['ws_token'] = trim($d['ws_token']);
        }

        DB::table('entornos_moodle')->where('id', $id)->update($update);
        $this->registrarBitacora($request, 'ACTUALIZAR_ENTORNO', "Entorno #{$id} ({$d['codigo']})");
        return response()->json(['message' => 'Entorno Moodle actualizado correctamente.']);
    }

    public function entornosDestroy(Request $request, int $id)
    {
        $enUso = DB::table('aulas_apertura')->where('entorno_id', $id)->exists();
        if ($enUso) {
            return response()->json(['message' => 'No se puede eliminar el entorno porque tiene aulas aperturadas asociadas.'], 422);
        }
        DB::table('entornos_moodle')->where('id', $id)->delete();
        $this->registrarBitacora($request, 'ELIMINAR_ENTORNO', "Entorno #{$id}");
        return response()->json(['message' => 'Entorno Moodle eliminado correctamente.']);
    }

    public function entornosTestMoodle(Request $request, int $id, MoodleSyncService $moodle)
    {
        $entorno = DB::table('entornos_moodle')->where('id', $id)->first();
        if (!$entorno) {
            return response()->json(['message' => 'El entorno Moodle no existe.'], 404);
        }
        try {
            $info = $moodle->testConnection($entorno);
            $this->registrarBitacora($request, 'TEST_MOODLE_API', "Entorno {$entorno->codigo} · {$info['sitename']} ({$info['release']})");
            return response()->json([
                'message' => "Conexión exitosa con {$info['sitename']} (Moodle {$info['release']}).",
                'info'    => $info,
            ]);
        } catch (\Throwable $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }

    public function entornosSyncMoodle(Request $request, int $id, MoodleSyncService $moodle)
    {
        $entorno = DB::table('entornos_moodle')->where('id', $id)->first();
        if (!$entorno) {
            return response()->json(['message' => 'El entorno Moodle no existe.'], 404);
        }
        try {
            $res = $moodle->syncEntorno($entorno);
            $this->registrarBitacora($request, 'SINCRONIZAR_MOODLE', "{$entorno->codigo}: {$res['cursos_sinc']} cursos, {$res['total_estudiantes']} est., prom {$res['promedio_global']}");
            return response()->json($res);
        } catch (\Throwable $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }

    public function syncMoodleActivos(Request $request, MoodleSyncService $moodle)
    {
        $entornos = DB::table('entornos_moodle')
            ->where('estado_conexion', 'ACTIVO')
            ->whereNotNull('ws_token')
            ->where('ws_token', '!=', '')
            ->get();

        if ($entornos->isEmpty()) {
            return response()->json([
                'message'      => 'No hay entornos Moodle activos con Token Web Service (wstoken) configurado. Configúralo en Entornos Moodle (CU2).',
                'sincronizados'=> 0,
                'resultados'   => [],
            ]);
        }

        $resultados = [];
        $errores = [];
        foreach ($entornos as $ent) {
            try {
                $resultados[] = $moodle->syncEntorno($ent);
            } catch (\Throwable $e) {
                $errores[] = "{$ent->codigo}: {$e->getMessage()}";
            }
        }

        $this->registrarBitacora($request, 'SYNC_MOODLE_LIVE', count($resultados) . ' entorno(s) sincronizados en tiempo real');

        return response()->json([
            'message'         => count($resultados) > 0
                ? 'Sincronización en vivo completada (' . count($resultados) . ' entorno(s) Moodle).'
                : ('No se pudo sincronizar: ' . implode(' | ', $errores)),
            'sincronizados'   => count($resultados),
            'errores'         => $errores,
            'resultados'      => $resultados,
            'sincronizado_en' => now()->format('H:i:s'),
        ], count($resultados) > 0 ? 200 : 422);
    }

    // ===================== CU3: APERTURA E INFRAESTRUCTURA =====================
    public function aperturaIndex(Request $request)
    {
        $q = DB::table('aulas_apertura as a')
            ->join('entornos_moodle as e', 'e.id', '=', 'a.entorno_id')
            ->leftJoin('usuarios_dedte as d', 'd.id', '=', 'a.docente_id')
            ->select('a.*', 'e.codigo as entorno_codigo', 'e.nombre as entorno_nombre',
                DB::raw("CASE WHEN d.id IS NULL THEN NULL ELSE d.nombre || ' ' || d.apellido END as docente_cuenta"));
        return response()->json($this->alcanceDocente($q, $request)->orderByDesc('a.id')->get());
    }

    /** Docentes activos con cuenta en el sistema (para asignar el responsable de un aula). */
    public function docentesIndex()
    {
        $rows = DB::table('usuarios_dedte as u')
            ->join('roles as r', 'r.id', '=', 'u.rol_id')
            ->where('r.codigo', 'DOCENTE')
            ->where('u.estado', 'ACTIVO')
            ->select('u.id', 'u.ci', 'u.nombre', 'u.apellido', 'u.email')
            ->orderBy('u.apellido')->get();
        return response()->json($rows);
    }

    /** Valida que docente_id (opcional) sea una cuenta activa con rol DOCENTE. */
    private function validarDocenteId(?int $docenteId): void
    {
        if ($docenteId === null) {
            return;
        }
        $ok = DB::table('usuarios_dedte as u')->join('roles as r', 'r.id', '=', 'u.rol_id')
            ->where('u.id', $docenteId)->where('r.codigo', 'DOCENTE')->where('u.estado', 'ACTIVO')->exists();
        if (!$ok) {
            throw ValidationException::withMessages(['docente_id' => 'El docente asignado debe ser una cuenta activa con rol DOCENTE.']);
        }
    }

    public function aperturaStore(Request $request)
    {
        $d = $request->validate([
            'docente_id'      => ['nullable', 'integer'],
            'entorno_id'      => ['required', 'integer', 'exists:entornos_moodle,id'],
            'gestion'         => ['required', 'string', 'max:15'],
            'facultad'        => ['required', 'string', 'max:100'],
            'carrera'         => ['required', 'string', 'max:120'],
            'sigla'           => ['required', 'string', 'max:20'],
            'grupo'           => ['required', 'string', 'max:10'],
            'materia'         => ['required', 'string', 'max:150'],
            'docente_codigo'  => ['required', 'string', 'max:30'],
            'docente_nombre'  => ['required', 'string', 'max:150'],
            'formato_curso'   => ['required', 'string', 'max:40'],
            'estado_apertura' => ['required', 'in:APERTURADA,PENDIENTE,OBSERVADA,CERRADA'],
        ], [
            'entorno_id.exists' => 'El entorno Moodle seleccionado no existe.',
            'sigla.required'    => 'La sigla de la materia es obligatoria.',
            'materia.required'  => 'El nombre de la materia es obligatorio.',
            'estado_apertura.in'=> 'Estado inválido (APERTURADA, PENDIENTE, OBSERVADA o CERRADA).',
        ]);
        $this->validarDocenteId(isset($d['docente_id']) ? (int) $d['docente_id'] : null);

        $id = DB::table('aulas_apertura')->insertGetId(array_merge($d, [
            'facultad'       => strtoupper($d['facultad']),
            'sigla'          => strtoupper($d['sigla']),
            'grupo'          => strtoupper($d['grupo']),
            'fecha_apertura' => now()->toDateString(),
            'created_at'     => now(),
            'updated_at'     => now(),
        ]));
        $this->registrarBitacora($request, 'CREAR_AULA', "Aula #{$id} ({$d['sigla']}-{$d['grupo']})");
        return response()->json(['message' => 'Aula registrada correctamente.', 'id' => $id], 201);
    }

    public function aperturaUpdate(Request $request, int $id)
    {
        $aula = DB::table('aulas_apertura')->where('id', $id)->first();
        if (!$aula) {
            return response()->json(['message' => 'El aula seleccionada no existe.'], 404);
        }

        // Aula sincronizada desde Moodle: sus datos los define la programacion academica (DTIC) y se actualizan
        // al sincronizar. Aqui solo se controla la apertura: estado, observacion, nivel y cuenta docente vinculada.
        if ($aula->origen === 'MOODLE') {
            $d = $request->validate([
                'estado_apertura' => ['required', 'in:APERTURADA,PENDIENTE,OBSERVADA,CERRADA'],
                'observacion'     => ['nullable', 'string', 'max:255'],
                'nivel'           => ['nullable', 'integer', 'min:1', 'max:12'],
                'docente_id'      => ['nullable', 'integer'],
            ], [
                'estado_apertura.in' => 'Estado inválido (APERTURADA, PENDIENTE, OBSERVADA o CERRADA).',
                'observacion.max'    => 'La observación no puede superar 255 caracteres.',
                'nivel.max'          => 'El nivel debe estar entre 1 y 12.',
            ]);
            $this->validarDocenteId(isset($d['docente_id']) ? (int) $d['docente_id'] : null);
            $cambios = ['estado_apertura' => $d['estado_apertura'], 'observacion' => $d['observacion'] ?? null, 'updated_at' => now()];
            if (array_key_exists('docente_id', $d)) {
                $cambios['docente_id'] = $d['docente_id'];
            }
            if (!empty($d['nivel'])) {
                $cambios['nivel'] = (int) $d['nivel'];
            }
            DB::table('aulas_apertura')->where('id', $id)->update($cambios);
            $this->registrarBitacora($request, 'CONTROL_APERTURA', "Aula #{$id} ({$aula->sigla}-{$aula->grupo}) → {$d['estado_apertura']}");
            return response()->json(['message' => 'Control de apertura actualizado (los demás datos vienen de Moodle).']);
        }

        $d = $request->validate([
            'docente_id'      => ['nullable', 'integer'],
            'entorno_id'      => ['required', 'integer', 'exists:entornos_moodle,id'],
            'gestion'         => ['required', 'string', 'max:15'],
            'facultad'        => ['required', 'string', 'max:100'],
            'carrera'         => ['required', 'string', 'max:120'],
            'sigla'           => ['required', 'string', 'max:20'],
            'grupo'           => ['required', 'string', 'max:10'],
            'materia'         => ['required', 'string', 'max:150'],
            'docente_codigo'  => ['required', 'string', 'max:30'],
            'docente_nombre'  => ['required', 'string', 'max:150'],
            'formato_curso'   => ['required', 'string', 'max:40'],
            'estado_apertura' => ['required', 'in:APERTURADA,PENDIENTE,OBSERVADA,CERRADA'],
        ], [
            'estado_apertura.in' => 'Estado inválido (APERTURADA, PENDIENTE, OBSERVADA o CERRADA).',
        ]);
        $this->validarDocenteId(isset($d['docente_id']) ? (int) $d['docente_id'] : null);

        DB::table('aulas_apertura')->where('id', $id)->update(array_merge($d, [
            'facultad'   => strtoupper($d['facultad']),
            'sigla'      => strtoupper($d['sigla']),
            'grupo'      => strtoupper($d['grupo']),
            'updated_at' => now(),
        ]));
        $this->registrarBitacora($request, 'ACTUALIZAR_AULA', "Aula #{$id} ({$d['sigla']}-{$d['grupo']})");
        return response()->json(['message' => 'Aula actualizada correctamente.']);
    }

    public function aperturaDestroy(Request $request, int $id)
    {
        $aula = DB::table('aulas_apertura')->where('id', $id)->first();
        if (!$aula) {
            return response()->json(['message' => 'El aula seleccionada no existe.'], 404);
        }
        if ($aula->origen === 'MOODLE') {
            return response()->json(['message' => 'Esta aula viene de Moodle (programación académica DTIC): no se elimina aquí; márquela como CERRADA si corresponde.'], 422);
        }
        DB::table('aulas_apertura')->where('id', $id)->delete();
        $this->registrarBitacora($request, 'ELIMINAR_AULA', "Aula #{$id}");
        return response()->json(['message' => 'Aula eliminada correctamente.']);
    }

    // ===================== CU4: MONITOREO ACADÉMICO =====================
    public function monitoreoIndex(Request $request)
    {
        $q = DB::table('monitoreo_academico as m')
            ->join('aulas_apertura as a', 'a.id', '=', 'm.aula_id')
            ->select('m.*', 'a.sigla', 'a.grupo', 'a.materia', 'a.facultad', 'a.origen as aula_origen');
        return response()->json($this->alcanceDocente($q, $request)->orderByDesc('m.id')->get());
    }

    /**
     * Los cortes de un aula vinculada a Moodle salen de la sincronizacion (un corte por dia):
     * cargarlos a mano mezclaria datos y el Centro de Control mostraria el corte manual.
     */
    private function bloquearSiMoodle(int $aulaId, ?object $fila = null)
    {
        $origenAula = DB::table('aulas_apertura')->where('id', $aulaId)->value('origen');
        if ($origenAula === 'MOODLE' || ($fila && ($fila->origen ?? 'MANUAL') === 'MOODLE')) {
            return response()->json(['message' => 'Esta aula está vinculada a Moodle: sus datos se actualizan con "Sincronizar". El registro manual es solo para aulas sin Moodle.'], 422);
        }
        return null;
    }

    /** Aprobados + reprobados no pueden superar a los inscritos del corte. */
    private function validarRendimiento(array $d): void
    {
        if (((int) $d['aprobados'] + (int) $d['reprobados']) > (int) $d['inscritos']) {
            throw ValidationException::withMessages([
                'aprobados' => 'La suma de aprobados y reprobados no puede superar a los inscritos.',
            ]);
        }
    }

    public function monitoreoStore(Request $request)
    {
        $d = $request->validate([
            'aula_id'        => ['required', 'integer', 'exists:aulas_apertura,id'],
            'inscritos'      => ['required', 'integer', 'min:0'],
            'activos'        => ['required', 'integer', 'min:0', 'lte:inscritos'],
            'aprobados'      => ['required', 'integer', 'min:0'],
            'reprobados'     => ['required', 'integer', 'min:0'],
            'promedio_notas' => ['required', 'numeric', 'min:0', 'max:100'],
        ], [
            'aula_id.exists'     => 'El aula seleccionada no existe.',
            'activos.lte'        => 'Los estudiantes activos no pueden superar a los inscritos.',
            'promedio_notas.max' => 'El promedio no puede superar 100 puntos.',
        ]);
        $this->validarRendimiento($d);
        if ($bloqueo = $this->bloquearSiMoodle((int) $d['aula_id'])) {
            return $bloqueo;
        }

        $capacidad = (float) (DB::table('parametros_sistema')->where('clave', 'CAPACIDAD_ESTANDAR_AULA')->value('valor') ?? 50);
        $densidad = $capacidad > 0 ? round(($d['inscritos'] * 100) / $capacidad, 2) : 0;

        $id = DB::table('monitoreo_academico')->insertGetId(array_merge($d, [
            'densidad_pct' => $densidad,
            'fecha_corte'  => now()->toDateString(),
            'created_at'   => now(),
            'updated_at'   => now(),
        ]));
        $this->registrarBitacora($request, 'REGISTRAR_MONITOREO', "Monitoreo #{$id} Aula #{$d['aula_id']}");
        return response()->json(['message' => "Monitoreo guardado (Densidad calculada: {$densidad}%).", 'id' => $id], 201);
    }

    public function monitoreoUpdate(Request $request, int $id)
    {
        $fila = DB::table('monitoreo_academico')->where('id', $id)->first();
        if (!$fila) {
            return response()->json(['message' => 'El registro de monitoreo no existe.'], 404);
        }
        $d = $request->validate([
            'aula_id'        => ['required', 'integer', 'exists:aulas_apertura,id'],
            'inscritos'      => ['required', 'integer', 'min:0'],
            'activos'        => ['required', 'integer', 'min:0', 'lte:inscritos'],
            'aprobados'      => ['required', 'integer', 'min:0'],
            'reprobados'     => ['required', 'integer', 'min:0'],
            'promedio_notas' => ['required', 'numeric', 'min:0', 'max:100'],
        ], [
            'activos.lte'        => 'Los estudiantes activos no pueden superar a los inscritos.',
            'promedio_notas.max' => 'El promedio no puede superar 100 puntos.',
        ]);
        $this->validarRendimiento($d);
        if ($bloqueo = $this->bloquearSiMoodle((int) $d['aula_id'], $fila)) {
            return $bloqueo;
        }

        $capacidad = (float) (DB::table('parametros_sistema')->where('clave', 'CAPACIDAD_ESTANDAR_AULA')->value('valor') ?? 50);
        $densidad = $capacidad > 0 ? round(($d['inscritos'] * 100) / $capacidad, 2) : 0;

        DB::table('monitoreo_academico')->where('id', $id)->update(array_merge($d, [
            'densidad_pct' => $densidad,
            'updated_at'   => now(),
        ]));
        $this->registrarBitacora($request, 'ACTUALIZAR_MONITOREO', "Monitoreo #{$id} (Densidad: {$densidad}%)");
        return response()->json(['message' => "Monitoreo actualizado (Densidad: {$densidad}%)."]);
    }

    public function monitoreoDestroy(Request $request, int $id)
    {
        if (!DB::table('monitoreo_academico')->where('id', $id)->exists()) {
            return response()->json(['message' => 'El registro de monitoreo no existe.'], 404);
        }
        DB::table('monitoreo_academico')->where('id', $id)->delete();
        $this->registrarBitacora($request, 'ELIMINAR_MONITOREO', "Monitoreo #{$id}");
        return response()->json(['message' => 'Registro de monitoreo eliminado correctamente.']);
    }

    // ===================== CU5: DESERCIÓN Y SEMÁFOROS =====================
    public function riesgoIndex(Request $request)
    {
        $q = DB::table('evaluacion_riesgo as r')
            ->join('aulas_apertura as a', 'a.id', '=', 'r.aula_id')
            ->select('r.*', 'a.sigla', 'a.grupo', 'a.materia', 'a.facultad', 'a.origen as aula_origen');
        return response()->json($this->alcanceDocente($q, $request)->orderByDesc('r.tasa_desercion')->get());
    }

    public function riesgoStore(Request $request)
    {
        $d = $request->validate([
            'aula_id'         => ['required', 'integer', 'exists:aulas_apertura,id'],
            'total_inscritos' => ['required', 'integer', 'min:1'],
            'retiros'         => ['required', 'integer', 'min:0', 'lte:total_inscritos'],
            'en_mora'         => ['required', 'integer', 'min:0', 'lte:total_inscritos'],
            'observacion'     => ['nullable', 'string', 'max:255'],
        ], [
            'total_inscritos.min' => 'El total de inscritos debe ser mayor a 0.',
            'retiros.lte'         => 'Los retiros no pueden superar al total de inscritos.',
            'en_mora.lte'         => 'Los estudiantes en mora no pueden superar al total de inscritos.',
        ]);

        if ($bloqueo = $this->bloquearSiMoodle((int) $d['aula_id'])) {
            return $bloqueo;
        }
        $tasa = round(($d['retiros'] * 100) / $d['total_inscritos'], 2);
        $uRojo = (float) (DB::table('parametros_sistema')->where('clave', 'UMBRAL_RIESGO_ROJO')->value('valor') ?? 30);
        $uAmar = (float) (DB::table('parametros_sistema')->where('clave', 'UMBRAL_RIESGO_AMARILLO')->value('valor') ?? 15);
        $semaforo = $tasa >= $uRojo ? 'ROJO' : ($tasa >= $uAmar ? 'AMARILLO' : 'VERDE');

        $id = DB::table('evaluacion_riesgo')->insertGetId(array_merge($d, [
            'tasa_desercion'   => $tasa,
            'semaforo'         => $semaforo,
            'fecha_evaluacion' => now()->toDateString(),
            'created_at'       => now(),
            'updated_at'       => now(),
        ]));
        $this->registrarBitacora($request, 'EVALUAR_RIESGO', "Riesgo #{$id} Semáforo {$semaforo} ({$tasa}%)");
        return response()->json(['message' => "Riesgo evaluado: {$tasa}% → Semáforo {$semaforo}.", 'id' => $id, 'semaforo' => $semaforo], 201);
    }

    public function riesgoUpdate(Request $request, int $id)
    {
        $fila = DB::table('evaluacion_riesgo')->where('id', $id)->first();
        if (!$fila) {
            return response()->json(['message' => 'La evaluación de riesgo no existe.'], 404);
        }
        $d = $request->validate([
            'aula_id'         => ['required', 'integer', 'exists:aulas_apertura,id'],
            'total_inscritos' => ['required', 'integer', 'min:1'],
            'retiros'         => ['required', 'integer', 'min:0', 'lte:total_inscritos'],
            'en_mora'         => ['required', 'integer', 'min:0', 'lte:total_inscritos'],
            'observacion'     => ['nullable', 'string', 'max:255'],
        ], [
            'total_inscritos.min' => 'El total de inscritos debe ser mayor a 0.',
            'retiros.lte'         => 'Los retiros no pueden superar al total de inscritos.',
            'en_mora.lte'         => 'Los estudiantes en mora no pueden superar al total de inscritos.',
        ]);

        if ($bloqueo = $this->bloquearSiMoodle((int) $d['aula_id'], $fila)) {
            return $bloqueo;
        }
        $tasa = round(($d['retiros'] * 100) / $d['total_inscritos'], 2);
        $uRojo = (float) (DB::table('parametros_sistema')->where('clave', 'UMBRAL_RIESGO_ROJO')->value('valor') ?? 30);
        $uAmar = (float) (DB::table('parametros_sistema')->where('clave', 'UMBRAL_RIESGO_AMARILLO')->value('valor') ?? 15);
        $semaforo = $tasa >= $uRojo ? 'ROJO' : ($tasa >= $uAmar ? 'AMARILLO' : 'VERDE');

        DB::table('evaluacion_riesgo')->where('id', $id)->update(array_merge($d, [
            'tasa_desercion' => $tasa,
            'semaforo'       => $semaforo,
            'updated_at'     => now(),
        ]));
        $this->registrarBitacora($request, 'ACTUALIZAR_RIESGO', "Riesgo #{$id} → {$semaforo} ({$tasa}%)");
        return response()->json(['message' => "Evaluación actualizada: {$tasa}% → Semáforo {$semaforo}."]);
    }

    public function riesgoDestroy(Request $request, int $id)
    {
        if (!DB::table('evaluacion_riesgo')->where('id', $id)->exists()) {
            return response()->json(['message' => 'La evaluación de riesgo no existe.'], 404);
        }
        DB::table('evaluacion_riesgo')->where('id', $id)->delete();
        $this->registrarBitacora($request, 'ELIMINAR_RIESGO', "Riesgo #{$id}");
        return response()->json(['message' => 'Evaluación de riesgo eliminada correctamente.']);
    }

    // ===================== CU7: HISTÓRICOS SEMESTRALES =====================
    public function historicosIndex(Request $request)
    {
        $gestA = $request->query('gestion_a');
        $gestB = $request->query('gestion_b');

        $q = DB::table('historicos_semestrales as h')
            ->join('entornos_moodle as e', 'e.id', '=', 'h.entorno_id')
            ->select('h.*', 'e.codigo as entorno_codigo', 'e.nombre as entorno_nombre');

        if ($gestA && $gestB) {
            $q->whereIn('h.gestion', [$gestA, $gestB]);
        }

        return response()->json($q->orderByDesc('h.gestion')->orderBy('h.facultad')->get());
    }

    // ===================== AUDITORÍA Y BITÁCORA =====================
    public function bitacoraIndex()
    {
        $logs = DB::table('bitacora_auditoria as b')
            ->leftJoin('usuarios_dedte as u', 'u.id', '=', 'b.usuario_id')
            ->select('b.*', DB::raw("COALESCE(u.nombre || ' ' || u.apellido, b.email_intento, 'Anónimo') as actor"))
            ->orderByDesc('b.id')->limit(60)->get();

        $topRecursos = DB::table('bitacora_auditoria')
            ->select('recurso', DB::raw('COUNT(*) as accesos'))
            ->groupBy('recurso')->orderByDesc('accesos')->limit(8)->get();

        $resumen = [
            'logins_exitosos' => DB::table('bitacora_auditoria')->where('accion', 'LOGIN_EXITOSO')->count(),
            'logins_fallidos' => DB::table('bitacora_auditoria')->where('accion', 'LOGIN_FALLIDO')->count(),
            'accesos_denegados' => DB::table('bitacora_auditoria')->where('accion', 'ACCESO_DENEGADO')->count(),
            'total_eventos'   => DB::table('bitacora_auditoria')->count(),
        ];

        return response()->json([
            'logs'         => $logs,
            'top_recursos' => $topRecursos,
            'resumen'      => $resumen,
        ]);
    }

    // ===================== CU1: ADMINISTRACIÓN (USUARIOS, ROLES/RBAC, PARÁMETROS) =====================
    public function adminData()
    {
        $usuarios = DB::table('usuarios_dedte as u')
            ->join('roles as r', 'r.id', '=', 'u.rol_id')
            ->select('u.id', 'u.ci', 'u.nombre', 'u.apellido', 'u.email', 'u.telefono', 'u.estado', 'u.rol_id', 'r.codigo as rol_codigo', 'r.nombre as rol_nombre')
            ->orderBy('u.id')->get();
        $permisos = DB::table('permisos')->orderBy('modulo')->orderBy('id')->get();
        $asignados = DB::table('rol_permiso')->get()->groupBy('rol_id');
        $roles = DB::table('roles')->orderBy('id')->get()->map(function ($r) use ($asignados) {
            $r->permiso_ids = isset($asignados[$r->id]) ? $asignados[$r->id]->pluck('permiso_id')->map(fn ($v) => (int) $v)->values()->all() : [];
            $r->usuarios_count = DB::table('usuarios_dedte')->where('rol_id', $r->id)->count();
            return $r;
        });
        $parametros = DB::table('parametros_sistema as p')
            ->leftJoin('usuarios_dedte as u', 'u.id', '=', 'p.actualizado_por')
            ->select('p.*', DB::raw("CASE WHEN u.id IS NULL THEN NULL ELSE u.nombre || ' ' || u.apellido END as actualizado_por_nombre"))
            ->orderBy('p.id')->get();
        return response()->json([
            'usuarios'   => $usuarios,
            'roles'      => $roles,
            'permisos'   => $permisos,
            'parametros' => $parametros,
        ]);
    }

    /** Cantidad de cuentas ADMIN activas (nunca debe llegar a cero). */
    private function adminsActivos(): int
    {
        return DB::table('usuarios_dedte as u')->join('roles as r', 'r.id', '=', 'u.rol_id')
            ->where('r.codigo', 'ADMIN')->where('u.estado', 'ACTIVO')->count();
    }

    private function esAdminActivo(int $usuarioId): bool
    {
        return DB::table('usuarios_dedte as u')->join('roles as r', 'r.id', '=', 'u.rol_id')
            ->where('u.id', $usuarioId)->where('r.codigo', 'ADMIN')->where('u.estado', 'ACTIVO')->exists();
    }

    /** El correo se guarda en minúsculas: se normaliza ANTES de validar unicidad. */
    private function normalizarEmail(Request $request): void
    {
        if ($request->has('email')) {
            $request->merge(['email' => strtolower(trim((string) $request->input('email')))]);
        }
    }

    public function usuarioStore(Request $request)
    {
        $this->normalizarEmail($request);
        $d = $request->validate([
            'ci'       => ['required', 'string', 'max:20', 'unique:usuarios_dedte,ci'],
            'nombre'   => ['required', 'string', 'max:100'],
            'apellido' => ['required', 'string', 'max:100'],
            'email'    => ['required', 'email', 'max:120', 'unique:usuarios_dedte,email'],
            'password' => ['required', 'string', 'min:6'],
            'rol_id'   => ['required', 'integer', 'exists:roles,id'],
            'telefono' => ['nullable', 'string', 'max:30'],
        ], [
            'ci.unique'       => 'Ya existe un usuario registrado con ese CI.',
            'email.unique'    => 'Ese correo electrónico ya está en uso.',
            'password.min'    => 'La contraseña debe tener al menos 6 caracteres.',
            'rol_id.exists'   => 'El rol seleccionado no es válido.',
        ]);

        $id = DB::table('usuarios_dedte')->insertGetId([
            'ci'         => $d['ci'],
            'nombre'     => $d['nombre'],
            'apellido'   => $d['apellido'],
            'email'      => strtolower($d['email']),
            'password'   => Hash::make($d['password']),
            'rol_id'     => $d['rol_id'],
            'telefono'   => $d['telefono'] ?? null,
            'estado'     => 'ACTIVO',
            'created_at' => now(),
            'updated_at' => now(),
        ]);
        $this->registrarBitacora($request, 'CREAR_USUARIO', "Usuario #{$id} ({$d['email']})");
        return response()->json(['message' => 'Usuario creado correctamente.', 'id' => $id], 201);
    }

    public function usuarioUpdate(Request $request, int $id)
    {
        if (!DB::table('usuarios_dedte')->where('id', $id)->exists()) {
            return response()->json(['message' => 'El usuario seleccionado no existe.'], 404);
        }
        $this->normalizarEmail($request);
        $d = $request->validate([
            'ci'       => ['required', 'string', 'max:20', "unique:usuarios_dedte,ci,{$id}"],
            'nombre'   => ['required', 'string', 'max:100'],
            'apellido' => ['required', 'string', 'max:100'],
            'email'    => ['required', 'email', 'max:120', "unique:usuarios_dedte,email,{$id}"],
            'password' => ['nullable', 'string', 'min:6'],
            'rol_id'   => ['required', 'integer', 'exists:roles,id'],
            'telefono' => ['nullable', 'string', 'max:30'],
            'estado'   => ['required', 'in:ACTIVO,INACTIVO'],
        ], [
            'ci.unique'     => 'Ya existe otro usuario registrado con ese CI.',
            'email.unique'  => 'Ese correo electrónico ya pertenece a otro usuario.',
            'password.min'  => 'La contraseña debe tener al menos 6 caracteres.',
            'rol_id.exists' => 'El rol seleccionado no es válido.',
            'estado.in'     => 'El estado debe ser ACTIVO o INACTIVO.',
        ]);

        $actual = $request->attributes->get('auth_user');
        $rolAdminId = (int) DB::table('roles')->where('codigo', 'ADMIN')->value('id');
        $dejaDeSerAdmin = (int) $d['rol_id'] !== $rolAdminId || $d['estado'] !== 'ACTIVO';

        // Un administrador no puede quitarse a sí mismo el rol ni desactivarse (evita quedar fuera del sistema)
        if ((int) $actual->id === $id && ((int) $d['rol_id'] !== (int) $actual->rol_id || $d['estado'] !== 'ACTIVO')) {
            return response()->json(['message' => 'No puede cambiar su propio rol ni desactivar su propia cuenta.'], 422);
        }
        // Siempre debe quedar al menos un ADMIN activo
        if ($dejaDeSerAdmin && $this->esAdminActivo($id) && $this->adminsActivos() <= 1) {
            return response()->json(['message' => 'No se puede quitar el rol ADMIN ni desactivar al último administrador activo.'], 422);
        }

        $payload = [
            'ci'         => $d['ci'],
            'nombre'     => $d['nombre'],
            'apellido'   => $d['apellido'],
            'email'      => $d['email'],
            'rol_id'     => $d['rol_id'],
            'telefono'   => $d['telefono'] ?? null,
            'estado'     => $d['estado'],
            'updated_at' => now(),
        ];
        if (!empty($d['password'])) {
            $payload['password'] = Hash::make($d['password']);
        }
        DB::table('usuarios_dedte')->where('id', $id)->update($payload);

        // Cuenta desactivada o contraseña cambiada: se cierran sus sesiones abiertas
        if ($d['estado'] !== 'ACTIVO' || !empty($d['password'])) {
            $tokenActual = hash('sha256', trim(substr((string) $request->header('Authorization', ''), 7)));
            DB::table('api_tokens')->where('usuario_id', $id)->where('token_hash', '!=', $tokenActual)->delete();
        }
        $this->registrarBitacora($request, 'ACTUALIZAR_USUARIO', "Usuario #{$id} ({$d['email']}) → Rol #{$d['rol_id']} ({$d['estado']})");
        return response()->json(['message' => 'Usuario actualizado correctamente.']);
    }

    public function usuarioDestroy(Request $request, int $id)
    {
        $actual = $request->attributes->get('auth_user');
        if ($actual && (int) $actual->id === $id) {
            return response()->json(['message' => 'No puedes eliminar tu propio usuario mientras tienes la sesión activa.'], 422);
        }
        if (!DB::table('usuarios_dedte')->where('id', $id)->exists()) {
            return response()->json(['message' => 'El usuario seleccionado no existe.'], 404);
        }
        if ($this->esAdminActivo($id) && $this->adminsActivos() <= 1) {
            return response()->json(['message' => 'No se puede eliminar al último administrador activo.'], 422);
        }
        // Los pagos son registros financieros: borrar al usuario los eliminaría en cascada
        if (DB::table('pagos_transacciones')->where('usuario_id', $id)->exists()) {
            return response()->json(['message' => 'El usuario tiene pagos registrados. Desactive la cuenta en lugar de eliminarla.'], 422);
        }
        DB::table('api_tokens')->where('usuario_id', $id)->delete();
        DB::table('usuarios_dedte')->where('id', $id)->delete();
        $this->registrarBitacora($request, 'ELIMINAR_USUARIO', "Usuario #{$id}");
        return response()->json(['message' => 'Usuario eliminado correctamente.']);
    }

    public function rolStore(Request $request)
    {
        $d = $request->validate([
            'codigo'       => ['required', 'string', 'max:30', 'unique:roles,codigo'],
            'nombre'       => ['required', 'string', 'max:80'],
            'descripcion'  => ['nullable', 'string', 'max:200'],
            'permiso_ids'  => ['array'],
            'permiso_ids.*'=> ['integer', 'exists:permisos,id'],
        ], [
            'codigo.required' => 'El código del rol es obligatorio.',
            'codigo.unique'   => 'Ya existe un rol con ese código.',
            'nombre.required' => 'El nombre del rol es obligatorio.',
        ]);

        // Rol y matriz de permisos se guardan juntos o no se guarda nada (transacción)
        $rolId = DB::transaction(function () use ($d) {
            $rolId = DB::table('roles')->insertGetId([
                'codigo'      => strtoupper(preg_replace('/\s+/', '_', trim($d['codigo']))),
                'nombre'      => $d['nombre'],
                'descripcion' => $d['descripcion'] ?? null,
                'created_at'  => now(),
                'updated_at'  => now(),
            ]);
            foreach (array_unique($d['permiso_ids'] ?? []) as $pid) {
                DB::table('rol_permiso')->insert(['rol_id' => $rolId, 'permiso_id' => $pid]);
            }
            return $rolId;
        });

        $this->registrarBitacora($request, 'CREAR_ROL', "Rol #{$rolId} ({$d['codigo']})");
        return response()->json(['message' => 'Rol y permisos RBAC creados correctamente.', 'id' => $rolId], 201);
    }

    public function rolUpdate(Request $request, int $id)
    {
        $rol = DB::table('roles')->where('id', $id)->first();
        if (!$rol) {
            return response()->json(['message' => 'El rol seleccionado no existe.'], 404);
        }
        $d = $request->validate([
            'codigo'       => ['required', 'string', 'max:30', "unique:roles,codigo,{$id}"],
            'nombre'       => ['required', 'string', 'max:80'],
            'descripcion'  => ['nullable', 'string', 'max:200'],
            'permiso_ids'  => ['array'],
            'permiso_ids.*'=> ['integer', 'exists:permisos,id'],
        ], [
            'codigo.unique' => 'Ya existe otro rol con ese código.',
        ]);

        // Los roles base del sistema conservan su código (el código lo usan los permisos y el alcance DOCENTE)
        $rolesBase = ['ADMIN', 'DIRECTIVO', 'ANALISTA', 'DOCENTE'];
        $codigoFinal = in_array($rol->codigo, $rolesBase, true) ? $rol->codigo : strtoupper(preg_replace('/\s+/', '_', trim($d['codigo'])));

        $permIds = array_values(array_unique(array_map('intval', $d['permiso_ids'] ?? [])));
        if ($rol->codigo === 'ADMIN') {
            $adminPermId = DB::table('permisos')->where('codigo', 'admin.gestionar')->value('id');
            if ($adminPermId && !in_array((int) $adminPermId, $permIds, true)) {
                $permIds[] = (int) $adminPermId;
            }
        }

        DB::transaction(function () use ($id, $d, $codigoFinal, $permIds) {
            DB::table('roles')->where('id', $id)->update([
                'codigo'      => $codigoFinal,
                'nombre'      => $d['nombre'],
                'descripcion' => $d['descripcion'] ?? null,
                'updated_at'  => now(),
            ]);
            DB::table('rol_permiso')->where('rol_id', $id)->delete();
            foreach ($permIds as $pid) {
                DB::table('rol_permiso')->insert(['rol_id' => $id, 'permiso_id' => $pid]);
            }
        });

        $this->registrarBitacora($request, 'ACTUALIZAR_ROL', "Rol #{$id} ({$codigoFinal}) · " . count($permIds) . " permisos");
        return response()->json(['message' => 'Rol y matriz de permisos actualizados correctamente.']);
    }

    public function rolDestroy(Request $request, int $id)
    {
        $rol = DB::table('roles')->where('id', $id)->first();
        if (!$rol) {
            return response()->json(['message' => 'El rol seleccionado no existe.'], 404);
        }
        if (in_array($rol->codigo, ['ADMIN', 'DIRECTIVO', 'ANALISTA', 'DOCENTE'], true)) {
            return response()->json(['message' => "El rol base {$rol->codigo} del sistema no puede ser eliminado."], 422);
        }
        if (DB::table('usuarios_dedte')->where('rol_id', $id)->exists()) {
            return response()->json(['message' => 'No se puede eliminar el rol porque tiene usuarios asignados. Reasígnalos primero.'], 422);
        }
        DB::table('rol_permiso')->where('rol_id', $id)->delete();
        DB::table('roles')->where('id', $id)->delete();
        $this->registrarBitacora($request, 'ELIMINAR_ROL', "Rol #{$id} ({$rol->codigo})");
        return response()->json(['message' => 'Rol eliminado correctamente.']);
    }

    public function parametroUpdate(Request $request, int $id)
    {
        $param = DB::table('parametros_sistema')->where('id', $id)->first();
        if (!$param) {
            return response()->json(['message' => 'El parámetro seleccionado no existe.'], 404);
        }

        // Cada parámetro se valida según su tipo: un umbral no numérico rompería el cálculo del semáforo (CU5)
        $reglas = match ($param->clave) {
            'UMBRAL_RIESGO_AMARILLO', 'UMBRAL_RIESGO_ROJO',
            'NOTA_APROBACION', 'NOTA_SEGUNDA_INSTANCIA',
            'NOTA_MINIMA_DIAGNOSTICA'                      => ['required', 'numeric', 'min:0', 'max:100'],
            'DIAS_ALERTA_ESTUDIANTE', 'DIAS_ALERTA_DOCENTE' => ['required', 'integer', 'min:1', 'max:90'],
            'CAPACIDAD_ESTANDAR_AULA'                      => ['required', 'integer', 'min:1', 'max:500'],
            'GESTION_ACTUAL'                               => ['required', 'regex:/^\d{4}-[1-4]$/'],
            default                                        => ['required', 'string', 'max:120'],
        };
        $d = $request->validate(['valor' => $reglas], [
            'valor.required' => 'El valor del parámetro es obligatorio.',
            'valor.numeric'  => 'El umbral debe ser un número entre 0 y 100.',
            'valor.min'      => 'El valor está por debajo del mínimo permitido.',
            'valor.max'      => 'El valor supera el máximo permitido.',
            'valor.integer'  => 'El valor debe ser un número entero.',
            'valor.regex'    => 'La gestión debe tener el formato AAAA-N (ejemplo: 2026-2).',
        ]);
        $valor = trim((string) $d['valor']);

        // Coherencia entre umbrales: AMARILLO siempre menor que ROJO
        if (in_array($param->clave, ['UMBRAL_RIESGO_AMARILLO', 'UMBRAL_RIESGO_ROJO'], true)) {
            $otro = $param->clave === 'UMBRAL_RIESGO_AMARILLO' ? 'UMBRAL_RIESGO_ROJO' : 'UMBRAL_RIESGO_AMARILLO';
            $valorOtro = (float) DB::table('parametros_sistema')->where('clave', $otro)->value('valor');
            $incoherente = $param->clave === 'UMBRAL_RIESGO_AMARILLO' ? (float) $valor >= $valorOtro : (float) $valor <= $valorOtro;
            if ($valorOtro > 0 && $incoherente) {
                return response()->json(['message' => 'El umbral AMARILLO debe ser menor que el umbral ROJO.'], 422);
            }
        }

        DB::table('parametros_sistema')->where('id', $id)->update([
            'valor'           => $valor,
            'actualizado_por' => $request->attributes->get('auth_user')?->id,
            'updated_at'      => now(),
        ]);
        $d['valor'] = $valor;
        $this->registrarBitacora($request, 'ACTUALIZAR_PARAMETRO', "Parámetro #{$id} = {$d['valor']}");
        return response()->json(['message' => 'Parámetro actualizado correctamente.']);
    }
}
