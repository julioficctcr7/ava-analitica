import React, { useEffect, useState } from 'react';
import {
    Sun, Moon, Contrast, Eye, Mail, Lock, LogIn, BarChart3, ShieldCheck, Activity, Users,
} from 'lucide-react';
import api, { extraerError } from './api';
import AppShell from './components/AppShell';
import {
    DashboardView, EntornosView, AperturaView, MonitoreoView, RiesgoView,
    HistoricosView, ReportesView, PagosView, BitacoraView, AdminView
} from './pages/Modules';

function calcularModoAuto() {
    const hora = new Date().getHours();
    return (hora >= 18 || hora < 6) ? 'noche' : 'dia';
}

// Rutas de imagenes publicas respetando la subcarpeta del servidor (ej. /inf513/grupo11sa/proyecto2/public)
const img = (archivo) => `${(typeof window !== 'undefined' && window.APP_BASE_URL) || ''}/img/${archivo}`;

export default function App() {
    const [session, setSession] = useState(null);
    const [cargando, setCargando] = useState(true);
    const [ruta, setRuta] = useState('/dashboard');

    // Temas (Niños / Jóvenes / Adultos) + Día/Noche/Auto + Accesibilidad WCAG
    const [tema, setTema] = useState(() => localStorage.getItem('dedte_tema') || 'adultos');
    const [modoPref, setModoPref] = useState(() => localStorage.getItem('dedte_modo') || 'auto');
    const [contraste, setContraste] = useState(() => localStorage.getItem('dedte_contraste') || 'normal');
    const [escalaFuente, setEscalaFuente] = useState(() => Number(localStorage.getItem('dedte_fuente') || 100));

    // Búsqueda global en Header
    const [busqueda, setBusqueda] = useState('');
    const [resultados, setResultados] = useState([]);

    // Contador de visitas persistente (Footer obligatorio)
    const [visitas, setVisitas] = useState({ visitas: 0, total_sitio: 0 });

    // Login (el formulario empieza vacío: no se precargan credenciales en producción)
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [loginErr, setLoginErr] = useState('');
    const [ingresando, setIngresando] = useState(false);

    // Aplicar atributos globales de tema, modo y accesibilidad
    useEffect(() => {
        const modoEfectivo = modoPref === 'auto' ? calcularModoAuto() : modoPref;
        document.documentElement.setAttribute('data-theme', tema);
        document.documentElement.setAttribute('data-mode', modoEfectivo);
        document.documentElement.setAttribute('data-contrast', contraste);
        document.documentElement.style.fontSize = `${escalaFuente}%`;
        localStorage.setItem('dedte_tema', tema);
        localStorage.setItem('dedte_modo', modoPref);
        localStorage.setItem('dedte_contraste', contraste);
        localStorage.setItem('dedte_fuente', String(escalaFuente));
    }, [tema, modoPref, contraste, escalaFuente]);

    // Restaurar sesión si existe token
    useEffect(() => {
        const token = localStorage.getItem('dedte_token');
        if (!token) {
            setCargando(false);
            return;
        }
        api.get('/auth/me')
            .then((r) => setSession(r.data))
            .catch(() => localStorage.removeItem('dedte_token'))
            .finally(() => setCargando(false));
    }, []);

    // Registrar visita persistente cada vez que cambia la vista
    useEffect(() => {
        const rutaActual = session ? ruta : '/login';
        const tituloActual = session
            ? (session.menu.find((m) => m.ruta === ruta)?.titulo || ruta)
            : 'Inicio de Sesión';
        api.post('/visitas/registrar', { ruta: rutaActual, titulo: tituloActual })
            .then((r) => setVisitas(r.data))
            .catch(() => {});
    }, [ruta, session]);

    // Búsqueda global predictiva
    useEffect(() => {
        if (!session || busqueda.trim().length < 2) {
            setResultados([]);
            return;
        }
        const t = setTimeout(() => {
            api.get(`/buscar?q=${encodeURIComponent(busqueda.trim())}`)
                .then((r) => setResultados(r.data.resultados || []))
                .catch(() => {});
        }, 250);
        return () => clearTimeout(t);
    }, [busqueda, session]);

    const iniciarSesion = async (e, credOverride = null) => {
        if (e) e.preventDefault();
        setLoginErr('');
        const body = credOverride || { email, password };
        if (!body.email || !body.password) {
            return setLoginErr('Debe ingresar su correo electrónico y contraseña.');
        }
        setIngresando(true);
        try {
            const res = await api.post('/auth/login', body);
            localStorage.setItem('dedte_token', res.data.token);
            setSession(res.data);
            setRuta(res.data.menu[0]?.ruta || '/dashboard');
            setPassword('');
        } catch (err) {
            setLoginErr(extraerError(err));
        } finally {
            setIngresando(false);
        }
    };

    const cerrarSesion = async () => {
        try { await api.post('/auth/logout'); } catch {}
        localStorage.removeItem('dedte_token');
        setSession(null);
    };

    const tienePermiso = (perm) => (session?.permisos || []).includes(perm);

    if (cargando) {
        return (
            <div className="min-h-screen flex flex-col items-center justify-center gap-3">
                <div className="w-10 h-10 rounded-full border-4 border-t-transparent animate-spin" style={{ borderColor: 'var(--accent)', borderTopColor: 'transparent' }} />
                <div className="text-sm font-semibold opacity-70">Cargando DEDTE Analytics…</div>
            </div>
        );
    }

    // ===================== PANTALLA DE LOGIN =====================
    if (!session) {
        const demos = [
            { label: 'Administrador', email: 'admin@dedte.uagrm.edu.bo' },
            { label: 'Directivo', email: 'directivo@dedte.uagrm.edu.bo' },
            { label: 'Analista', email: 'analista@dedte.uagrm.edu.bo' },
            { label: 'Docente', email: 'docente@dedte.uagrm.edu.bo' },
        ];
        const rasgos = [
            { icono: BarChart3, texto: 'Indicadores académicos en tiempo real' },
            { icono: Activity, texto: 'Monitoreo de matrícula, rendimiento y deserción' },
            { icono: ShieldCheck, texto: 'Acceso por roles y bitácora de auditoría' },
            { icono: Users, texto: 'Integración con las aulas virtuales Moodle' },
        ];
        return (
            <div className="min-h-screen flex flex-col lg:flex-row">
                {/* Panel institucional */}
                <section
                    className="relative lg:w-[46%] text-white px-6 py-8 sm:px-10 lg:px-14 lg:py-12 flex flex-col overflow-hidden"
                    style={{ background: 'linear-gradient(145deg, var(--bg-sidebar) 0%, color-mix(in srgb, var(--accent) 70%, var(--bg-sidebar)) 100%)' }}
                >
                    <div className="absolute -right-24 -bottom-24 w-96 h-96 rounded-full bg-white/[0.06]" aria-hidden="true" />
                    <div className="absolute -left-16 -top-20 w-72 h-72 rounded-full bg-white/[0.04]" aria-hidden="true" />
                    <img src={img('uagrm-logo.png')} alt="Universidad Autónoma Gabriel René Moreno" className="relative h-9 sm:h-11 w-auto self-start" />
                    <div className="relative mt-8 lg:mt-auto">
                        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-[11px] font-bold uppercase tracking-[0.18em]">
                            Dirección de Educación a Distancia y Tecnología Educativa
                        </div>
                        <h1 className="mt-4 text-3xl sm:text-4xl lg:text-5xl font-extrabold leading-tight">DEDTE Analytics</h1>
                        <p className="mt-3 text-white/80 text-sm sm:text-base max-w-md">
                            Plataforma de analítica y monitoreo académico de las aulas virtuales de la UAGRM.
                        </p>
                        <ul className="mt-6 space-y-3 hidden sm:block">
                            {rasgos.map(({ icono: Icono, texto }) => (
                                <li key={texto} className="flex items-center gap-3 text-sm text-white/90">
                                    <span className="w-8 h-8 rounded-lg bg-white/10 flex items-center justify-center shrink-0"><Icono size={16} /></span>
                                    {texto}
                                </li>
                            ))}
                        </ul>
                    </div>
                    <div className="relative mt-8 lg:mt-auto flex items-center gap-3 text-xs text-white/70">
                        <img src={img('ficct-logo.png')} alt="FICCT" className="w-9 h-11 object-contain rounded bg-white/90 p-0.5" />
                        <span>FICCT · INF513 Tecnología Web · Grupo #11 SA<br />Kelly Duran · Julio Quispe</span>
                    </div>
                </section>

                {/* Formulario */}
                <section className="flex-1 flex flex-col px-5 py-6 sm:px-10">
                    <div className="flex justify-end gap-2 flex-wrap">
                        <select className="themed-input px-2 py-1.5 text-xs" value={tema} onChange={(e) => setTema(e.target.value)} aria-label="Selector de tema">
                            <option value="adultos">Tema: Adultos</option>
                            <option value="jovenes">Tema: Jóvenes</option>
                            <option value="ninos">Tema: Niños</option>
                        </select>
                        <button onClick={() => setModoPref(modoPref === 'noche' ? 'dia' : 'noche')} className="themed-input px-2.5 py-1.5 text-xs font-semibold cursor-pointer flex items-center gap-1.5">
                            {modoPref === 'noche' ? <><Sun size={14} /> Día</> : <><Moon size={14} /> Noche</>}
                        </button>
                        <button onClick={() => setContraste(contraste === 'alto' ? 'normal' : 'alto')} className="themed-input px-2.5 py-1.5 text-xs font-semibold cursor-pointer flex items-center gap-1.5" aria-pressed={contraste === 'alto'}>
                            <Contrast size={14} /> Contraste
                        </button>
                    </div>

                    <div className="flex-1 flex items-center justify-center py-8">
                        <div className="w-full max-w-sm">
                            <h2 className="text-2xl font-extrabold">Iniciar sesión</h2>
                            <p className="text-sm opacity-70 mt-1 mb-6">Ingrese con su correo institucional.</p>

                            {loginErr && (
                                <div role="alert" className="mb-4 p-3 rounded-lg text-sm font-medium bg-red-50 text-red-800 border border-red-300">
                                    {loginErr}
                                </div>
                            )}

                            <form onSubmit={iniciarSesion} className="space-y-4" noValidate>
                                <div>
                                    <label htmlFor="email" className="block text-xs font-bold mb-1.5">Correo institucional</label>
                                    <div className="relative">
                                        <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" aria-hidden="true" />
                                        <input id="email" className="themed-input w-full pl-9 pr-3 py-2.5 text-sm" type="email" autoComplete="username"
                                            placeholder="usuario@dedte.uagrm.edu.bo" value={email} onChange={(e) => setEmail(e.target.value)} required />
                                    </div>
                                </div>
                                <div>
                                    <label htmlFor="password" className="block text-xs font-bold mb-1.5">Contraseña</label>
                                    <div className="relative">
                                        <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 opacity-50" aria-hidden="true" />
                                        <input id="password" className="themed-input w-full pl-9 pr-3 py-2.5 text-sm" type="password" autoComplete="current-password"
                                            placeholder="••••••••" value={password} onChange={(e) => setPassword(e.target.value)} required />
                                    </div>
                                </div>
                                <button type="submit" disabled={ingresando} className="btn-primary w-full py-2.5 font-bold text-sm cursor-pointer flex items-center justify-center gap-2 disabled:opacity-60">
                                    <LogIn size={16} /> {ingresando ? 'Ingresando…' : 'Iniciar Sesión'}
                                </button>
                            </form>

                            <div className="mt-8">
                                <div className="flex items-center gap-3 text-[11px] font-bold uppercase tracking-wider opacity-60">
                                    <span className="flex-1 border-t" style={{ borderColor: 'var(--border-color)' }} />
                                    Acceso rápido de demostración
                                    <span className="flex-1 border-t" style={{ borderColor: 'var(--border-color)' }} />
                                </div>
                                <div className="grid grid-cols-2 gap-2 mt-3">
                                    {demos.map((d) => (
                                        <button
                                            key={d.email}
                                            type="button"
                                            onClick={() => iniciarSesion(null, { email: d.email, password: '12345678' })}
                                            className="themed-input px-2 py-2 text-xs font-semibold hover:opacity-80 cursor-pointer"
                                        >
                                            {d.label}
                                        </button>
                                    ))}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Footer obligatorio con contador de visitas */}
                    <footer className="text-xs flex flex-col sm:flex-row gap-1 sm:justify-between opacity-80">
                        <span>© UAGRM · DEDTE · INF513 Grupo #11 SA</span>
                        <span className="font-semibold flex items-center gap-1.5" style={{ color: 'var(--accent)' }}>
                            <Eye size={14} /> Visitas en esta página: {visitas.visitas} · Total del sitio: {visitas.total_sitio}
                        </span>
                    </footer>
                </section>
            </div>
        );
    }

    // ===================== APLICACIÓN AUTENTICADA =====================
    const renderVista = () => {
        switch (ruta) {
            case '/dashboard':  return <DashboardView puedeSincronizar={tienePermiso('entornos.editar')} />;
            case '/entornos':   return <EntornosView puedeEditar={tienePermiso('entornos.editar')} />;
            case '/apertura':   return <AperturaView puedeEditar={tienePermiso('apertura.editar')} />;
            case '/monitoreo':  return <MonitoreoView puedeEditar={tienePermiso('monitoreo.editar')} />;
            case '/riesgo':     return <RiesgoView puedeEditar={tienePermiso('riesgo.editar')} />;
            case '/historicos': return <HistoricosView />;
            case '/reportes':   return <ReportesView />;
            case '/pagos':      return <PagosView />;
            case '/bitacora':   return <BitacoraView />;
            case '/admin':      return <AdminView />;
            default:            return <DashboardView puedeSincronizar={tienePermiso('entornos.editar')} />;
        }
    };

    return (
        <AppShell
            session={session} ruta={ruta} setRuta={setRuta} cerrarSesion={cerrarSesion}
            busqueda={busqueda} setBusqueda={setBusqueda} resultados={resultados} setResultados={setResultados}
            tema={tema} setTema={setTema} modoPref={modoPref} setModoPref={setModoPref}
            escalaFuente={escalaFuente} setEscalaFuente={setEscalaFuente} contraste={contraste} setContraste={setContraste}
            visitas={visitas}
        >
            {renderVista()}
        </AppShell>
    );
}
