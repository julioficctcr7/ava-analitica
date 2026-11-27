import React, { useEffect, useState } from 'react';
import api, { extraerError } from '../api';
import {
    BarChartSimple, SemaforoChart, AprobadosReprobadosChart, ExitoApiladoChart,
    PromediosCorteChart, RadarCalidadAVA, SaturacionAulasChart, CorrelacionDesercionChart
} from '../components/Charts';

function AlertBanner({ msg, onClose }) {
    if (!msg) return null;
    const isErr = msg.tipo === 'error';
    return (
        <div
            className="mb-4 px-4 py-3 rounded-lg border flex justify-between items-center text-sm font-medium"
            style={{
                backgroundColor: isErr ? '#fef2f2' : '#ecfdf5',
                borderColor: isErr ? '#dc2626' : '#059669',
                color: isErr ? '#991b1b' : '#065f46',
            }}
        >
            <span>{msg.texto}</span>
            <button onClick={onClose} className="ml-4 font-bold">✕</button>
        </div>
    );
}

function SemaforoBadge({ valor }) {
    const estilos = {
        VERDE: { bg: '#dcfce7', color: '#166534' },
        AMARILLO: { bg: '#fef9c3', color: '#854d0e' },
        ROJO: { bg: '#fee2e2', color: '#991b1b' },
    }[valor] || { bg: '#e2e8f0', color: '#334155' };
    return (
        <span className="px-2.5 py-0.5 rounded-full text-xs font-bold" style={{ backgroundColor: estilos.bg, color: estilos.color }}>
            {valor}
        </span>
    );
}

function EstadoAulaBadge({ valor }) {
    const estilos = {
        APERTURADA: { bg: '#dcfce7', color: '#166534' },
        OBSERVADA: { bg: '#fef9c3', color: '#854d0e' },
        PENDIENTE: { bg: '#e0e7ff', color: '#3730a3' },
        CERRADA: { bg: '#e2e8f0', color: '#334155' },
    }[valor] || { bg: '#e2e8f0', color: '#334155' };
    return <span className="px-2 py-0.5 rounded-full text-[11px] font-bold whitespace-nowrap" style={{ backgroundColor: estilos.bg, color: estilos.color }}>{valor}</span>;
}

function OrigenBadge({ valor }) {
    const moodle = valor === 'MOODLE';
    return (
        <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold whitespace-nowrap ${moodle ? 'bg-orange-100 text-orange-800' : 'bg-slate-200 text-slate-700'}`}
            title={moodle ? 'Sincronizada desde Moodle (programación académica DTIC)' : 'Registrada manualmente (sin Moodle)'}>
            {moodle ? 'MOODLE' : 'LOCAL'}
        </span>
    );
}

/** Marca de la lista de verificacion: true ✓, false ✗, null sin verificar */
function Chk({ ok, titulo }) {
    if (ok === null || ok === undefined) return <span title={`${titulo}: sin verificar`} className="opacity-40 font-bold">?</span>;
    return ok
        ? <span title={titulo} className="text-emerald-600 font-extrabold">✓</span>
        : <span title={`${titulo}: no cumple`} className="text-rose-600 font-extrabold">✗</span>;
}

const ESTADO_EST = {
    AL_DIA: { txt: 'Al día', cls: 'bg-emerald-100 text-emerald-800' },
    EN_RIESGO: { txt: 'En riesgo', cls: 'bg-amber-100 text-amber-800' },
    SIN_INGRESO: { txt: 'Sin ingreso', cls: 'bg-rose-100 text-rose-800' },
};

function fechaCorta(v) {
    if (!v) return '—';
    const d = new Date(String(v).replace(' ', 'T'));
    return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

// ===================== SEGUIMIENTO DEL APRENDIZAJE POR ESTUDIANTE (lista de cotejo) =====================
export function SeguimientoPanel({ aulaId, onClose }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [vista, setVista] = useState('estudiantes');
    const [filtro, setFiltro] = useState('TODOS');

    useEffect(() => {
        api.get(`/aulas/${aulaId}/seguimiento`).then((r) => setData(r.data)).catch((e) => setError(extraerError(e)));
        const onKey = (e) => { if (e.key === 'Escape') onClose(); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [aulaId]);

    const estudiantes = (data?.estudiantes || []).filter((e) => filtro === 'TODOS' || e.estado === filtro);
    const r = data?.resumen;

    return (
        <div className="fixed inset-0 z-50 flex items-start justify-center p-2 sm:p-6 bg-black/50 overflow-y-auto" role="dialog" aria-label="Seguimiento por estudiante" onClick={onClose}>
            <div className="themed-card w-full max-w-6xl p-4 sm:p-6 space-y-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
                <div className="flex justify-between items-start gap-3">
                    <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider opacity-70">Seguimiento del aprendizaje · lista de cotejo</div>
                        <h2 className="text-lg font-extrabold">
                            {data ? `${data.aula.sigla}-${data.aula.grupo} · ${data.aula.materia}` : 'Cargando...'}
                        </h2>
                        {data && (
                            <div className="text-xs opacity-75">
                                {data.aula.gestion} · {data.aula.carrera} · Docente: <strong>{data.aula.docente_nombre}</strong>
                                {' '}(último acceso: {fechaCorta(data.aula.docente_ultimo_acceso)})
                            </div>
                        )}
                    </div>
                    <button onClick={onClose} className="px-3 py-1.5 rounded-lg border text-sm font-bold cursor-pointer" style={{ borderColor: 'var(--border-color)' }} aria-label="Cerrar">✕</button>
                </div>

                {error && <div className="text-red-600 text-sm">{error}</div>}
                {data && r.estudiantes === 0 && (
                    <div className="text-sm opacity-80">Esta aula todavía no tiene datos por estudiante. Sincronice el entorno Moodle (Entornos Moodle o Centro de Control).</div>
                )}

                {data && r.estudiantes > 0 && (
                    <>
                        <div className="grid grid-cols-2 md:grid-cols-6 gap-2">
                            {[
                                ['Estudiantes', r.estudiantes, ''],
                                ['Al día', r.al_dia, 'text-emerald-600'],
                                ['En riesgo', r.en_riesgo, 'text-amber-600'],
                                ['Sin ingreso', r.sin_ingreso, 'text-rose-600'],
                                ['Avance promedio', `${r.avance_promedio}%`, 'text-blue-600'],
                                [`Diagnóstica < ${r.nota_minima_diag}`, `${r.diag_bajo_minimo}/${r.diag_rendida}`, 'text-purple-600'],
                            ].map(([t, v, c]) => (
                                <div key={t} className="p-3 rounded-xl border" style={{ borderColor: 'var(--border-color)' }}>
                                    <div className="text-[11px] opacity-75 font-semibold">{t}</div>
                                    <div className={`text-xl font-extrabold ${c}`}>{v}</div>
                                </div>
                            ))}
                        </div>

                        <div className="flex flex-wrap justify-between gap-2 items-center">
                            <div className="flex gap-1.5">
                                {[['estudiantes', 'Estudiantes'], ['cotejo', 'Lista de cotejo']].map(([id, t]) => (
                                    <button key={id} onClick={() => setVista(id)} className={`px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer ${vista === id ? 'btn-primary' : ''}`} style={vista === id ? {} : { borderColor: 'var(--border-color)' }}>{t}</button>
                                ))}
                            </div>
                            <select className="themed-input px-2.5 py-1.5 text-xs" value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar estudiantes">
                                <option value="TODOS">Todos los estudiantes</option>
                                <option value="EN_RIESGO">Solo en riesgo</option>
                                <option value="SIN_INGRESO">Solo sin ingreso</option>
                                <option value="AL_DIA">Solo al día</option>
                            </select>
                        </div>

                        {vista === 'estudiantes' && (
                            <div className="overflow-x-auto">
                                <table className="w-full text-xs">
                                    <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                        <tr className="text-left">
                                            <th className="p-2">Estudiante</th><th className="p-2">Estado</th><th className="p-2">Último acceso</th>
                                            <th className="p-2">Avance</th><th className="p-2">Nota</th><th className="p-2">Diagnóstica</th><th className="p-2">Retos</th><th className="p-2">Motivo</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {estudiantes.map((e) => (
                                            <tr key={e.id} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                                <td className="p-2 font-semibold">{e.nombre}</td>
                                                <td className="p-2"><span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${ESTADO_EST[e.estado]?.cls}`}>{ESTADO_EST[e.estado]?.txt || e.estado}</span></td>
                                                <td className="p-2 whitespace-nowrap">{e.dias_sin_acceso === null ? 'Nunca' : `hace ${e.dias_sin_acceso} d`}</td>
                                                <td className="p-2 min-w-[110px]">
                                                    <div className="h-2 rounded-full bg-slate-200 overflow-hidden"><div className="h-2 bg-blue-600" style={{ width: `${Math.min(100, e.avance_pct)}%` }} /></div>
                                                    <div className="text-[10px] opacity-75 mt-0.5">{e.actividades_completadas}/{e.actividades_total} ({e.avance_pct}%)</div>
                                                </td>
                                                <td className="p-2 font-bold">{e.nota_final ?? '—'}</td>
                                                <td className="p-2">{e.nota_diagnostica ?? '—'}</td>
                                                <td className="p-2">{e.retos_entregados}/{e.retos_total}</td>
                                                <td className="p-2 opacity-80">{e.motivo || '—'}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </div>
                        )}

                        {vista === 'cotejo' && (
                            <div className="overflow-x-auto">
                                <table className="text-[11px] border-collapse">
                                    <thead>
                                        <tr>
                                            <th className="p-2 text-left sticky left-0 z-10" style={{ backgroundColor: 'var(--bg-card)' }}>Estudiante</th>
                                            {data.actividades.filter((a) => a.con_finalizacion).map((a) => (
                                                <th key={a.cmid} className="p-1 align-bottom font-semibold" title={`${a.nombre} (${a.modulo})`}>
                                                    <div className="mx-auto whitespace-nowrap overflow-hidden text-ellipsis max-h-36" style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}>{a.nombre}</div>
                                                </th>
                                            ))}
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {estudiantes.map((e) => (
                                            <tr key={e.id} className="border-t" style={{ borderColor: 'var(--border-color)' }}>
                                                <td className="p-2 font-semibold whitespace-nowrap sticky left-0" style={{ backgroundColor: 'var(--bg-card)' }}>{e.nombre}</td>
                                                {data.actividades.filter((a) => a.con_finalizacion).map((a) => {
                                                    const st = e.finalizacion ? e.finalizacion[a.cmid] : undefined;
                                                    const hecho = st >= 1;
                                                    return (
                                                        <td key={a.cmid} className="p-1 text-center" title={`${e.nombre} · ${a.nombre}: ${hecho ? (st === 3 ? 'finalizada sin aprobar' : 'finalizada') : 'pendiente'}`}>
                                                            <span className={`inline-block w-4 h-4 rounded ${hecho ? (st === 3 ? 'bg-amber-500' : 'bg-emerald-500') : 'bg-slate-200'}`} />
                                                        </td>
                                                    );
                                                })}
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                <div className="text-[11px] opacity-75 mt-2 flex gap-3 flex-wrap">
                                    <span><span className="inline-block w-3 h-3 rounded bg-emerald-500 align-middle" /> Finalizada</span>
                                    <span><span className="inline-block w-3 h-3 rounded bg-amber-500 align-middle" /> Finalizada sin aprobar</span>
                                    <span><span className="inline-block w-3 h-3 rounded bg-slate-200 align-middle" /> Pendiente</span>
                                    <span>Datos de Moodle: actividades con seguimiento de finalización.</span>
                                </div>
                            </div>
                        )}
                        <div className="text-[11px] opacity-60">Actualizado: {r.actualizado || '—'} · Se actualiza al sincronizar con Moodle.</div>
                    </>
                )}
            </div>
        </div>
    );
}

