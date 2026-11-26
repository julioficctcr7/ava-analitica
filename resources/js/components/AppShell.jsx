import React, { useEffect, useRef, useState } from 'react';
import {
    LayoutDashboard, Server, BookOpen, Activity, AlertTriangle, History, BarChart3, CreditCard,
    ShieldCheck, Settings, Search, Sun, Moon, Clock, Contrast, LogOut, Eye, Menu, X,
    ChevronsLeft, ChevronsRight, SlidersHorizontal, Minus, Plus,
} from 'lucide-react';

const img = (archivo) => `${(typeof window !== 'undefined' && window.APP_BASE_URL) || ''}/img/${archivo}`;

const ICONOS = {
    LayoutDashboard, Server, BookOpen, Activity, AlertTriangle, History,
    BarChart3, CreditCard, ShieldCheck, Settings,
};

// Agrupación visual del menú dinámico (las opciones siguen saliendo de la BD según el rol)
const GRUPOS = [
    { titulo: 'Principal', rutas: ['/dashboard'] },
    { titulo: 'Gestión académica', rutas: ['/apertura', '/monitoreo', '/riesgo', '/entornos'] },
    { titulo: 'Análisis', rutas: ['/historicos', '/reportes'] },
    { titulo: 'Servicios', rutas: ['/pagos'] },
    { titulo: 'Seguridad', rutas: ['/bitacora', '/admin'] },
];

function agrupar(menu) {
    const usados = new Set();
    const grupos = GRUPOS.map((g) => {
        const items = menu.filter((m) => g.rutas.includes(m.ruta));
        items.forEach((m) => usados.add(m.ruta));
        return { ...g, items };
    }).filter((g) => g.items.length);
    const otros = menu.filter((m) => !usados.has(m.ruta));
    if (otros.length) grupos.push({ titulo: 'Otros', items: otros });
    return grupos;
}

function iniciales(u) {
    return `${(u.nombre || '?')[0] || ''}${(u.apellido || '')[0] || ''}`.toUpperCase();
}

function leerColapsado() {
    try { return localStorage.getItem('dedte_menu_colapsado') === '1'; } catch { return false; }
}

function Segmentado({ opciones, valor, onChange, etiqueta }) {
    return (
        <div role="group" aria-label={etiqueta} className="grid gap-1 p-1 rounded-lg" style={{ gridTemplateColumns: `repeat(${opciones.length}, minmax(0, 1fr))`, backgroundColor: 'var(--accent-soft)' }}>
            {opciones.map((o) => {
                const activo = valor === o.valor;
                const Icono = o.icono;
                return (
                    <button
                        key={o.valor}
                        type="button"
                        onClick={() => onChange(o.valor)}
                        aria-pressed={activo}
                        className="flex items-center justify-center gap-1.5 px-2 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition"
                        style={activo ? { backgroundColor: 'var(--bg-card)', color: 'var(--accent)', boxShadow: '0 1px 2px rgba(0,0,0,.12)' } : { color: 'var(--text-muted)' }}
                    >
                        {Icono && <Icono size={14} />} {o.etiqueta}
                    </button>
                );
            })}
        </div>
    );
}

