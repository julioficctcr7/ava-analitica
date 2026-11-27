<?php

use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\Schedule;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

// Sincronizacion periodica con Moodle (requiere el cron de Laravel: * * * * * php artisan schedule:run)
Schedule::command('dedte:sincronizar')->everyThirtyMinutes()->withoutOverlapping();