// ===================== CU6: CENTRO DE CONTROL Y ANALÍTICA ACADÉMICA DEDTE =====================
export function DashboardView({ puedeSincronizar = false }) {
    const [data, setData] = useState(null);
    const [error, setError] = useState('');
    const [bloque, setBloque] = useState('general');
    const [filtroSem, setFiltroSem] = useState('TODAS');
    const [globalMode, setGlobalMode] = useState('count'); // 'count' (#) | 'pct' (%)
    const [materiaSel, setMateriaSel] = useState(null);
    const [filtros, setFiltros] = useState({ entorno_id: 'TODOS', facultad: 'TODAS', carrera: 'TODAS', gestion: 'TODAS', nivel: 'TODOS' });
    const [syncing, setSyncing] = useState(false);
    const [liveMode, setLiveMode] = useState(false);
    const [syncBanner, setSyncBanner] = useState(null);
    const [seguimientoId, setSeguimientoId] = useState(null);

    const cargar = (f = filtros) => {
        const params = new URLSearchParams();
        Object.entries(f).forEach(([k, v]) => { if (v && v !== 'TODOS' && v !== 'TODAS') params.set(k, v); });
        api.get(`/dashboard?${params.toString()}`)
            .then((r) => { setData(r.data); setError(''); })
            .catch((e) => setError(extraerError(e)));
    };

    const sincronizarMoodle = async (silencioso = false) => {
        setSyncing(true);
        try {
            const res = await api.post('/sync-moodle-activos');
            if (!silencioso || res.data.sincronizados > 0) {
                const avisos = (res.data.resultados || []).flatMap((x) => x.avisos || []);
                setSyncBanner({ tipo: 'ok', texto: `${res.data.message} (${res.data.sincronizado_en || new Date().toLocaleTimeString()})${avisos.length ? ' · Aviso: ' + [...new Set(avisos)].join(' ') : ''}` });
            }
            cargar(filtros);
        } catch (err) {
            setSyncBanner({ tipo: 'error', texto: extraerError(err) });
        } finally {
            setSyncing(false);
        }
    };

    useEffect(() => { cargar(filtros); }, []);

    useEffect(() => {
        if (!liveMode) return;
        const timer = setInterval(() => { sincronizarMoodle(true); }, 15000);
        return () => clearInterval(timer);
    }, [liveMode, filtros]);

    const actualizarFiltro = (campo, valor) => {
        const next = { ...filtros, [campo]: valor };
        setFiltros(next);
        cargar(next);
    };

    const [exporting, setExporting] = useState(false);

    const exportarExcel = async () => {
        if (!data?.materias?.length) return;
        setExporting(true);
        try {
            const { exportarReporteExcel } = await import('../utils/exportExcel');
            await exportarReporteExcel(data, filtros);
            setSyncBanner({ tipo: 'ok', texto: 'Reporte ejecutivo Excel (.xlsx) generado con 4 hojas: resumen, detalle, alertas y formato oficial DEDTE.' });
        } catch (err) {
            setSyncBanner({ tipo: 'error', texto: 'No se pudo generar el Excel: ' + (err?.message || 'error inesperado') });
        } finally {
            setExporting(false);
        }
    };

    if (error) return <div className="themed-card p-6 text-red-600">{error}</div>;
    if (!data) return <div className="themed-card p-6">Cargando Centro de Control DEDTE...</div>;

    const k = data.kpis;
    const materias = data.materias || [];
    const materiasFiltradasSem = filtroSem === 'TODAS' ? materias : materias.filter((m) => m.semaforo === filtroSem);

    const tabs = [
        { id: 'general',    tag: 'GENERAL',  titulo: 'Dashboard General',   sub: `${k.total_inscritos} Est. · ${k.total_aulas} Aulas` },
        { id: 'bloque1',    tag: 'BLOQUE 1', titulo: 'Apertura Semestre',   sub: k.aulas_moodle > 0 ? `${k.aulas_observadas} observadas · ${k.docentes_inactivos} doc. inactivos` : `${k.total_aulas} registradas` },
        { id: 'bloque2',    tag: 'BLOQUE 2', titulo: 'Población y Carga',   sub: `${k.carga_media} Est./Aula` },
        { id: 'bloque3',    tag: 'BLOQUE 3', titulo: 'Aprobación y Notas',  sub: `${k.tasa_aprobacion}% Aprobados` },
        { id: 'bloque4',    tag: 'BLOQUE 4', titulo: 'Deserción y Alertas', sub: `${k.alertas_7d} Alertas >7d` },
        { id: 'matriz',     tag: 'MATRIZ',   titulo: 'Detalle Materias',    sub: `${k.total_aulas} Aulas Auditadas` },
    ];

    return (
        <div className="space-y-5">
            {/* Barra institucional + Filtros multidimensionales (sin superposición) */}
            <div className="themed-card p-4 space-y-3">
                <div className="flex flex-wrap justify-between items-center gap-2">
                    <div>
                        <div className="text-[11px] font-bold uppercase tracking-wider opacity-70">
                            Dirección DEDTE (Global UAGRM) · Res. Rectoral e ICU N° 053/2023 · Moodle 5.1 LTS
                        </div>
                        <h1 className="text-xl font-extrabold mt-0.5">Centro de Control y Analítica Académica DEDTE</h1>
                    </div>
                    <div className="flex flex-wrap gap-2 items-center">
                        <span className="px-3 py-1 rounded-full text-xs font-bold" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                            Mostrando {k.total_aulas} materias ({k.total_inscritos} estudiantes)
                        </span>
                        {/* Sincronizar escribe en la BD: solo para roles con permiso entornos.editar */}
                        {puedeSincronizar && (
                            <>
                                <button
                                    onClick={() => sincronizarMoodle(false)}
                                    disabled={syncing}
                                    className="px-3 py-1 rounded-lg text-xs font-bold bg-indigo-600 text-white hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
                                    title="Consume la API REST de Moodle en vivo (cursos, inscritos, calificaciones y alertas)"
                                >
                                    {syncing ? 'Sincronizando Moodle...' : 'Sincronizar Moodle API'}
                                </button>
                                <button
                                    onClick={() => {
                                        const next = !liveMode;
                                        setLiveMode(next);
                                        if (next) sincronizarMoodle(false);
                                    }}
                                    className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer border ${liveMode ? 'bg-emerald-600 text-white border-emerald-600' : ''}`}
                                    style={!liveMode ? { borderColor: 'var(--border-color)' } : {}}
                                    title="Sincroniza automáticamente con Moodle cada 15 segundos"
                                >
                                    {liveMode ? '● Tiempo Real ON (15s)' : '○ Tiempo Real OFF'}
                                </button>
                            </>
                        )}
                        <button onClick={exportarExcel} disabled={exporting} className="px-3 py-1 rounded-lg text-xs font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer">
                            {exporting ? 'Generando Excel...' : 'Exportar Excel (.xlsx)'}
                        </button>
                        <button onClick={() => window.print()} className="px-3 py-1 rounded-lg text-xs font-bold bg-slate-700 text-white hover:bg-slate-800 cursor-pointer">
                            Imprimir / PDF
                        </button>
                        <button onClick={() => cargar(filtros)} className="btn-primary px-3 py-1 text-xs font-bold cursor-pointer">
                            Actualizar
                        </button>
                    </div>
                </div>
                <AlertBanner msg={syncBanner} onClose={() => setSyncBanner(null)} />

                <div className="grid grid-cols-2 md:grid-cols-5 gap-2 pt-2 border-t" style={{ borderColor: 'var(--border-color)' }}>
                    <select className="themed-input px-2.5 py-1.5 text-xs" value={filtros.entorno_id} onChange={(e) => actualizarFiltro('entorno_id', e.target.value)}>
                        <option value="TODOS">Plataforma: Todas</option>
                        {data.filtros.entornos.map((en) => <option key={en.id} value={en.id}>{en.nombre}</option>)}
                    </select>
                    <select className="themed-input px-2.5 py-1.5 text-xs" value={filtros.facultad} onChange={(e) => actualizarFiltro('facultad', e.target.value)}>
                        <option value="TODAS">Facultad: Todas</option>
                        {data.filtros.facultades.map((f) => <option key={f} value={f}>{f}</option>)}
                    </select>
                    <select className="themed-input px-2.5 py-1.5 text-xs" value={filtros.carrera} onChange={(e) => actualizarFiltro('carrera', e.target.value)}>
                        <option value="TODAS">Carrera: Todas</option>
                        {data.filtros.carreras.map((c) => <option key={c} value={c}>{c}</option>)}
                    </select>
                    <select className="themed-input px-2.5 py-1.5 text-xs" value={filtros.gestion} onChange={(e) => actualizarFiltro('gestion', e.target.value)}>
                        <option value="TODAS">Gestión: Todas</option>
                        {data.filtros.gestiones.map((g) => <option key={g} value={g}>{g} (Activo)</option>)}
                    </select>
                    <select className="themed-input px-2.5 py-1.5 text-xs" value={filtros.nivel} onChange={(e) => actualizarFiltro('nivel', e.target.value)}>
                        <option value="TODOS">Nivel: Todos</option>
                        {data.filtros.niveles.map((n) => <option key={n} value={n}>Nivel {n}</option>)}
                    </select>
                </div>
            </div>

            {/* 6 KPIs Ejecutivos Reales DEDTE */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
                <div className="themed-card p-3.5 border-l-4 border-l-blue-600">
                    <div className="text-[11px] opacity-75 font-semibold">Est. Inscritos (#INSC)</div>
                    <div className="text-2xl font-extrabold mt-0.5">{k.total_inscritos}</div>
                    <div className="text-[11px] opacity-70">{k.total_aulas} asignaturas analizadas</div>
                </div>
                <div className="themed-card p-3.5 border-l-4 border-l-emerald-600">
                    <div className="text-[11px] opacity-75 font-semibold">Aprobados (#APROB)</div>
                    <div className="text-2xl font-extrabold text-emerald-600 mt-0.5">{k.total_aprobados}</div>
                    <div className="text-[11px] text-emerald-700 font-semibold">{k.tasa_aprobacion}% tasa aprobación</div>
                </div>
                <div className="themed-card p-3.5 border-l-4 border-l-rose-600">
                    <div className="text-[11px] opacity-75 font-semibold">Reprobados (#REPRO)</div>
                    <div className="text-2xl font-extrabold text-rose-600 mt-0.5">{k.total_reprobados}</div>
                    <div className="text-[11px] text-rose-700 font-semibold">{k.tasa_reprobacion}% tasa reprobación</div>
                </div>
                <div className="themed-card p-3.5 border-l-4 border-l-amber-500">
                    <div className="text-[11px] opacity-75 font-semibold">2da Instancia (40–50 pts)</div>
                    <div className="text-2xl font-extrabold text-amber-600 mt-0.5">{k.segunda_instancia}</div>
                    <div className="text-[11px] text-amber-700 font-semibold">{k.tasa_segunda_inst}% habilitados</div>
                </div>
                <div className="themed-card p-3.5 border-l-4 border-l-purple-600">
                    <div className="text-[11px] opacity-75 font-semibold">Reprobados con 0 (#REP_0)</div>
                    <div className="text-2xl font-extrabold text-purple-600 mt-0.5">{k.total_rep_cero}</div>
                    <div className="text-[11px] text-purple-700 font-semibold">{k.tasa_rep_cero}% · {k.total_desercion} sin ingreso &gt; 21 d</div>
                </div>
                <div className="themed-card p-3.5 border-l-4 border-l-indigo-600">
                    <div className="text-[11px] opacity-75 font-semibold">Promedios (Gen / Ap)</div>
                    <div className="text-2xl font-extrabold mt-0.5">
                        {k.promedio_global} <span className="text-base text-emerald-600">/ {k.promedio_aprobados}</span>
                    </div>
                    <div className="text-[11px] opacity-70">Escala 0–100 pts</div>
                </div>
            </div>

            {/* Selector coherente de los 4 Bloques Estratégicos + General + Matriz */}
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {tabs.map((t) => {
                    const active = bloque === t.id;
                    return (
                        <button
                            key={t.id}
                            onClick={() => setBloque(t.id)}
                            className={`text-left p-3 rounded-xl border transition cursor-pointer ${active ? 'text-white shadow-md' : 'themed-card hover:opacity-90'}`}
                            style={active ? { backgroundColor: 'var(--accent)', borderColor: 'var(--accent)' } : {}}
                        >
                            <div className={`text-[10px] font-extrabold tracking-wider ${active ? 'text-white/80' : 'opacity-60'}`}>{t.tag}</div>
                            <div className="text-xs font-extrabold mt-0.5">{t.titulo}</div>
                            <div className={`text-[11px] mt-1 font-semibold ${active ? 'text-white/90' : ''}`} style={active ? {} : { color: 'var(--accent)' }}>{t.sub}</div>
                        </button>
                    );
                })}
            </div>

            {/* ===================== CONTENIDO POR BLOQUE ===================== */}
            {bloque === 'general' && (
                <div className="space-y-5">
                    {/* Barra de Visualización Multidimensional (# vs %) */}
                    <div className="themed-card px-4 py-2.5 flex flex-wrap justify-between items-center gap-2 text-xs">
                        <div>
                            <strong style={{ color: 'var(--accent)' }}>Visualización Multidimensional:</strong>{' '}
                            <span className="opacity-75">Alterna globalmente entre valores nominales absolutos (#) y tasas porcentuales (%) o haz clic en cualquier barra para inspeccionar la asignatura.</span>
                        </div>
                        <div className="flex gap-1.5">
                            <button
                                type="button"
                                onClick={() => setGlobalMode('count')}
                                className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${globalMode === 'count' ? 'btn-primary' : ''}`}
                                style={globalMode === 'count' ? {} : { borderColor: 'var(--border-color)' }}
                            >
                                Todos en #
                            </button>
                            <button
                                type="button"
                                onClick={() => setGlobalMode('pct')}
                                className={`px-3 py-1 rounded-lg font-bold border cursor-pointer ${globalMode === 'pct' ? 'btn-primary' : ''}`}
                                style={globalMode === 'pct' ? {} : { borderColor: 'var(--border-color)' }}
                            >
                                Todos en %
                            </button>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        <AprobadosReprobadosChart materias={materias} globalMode={globalMode} onSelectMateria={setMateriaSel} />
                        <ExitoApiladoChart materias={materias} onSelectMateria={setMateriaSel} />
                    </div>
                    <PromediosCorteChart materias={materias} onSelectMateria={setMateriaSel} />
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        <RadarCalidadAVA radar={data.radar} />
                        <div className="themed-card p-5 space-y-3">
                            <h3 className="font-bold text-sm">Motor Predictivo de Alerta y Rescate Temprano</h3>
                            <p className="text-xs opacity-70">Prescripciones automáticas generadas sobre el cohorte activo</p>
                            <div className="p-3 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 text-xs">
                                <strong>Alerta Crítica — Abandono Fáctico (&gt;14 días inactivos):</strong> Se detectan <strong>{k.total_desercion} estudiantes ({k.tasa_desercion}%)</strong> sin actividad o nota cero. Activar protocolo de rescate docente inmediato.
                            </div>
                            <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs">
                                <strong>Oportunidad de Rescate — 2da Instancia (40–50 pts):</strong> <strong>{k.segunda_instancia} estudiantes ({k.tasa_segunda_inst}%)</strong> están en zona recuperable con tutoría focalizada antes del cierre de actas.
                            </div>
                            <div className="p-3 rounded-lg border border-blue-300 bg-blue-50 text-blue-900 text-xs">
                                <strong>Balanceo de Carga Pedagógica:</strong> Se identifican <strong>{k.aulas_sobrecarga} aulas sobre el umbral de 40 estudiantes</strong> (media: {k.carga_media} est./aula). Evaluar apertura de paralelos.
                            </div>
                            <SemaforoChart
                                verde={k.semaforo_verde}
                                amarillo={k.semaforo_amarillo}
                                rojo={k.semaforo_rojo}
                                onFilterSemaforo={(sem) => { setFiltroSem(sem); setBloque('matriz'); }}
                            />
                        </div>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                        <BarChartSimple titulo="Páginas Más Visitadas (Tráfico Web)" items={data.top_visitas} labelKey="titulo" valueKey="contador" suffix=" visitas" color="#0d9488" />
                        <BarChartSimple titulo="Evolución Histórica de Aprobación (%)" items={data.evolucion} labelKey="gestion" valueKey="aprobacion" suffix="%" color="#2563eb" />
                    </div>
                </div>
            )}

            {bloque === 'bloque1' && (
                <div className="space-y-4">
                    <div className="themed-card p-3 text-xs opacity-90">
                        Las aulas las habilita la DTIC desde la programación académica (Res. ICU 053/2023, Art. 56) y llegan por la sincronización con Moodle.
                        Aquí se <strong>controla</strong> su apertura: visibilidad, docente matriculado, formato mosaico, carpeta pedagógica e ingreso del docente.
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Aulas sincronizadas desde Moodle</div>
                            <div className="text-3xl font-extrabold mt-1">{k.aulas_moodle}<span className="text-base opacity-60"> / {k.total_aulas}</span></div>
                            <div className="text-xs opacity-70 mt-1">{k.aulas_observadas} observadas en el control</div>
                        </div>
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Docentes titulares matriculados</div>
                            <div className="text-3xl font-extrabold text-emerald-600 mt-1">{k.aulas_con_docente}</div>
                            <div className={`text-xs mt-1 font-semibold ${k.aulas_acefalas > 0 ? 'text-rose-600' : 'opacity-70'}`}>{k.aulas_acefalas} aulas acéfalas</div>
                        </div>
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Modelo mosaico y carpeta</div>
                            <div className="text-3xl font-extrabold text-blue-600 mt-1">{k.aulas_moodle > 0 ? Math.round((k.aulas_mosaico * 100) / k.aulas_moodle) : 0}%</div>
                            <div className="text-xs opacity-70 mt-1">{k.aulas_con_carpeta} con carpeta pedagógica</div>
                        </div>
                        <div className="themed-card p-5 border-t-4 border-t-rose-600">
                            <div className="text-xs opacity-75">Docentes sin ingresar (&ge; {k.dias_alerta_docente} días)</div>
                            <div className="text-3xl font-extrabold text-rose-600 mt-1">{k.docentes_inactivos}</div>
                            <div className="text-xs opacity-70 mt-1">Alerta para Dirección de Carrera</div>
                        </div>
                    </div>
                    <div className="themed-card overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                <tr className="text-left">
                                    <th className="p-3">SIGLA - GRUPO</th><th className="p-3">ASIGNATURA</th><th className="p-3">ORIGEN</th><th className="p-3">ESTADO</th>
                                    <th className="p-3 text-center">VISIBLE</th><th className="p-3 text-center">DOCENTE</th><th className="p-3 text-center">MOSAICO</th><th className="p-3 text-center">CARPETA</th>
                                    <th className="p-3">ÚLT. ACCESO DOCENTE</th><th className="p-3">VERIFICACIÓN</th>
                                </tr>
                            </thead>
                            <tbody>
                                {materias.map((m) => (
                                    <tr key={m.id} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                        <td className="p-3 font-bold">{m.sigla}-{m.grupo}</td>
                                        <td className="p-3">{m.materia}<div className="text-[10px] opacity-70">{m.carrera}</div></td>
                                        <td className="p-3"><OrigenBadge valor={m.origen} /></td>
                                        <td className="p-3"><EstadoAulaBadge valor={m.estado_apertura} /></td>
                                        {m.origen === 'MOODLE' ? (
                                            <>
                                                <td className="p-3 text-center"><Chk ok={m.moodle_visible === null ? null : !!m.moodle_visible} titulo="Visible" /></td>
                                                <td className="p-3 text-center"><Chk ok={m.docente_matriculado === null ? null : !!m.docente_matriculado} titulo="Docente matriculado" /></td>
                                                <td className="p-3 text-center"><Chk ok={m.formato_mosaico === null ? null : !!m.formato_mosaico} titulo="Formato mosaico" /></td>
                                                <td className="p-3 text-center"><Chk ok={m.carpeta_presente === null ? null : !!m.carpeta_presente} titulo="Carpeta pedagógica" /></td>
                                            </>
                                        ) : <td colSpan={4} className="p-3 text-center opacity-50">sin datos de Moodle</td>}
                                        <td className={`p-3 whitespace-nowrap ${m.docente_inactivo ? 'text-rose-600 font-bold' : ''}`}>
                                            {m.origen !== 'MOODLE' ? '—' : (m.dias_docente === null ? 'Nunca ingresó' : `hace ${m.dias_docente} días`)}
                                        </td>
                                        <td className="p-3 opacity-85">{m.verificacion || (m.origen === 'MOODLE' ? '—' : 'Registro manual')}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {bloque === 'bloque2' && (
                <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Población Inscrita Total (#INSC)</div>
                            <div className="text-3xl font-extrabold mt-1">{k.total_inscritos}</div>
                            <div className="text-xs opacity-70 mt-1">Registros con matrícula oficial activa</div>
                        </div>
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Estudiantes Sin Nota (#S/NOT)</div>
                            <div className="text-3xl font-extrabold text-amber-600 mt-1">{k.total_desercion}</div>
                            <div className="text-xs text-amber-700 mt-1">Pendientes de evaluación o abandono inicial</div>
                        </div>
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Promedio de Carga por Paralelo</div>
                            <div className="text-3xl font-extrabold text-indigo-600 mt-1">{k.carga_media} alumnos</div>
                            <div className="text-xs opacity-70 mt-1">Estudiantes promedio por curso virtual</div>
                        </div>
                    </div>
                    <SaturacionAulasChart materias={materias} globalMode={globalMode} onSelectMateria={setMateriaSel} />
                </div>
            )}

            {bloque === 'bloque3' && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Tasa de Aprobación Global</div>
                            <div className="text-3xl font-extrabold text-emerald-600 mt-1">{k.tasa_aprobacion}%</div>
                            <div className="text-xs text-emerald-700 mt-1">{k.total_aprobados} aprobados</div>
                        </div>
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Tasa de Reprobación Global</div>
                            <div className="text-3xl font-extrabold text-rose-600 mt-1">{k.tasa_reprobacion}%</div>
                            <div className="text-xs text-rose-700 mt-1">{k.total_reprobados} reprobados</div>
                        </div>
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Habilitados a 2da Instancia</div>
                            <div className="text-3xl font-extrabold text-amber-600 mt-1">{k.segunda_instancia}</div>
                            <div className="text-xs text-amber-700 mt-1">40 ≤ Nota Final ≤ 50 pts</div>
                        </div>
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Nota Promedio Aprobados</div>
                            <div className="text-3xl font-extrabold mt-1">{k.promedio_aprobados}</div>
                            <div className="text-xs opacity-70 mt-1">Excluye reprobados (NPRMAP)</div>
                        </div>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Reprobados con 0 (#REP_0)</div>
                            <div className="text-3xl font-extrabold text-purple-600 mt-1">{k.total_rep_cero}</div>
                            <div className="text-xs opacity-70 mt-1">{k.tasa_rep_cero}% de los inscritos</div>
                        </div>
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Sin nota (#S/NOT)</div>
                            <div className="text-3xl font-extrabold mt-1">{k.total_sin_nota}</div>
                            <div className="text-xs opacity-70 mt-1">{k.tasa_sin_nota}% de los inscritos</div>
                        </div>
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Promedio de reprobados (NPRMRE)</div>
                            <div className="text-3xl font-extrabold text-rose-600 mt-1">{k.promedio_reprobados}</div>
                            <div className="text-xs opacity-70 mt-1">Incluye notas en cero</div>
                        </div>
                        <div className="themed-card p-5">
                            <div className="text-xs opacity-75">Prom. reprobados sin 0 (NPRRS0)</div>
                            <div className="text-3xl font-extrabold text-amber-600 mt-1">{k.promedio_reprob_sin_cero}</div>
                            <div className="text-xs opacity-70 mt-1">Reporte RendimientoAcadVirtual DEDTE</div>
                        </div>
                    </div>

                    {/* Benchmarking Docente entre Paralelos */}
                    <div className="themed-card p-5 space-y-3">
                        <h3 className="font-bold text-sm">Benchmarking Docente (Comparativa entre Paralelos)</h3>
                        <p className="text-xs opacity-70">Análisis de brecha de aprobación en asignaturas dictadas por distintos docentes en paralelo</p>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {(data.benchmarking || []).map((b) => (
                                <div key={b.sigla} className="p-4 rounded-xl border space-y-2" style={{ borderColor: b.brecha > 20 ? '#ef4444' : 'var(--border-color)' }}>
                                    <div className="flex justify-between items-center">
                                        <strong className="text-sm">{b.sigla} · {b.materia}</strong>
                                        <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${b.brecha > 20 ? 'bg-rose-100 text-rose-800' : 'bg-emerald-100 text-emerald-800'}`}>
                                            Brecha: {b.brecha}%
                                        </span>
                                    </div>
                                    <div className="grid grid-cols-2 gap-2 text-xs">
                                        <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
                                            <div className="font-bold">Grupo {b.grupo_a.grupo}</div>
                                            <div className="opacity-75 truncate">{b.grupo_a.docente}</div>
                                            <div className="text-emerald-600 font-extrabold mt-1">{b.grupo_a.aprob_pct}% Aprob. · Prom {b.grupo_a.prom}</div>
                                        </div>
                                        <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
                                            <div className="font-bold">Grupo {b.grupo_b.grupo}</div>
                                            <div className="opacity-75 truncate">{b.grupo_b.docente}</div>
                                            <div className="text-rose-600 font-extrabold mt-1">{b.grupo_b.aprob_pct}% Aprob. · Prom {b.grupo_b.prom}</div>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {bloque === 'bloque4' && (
                <div className="space-y-4">
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                        <div className="themed-card p-5 border-t-4 border-t-amber-500">
                            <div className="text-xs font-bold text-amber-700">Alerta Preventiva (&gt;7 días)</div>
                            <div className="text-3xl font-extrabold text-amber-600 mt-1">{k.alertas_7d}</div>
                            <div className="text-xs opacity-75 mt-1">Sin actividad reciente en logs Moodle</div>
                        </div>
                        <div className="themed-card p-5 border-t-4 border-t-orange-600">
                            <div className="text-xs font-bold text-orange-700">Riesgo Crítico (&gt;14 días)</div>
                            <div className="text-3xl font-extrabold text-orange-600 mt-1">{k.alertas_14d}</div>
                            <div className="text-xs opacity-75 mt-1">Estudiantes en riesgo según Moodle (2 semanas)</div>
                        </div>
                        <div className="themed-card p-5 border-t-4 border-t-rose-600">
                            <div className="text-xs font-bold text-rose-700">Deserción Fáctica (&gt;21 días)</div>
                            <div className="text-3xl font-extrabold text-rose-600 mt-1">{k.alertas_21d}</div>
                            <div className="text-xs opacity-75 mt-1">Requiere contacto de Jefatura de Carrera</div>
                        </div>
                        <div className="themed-card p-5 border-t-4 border-t-purple-600">
                            <div className="text-xs font-bold text-purple-700">Retiros Formales (#RETMA)</div>
                            <div className="text-3xl font-extrabold text-purple-600 mt-1">{k.retiros_formales}</div>
                            <div className="text-xs opacity-75 mt-1">Índice deserción temprana: {k.tasa_desercion}%</div>
                        </div>
                    </div>
                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="themed-card p-5 space-y-2">
                            <h3 className="font-bold text-sm">Seguimiento del aprendizaje (por estudiante)</h3>
                            <div className="flex gap-6 flex-wrap">
                                <div><div className="text-3xl font-extrabold text-amber-600">{k.estudiantes_riesgo}</div><div className="text-xs opacity-75">en riesgo o sin ingreso de {k.estudiantes_seguidos}</div></div>
                                <div><div className="text-3xl font-extrabold text-blue-600">{k.avance_promedio}%</div><div className="text-xs opacity-75">avance promedio de actividades</div></div>
                            </div>
                            <div className="text-[11px] opacity-70">Abra el detalle de cada aula en Matriz &gt; Estudiantes o en Carga y Notas.</div>
                        </div>
                        <div className="themed-card p-5 space-y-2">
                            <h3 className="font-bold text-sm">Docentes sin ingresar al aula (&ge; {k.dias_alerta_docente} días)</h3>
                            {(data.alertas_docentes || []).length === 0 && <div className="text-xs opacity-70">Sin alertas de docentes.</div>}
                            <div className="max-h-52 overflow-y-auto space-y-1.5">
                                {(data.alertas_docentes || []).map((a) => (
                                    <div key={a.aula_id} className="flex justify-between gap-2 text-xs p-2 rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
                                        <span><strong>{a.sigla}-{a.grupo}</strong> · {a.docente}</span>
                                        <span className="text-rose-600 font-bold whitespace-nowrap">{a.dias === null ? 'nunca ingresó' : `hace ${a.dias} días`}</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                    <CorrelacionDesercionChart puntos={data.correlacion || []} />
                </div>
            )}

            {bloque === 'matriz' && (
                <div className="themed-card p-5 space-y-4">
                    <div className="flex flex-wrap justify-between items-center gap-3">
                        <div>
                            <h2 className="font-bold text-base">Tabla Nominal y Métrica Desglosada por Asignatura</h2>
                            <p className="text-xs opacity-70">Mostrando {materiasFiltradasSem.length} de {materias.length} asignaturas sincronizadas</p>
                        </div>
                        <div className="flex flex-wrap gap-1.5 text-xs">
                            {[
                                { id: 'TODAS', label: 'Todas' },
                                { id: 'ROJO', label: '🔴 Críticas (Intervención)' },
                                { id: 'AMARILLO', label: '🟡 En Seguimiento' },
                                { id: 'VERDE', label: '🟢 Óptimas' },
                            ].map((f) => (
                                <button
                                    key={f.id}
                                    onClick={() => setFiltroSem(f.id)}
                                    className={`px-3 py-1 rounded-full font-bold border cursor-pointer ${filtroSem === f.id ? 'btn-primary' : ''}`}
                                    style={filtroSem === f.id ? {} : { borderColor: 'var(--border-color)' }}
                                >
                                    {f.label}
                                </button>
                            ))}
                        </div>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs">
                            <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                <tr className="text-left">
                                    <th className="p-2.5">SIGLA</th><th className="p-2.5">MATERIA</th><th className="p-2.5">CARRERA</th><th className="p-2.5">NIV.</th>
                                    <th className="p-2.5">INSC.</th><th className="p-2.5">APROB.</th><th className="p-2.5">% APROB.</th><th className="p-2.5">REPR.</th>
                                    <th className="p-2.5">2DA INST.</th><th className="p-2.5">#REP_0</th><th className="p-2.5">S/NOT</th><th className="p-2.5">PROM. GEN.</th>
                                    <th className="p-2.5">PROM. REPR. SIN 0</th><th className="p-2.5">EN RIESGO</th><th className="p-2.5">SEMÁFORO</th><th className="p-2.5">SEGUIMIENTO</th>
                                </tr>
                            </thead>
                            <tbody>
                                {materiasFiltradasSem.map((m) => {
                                    const pctAp = m.inscritos > 0 ? ((m.aprobados * 100) / m.inscritos).toFixed(1) : '0.0';
                                    return (
                                        <tr key={m.id} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                            <td className="p-2.5 font-bold whitespace-nowrap">{m.sigla}-{m.grupo}</td>
                                            <td className="p-2.5 font-medium">{m.materia}</td>
                                            <td className="p-2.5 opacity-80">{m.carrera}</td>
                                            <td className="p-2.5 text-center">{m.nivel}</td>
                                            <td className="p-2.5 font-bold text-blue-600">{m.inscritos}</td>
                                            <td className="p-2.5 font-bold text-emerald-600">{m.aprobados}</td>
                                            <td className="p-2.5 font-semibold">{pctAp}%</td>
                                            <td className="p-2.5 font-bold text-rose-600">{m.reprobados}</td>
                                            <td className="p-2.5 font-semibold text-amber-600">{m.segunda_instancia}</td>
                                            <td className="p-2.5 font-semibold text-purple-600">{m.rep_cero}</td>
                                            <td className="p-2.5">{m.sin_nota}</td>
                                            <td className="p-2.5 font-extrabold">{m.promedio_notas}</td>
                                            <td className="p-2.5">{m.promedio_reprob_sin_cero}</td>
                                            <td className="p-2.5 font-semibold text-amber-600">{m.est_seguidos > 0 ? `${m.est_riesgo}/${m.est_seguidos}` : '—'}</td>
                                            <td className="p-2.5"><SemaforoBadge valor={m.semaforo} /></td>
                                            <td className="p-2.5">
                                                {m.origen === 'MOODLE'
                                                    ? <button onClick={() => setSeguimientoId(m.id)} className="text-blue-600 font-bold hover:underline cursor-pointer whitespace-nowrap">Estudiantes</button>
                                                    : <span className="opacity-50">—</span>}
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {seguimientoId && <SeguimientoPanel aulaId={seguimientoId} onClose={() => setSeguimientoId(null)} />}

            {/* Modal Inspector de Asignatura (al hacer clic en cualquier barra de los gráficos) */}
            {materiaSel && (
                <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" onClick={() => setMateriaSel(null)}>
                    <div className="themed-card max-w-lg w-full p-6 shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
                        <div className="flex justify-between items-start gap-3 border-b pb-3" style={{ borderColor: 'var(--border-color)' }}>
                            <div>
                                <div className="text-xs font-bold opacity-70">{materiaSel.facultad} · {materiaSel.carrera}</div>
                                <h3 className="text-lg font-extrabold">{materiaSel.sigla}-{materiaSel.grupo} · {materiaSel.materia}</h3>
                                <div className="text-xs opacity-75 mt-0.5">Docente: <strong>{materiaSel.docente_nombre}</strong> · Formato: {materiaSel.formato_curso}</div>
                            </div>
                            <button onClick={() => setMateriaSel(null)} className="px-2.5 py-1 rounded-lg border text-xs font-bold cursor-pointer" style={{ borderColor: 'var(--border-color)' }}>✕</button>
                        </div>

                        <div className="grid grid-cols-3 gap-2.5 text-center text-xs">
                            <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
                                <div className="opacity-70">Inscritos</div>
                                <div className="text-lg font-extrabold text-blue-600">{materiaSel.inscritos}</div>
                            </div>
                            <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
                                <div className="opacity-70">Aprobados</div>
                                <div className="text-lg font-extrabold text-emerald-600">
                                    {materiaSel.aprobados} ({materiaSel.inscritos > 0 ? ((materiaSel.aprobados * 100) / materiaSel.inscritos).toFixed(1) : 0}%)
                                </div>
                            </div>
                            <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
                                <div className="opacity-70">Reprobados</div>
                                <div className="text-lg font-extrabold text-rose-600">{materiaSel.reprobados}</div>
                            </div>
                            <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
                                <div className="opacity-70">2da Instancia</div>
                                <div className="text-lg font-extrabold text-amber-600">{materiaSel.segunda_instancia}</div>
                            </div>
                            <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
                                <div className="opacity-70">Prom. Gen / Ap</div>
                                <div className="text-base font-extrabold">{materiaSel.promedio_notas} / {materiaSel.promedio_aprobados}</div>
                            </div>
                            <div className="p-2.5 rounded-lg border" style={{ borderColor: 'var(--border-color)' }}>
                                <div className="opacity-70">Deserción</div>
                                <div className="text-lg font-extrabold text-purple-600">{materiaSel.tasa_desercion}%</div>
                            </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs pt-2 border-t" style={{ borderColor: 'var(--border-color)' }}>
                            <div>Alertas inactividad: <strong>7d: {materiaSel.alertas_7d}</strong> · <strong>14d: {materiaSel.alertas_14d}</strong> · <strong>21d: {materiaSel.alertas_21d}</strong></div>
                            <SemaforoBadge valor={materiaSel.semaforo} />
                        </div>
                        {materiaSel.observacion && (
                            <div className="p-3 rounded-lg text-xs border" style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--accent-soft)' }}>
                                <strong>Diagnóstico DEDTE:</strong> {materiaSel.observacion}
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}

// ===================== CU2: ENTORNOS MOODLE =====================
export function EntornosView({ puedeEditar }) {
    const empty = { codigo: '', nombre: '', tipo: 'VIRTUAL', url_base: 'https://ava.uagrm.edu.bo/', ws_token: '', version_moodle: '5.1', estado_conexion: 'ACTIVO' };
    const [items, setItems] = useState([]);
    const [msg, setMsg] = useState(null);
    const [editId, setEditId] = useState(null);
    const [form, setForm] = useState(empty);
    const [busyId, setBusyId] = useState(null);
    const [verGuia, setVerGuia] = useState(false);

    const cargar = () => api.get('/entornos').then((r) => setItems(r.data)).catch((e) => setMsg({ tipo: 'error', texto: extraerError(e) }));
    useEffect(() => { cargar(); }, []);

    const guardar = async (e) => {
        e.preventDefault();
        if (!form.codigo.trim() || !form.nombre.trim()) {
            return setMsg({ tipo: 'error', texto: 'El código y el nombre del entorno son obligatorios.' });
        }
        try {
            const payload = { ...form };
            if (editId && !payload.ws_token.trim()) delete payload.ws_token;
            const res = editId ? await api.put(`/entornos/${editId}`, payload) : await api.post('/entornos', payload);
            setMsg({ tipo: 'ok', texto: res.data.message });
            setEditId(null);
            setForm(empty);
            cargar();
        } catch (err) {
            setMsg({ tipo: 'error', texto: extraerError(err) });
        }
    };

    const iniciarEdicion = (it) => {
        setEditId(it.id);
        setForm({
            codigo: it.codigo, nombre: it.nombre, tipo: it.tipo,
            url_base: it.url_base, ws_token: '', version_moodle: it.version_moodle, estado_conexion: it.estado_conexion,
        });
    };

    const probarMoodle = async (id) => {
        setBusyId(`test-${id}`);
        try {
            const res = await api.post(`/entornos/${id}/test-moodle`);
            setMsg({ tipo: 'ok', texto: res.data.message });
            cargar();
        } catch (err) {
            setMsg({ tipo: 'error', texto: extraerError(err) });
        } finally {
            setBusyId(null);
        }
    };

    const sincronizarEntorno = async (id) => {
        setBusyId(`sync-${id}`);
        try {
            const res = await api.post(`/entornos/${id}/sync-moodle`);
            const avisos = (res.data.avisos || []).length ? ` · Aviso: ${res.data.avisos.join(' ')}` : '';
            setMsg({ tipo: 'ok', texto: `${res.data.message}${avisos}` });
            cargar();
        } catch (err) {
            setMsg({ tipo: 'error', texto: extraerError(err) });
        } finally {
            setBusyId(null);
        }
    };

    const eliminar = async (id) => {
        if (!window.confirm('¿Seguro que deseas eliminar este entorno Moodle?')) return;
        try {
            const res = await api.delete(`/entornos/${id}`);
            setMsg({ tipo: 'ok', texto: res.data.message });
            if (editId === id) { setEditId(null); setForm(empty); }
            cargar();
        } catch (err) {
            setMsg({ tipo: 'error', texto: extraerError(err) });
        }
    };

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap justify-between items-center gap-2">
                <h1 className="text-2xl font-extrabold">Conexión de Entornos Moodle (CU2 · API REST)</h1>
                <button
                    type="button"
                    onClick={() => setVerGuia(!verGuia)}
                    className="px-3 py-1.5 rounded-lg text-xs font-bold border cursor-pointer"
                    style={{ borderColor: 'var(--border-color)' }}
                >
                    {verGuia ? 'Ocultar guía Moodle API' : '¿Cómo conectar tu Moodle 5.1?'}
                </button>
            </div>
            <AlertBanner msg={msg} onClose={() => setMsg(null)} />

            {verGuia && (
                <div className="themed-card p-4 text-xs space-y-2 border-l-4 border-indigo-600">
                    <div className="font-bold text-sm">Configuración en Moodle 5.1 (Administración del sitio → Servidor → Servicios web)</div>
                    <ol className="list-decimal ml-5 space-y-1">
                        <li><strong>Activar servicios web</strong> y habilitar el protocolo <strong>REST</strong>.</li>
                        <li>Crear un <strong>Servicio externo</strong> (ej. <code>DEDTE Analitica</code>) habilitado y agregar estas 4 funciones:
                            <code className="block mt-1 p-1.5 rounded bg-black/5">core_webservice_get_site_info · core_course_get_courses · core_enrol_get_enrolled_users · gradereport_user_get_grade_items</code>
                        </li>
                        <li>En <strong>Administrar tokens</strong>, crear un token para tu usuario administrador en ese servicio y pegarlo aquí en el campo <strong>Token Web Service (wstoken)</strong>.</li>
                    </ol>
                </div>
            )}

            {puedeEditar && (
                <form onSubmit={guardar} className="themed-card p-5 grid grid-cols-1 md:grid-cols-3 gap-3">
                    <input className="themed-input px-3 py-2 text-sm" placeholder="Código (ej. MOODLE-PRUEBA)" value={form.codigo} onChange={(e) => setForm({ ...form, codigo: e.target.value })} required />
                    <input className="themed-input px-3 py-2 text-sm" placeholder="Nombre del entorno" value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} required />
                    <select className="themed-input px-3 py-2 text-sm" value={form.tipo} onChange={(e) => setForm({ ...form, tipo: e.target.value })}>
                        <option value="VIRTUAL">VIRTUAL</option>
                        <option value="PRESENCIAL">PRESENCIAL</option>
                        <option value="CAPACITACION">CAPACITACION</option>
                    </select>
                    <input className="themed-input px-3 py-2 text-sm" type="url" placeholder="URL Moodle (ej. https://tu-moodle.com)" value={form.url_base} onChange={(e) => setForm({ ...form, url_base: e.target.value })} required />
                    <input className="themed-input px-3 py-2 text-sm" placeholder={editId ? 'Token Web Service Moodle (dejar vacío para conservar)' : 'Token Web Service Moodle (wstoken)'} value={form.ws_token} onChange={(e) => setForm({ ...form, ws_token: e.target.value })} />
                    <div className="grid grid-cols-2 gap-2">
                        <input className="themed-input px-3 py-2 text-sm" placeholder="Versión (5.1)" value={form.version_moodle} onChange={(e) => setForm({ ...form, version_moodle: e.target.value })} required />
                        <select className="themed-input px-3 py-2 text-sm" value={form.estado_conexion} onChange={(e) => setForm({ ...form, estado_conexion: e.target.value })}>
                            <option value="ACTIVO">ACTIVO</option>
                            <option value="MANTENIMIENTO">MANTENIMIENTO</option>
                            <option value="INACTIVO">INACTIVO</option>
                        </select>
                    </div>
                    <div className="md:col-span-3 flex gap-2">
                        <button type="submit" className="btn-primary px-5 py-2 text-sm font-bold cursor-pointer">
                            {editId ? 'Guardar Cambios' : 'Registrar Entorno'}
                        </button>
                        {editId && (
                            <button type="button" onClick={() => { setEditId(null); setForm(empty); }} className="px-4 py-2 text-sm rounded-lg border cursor-pointer" style={{ borderColor: 'var(--border-color)' }}>
                                Cancelar
                            </button>
                        )}
                    </div>
                </form>
            )}

            <div className="themed-card overflow-x-auto">
                <table className="w-full text-sm">
                    <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                        <tr className="text-left">
                            <th className="p-3">Código</th><th className="p-3">Nombre</th><th className="p-3">URL &amp; API Token</th><th className="p-3">Versión</th><th className="p-3">Estado</th><th className="p-3">Última Sincronización</th>
                            {puedeEditar && <th className="p-3">Acciones</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((it) => (
                            <tr key={it.id} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                <td className="p-3 font-bold">{it.codigo}</td>
                                <td className="p-3">
                                    <div>{it.nombre}</div>
                                    <div className="text-xs opacity-60">{it.tipo}</div>
                                </td>
                                <td className="p-3 text-xs">
                                    <div>{it.url_base}</div>
                                    <div className="mt-0.5">
                                        {it.tiene_token
                                            ? <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 font-mono">WS Token: {it.ws_token_preview}</span>
                                            : <span className="opacity-50">Sin token REST</span>}
                                    </div>
                                </td>
                                <td className="p-3 text-xs">{it.version_moodle}</td>
                                <td className="p-3"><SemaforoBadge valor={it.estado_conexion === 'ACTIVO' ? 'VERDE' : (it.estado_conexion === 'MANTENIMIENTO' ? 'AMARILLO' : 'ROJO')} /></td>
                                <td className="p-3 text-xs opacity-80 max-w-xs">
                                    <div>{it.ultima_sinc ? String(it.ultima_sinc).slice(0, 19) : '—'}</div>
                                    {it.ultimo_mensaje_sinc && <div className="text-[11px] opacity-75">{it.ultimo_mensaje_sinc}</div>}
                                </td>
                                {puedeEditar && (
                                    <td className="p-3 space-x-2 whitespace-nowrap">
                                        {it.tiene_token && (
                                            <>
                                                <button
                                                    onClick={() => probarMoodle(it.id)}
                                                    disabled={busyId === `test-${it.id}`}
                                                    className="px-2 py-1 rounded bg-slate-700 text-white text-xs font-bold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                                                >
                                                    {busyId === `test-${it.id}` ? '...' : 'Probar API'}
                                                </button>
                                                <button
                                                    onClick={() => sincronizarEntorno(it.id)}
                                                    disabled={busyId === `sync-${it.id}`}
                                                    className="px-2 py-1 rounded bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                                                >
                                                    {busyId === `sync-${it.id}` ? 'Sinc...' : 'Sincronizar'}
                                                </button>
                                            </>
                                        )}
                                        <button onClick={() => iniciarEdicion(it)} className="text-blue-600 text-xs font-bold hover:underline cursor-pointer">Editar</button>
                                        <button onClick={() => eliminar(it.id)} className="text-red-600 text-xs font-bold hover:underline cursor-pointer">Eliminar</button>
                                    </td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// ===================== CU3: APERTURA E INFRAESTRUCTURA =====================
export function AperturaView({ puedeEditar }) {
    const empty = {
        entorno_id: '', gestion: '2026-2', facultad: 'FICCT', carrera: '187-3 Ingeniería Informática (FICCT)',
        sigla: '', grupo: '', materia: '', docente_codigo: '', docente_nombre: '', formato_curso: 'Mosaico (tiles)', estado_apertura: 'APERTURADA',
        docente_id: '',
    };
    const [items, setItems] = useState([]);
    const [entornos, setEntornos] = useState([]);
    const [docentes, setDocentes] = useState([]);
    const [msg, setMsg] = useState(null);
    const [editId, setEditId] = useState(null);
    const [form, setForm] = useState(empty);
    const [control, setControl] = useState(null); // aula de Moodle en edicion: solo estado, observacion, nivel y cuenta docente
    const [mostrarLocal, setMostrarLocal] = useState(false);
    const [seguimientoId, setSeguimientoId] = useState(null);

    const cargar = () => {
        api.get('/apertura').then((r) => setItems(r.data));
        // Entornos y docentes solo se piden si el rol puede editar (evita 403 innecesarios en la bitácora)
        if (puedeEditar) {
            api.get('/entornos').then((r) => {
                setEntornos(r.data);
                if (r.data[0] && !form.entorno_id) setForm((f) => ({ ...f, entorno_id: r.data[0].id }));
            }).catch(() => {});
            api.get('/docentes').then((r) => setDocentes(r.data)).catch(() => {});
        }
    };
    useEffect(() => { cargar(); }, []);

    const guardar = async (e) => {
        e.preventDefault();
        try {
            const payload = { ...form, entorno_id: Number(form.entorno_id), docente_id: form.docente_id ? Number(form.docente_id) : null };
            const res = editId ? await api.put(`/apertura/${editId}`, payload) : await api.post('/apertura', payload);
            setMsg({ tipo: 'ok', texto: res.data.message });
            setEditId(null);
            setForm((f) => ({ ...empty, entorno_id: f.entorno_id || entornos[0]?.id || '' }));
            cargar();
        } catch (err) {
            setMsg({ tipo: 'error', texto: extraerError(err) });
        }
    };

    const guardarControl = async (e) => {
        e.preventDefault();
        try {
            const res = await api.put(`/apertura/${control.id}`, {
                estado_apertura: control.estado_apertura, observacion: control.observacion || null,
                nivel: control.nivel ? Number(control.nivel) : null, docente_id: control.docente_id ? Number(control.docente_id) : null,
            });
            setMsg({ tipo: 'ok', texto: res.data.message });
            setControl(null);
            cargar();
        } catch (err) {
            setMsg({ tipo: 'error', texto: extraerError(err) });
        }
    };

    const iniciarEdicion = (a) => {
        if (a.origen === 'MOODLE') {
            setControl({ id: a.id, curso: `${a.sigla}-${a.grupo}`, estado_apertura: a.estado_apertura, observacion: a.observacion || '', nivel: a.nivel || '', docente_id: a.docente_id || '' });
            return;
        }
        setMostrarLocal(true);
        setEditId(a.id);
        setForm({
            entorno_id: a.entorno_id, gestion: a.gestion, facultad: a.facultad, carrera: a.carrera,
            sigla: a.sigla, grupo: a.grupo, materia: a.materia, docente_codigo: a.docente_codigo,
            docente_nombre: a.docente_nombre, formato_curso: a.formato_curso || 'Mosaico (tiles)', estado_apertura: a.estado_apertura,
            docente_id: a.docente_id || '',
        });
    };

    const eliminar = async (id) => {
        if (!window.confirm('¿Seguro que deseas eliminar esta aula registrada manualmente?')) return;
        try {
            const res = await api.delete(`/apertura/${id}`);
            setMsg({ tipo: 'ok', texto: res.data.message });
            if (editId === id) setEditId(null);
            cargar();
        } catch (err) {
            setMsg({ tipo: 'error', texto: extraerError(err) });
        }
    };

    const observadas = items.filter((a) => a.estado_apertura === 'OBSERVADA').length;
    const deMoodle = items.filter((a) => a.origen === 'MOODLE').length;

    return (
        <div className="space-y-5">
            <h1 className="text-2xl font-extrabold">Control de Apertura de Aulas (CU3)</h1>
            <div className="themed-card p-4 text-sm space-y-1">
                <p>
                    Las aulas virtuales las habilita la <strong>DTIC automáticamente</strong> desde la programación académica (Res. ICU 053/2023, Art. 56)
                    y llegan a este sistema al <strong>sincronizar con Moodle</strong>. Aquí se controla que cada aula esté visible, con docente matriculado,
                    en formato mosaico y con su carpeta pedagógica.
                </p>
                <p className="text-xs opacity-75">{deMoodle} aulas desde Moodle · {items.length - deMoodle} registradas a mano · {observadas} observadas</p>
            </div>
            <AlertBanner msg={msg} onClose={() => setMsg(null)} />

            {puedeEditar && control && (
                <form onSubmit={guardarControl} className="themed-card p-5 grid grid-cols-1 md:grid-cols-5 gap-3 border-2" style={{ borderColor: 'var(--accent)' }}>
                    <div className="md:col-span-5 text-sm font-bold">Control de apertura · {control.curso} <span className="font-normal opacity-70">(los datos del curso vienen de Moodle)</span></div>
                    <select className="themed-input px-3 py-2 text-sm" value={control.estado_apertura} onChange={(e) => setControl({ ...control, estado_apertura: e.target.value })} aria-label="Estado de apertura">
                        <option value="APERTURADA">APERTURADA</option><option value="OBSERVADA">OBSERVADA</option><option value="PENDIENTE">PENDIENTE</option><option value="CERRADA">CERRADA</option>
                    </select>
                    <input className="themed-input px-3 py-2 text-sm" type="number" min="1" max="12" placeholder="Nivel (semestre)" value={control.nivel} onChange={(e) => setControl({ ...control, nivel: e.target.value })} />
                    <select className="themed-input px-3 py-2 text-sm" value={control.docente_id} onChange={(e) => setControl({ ...control, docente_id: e.target.value })} title="Cuenta DOCENTE que podrá ver esta aula">
                        <option value="">Sin cuenta docente vinculada</option>
                        {docentes.map((dc) => <option key={dc.id} value={dc.id}>{dc.nombre} {dc.apellido} (CI {dc.ci})</option>)}
                    </select>
                    <input className="themed-input px-3 py-2 text-sm md:col-span-2" maxLength={255} placeholder="Observación del analista" value={control.observacion} onChange={(e) => setControl({ ...control, observacion: e.target.value })} />
                    <div className="flex gap-2 md:col-span-5">
                        <button type="submit" className="btn-primary px-4 py-2 text-sm font-bold cursor-pointer">Guardar control</button>
                        <button type="button" onClick={() => setControl(null)} className="px-3 py-2 text-xs rounded-lg border cursor-pointer" style={{ borderColor: 'var(--border-color)' }}>Cancelar</button>
                    </div>
                </form>
            )}

            {puedeEditar && (
                <div className="themed-card p-4">
                    <button type="button" onClick={() => setMostrarLocal((v) => !v)} className="text-sm font-bold cursor-pointer" style={{ color: 'var(--accent)' }} aria-expanded={mostrarLocal}>
                        {mostrarLocal ? '▾' : '▸'} {editId ? 'Editar aula registrada a mano' : 'Registrar aula sin Moodle (excepción)'}
                    </button>
                    {mostrarLocal && (
                        <form onSubmit={guardar} className="mt-3 grid grid-cols-1 md:grid-cols-4 gap-3">
                            <select className="themed-input px-3 py-2 text-sm" value={form.entorno_id} onChange={(e) => setForm({ ...form, entorno_id: e.target.value })} required>
                                {entornos.map((en) => <option key={en.id} value={en.id}>{en.codigo} - {en.nombre}</option>)}
                            </select>
                            <input className="themed-input px-3 py-2 text-sm" placeholder="Gestión (2026-2)" value={form.gestion} onChange={(e) => setForm({ ...form, gestion: e.target.value })} required />
                            <input className="themed-input px-3 py-2 text-sm" placeholder="Facultad (FICCT)" value={form.facultad} onChange={(e) => setForm({ ...form, facultad: e.target.value })} required />
                            <input className="themed-input px-3 py-2 text-sm" placeholder="Carrera" value={form.carrera} onChange={(e) => setForm({ ...form, carrera: e.target.value })} required />
                            <input className="themed-input px-3 py-2 text-sm" placeholder="Sigla (INF413)" value={form.sigla} onChange={(e) => setForm({ ...form, sigla: e.target.value })} required />
                            <input className="themed-input px-3 py-2 text-sm" placeholder="Grupo (SA)" value={form.grupo} onChange={(e) => setForm({ ...form, grupo: e.target.value })} required />
                            <input className="themed-input px-3 py-2 text-sm" placeholder="Materia" value={form.materia} onChange={(e) => setForm({ ...form, materia: e.target.value })} required />
                            <input className="themed-input px-3 py-2 text-sm" placeholder="Cód. Docente" value={form.docente_codigo} onChange={(e) => setForm({ ...form, docente_codigo: e.target.value })} required />
                            <input className="themed-input px-3 py-2 text-sm md:col-span-2" placeholder="Nombre del Docente" value={form.docente_nombre} onChange={(e) => setForm({ ...form, docente_nombre: e.target.value })} required />
                            <select className="themed-input px-3 py-2 text-sm" value={form.docente_id} onChange={(e) => setForm({ ...form, docente_id: e.target.value })} title="Cuenta DOCENTE que podrá ver esta aula">
                                <option value="">Sin cuenta docente vinculada</option>
                                {docentes.map((dc) => <option key={dc.id} value={dc.id}>{dc.nombre} {dc.apellido} (CI {dc.ci})</option>)}
                            </select>
                            <select className="themed-input px-3 py-2 text-sm" value={form.estado_apertura} onChange={(e) => setForm({ ...form, estado_apertura: e.target.value })}>
                                <option value="APERTURADA">APERTURADA</option><option value="PENDIENTE">PENDIENTE</option><option value="OBSERVADA">OBSERVADA</option><option value="CERRADA">CERRADA</option>
                            </select>
                            <div className="flex gap-2">
                                <button type="submit" className="btn-primary px-4 py-2 text-sm font-bold flex-1 cursor-pointer">{editId ? 'Actualizar' : 'Registrar aula'}</button>
                                {editId && (
                                    <button type="button" onClick={() => { setEditId(null); setForm((f) => ({ ...empty, entorno_id: f.entorno_id })); }} className="px-3 py-2 text-xs rounded-lg border cursor-pointer" style={{ borderColor: 'var(--border-color)' }}>✕</button>
                                )}
                            </div>
                        </form>
                    )}
                </div>
            )}

            <div className="themed-card overflow-x-auto">
                <table className="w-full text-sm">
                    <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                        <tr className="text-left">
                            <th className="p-3">Curso</th><th className="p-3">Materia</th><th className="p-3">Gestión</th><th className="p-3">Docente</th>
                            <th className="p-3 text-center" title="Visible · Docente · Mosaico · Carpeta">Control</th><th className="p-3">Estado</th><th className="p-3">Verificación</th><th className="p-3">Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((a) => (
                            <tr key={a.id} className="border-b align-top" style={{ borderColor: 'var(--border-color)' }}>
                                <td className="p-3 font-bold whitespace-nowrap">{a.sigla}-{a.grupo}<div className="mt-1"><OrigenBadge valor={a.origen} /></div></td>
                                <td className="p-3">{a.materia}<div className="text-[11px] opacity-70">{a.entorno_codigo} · {a.carrera}</div></td>
                                <td className="p-3">{a.gestion}</td>
                                <td className="p-3">
                                    {a.docente_nombre}
                                    {a.origen === 'MOODLE' && <span className="block text-[10px] opacity-70">Último acceso: {a.docente_ultimo_acceso ? fechaCorta(a.docente_ultimo_acceso) : 'nunca'}</span>}
                                    {a.docente_cuenta && <span className="block text-[10px] opacity-70">Cuenta: {a.docente_cuenta}</span>}
                                </td>
                                <td className="p-3 text-center whitespace-nowrap space-x-1.5 text-base">
                                    {a.origen === 'MOODLE' ? (
                                        <>
                                            <Chk ok={a.moodle_visible === null ? null : !!a.moodle_visible} titulo="Visible en Moodle" />
                                            <Chk ok={a.docente_matriculado === null ? null : !!a.docente_matriculado} titulo="Docente matriculado" />
                                            <Chk ok={a.formato_mosaico === null ? null : !!a.formato_mosaico} titulo="Formato mosaico" />
                                            <Chk ok={a.carpeta_presente === null ? null : !!a.carpeta_presente} titulo="Carpeta pedagógica" />
                                        </>
                                    ) : <span className="text-xs opacity-50">—</span>}
                                </td>
                                <td className="p-3"><EstadoAulaBadge valor={a.estado_apertura} /></td>
                                <td className="p-3 text-xs">
                                    {a.verificacion || (a.origen === 'MOODLE' ? '—' : 'Registro manual')}
                                    {a.observacion && <span className="block mt-1 opacity-75">Obs.: {a.observacion}</span>}
                                </td>
                                <td className="p-3 space-x-3 whitespace-nowrap">
                                    {a.origen === 'MOODLE' && <button onClick={() => setSeguimientoId(a.id)} className="text-emerald-700 text-xs font-bold hover:underline cursor-pointer">Estudiantes</button>}
                                    {puedeEditar && <button onClick={() => iniciarEdicion(a)} className="text-blue-600 text-xs font-bold hover:underline cursor-pointer">{a.origen === 'MOODLE' ? 'Controlar' : 'Editar'}</button>}
                                    {puedeEditar && a.origen !== 'MOODLE' && <button onClick={() => eliminar(a.id)} className="text-red-600 text-xs font-bold hover:underline cursor-pointer">Eliminar</button>}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {seguimientoId && <SeguimientoPanel aulaId={seguimientoId} onClose={() => setSeguimientoId(null)} />}
        </div>
    );
}

// ===================== CU4: MONITOREO ACADÉMICO =====================
export function MonitoreoView({ puedeEditar }) {
    const empty = { aula_id: '', inscritos: 50, activos: 45, aprobados: 38, reprobados: 7, promedio_notas: 72 };
    const [items, setItems] = useState([]);
    const [aulas, setAulas] = useState([]);
    const [msg, setMsg] = useState(null);
    const [editId, setEditId] = useState(null);
    const [form, setForm] = useState(empty);

    const cargar = () => {
        api.get('/monitoreo').then((r) => setItems(r.data));
        api.get('/apertura').then((r) => {
            // Las aulas de Moodle se actualizan al sincronizar: el registro manual es solo para aulas locales
            const locales = r.data.filter((a) => a.origen !== 'MOODLE');
            setAulas(locales);
            if (locales[0] && !form.aula_id) setForm((f) => ({ ...f, aula_id: locales[0].id }));
        }).catch(() => {});
    };
    useEffect(() => { cargar(); }, []);
    const [seguimientoId, setSeguimientoId] = useState(null);

    const guardar = async (e) => {
        e.preventDefault();
        if (Number(form.activos) > Number(form.inscritos)) {
            return setMsg({ tipo: 'error', texto: 'Los estudiantes activos no pueden superar a los inscritos.' });
        }
        try {
            const payload = {
                aula_id: Number(form.aula_id),
                inscritos: Number(form.inscritos),
                activos: Number(form.activos),
                aprobados: Number(form.aprobados),
                reprobados: Number(form.reprobados),
                promedio_notas: Number(form.promedio_notas),
            };
            const res = editId ? await api.put(`/monitoreo/${editId}`, payload) : await api.post('/monitoreo', payload);
            setMsg({ tipo: 'ok', texto: res.data.message });
            setEditId(null);
            cargar();
        } catch (err) {
            setMsg({ tipo: 'error', texto: extraerError(err) });
        }
    };

    const iniciarEdicion = (m) => {
        setEditId(m.id);
        setForm({
            aula_id: m.aula_id, inscritos: m.inscritos, activos: m.activos,
            aprobados: m.aprobados, reprobados: m.reprobados, promedio_notas: m.promedio_notas,
        });
    };

    const eliminar = async (id) => {
        if (!window.confirm('¿Seguro que deseas eliminar este registro de monitoreo?')) return;
        try {
            const res = await api.delete(`/monitoreo/${id}`);
            setMsg({ tipo: 'ok', texto: res.data.message });
            if (editId === id) setEditId(null);
            cargar();
        } catch (err) {
            setMsg({ tipo: 'error', texto: extraerError(err) });
        }
    };

    return (
        <div className="space-y-5">
            <h1 className="text-2xl font-extrabold">Monitoreo de Matrícula, Densidad y Rendimiento (CU4)</h1>
            <p className="text-sm opacity-80">Los cortes de las aulas de Moodle se generan al sincronizar (uno por día). Use <strong>Estudiantes</strong> para ver el avance de cada estudiante y la lista de cotejo.</p>
            <AlertBanner msg={msg} onClose={() => setMsg(null)} />

            {puedeEditar && aulas.length > 0 && (
                <form onSubmit={guardar} className="themed-card p-5 grid grid-cols-2 md:grid-cols-8 gap-3">
                    <select className="themed-input px-3 py-2 text-sm col-span-2" value={form.aula_id} onChange={(e) => setForm({ ...form, aula_id: e.target.value })}>
                        {aulas.map((a) => <option key={a.id} value={a.id}>{a.sigla}-{a.grupo} ({a.materia})</option>)}
                    </select>
                    <input className="themed-input px-3 py-2 text-sm" type="number" min="0" placeholder="Inscritos" value={form.inscritos} onChange={(e) => setForm({ ...form, inscritos: e.target.value })} required />
                    <input className="themed-input px-3 py-2 text-sm" type="number" min="0" placeholder="Activos" value={form.activos} onChange={(e) => setForm({ ...form, activos: e.target.value })} required />
                    <input className="themed-input px-3 py-2 text-sm" type="number" min="0" placeholder="Aprobados" value={form.aprobados} onChange={(e) => setForm({ ...form, aprobados: e.target.value })} required />
                    <input className="themed-input px-3 py-2 text-sm" type="number" min="0" placeholder="Reprobados" value={form.reprobados} onChange={(e) => setForm({ ...form, reprobados: e.target.value })} required />
                    <input className="themed-input px-3 py-2 text-sm" type="number" min="0" max="100" step="0.1" placeholder="Promedio" value={form.promedio_notas} onChange={(e) => setForm({ ...form, promedio_notas: e.target.value })} required />
                    <div className="flex gap-1">
                        <button type="submit" className="btn-primary px-3 py-2 text-xs font-bold flex-1 cursor-pointer">
                            {editId ? 'Guardar' : 'Registrar'}
                        </button>
                        {editId && (
                            <button type="button" onClick={() => setEditId(null)} className="px-2 py-2 text-xs rounded-lg border cursor-pointer" style={{ borderColor: 'var(--border-color)' }}>✕</button>
                        )}
                    </div>
                </form>
            )}

            <div className="themed-card overflow-x-auto">
                <table className="w-full text-sm">
                    <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                        <tr className="text-left">
                            <th className="p-3">Curso</th><th className="p-3">Corte</th><th className="p-3">Inscritos</th><th className="p-3">Activos</th><th className="p-3">Aprob.</th><th className="p-3">Reprob.</th>
                            <th className="p-3">#REP_0</th><th className="p-3">S/NOT</th><th className="p-3">Promedio</th><th className="p-3" title="Promedio de reprobados sin ceros">Prom. repr. sin 0</th><th className="p-3">Activos %</th>
                            <th className="p-3">Acciones</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((m) => (
                            <tr key={m.id} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                <td className="p-3 font-bold whitespace-nowrap">{m.sigla}-{m.grupo}<div className="mt-1"><OrigenBadge valor={m.origen === 'MOODLE' ? 'MOODLE' : 'LOCAL'} /></div></td>
                                <td className="p-3 whitespace-nowrap">{fechaCorta(m.fecha_corte)}</td>
                                <td className="p-3">{m.inscritos}</td>
                                <td className="p-3">{m.activos}</td>
                                <td className="p-3 text-emerald-700 font-semibold">{m.aprobados}</td>
                                <td className="p-3 text-rose-700 font-semibold">{m.reprobados}</td>
                                <td className="p-3 text-purple-700">{m.rep_cero}</td>
                                <td className="p-3">{m.sin_nota}</td>
                                <td className="p-3 font-semibold">{m.promedio_notas}</td>
                                <td className="p-3">{m.promedio_reprob_sin_cero}</td>
                                <td className="p-3 font-bold">{m.densidad_pct}%</td>
                                <td className="p-3 space-x-3 whitespace-nowrap">
                                    {m.aula_origen === 'MOODLE' && <button onClick={() => setSeguimientoId(m.aula_id)} className="text-emerald-700 text-xs font-bold hover:underline cursor-pointer">Estudiantes</button>}
                                    {puedeEditar && m.origen !== 'MOODLE' && <button onClick={() => iniciarEdicion(m)} className="text-blue-600 text-xs font-bold hover:underline cursor-pointer">Editar</button>}
                                    {puedeEditar && <button onClick={() => eliminar(m.id)} className="text-red-600 text-xs font-bold hover:underline cursor-pointer">Eliminar</button>}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            {seguimientoId && <SeguimientoPanel aulaId={seguimientoId} onClose={() => setSeguimientoId(null)} />}
        </div>
    );
}

// ===================== CU5: DESERCIÓN Y SEMÁFOROS =====================
export function RiesgoView({ puedeEditar }) {
    const empty = { aula_id: '', total_inscritos: 50, retiros: 10, en_mora: 3, observacion: '' };
    const [items, setItems] = useState([]);
    const [aulas, setAulas] = useState([]);
    const [msg, setMsg] = useState(null);
    const [editId, setEditId] = useState(null);
    const [form, setForm] = useState(empty);

    const cargar = () => {
        api.get('/riesgo').then((r) => setItems(r.data));
        api.get('/apertura').then((r) => {
            const locales = r.data.filter((a) => a.origen !== 'MOODLE');
            setAulas(locales);
            if (locales[0] && !form.aula_id) setForm((f) => ({ ...f, aula_id: locales[0].id }));
        }).catch(() => {});
    };
    useEffect(() => { cargar(); }, []);

    const guardar = async (e) => {
        e.preventDefault();
        if (Number(form.retiros) > Number(form.total_inscritos)) {
            return setMsg({ tipo: 'error', texto: 'Los retiros no pueden superar el total de inscritos.' });
        }
        try {
            const payload = {
                aula_id: Number(form.aula_id),
                total_inscritos: Number(form.total_inscritos),
                retiros: Number(form.retiros),
                en_mora: Number(form.en_mora),
                observacion: form.observacion,
            };
            const res = editId ? await api.put(`/riesgo/${editId}`, payload) : await api.post('/riesgo', payload);
            setMsg({ tipo: 'ok', texto: res.data.message });
            setEditId(null);
            setForm((f) => ({ ...f, observacion: '' }));
            cargar();
        } catch (err) {
            setMsg({ tipo: 'error', texto: extraerError(err) });
        }
    };

    const iniciarEdicion = (r) => {
        setEditId(r.id);
        setForm({
            aula_id: r.aula_id, total_inscritos: r.total_inscritos,
            retiros: r.retiros, en_mora: r.en_mora, observacion: r.observacion || '',
        });
    };

    const eliminar = async (id) => {
        if (!window.confirm('¿Seguro que deseas eliminar esta evaluación de riesgo?')) return;
        try {
            const res = await api.delete(`/riesgo/${id}`);
            setMsg({ tipo: 'ok', texto: res.data.message });
            if (editId === id) setEditId(null);
            cargar();
        } catch (err) {
            setMsg({ tipo: 'error', texto: extraerError(err) });
        }
    };

    return (
        <div className="space-y-5">
            <h1 className="text-2xl font-extrabold">Evaluación de Deserción y Semáforos de Riesgo (CU5)</h1>
            <p className="text-sm opacity-80">En las aulas de Moodle la deserción se calcula al sincronizar: estudiantes sin ingresar más de 21 días y alertas de 7, 14 y 21 días. La evaluación manual es solo para aulas sin Moodle.</p>
            <AlertBanner msg={msg} onClose={() => setMsg(null)} />

            {puedeEditar && aulas.length > 0 && (
                <form onSubmit={guardar} className="themed-card p-5 grid grid-cols-1 md:grid-cols-6 gap-3">
                    <select className="themed-input px-3 py-2 text-sm md:col-span-2" value={form.aula_id} onChange={(e) => setForm({ ...form, aula_id: e.target.value })}>
                        {aulas.map((a) => <option key={a.id} value={a.id}>{a.sigla}-{a.grupo} ({a.materia})</option>)}
                    </select>
                    <input className="themed-input px-3 py-2 text-sm" type="number" min="1" placeholder="Inscritos" value={form.total_inscritos} onChange={(e) => setForm({ ...form, total_inscritos: e.target.value })} required />
                    <input className="themed-input px-3 py-2 text-sm" type="number" min="0" placeholder="Retiros" value={form.retiros} onChange={(e) => setForm({ ...form, retiros: e.target.value })} required />
                    <input className="themed-input px-3 py-2 text-sm" type="number" min="0" placeholder="En Mora" value={form.en_mora} onChange={(e) => setForm({ ...form, en_mora: e.target.value })} required />
                    <div className="flex gap-1">
                        <button type="submit" className="btn-primary px-3 py-2 text-sm font-bold flex-1 cursor-pointer">
                            {editId ? 'Guardar' : 'Evaluar'}
                        </button>
                        {editId && (
                            <button type="button" onClick={() => setEditId(null)} className="px-2.5 py-2 text-xs rounded-lg border cursor-pointer" style={{ borderColor: 'var(--border-color)' }}>✕</button>
                        )}
                    </div>
                    <input className="themed-input px-3 py-2 text-sm md:col-span-6" placeholder="Observación técnica del analista..." value={form.observacion} onChange={(e) => setForm({ ...form, observacion: e.target.value })} />
                </form>
            )}

            <div className="themed-card overflow-x-auto">
                <table className="w-full text-sm">
                    <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                        <tr className="text-left">
                            <th className="p-3">Curso</th><th className="p-3">Facultad</th><th className="p-3">Inscritos</th><th className="p-3">Retiros</th><th className="p-3">Mora</th><th className="p-3">Deserción</th><th className="p-3">Semáforo</th><th className="p-3">Observación</th>
                            {puedeEditar && <th className="p-3">Acciones</th>}
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((r) => (
                            <tr key={r.id} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                <td className="p-3 font-bold whitespace-nowrap">{r.sigla}-{r.grupo}<div className="mt-1"><OrigenBadge valor={r.origen === 'MOODLE' ? 'MOODLE' : 'LOCAL'} /></div></td>
                                <td className="p-3">{r.facultad}</td>
                                <td className="p-3">{r.total_inscritos}</td>
                                <td className="p-3">{r.retiros}</td>
                                <td className="p-3">{r.en_mora}</td>
                                <td className="p-3 font-bold">{r.tasa_desercion}%</td>
                                <td className="p-3"><SemaforoBadge valor={r.semaforo} /></td>
                                <td className="p-3 text-xs">{r.observacion || '-'}</td>
                                {puedeEditar && (
                                    <td className="p-3 space-x-3 whitespace-nowrap">
                                        {r.origen !== 'MOODLE' && <button onClick={() => iniciarEdicion(r)} className="text-blue-600 text-xs font-bold hover:underline cursor-pointer">Editar</button>}
                                        <button onClick={() => eliminar(r.id)} className="text-red-600 text-xs font-bold hover:underline cursor-pointer">Eliminar</button>
                                    </td>
                                )}
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// ===================== CU7: HISTÓRICOS SEMESTRALES =====================
export function HistoricosView() {
    const [items, setItems] = useState([]);
    const [gestA, setGestA] = useState('2025-2');
    const [gestB, setGestB] = useState('2026-2');

    const cargar = (filtrar = false) => {
        const url = filtrar ? `/historicos?gestion_a=${gestA}&gestion_b=${gestB}` : '/historicos';
        api.get(url).then((r) => setItems(r.data));
    };
    useEffect(() => { cargar(false); }, []);

    return (
        <div className="space-y-5">
            <h1 className="text-2xl font-extrabold">Consulta y Comparativa de Históricos Semestrales (CU7)</h1>
            <div className="themed-card p-4 flex flex-wrap gap-3 items-center">
                <input className="themed-input px-3 py-2 text-sm w-32" value={gestA} onChange={(e) => setGestA(e.target.value)} />
                <span className="font-bold">vs</span>
                <input className="themed-input px-3 py-2 text-sm w-32" value={gestB} onChange={(e) => setGestB(e.target.value)} />
                <button onClick={() => cargar(true)} className="btn-primary px-4 py-2 text-sm font-bold cursor-pointer">Comparar</button>
                <button onClick={() => cargar(false)} className="px-4 py-2 text-sm font-semibold rounded-lg border cursor-pointer" style={{ borderColor: 'var(--border-color)' }}>Ver Todos</button>
            </div>
            <div className="themed-card overflow-x-auto">
                <table className="w-full text-sm">
                    <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                        <tr className="text-left">
                            <th className="p-3">Gestión</th><th className="p-3">Entorno</th><th className="p-3">Facultad</th><th className="p-3">Aulas</th><th className="p-3">Inscritos</th><th className="p-3">Aprobación</th><th className="p-3">Deserción</th><th className="p-3">Promedio</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((h) => (
                            <tr key={h.id} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                <td className="p-3 font-bold">{h.gestion}</td>
                                <td className="p-3">{h.entorno_codigo}</td>
                                <td className="p-3">{h.facultad}</td>
                                <td className="p-3">{h.total_aulas}</td>
                                <td className="p-3">{h.total_inscritos}</td>
                                <td className="p-3 font-semibold text-green-600">{h.tasa_aprobacion}%</td>
                                <td className="p-3 font-semibold text-red-600">{h.tasa_desercion}%</td>
                                <td className="p-3 font-bold">{h.promedio_general}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// ===================== CU8: REPORTES Y ESTADÍSTICAS =====================
export function ReportesView() {
    const [data, setData] = useState(null);
    const [exporting, setExporting] = useState(false);
    useEffect(() => { api.get('/dashboard').then((r) => setData(r.data)); }, []);
    if (!data) return <div className="themed-card p-6">Generando reportes...</div>;

    const descargarExcel = async () => {
        setExporting(true);
        try {
            const { exportarReporteExcel } = await import('../utils/exportExcel');
            await exportarReporteExcel(data, {});
        } finally {
            setExporting(false);
        }
    };

    return (
        <div className="space-y-5">
            <div className="flex flex-wrap justify-between items-center gap-2">
                <h1 className="text-2xl font-extrabold">Reportes y Estadísticas Institucionales (CU8)</h1>
                <div className="flex gap-2">
                    <button onClick={descargarExcel} disabled={exporting} className="px-4 py-2 rounded-lg text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-700 disabled:opacity-50 cursor-pointer">
                        {exporting ? 'Generando Excel...' : 'Exportar Excel Profesional (.xlsx)'}
                    </button>
                    <button onClick={() => window.print()} className="btn-primary px-4 py-2 text-sm font-bold cursor-pointer">Imprimir / Exportar PDF</button>
                </div>
            </div>

            <div className="themed-card p-5">
                <h2 className="font-bold text-lg mb-3">Consolidado por Facultad</h2>
                <table className="w-full text-sm">
                    <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                        <tr className="text-left"><th className="p-2">Facultad</th><th className="p-2">Aulas</th><th className="p-2">Inscritos</th><th className="p-2">Promedio</th><th className="p-2">Deserción Media</th></tr>
                    </thead>
                    <tbody>
                        {data.por_facultad.map((f) => (
                            <tr key={f.facultad} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                <td className="p-2 font-bold">{f.facultad}</td><td className="p-2">{f.aulas}</td><td className="p-2">{f.inscritos}</td><td className="p-2">{f.promedio}</td><td className="p-2">{f.desercion}%</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>

            <div className="themed-card p-5">
                <h2 className="font-bold text-lg mb-3">Consolidado por Entorno Moodle</h2>
                <table className="w-full text-sm">
                    <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                        <tr className="text-left"><th className="p-2">Código</th><th className="p-2">Entorno</th><th className="p-2">Tipo</th><th className="p-2">Aulas</th><th className="p-2">Inscritos</th><th className="p-2">Promedio</th></tr>
                    </thead>
                    <tbody>
                        {data.por_entorno.map((e) => (
                            <tr key={e.codigo} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                <td className="p-2 font-bold">{e.codigo}</td><td className="p-2">{e.nombre}</td><td className="p-2">{e.tipo}</td><td className="p-2">{e.aulas}</td><td className="p-2">{e.inscritos}</td><td className="p-2">{e.promedio}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// ===================== REQUISITO #10: MÓDULO DE PAGOS ELECTRÓNICOS =====================
export function PagosView() {
    const [data, setData] = useState({ metodos: [], planes: [], transacciones: [] });
    const [msg, setMsg] = useState(null);
    const [metodoForm, setMetodoForm] = useState({ tipo: 'TARJETA', etiqueta: '', ultimos_digitos: '', titular: '', vencimiento: '12/28' });
    const [planForm, setPlanForm] = useState({ concepto: 'Certificación Docente Moodle 5.1', monto_total: 600, cuotas_totales: 3 });
    const [pagoUnico, setPagoUnico] = useState({ metodo_pago_id: '', concepto: 'Arancel Curso Capacitación AVA', monto: 120 });

    const cargar = () => api.get('/pagos').then((r) => {
        setData(r.data);
        if (r.data.metodos[0] && !pagoUnico.metodo_pago_id) {
            setPagoUnico((p) => ({ ...p, metodo_pago_id: r.data.metodos[0].id }));
        }
    });
    useEffect(() => { cargar(); }, []);

    const crearMetodo = async (e) => {
        e.preventDefault();
        try {
            const r = await api.post('/pagos/metodos', metodoForm);
            setMsg({ tipo: 'ok', texto: r.data.message });
            setMetodoForm({ tipo: 'TARJETA', etiqueta: '', ultimos_digitos: '', titular: '', vencimiento: '12/28' });
            cargar();
        } catch (err) { setMsg({ tipo: 'error', texto: extraerError(err) }); }
    };

    const crearPlan = async (e) => {
        e.preventDefault();
        try {
            const r = await api.post('/pagos/planes', { ...planForm, monto_total: Number(planForm.monto_total), cuotas_totales: Number(planForm.cuotas_totales) });
            setMsg({ tipo: 'ok', texto: r.data.message });
            cargar();
        } catch (err) { setMsg({ tipo: 'error', texto: extraerError(err) }); }
    };

    const procesarPago = async (payload) => {
        try {
            const r = await api.post('/pagos/transacciones', payload);
            setMsg({ tipo: 'ok', texto: r.data.message });
            cargar();
        } catch (err) { setMsg({ tipo: 'error', texto: extraerError(err) }); }
    };

    return (
        <div className="space-y-6">
            <h1 className="text-2xl font-extrabold">Módulo de Pagos Electrónicos (Aranceles y Capacitación DEDTE)</h1>
            <AlertBanner msg={msg} onClose={() => setMsg(null)} />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                {/* Métodos de pago */}
                <div className="themed-card p-5 space-y-4">
                    <h2 className="font-bold text-lg">1. Métodos de Pago Registrados</h2>
                    <form onSubmit={crearMetodo} className="grid grid-cols-2 gap-2">
                        <select className="themed-input px-3 py-2 text-sm" value={metodoForm.tipo} onChange={(e) => setMetodoForm({ ...metodoForm, tipo: e.target.value })}>
                            <option value="TARJETA">TARJETA</option><option value="QR">QR SIMPLE</option><option value="TRANSFERENCIA">TRANSFERENCIA</option>
                        </select>
                        <input className="themed-input px-3 py-2 text-sm" placeholder="Alias (ej. Visa BCP)" value={metodoForm.etiqueta} onChange={(e) => setMetodoForm({ ...metodoForm, etiqueta: e.target.value })} required />
                        <input className="themed-input px-3 py-2 text-sm" placeholder="Titular" value={metodoForm.titular} onChange={(e) => setMetodoForm({ ...metodoForm, titular: e.target.value })} required />
                        <input className="themed-input px-3 py-2 text-sm" placeholder="Últ. 4 dígitos" inputMode="numeric" maxLength={4} pattern="\d{4}" title="Solo los 4 últimos dígitos de la tarjeta" required={metodoForm.tipo === 'TARJETA'} value={metodoForm.ultimos_digitos} onChange={(e) => setMetodoForm({ ...metodoForm, ultimos_digitos: e.target.value.replace(/\D/g, '').slice(0, 4) })} />
                        <button type="submit" className="btn-primary px-4 py-2 text-sm font-bold col-span-2 cursor-pointer">Agregar Método</button>
                    </form>
                    <div className="space-y-2">
                        {data.metodos.map((m) => (
                            <div key={m.id} className="p-3 rounded-lg border flex justify-between text-sm" style={{ borderColor: 'var(--border-color)' }}>
                                <div><strong>{m.etiqueta}</strong> ({m.tipo}) · •••• {m.ultimos_digitos || '0000'}</div>
                                <span className="text-xs opacity-75">{m.titular}</span>
                            </div>
                        ))}
                    </div>
                </div>

                {/* Pago único */}
                <div className="themed-card p-5 space-y-4">
                    <h2 className="font-bold text-lg">2. Pago Electrónico Único (Simulado)</h2>
                    <form
                        onSubmit={(e) => {
                            e.preventDefault();
                            procesarPago({ metodo_pago_id: Number(pagoUnico.metodo_pago_id), concepto: pagoUnico.concepto, monto: Number(pagoUnico.monto) });
                        }}
                        className="space-y-3"
                    >
                        <select className="themed-input px-3 py-2 text-sm w-full" value={pagoUnico.metodo_pago_id} onChange={(e) => setPagoUnico({ ...pagoUnico, metodo_pago_id: e.target.value })} required>
                            <option value="">Seleccione método de pago...</option>
                            {data.metodos.map((m) => <option key={m.id} value={m.id}>{m.etiqueta} ({m.tipo})</option>)}
                        </select>
                        <input className="themed-input px-3 py-2 text-sm w-full" placeholder="Concepto" value={pagoUnico.concepto} onChange={(e) => setPagoUnico({ ...pagoUnico, concepto: e.target.value })} required />
                        <input className="themed-input px-3 py-2 text-sm w-full" type="number" min="1" step="0.01" placeholder="Monto (Bs)" value={pagoUnico.monto} onChange={(e) => setPagoUnico({ ...pagoUnico, monto: e.target.value })} required />
                        <button type="submit" className="btn-primary px-4 py-2 text-sm font-bold w-full cursor-pointer">Procesar Pago Único</button>
                    </form>
                </div>
            </div>

            {/* Planes de Pago en Cuotas */}
            <div className="themed-card p-5 space-y-4">
                <h2 className="font-bold text-lg">3. Planes de Pago por Cuotas</h2>
                <form onSubmit={crearPlan} className="grid grid-cols-1 md:grid-cols-4 gap-3">
                    <input className="themed-input px-3 py-2 text-sm md:col-span-2" placeholder="Concepto del plan" value={planForm.concepto} onChange={(e) => setPlanForm({ ...planForm, concepto: e.target.value })} required />
                    <input className="themed-input px-3 py-2 text-sm" type="number" min="10" placeholder="Monto Total (Bs)" value={planForm.monto_total} onChange={(e) => setPlanForm({ ...planForm, monto_total: e.target.value })} required />
                    <div className="flex gap-2">
                        <input className="themed-input px-3 py-2 text-sm w-24" type="number" min="2" max="12" value={planForm.cuotas_totales} onChange={(e) => setPlanForm({ ...planForm, cuotas_totales: e.target.value })} required />
                        <button type="submit" className="btn-primary px-4 py-2 text-sm font-bold flex-1 cursor-pointer">Crear Plan</button>
                    </div>
                </form>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {data.planes.map((pl) => (
                        <div key={pl.id} className="p-4 rounded-lg border flex justify-between items-center" style={{ borderColor: 'var(--border-color)' }}>
                            <div>
                                <div className="font-bold text-sm">{pl.concepto}</div>
                                <div className="text-xs opacity-80">Total: Bs {pl.monto_total} · Cuotas: {pl.cuotas_pagadas}/{pl.cuotas_totales} · <strong>{pl.estado}</strong></div>
                            </div>
                            {pl.estado !== 'COMPLETADO' && data.metodos[0] && (
                                <button
                                    onClick={() => procesarPago({ metodo_pago_id: Number(pagoUnico.metodo_pago_id || data.metodos[0].id), plan_pago_id: pl.id, concepto: pl.concepto, monto: 1 })}
                                    className="btn-primary px-3 py-1.5 text-xs font-bold cursor-pointer"
                                >
                                    Pagar Cuota #{pl.cuotas_pagadas + 1}
                                </button>
                            )}
                        </div>
                    ))}
                </div>
            </div>

            {/* Historial de Transacciones */}
            <div className="themed-card p-5 overflow-x-auto">
                <h2 className="font-bold text-lg mb-3">4. Historial de Transacciones</h2>
                <table className="w-full text-sm">
                    <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                        <tr className="text-left"><th className="p-2">Referencia</th><th className="p-2">Concepto</th><th className="p-2">Tipo</th><th className="p-2">Método</th><th className="p-2">Monto</th><th className="p-2">Estado</th></tr>
                    </thead>
                    <tbody>
                        {data.transacciones.map((t) => (
                            <tr key={t.id} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                <td className="p-2 font-mono text-xs">{t.referencia}</td><td className="p-2">{t.concepto}</td><td className="p-2">{t.tipo_pago}</td><td className="p-2">{t.metodo_etiqueta}</td><td className="p-2 font-bold">Bs {t.monto}</td><td className="p-2"><SemaforoBadge valor="VERDE" /></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// ===================== REQUISITO #4: AUDITORÍA Y BITÁCORA =====================
export function BitacoraView() {
    const [data, setData] = useState(null);
    useEffect(() => { api.get('/bitacora').then((r) => setData(r.data)); }, []);
    if (!data) return <div className="themed-card p-6">Cargando bitácora de auditoría...</div>;

    return (
        <div className="space-y-5">
            <h1 className="text-2xl font-extrabold">Auditoría y Bitácora de Seguridad</h1>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <div className="themed-card p-4"><div className="text-xs opacity-75">Logins Exitosos</div><div className="text-2xl font-extrabold text-green-600">{data.resumen.logins_exitosos}</div></div>
                <div className="themed-card p-4"><div className="text-xs opacity-75">Intentos Fallidos</div><div className="text-2xl font-extrabold text-red-600">{data.resumen.logins_fallidos}</div></div>
                <div className="themed-card p-4"><div className="text-xs opacity-75">Accesos Denegados (RBAC)</div><div className="text-2xl font-extrabold text-amber-600">{data.resumen.accesos_denegados}</div></div>
                <div className="themed-card p-4"><div className="text-xs opacity-75">Total Eventos</div><div className="text-2xl font-extrabold">{data.resumen.total_eventos}</div></div>
            </div>

            <BarChartSimple titulo="Recursos con Mayor Índice de Acceso" items={data.top_recursos} labelKey="recurso" valueKey="accesos" suffix=" reqs" />

            <div className="themed-card overflow-x-auto">
                <table className="w-full text-xs">
                    <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                        <tr className="text-left"><th className="p-2.5">Fecha</th><th className="p-2.5">Actor</th><th className="p-2.5">Acción</th><th className="p-2.5">Recurso</th><th className="p-2.5">IP</th><th className="p-2.5">Estado</th><th className="p-2.5">Detalle</th></tr>
                    </thead>
                    <tbody>
                        {data.logs.map((l) => (
                            <tr key={l.id} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                <td className="p-2.5">{l.created_at}</td><td className="p-2.5 font-semibold">{l.actor}</td><td className="p-2.5">{l.accion}</td><td className="p-2.5 font-mono">{l.recurso}</td><td className="p-2.5">{l.ip}</td>
                                <td className="p-2.5"><SemaforoBadge valor={l.exito ? 'VERDE' : 'ROJO'} /></td><td className="p-2.5">{l.detalle}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

// ===================== CU1: ADMINISTRACIÓN (USUARIOS, ROLES RBAC Y PARÁMETROS) =====================
export function AdminView() {
    const emptyUser = { ci: '', nombre: '', apellido: '', email: '', password: '', rol_id: '', telefono: '', estado: 'ACTIVO' };
    const emptyRol = { codigo: '', nombre: '', descripcion: '', permiso_ids: [] };

    const [data, setData] = useState({ usuarios: [], roles: [], permisos: [], parametros: [] });
    const [msg, setMsg] = useState(null);
    const [tab, setTab] = useState('usuarios'); // 'usuarios' | 'roles' | 'parametros'

    // Estado CRUD Usuarios
    const [editUserId, setEditUserId] = useState(null);
    const [uForm, setUForm] = useState(emptyUser);

    // Estado CRUD Roles y Matriz RBAC
    const [editRolId, setEditRolId] = useState(null);
    const [rForm, setRForm] = useState(emptyRol);

    const cargar = () => api.get('/admin').then((r) => {
        setData(r.data);
        if (r.data.roles[0] && !uForm.rol_id) {
            setUForm((f) => ({ ...f, rol_id: r.data.roles[0].id }));
        }
    });
    useEffect(() => { cargar(); }, []);

    const guardarUsuario = async (e) => {
        e.preventDefault();
        try {
            const payload = { ...uForm, rol_id: Number(uForm.rol_id) };
            if (editUserId && !payload.password) delete payload.password;
            const r = editUserId
                ? await api.put(`/admin/usuarios/${editUserId}`, payload)
                : await api.post('/admin/usuarios', payload);
            setMsg({ tipo: 'ok', texto: r.data.message });
            setEditUserId(null);
            setUForm((f) => ({ ...emptyUser, rol_id: f.rol_id || data.roles[0]?.id || '' }));
            cargar();
        } catch (err) { setMsg({ tipo: 'error', texto: extraerError(err) }); }
    };

    const editarUsuario = (u) => {
        setEditUserId(u.id);
        setUForm({
            ci: u.ci, nombre: u.nombre, apellido: u.apellido, email: u.email,
            password: '', rol_id: u.rol_id, telefono: u.telefono || '', estado: u.estado,
        });
        setTab('usuarios');
    };

    const eliminarUsuario = async (u) => {
        if (!window.confirm(`¿Eliminar al usuario ${u.nombre} ${u.apellido} (${u.email})?`)) return;
        try {
            const r = await api.delete(`/admin/usuarios/${u.id}`);
            setMsg({ tipo: 'ok', texto: r.data.message });
            if (editUserId === u.id) { setEditUserId(null); setUForm((f) => ({ ...emptyUser, rol_id: f.rol_id })); }
            cargar();
        } catch (err) { setMsg({ tipo: 'error', texto: extraerError(err) }); }
    };

    const togglePermisoRol = (permId) => {
        setRForm((prev) => {
            const exists = prev.permiso_ids.includes(permId);
            return {
                ...prev,
                permiso_ids: exists
                    ? prev.permiso_ids.filter((id) => id !== permId)
                    : [...prev.permiso_ids, permId],
            };
        });
    };

    const guardarRol = async (e) => {
        e.preventDefault();
        try {
            const r = editRolId
                ? await api.put(`/admin/roles/${editRolId}`, rForm)
                : await api.post('/admin/roles', rForm);
            setMsg({ tipo: 'ok', texto: r.data.message });
            setEditRolId(null);
            setRForm(emptyRol);
            cargar();
        } catch (err) { setMsg({ tipo: 'error', texto: extraerError(err) }); }
    };

    const editarRol = (rol) => {
        setEditRolId(rol.id);
        setRForm({
            codigo: rol.codigo,
            nombre: rol.nombre,
            descripcion: rol.descripcion || '',
            permiso_ids: [...(rol.permiso_ids || [])],
        });
        setTab('roles');
    };

    const eliminarRol = async (rol) => {
        if (!window.confirm(`¿Eliminar el rol ${rol.codigo} (${rol.nombre})?`)) return;
        try {
            const r = await api.delete(`/admin/roles/${rol.id}`);
            setMsg({ tipo: 'ok', texto: r.data.message });
            if (editRolId === rol.id) { setEditRolId(null); setRForm(emptyRol); }
            cargar();
        } catch (err) { setMsg({ tipo: 'error', texto: extraerError(err) }); }
    };

    const editarParam = async (id, valorActual) => {
        const nuevo = window.prompt('Ingrese el nuevo valor del parámetro:', valorActual);
        if (nuevo === null || !nuevo.trim()) return;
        try {
            const r = await api.put(`/admin/parametros/${id}`, { valor: nuevo.trim() });
            setMsg({ tipo: 'ok', texto: r.data.message });
            cargar();
        } catch (err) { setMsg({ tipo: 'error', texto: extraerError(err) }); }
    };

    return (
        <div className="space-y-6">
            <div className="flex flex-wrap justify-between items-center gap-3">
                <h1 className="text-2xl font-extrabold">Administración del Sistema: Usuarios, Roles RBAC y Parámetros (CU1)</h1>
                <div className="flex gap-2 text-xs">
                    {[
                        { id: 'usuarios', label: `Usuarios (${data.usuarios.length})` },
                        { id: 'roles', label: `Roles y Permisos RBAC (${data.roles.length})` },
                        { id: 'parametros', label: `Parámetros (${data.parametros.length})` },
                    ].map((t) => (
                        <button
                            key={t.id}
                            type="button"
                            onClick={() => setTab(t.id)}
                            className={`px-3.5 py-2 rounded-lg font-bold border cursor-pointer ${tab === t.id ? 'btn-primary' : ''}`}
                            style={tab === t.id ? {} : { borderColor: 'var(--border-color)' }}
                        >
                            {t.label}
                        </button>
                    ))}
                </div>
            </div>

            <AlertBanner msg={msg} onClose={() => setMsg(null)} />

            {/* ===================== SUB-MÓDULO 1: CRUD USUARIOS ===================== */}
            {tab === 'usuarios' && (
                <div className="space-y-5">
                    <form onSubmit={guardarUsuario} className="themed-card p-5 space-y-3">
                        <div className="flex justify-between items-center">
                            <h2 className="font-bold text-base">{editUserId ? `Editando Usuario #${editUserId}` : 'Registrar Nuevo Usuario'}</h2>
                            {editUserId && (
                                <button type="button" onClick={() => { setEditUserId(null); setUForm((f) => ({ ...emptyUser, rol_id: f.rol_id })); }} className="text-xs font-bold underline cursor-pointer">
                                    Cancelar edición
                                </button>
                            )}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
                            <input className="themed-input px-3 py-2 text-sm" placeholder="CI / Registro" value={uForm.ci} onChange={(e) => setUForm({ ...uForm, ci: e.target.value })} required />
                            <input className="themed-input px-3 py-2 text-sm" placeholder="Nombre" value={uForm.nombre} onChange={(e) => setUForm({ ...uForm, nombre: e.target.value })} required />
                            <input className="themed-input px-3 py-2 text-sm" placeholder="Apellido" value={uForm.apellido} onChange={(e) => setUForm({ ...uForm, apellido: e.target.value })} required />
                            <input className="themed-input px-3 py-2 text-sm" type="email" placeholder="Correo institucional" value={uForm.email} onChange={(e) => setUForm({ ...uForm, email: e.target.value })} required />
                            <input className="themed-input px-3 py-2 text-sm" type="password" minLength={6} placeholder={editUserId ? 'Nueva contraseña (opcional)' : 'Contraseña (mín. 6)'} value={uForm.password} onChange={(e) => setUForm({ ...uForm, password: e.target.value })} required={!editUserId} />
                            <select className="themed-input px-3 py-2 text-sm" value={uForm.rol_id} onChange={(e) => setUForm({ ...uForm, rol_id: e.target.value })}>
                                {data.roles.map((r) => <option key={r.id} value={r.id}>{r.codigo} - {r.nombre}</option>)}
                            </select>
                            <input className="themed-input px-3 py-2 text-sm" placeholder="Teléfono" value={uForm.telefono} onChange={(e) => setUForm({ ...uForm, telefono: e.target.value })} />
                            {editUserId ? (
                                <select className="themed-input px-3 py-2 text-sm" value={uForm.estado} onChange={(e) => setUForm({ ...uForm, estado: e.target.value })}>
                                    <option value="ACTIVO">ACTIVO</option>
                                    <option value="INACTIVO">INACTIVO</option>
                                </select>
                            ) : (
                                <button type="submit" className="btn-primary px-4 py-2 text-sm font-bold cursor-pointer">Crear Usuario</button>
                            )}
                            {editUserId && (
                                <button type="submit" className="btn-primary px-4 py-2 text-sm font-bold md:col-span-4 cursor-pointer">
                                    Guardar Cambios del Usuario
                                </button>
                            )}
                        </div>
                    </form>

                    <div className="themed-card p-5 overflow-x-auto">
                        <h2 className="font-bold text-lg mb-3">Usuarios Registrados</h2>
                        <table className="w-full text-sm">
                            <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                <tr className="text-left">
                                    <th className="p-2">CI</th><th className="p-2">Nombre</th><th className="p-2">Email</th><th className="p-2">Rol</th><th className="p-2">Estado</th><th className="p-2">Acciones</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.usuarios.map((u) => (
                                    <tr key={u.id} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                        <td className="p-2">{u.ci}</td>
                                        <td className="p-2 font-semibold">{u.nombre} {u.apellido}</td>
                                        <td className="p-2">{u.email}</td>
                                        <td className="p-2 font-bold">{u.rol_codigo}</td>
                                        <td className="p-2"><SemaforoBadge valor={u.estado === 'ACTIVO' ? 'VERDE' : 'ROJO'} /></td>
                                        <td className="p-2 space-x-3 whitespace-nowrap">
                                            <button onClick={() => editarUsuario(u)} className="text-blue-600 text-xs font-bold hover:underline cursor-pointer">Editar</button>
                                            <button onClick={() => eliminarUsuario(u)} className="text-red-600 text-xs font-bold hover:underline cursor-pointer">Eliminar</button>
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* ===================== SUB-MÓDULO 2: CRUD ROLES Y MATRIZ RBAC ===================== */}
            {tab === 'roles' && (
                <div className="space-y-5">
                    <form onSubmit={guardarRol} className="themed-card p-5 space-y-4">
                        <div className="flex justify-between items-center">
                            <div>
                                <h2 className="font-bold text-base">{editRolId ? `Editando Rol: ${rForm.codigo}` : 'Crear Nuevo Rol y Asignar Permisos (RBAC)'}</h2>
                                <p className="text-xs opacity-70">Los permisos marcados controlan en tiempo real el menú lateral dinámico y los endpoints de la API REST.</p>
                            </div>
                            {editRolId && (
                                <button type="button" onClick={() => { setEditRolId(null); setRForm(emptyRol); }} className="text-xs font-bold underline cursor-pointer">
                                    Cancelar edición
                                </button>
                            )}
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <input
                                className="themed-input px-3 py-2 text-sm"
                                placeholder="Código (ej. UAGD, COORDINADOR)"
                                value={rForm.codigo}
                                onChange={(e) => setRForm({ ...rForm, codigo: e.target.value })}
                                disabled={editRolId && rForm.codigo === 'ADMIN'}
                                required
                            />
                            <input className="themed-input px-3 py-2 text-sm" placeholder="Nombre del Rol" value={rForm.nombre} onChange={(e) => setRForm({ ...rForm, nombre: e.target.value })} required />
                            <input className="themed-input px-3 py-2 text-sm" placeholder="Descripción funcional" value={rForm.descripcion} onChange={(e) => setRForm({ ...rForm, descripcion: e.target.value })} />
                        </div>

                        <div>
                            <div className="text-xs font-bold uppercase opacity-75 mb-2">
                                Matriz de Permisos ({rForm.permiso_ids.length} de {data.permisos.length} seleccionados)
                            </div>
                            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                                {data.permisos.map((p) => {
                                    const checked = rForm.permiso_ids.includes(p.id);
                                    return (
                                        <label
                                            key={p.id}
                                            className="flex items-start gap-2 p-2.5 rounded-lg border text-xs cursor-pointer"
                                            style={{
                                                borderColor: checked ? 'var(--accent)' : 'var(--border-color)',
                                                backgroundColor: checked ? 'var(--accent-soft)' : 'transparent',
                                            }}
                                        >
                                            <input type="checkbox" checked={checked} onChange={() => togglePermisoRol(p.id)} className="mt-0.5" />
                                            <div>
                                                <div className="font-bold">{p.codigo}</div>
                                                <div className="opacity-75">{p.descripcion}</div>
                                            </div>
                                        </label>
                                    );
                                })}
                            </div>
                        </div>

                        <button type="submit" className="btn-primary px-5 py-2 text-sm font-bold cursor-pointer">
                            {editRolId ? 'Guardar Rol y Permisos RBAC' : 'Crear Rol RBAC'}
                        </button>
                    </form>

                    <div className="themed-card p-5 overflow-x-auto">
                        <h2 className="font-bold text-lg mb-3">Roles del Sistema y Permisos Asignados</h2>
                        <table className="w-full text-sm">
                            <thead className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                <tr className="text-left">
                                    <th className="p-2.5">Código</th><th className="p-2.5">Nombre</th><th className="p-2.5">Descripción</th><th className="p-2.5">Permisos</th><th className="p-2.5">Usuarios</th><th className="p-2.5">Acciones</th>
                                </tr>
                            </thead>
                            <tbody>
                                {data.roles.map((r) => (
                                    <tr key={r.id} className="border-b" style={{ borderColor: 'var(--border-color)' }}>
                                        <td className="p-2.5 font-extrabold">{r.codigo}</td>
                                        <td className="p-2.5 font-semibold">{r.nombre}</td>
                                        <td className="p-2.5 text-xs opacity-80">{r.descripcion || '-'}</td>
                                        <td className="p-2.5">
                                            <span className="px-2.5 py-0.5 rounded-full text-xs font-bold" style={{ backgroundColor: 'var(--accent-soft)', color: 'var(--accent)' }}>
                                                {(r.permiso_ids || []).length} permisos
                                            </span>
                                        </td>
                                        <td className="p-2.5 text-xs font-bold">{r.usuarios_count}</td>
                                        <td className="p-2.5 space-x-3 whitespace-nowrap">
                                            <button onClick={() => editarRol(r)} className="text-blue-600 text-xs font-bold hover:underline cursor-pointer">Editar Permisos</button>
                                            {r.codigo !== 'ADMIN' && (
                                                <button onClick={() => eliminarRol(r)} className="text-red-600 text-xs font-bold hover:underline cursor-pointer">Eliminar</button>
                                            )}
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* ===================== SUB-MÓDULO 3: PARÁMETROS ===================== */}
            {tab === 'parametros' && (
                <div className="themed-card p-5">
                    <h2 className="font-bold text-lg mb-3">Parámetros y Umbrales del Sistema</h2>
                    <div className="space-y-2">
                        {data.parametros.map((p) => (
                            <div key={p.id} className="p-3 rounded-lg border flex justify-between items-center text-sm" style={{ borderColor: 'var(--border-color)' }}>
                                <div><strong>{p.clave}</strong>: <span className="font-mono font-bold">{p.valor}</span> — <span className="opacity-75">{p.descripcion}</span></div>
                                <button onClick={() => editarParam(p.id, p.valor)} className="btn-primary px-3 py-1 text-xs font-bold cursor-pointer">Editar</button>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