export default function AppShell({
    session, ruta, setRuta, cerrarSesion,
    busqueda, setBusqueda, resultados, setResultados,
    tema, setTema, modoPref, setModoPref, escalaFuente, setEscalaFuente, contraste, setContraste,
    visitas, children,
}) {
    const [menuAbierto, setMenuAbierto] = useState(false);          // cajón en celular
    const [colapsado, setColapsado] = useState(leerColapsado);      // barra compacta en escritorio
    const [apariencia, setApariencia] = useState(false);            // panel de apariencia
    const [buscarMovil, setBuscarMovil] = useState(false);
    const panelRef = useRef(null);

    const grupos = agrupar(session.menu || []);
    const actual = (session.menu || []).find((m) => m.ruta === ruta);
    const u = session.usuario;

    useEffect(() => {
        try { localStorage.setItem('dedte_menu_colapsado', colapsado ? '1' : '0'); } catch { /* sin almacenamiento */ }
    }, [colapsado]);

    // Cerrar cajón y panel con Escape; bloquear el scroll del fondo con el cajón abierto
    useEffect(() => {
        const onKey = (e) => { if (e.key === 'Escape') { setMenuAbierto(false); setApariencia(false); } };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, []);
    useEffect(() => {
        document.body.style.overflow = menuAbierto ? 'hidden' : '';
        return () => { document.body.style.overflow = ''; };
    }, [menuAbierto]);
    useEffect(() => {
        if (!apariencia) return undefined;
        const fuera = (e) => { if (panelRef.current && !panelRef.current.contains(e.target)) setApariencia(false); };
        document.addEventListener('mousedown', fuera);
        return () => document.removeEventListener('mousedown', fuera);
    }, [apariencia]);

    const navegar = (r) => {
        setRuta(r);
        setMenuAbierto(false);
        window.scrollTo({ top: 0 });
    };

    const compacto = colapsado; // solo afecta a pantallas md+

    const cajaBusqueda = (
        <div className="relative w-full">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-60" aria-hidden="true" />
            <input
                type="text"
                className="themed-input w-full pl-9 pr-3 py-2 text-sm"
                placeholder="Buscar aulas, entornos, usuarios, riesgo..."
                aria-label="Búsqueda global"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
            />
            {resultados.length > 0 && (
                <div className="themed-card absolute left-0 right-0 mt-2 shadow-2xl z-40 max-h-80 overflow-y-auto">
                    {resultados.map((res, idx) => (
                        <button
                            key={idx}
                            onClick={() => { navegar(res.ruta); setBusqueda(''); setResultados([]); setBuscarMovil(false); }}
                            className="w-full text-left px-4 py-2.5 border-b last:border-b-0 hover:opacity-80 cursor-pointer"
                            style={{ borderColor: 'var(--border-color)' }}
                        >
                            <div className="text-[11px] font-bold uppercase tracking-wide" style={{ color: 'var(--accent)' }}>{res.tipo}</div>
                            <div className="text-sm font-semibold">{res.titulo}</div>
                            <div className="text-xs opacity-70">{res.subtitulo}</div>
                        </button>
                    ))}
                </div>
            )}
        </div>
    );

    return (
        <div className="min-h-screen md:flex">
            {/* Fondo oscuro del cajón en celular */}
            {menuAbierto && (
                <div className="fixed inset-0 z-40 bg-black/50 md:hidden" onClick={() => setMenuAbierto(false)} aria-hidden="true" />
            )}

            {/* ===================== MENÚ LATERAL (dinámico desde la BD según RBAC) ===================== */}
            <aside
                className={`fixed md:sticky top-0 left-0 z-50 h-screen w-72 flex flex-col text-white shadow-2xl md:shadow-none
                    transition-[transform,width] duration-200 ease-out
                    ${menuAbierto ? 'translate-x-0' : '-translate-x-full'} md:translate-x-0
                    ${compacto ? 'md:w-[76px]' : 'md:w-64'} shrink-0`}
                style={{ backgroundColor: 'var(--bg-sidebar)' }}
                aria-label="Menú principal"
            >
                {/* Marca institucional: escudo UAGRM + DEDTE */}
                <div className={`h-16 flex items-center gap-3 border-b border-white/10 ${compacto ? 'md:justify-center md:px-0' : ''} px-4`}>
                    <img src={img('uagrm-escudo.svg')} alt="Escudo UAGRM" className="w-10 h-10 shrink-0 invert opacity-95" />
                    <div className={`min-w-0 ${compacto ? 'md:hidden' : ''}`}>
                        <div className="text-[17px] font-extrabold leading-none tracking-wide">DEDTE</div>
                        <div className="text-[9.5px] leading-tight text-white/65 mt-1">Educación a Distancia y<br />Tecnología Educativa · UAGRM</div>
                    </div>
                    <button onClick={() => setMenuAbierto(false)} className="ml-auto md:hidden p-2 rounded-lg hover:bg-white/10 cursor-pointer" aria-label="Cerrar menú">
                        <X size={18} />
                    </button>
                </div>

                {/* Opciones agrupadas */}
                <nav className="flex-1 overflow-y-auto py-3 px-3 space-y-4">
                    {grupos.map((g) => (
                        <div key={g.titulo}>
                            <div className={`px-3 mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-white/45 ${compacto ? 'md:hidden' : ''}`}>
                                {g.titulo}
                            </div>
                            {compacto && <div className="hidden md:block mx-auto my-2 w-8 border-t border-white/10" />}
                            <div className="space-y-0.5">
                                {g.items.map((item) => {
                                    const Icon = ICONOS[item.icono] || LayoutDashboard;
                                    const activo = ruta === item.ruta;
                                    return (
                                        <button
                                            key={item.id}
                                            onClick={() => navegar(item.ruta)}
                                            title={item.titulo}
                                            aria-current={activo ? 'page' : undefined}
                                            className={`relative w-full flex items-center gap-3 rounded-lg text-sm transition cursor-pointer
                                                ${compacto ? 'md:justify-center md:px-0' : ''} px-3 py-2.5
                                                ${activo ? 'bg-white/[0.14] text-white font-semibold' : 'text-white/75 hover:bg-white/[0.07] hover:text-white'}`}
                                        >
                                            {activo && <span className="absolute left-0 top-1.5 bottom-1.5 w-1 rounded-r" style={{ backgroundColor: 'var(--accent-soft)' }} />}
                                            <Icon size={18} className="shrink-0" />
                                            <span className={`truncate ${compacto ? 'md:hidden' : ''}`}>{item.titulo}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </nav>

                {/* Usuario y cierre de sesión */}
                <div className="border-t border-white/10 p-3">
                    <div className={`flex items-center gap-3 px-1 mb-3 ${compacto ? 'md:justify-center' : ''}`}>
                        <div className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-bold shrink-0 bg-white/15" title={`${u.nombre} ${u.apellido}`}>
                            {iniciales(u)}
                        </div>
                        <div className={`min-w-0 ${compacto ? 'md:hidden' : ''}`}>
                            <div className="text-sm font-semibold truncate">{u.nombre} {u.apellido}</div>
                            <div className="flex items-center gap-1.5 text-[11px] text-white/60 min-w-0">
                                <span className="px-1.5 py-px rounded bg-white/15 text-white font-bold text-[10px] shrink-0">{u.rol_codigo}</span>
                                <span className="truncate">{u.email}</span>
                            </div>
                        </div>
                    </div>
                    <button
                        onClick={cerrarSesion}
                        title="Cerrar sesión"
                        className={`w-full flex items-center justify-center gap-2 py-2 rounded-lg text-sm font-semibold cursor-pointer
                            bg-white/[0.08] hover:bg-red-600 text-white/90 hover:text-white transition`}
                    >
                        <LogOut size={16} /> <span className={compacto ? 'md:hidden' : ''}>Cerrar sesión</span>
                    </button>
                    <button
                        onClick={() => setColapsado((c) => !c)}
                        className="hidden md:flex w-full mt-2 items-center justify-center gap-2 py-1.5 rounded-lg text-xs text-white/55 hover:text-white hover:bg-white/[0.07] cursor-pointer"
                        aria-label={compacto ? 'Expandir menú' : 'Contraer menú'}
                        title={compacto ? 'Expandir menú' : 'Contraer menú'}
                    >
                        {compacto ? <ChevronsRight size={16} /> : <><ChevronsLeft size={16} /> Contraer</>}
                    </button>
                </div>
            </aside>

            {/* ===================== CONTENIDO ===================== */}
            <div className="flex-1 min-w-0 flex flex-col min-h-screen">
                <header
                    className="sticky top-0 z-30 border-b backdrop-blur"
                    style={{ backgroundColor: 'color-mix(in srgb, var(--bg-card) 92%, transparent)', borderColor: 'var(--border-color)' }}
                >
                    <div className="h-16 px-3 md:px-6 flex items-center gap-2 md:gap-4">
                        <button onClick={() => setMenuAbierto(true)} className="md:hidden p-2 -ml-1 rounded-lg cursor-pointer hover:opacity-70" aria-label="Abrir menú" aria-expanded={menuAbierto}>
                            <Menu size={22} />
                        </button>
                        <div className="min-w-0 flex-1 md:flex-none md:w-60">
                            <div className="text-[11px] uppercase tracking-wider opacity-60 hidden sm:block">DEDTE · {u.rol_codigo}</div>
                            <div className="text-base md:text-lg font-bold leading-tight truncate">{actual?.titulo || 'Centro de Control'}</div>
                        </div>

                        {/* Búsqueda en escritorio */}
                        <div className="hidden md:block flex-1 max-w-xl">{cajaBusqueda}</div>

                        <div className="flex items-center gap-1 md:gap-2 ml-auto">
                            <button onClick={() => setBuscarMovil((v) => !v)} className="md:hidden p-2 rounded-lg cursor-pointer hover:opacity-70" aria-label="Buscar" aria-expanded={buscarMovil}>
                                <Search size={20} />
                            </button>

                            {/* Panel de apariencia: temas, modo, letra y contraste */}
                            <div className="relative" ref={panelRef}>
                                <button
                                    onClick={() => setApariencia((v) => !v)}
                                    className="themed-input flex items-center gap-2 px-3 py-2 text-sm font-semibold cursor-pointer"
                                    aria-haspopup="dialog" aria-expanded={apariencia}
                                >
                                    <SlidersHorizontal size={16} /> <span className="hidden sm:inline">Apariencia</span>
                                </button>
                                {apariencia && (
                                    <div role="dialog" aria-label="Apariencia y accesibilidad"
                                        className="themed-card absolute right-0 mt-2 w-[min(20rem,calc(100vw-1.5rem))] p-4 shadow-2xl z-50 space-y-4">
                                        <div>
                                            <div className="text-xs font-bold mb-1.5 opacity-80">Tema</div>
                                            <Segmentado etiqueta="Tema" valor={tema} onChange={setTema} opciones={[
                                                { valor: 'adultos', etiqueta: 'Adultos' }, { valor: 'jovenes', etiqueta: 'Jóvenes' }, { valor: 'ninos', etiqueta: 'Niños' },
                                            ]} />
                                        </div>
                                        <div>
                                            <div className="text-xs font-bold mb-1.5 opacity-80">Modo</div>
                                            <Segmentado etiqueta="Modo" valor={modoPref} onChange={setModoPref} opciones={[
                                                { valor: 'dia', etiqueta: 'Día', icono: Sun }, { valor: 'noche', etiqueta: 'Noche', icono: Moon }, { valor: 'auto', etiqueta: 'Auto', icono: Clock },
                                            ]} />
                                        </div>
                                        <div>
                                            <div className="text-xs font-bold mb-1.5 opacity-80">Tamaño de letra</div>
                                            <div className="flex items-center gap-2">
                                                <button onClick={() => setEscalaFuente((s) => Math.max(90, s - 10))} className="themed-input p-2 cursor-pointer" aria-label="Reducir letra" title="Reducir fuente"><Minus size={14} /></button>
                                                <div className="flex-1 text-center font-mono text-sm font-bold">{escalaFuente}%</div>
                                                <button onClick={() => setEscalaFuente((s) => Math.min(130, s + 10))} className="themed-input p-2 cursor-pointer" aria-label="Aumentar letra" title="Aumentar fuente"><Plus size={14} /></button>
                                            </div>
                                        </div>
                                        <button
                                            onClick={() => setContraste(contraste === 'alto' ? 'normal' : 'alto')}
                                            className="w-full themed-input flex items-center justify-between px-3 py-2 text-sm font-semibold cursor-pointer"
                                            aria-pressed={contraste === 'alto'}
                                        >
                                            <span className="flex items-center gap-2"><Contrast size={16} /> Alto contraste</span>
                                            <span className="text-xs font-bold" style={{ color: 'var(--accent)' }}>{contraste === 'alto' ? 'Activado' : 'Desactivado'}</span>
                                        </button>
                                    </div>
                                )}
                            </div>

                            <div className="hidden lg:flex items-center gap-2 pl-2 border-l" style={{ borderColor: 'var(--border-color)' }}>
                                <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white" style={{ backgroundColor: 'var(--accent)' }}>
                                    {iniciales(u)}
                                </div>
                            </div>
                        </div>
                    </div>
                    {/* Búsqueda en celular */}
                    {buscarMovil && <div className="md:hidden px-3 pb-3">{cajaBusqueda}</div>}
                </header>

                <main className="flex-1 p-3 sm:p-4 md:p-6 min-w-0">
                    {children}
                </main>

                {/* Contador de visitas persistente (pie de cada vista) */}
                <footer className="border-t px-4 md:px-6 py-3 text-xs flex flex-col sm:flex-row gap-1 sm:gap-3 sm:justify-between sm:items-center"
                    style={{ borderColor: 'var(--border-color)', backgroundColor: 'var(--bg-card)' }}>
                    <span className="opacity-80"><strong>DEDTE Analytics UAGRM</strong> · INF513 · Grupo #11 SA</span>
                    <span className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
                        <Eye size={14} /> Visitas en esta vista: {visitas.visitas} · Total del sitio: {visitas.total_sitio}
                    </span>
                </footer>
            </div>
        </div>
    );
}
