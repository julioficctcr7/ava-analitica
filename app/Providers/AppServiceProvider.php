<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Facades\URL;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        // En producción (tecnoweb) el sitio se sirve por HTTPS: los enlaces y assets también deben ir por HTTPS
        // aunque Apache esté detrás de un proxy que entregue la petición como HTTP.
        if ($this->app->environment('production') && str_starts_with((string) config('app.url'), 'https://')) {
            URL::forceScheme('https');
        }

        // Login: máximo 5 intentos por minuto por correo + IP (mitiga fuerza bruta).
        RateLimiter::for('login', function (Request $request) {
            $email = strtolower(trim((string) $request->input('email', '')));

            return Limit::perMinute(5)
                ->by($email . '|' . $request->ip())
                ->response(fn () => response()->json([
                    'message' => 'Demasiados intentos de inicio de sesión. Espere un minuto e intente nuevamente.',
                ], 429));
        });

        // Contador de visitas (ruta pública): evita inflar el contador o saturar la BD.
        RateLimiter::for('visitas', function (Request $request) {
            return Limit::perMinute(60)->by($request->ip());
        });
    }
}
