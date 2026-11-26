<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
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
