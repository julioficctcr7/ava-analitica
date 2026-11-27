import ExcelJS from 'exceljs';

const COLORS = {
    navy:       'FF0F172A',
    blueDark:   'FF1E3A8A',
    blueMid:    'FF1D4ED8',
    blueSoft:   'FFDBEAFE',
    slateDark:  'FF334155',
    slateSoft:  'FFF1F5F9',
    zebra:      'FFF8FAFC',
    border:     'FFCBD5E1',
    white:      'FFFFFFFF',
    greenBg:    'FFDCFCE7',
    greenTxt:   'FF166534',
    amberBg:    'FFFEF9C3',
    amberTxt:   'FF854D0E',
    redBg:      'FFFEE2E2',
    redTxt:     'FF991B1B',
    purpleBg:   'FFF3E8FF',
    purpleTxt:  'FF6B21A8',
};

const THIN_BORDER = {
    top:    { style: 'thin', color: { argb: COLORS.border } },
    left:   { style: 'thin', color: { argb: COLORS.border } },
    bottom: { style: 'thin', color: { argb: COLORS.border } },
    right:  { style: 'thin', color: { argb: COLORS.border } },
};

function styleHeaderBanner(ws, lastCol, titulo, subtitulo, metaText) {
    ws.mergeCells(`A1:${lastCol}1`);
    const r1 = ws.getCell('A1');
    r1.value = 'UNIVERSIDAD AUTÓNOMA GABRIEL RENÉ MORENO · DIRECCIÓN DEDTE';
    r1.font = { name: 'Calibri', size: 14, bold: true, color: { argb: COLORS.white } };
    r1.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.navy } };
    r1.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    ws.getRow(1).height = 28;

    ws.mergeCells(`A2:${lastCol}2`);
    const r2 = ws.getCell('A2');
    r2.value = `${titulo}  —  ${subtitulo}`;
    r2.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.white } };
    r2.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.blueDark } };
    r2.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    ws.getRow(2).height = 22;

    ws.mergeCells(`A3:${lastCol}3`);
    const r3 = ws.getCell('A3');
    r3.value = metaText;
    r3.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: COLORS.slateDark } };
    r3.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.blueSoft } };
    r3.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
    ws.getRow(3).height = 19;

    ws.getRow(4).height = 8;
}

function styleTableHeader(row) {
    row.height = 24;
    row.eachCell((cell) => {
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.white } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.blueDark } };
        cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
        cell.border = THIN_BORDER;
    });
}

function styleSemaforoCell(cell, valor) {
    const v = String(valor || '').toUpperCase();
    let bg = COLORS.slateSoft;
    let txt = COLORS.slateDark;
    if (v === 'VERDE')    { bg = COLORS.greenBg; txt = COLORS.greenTxt; }
    if (v === 'AMARILLO') { bg = COLORS.amberBg; txt = COLORS.amberTxt; }
    if (v === 'ROJO')     { bg = COLORS.redBg;   txt = COLORS.redTxt; }
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: bg } };
    cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: txt } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
}

export async function exportarReporteExcel(data, filtros = {}) {
    if (!data?.materias?.length) {
        throw new Error('No hay datos de materias para exportar.');
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = 'DEDTE Analytics UAGRM — Grupo 11 SA';
    wb.created = new Date();

    const k = data.kpis || {};
    const materias = data.materias || [];
    const porFacultad = data.por_facultad || [];
    const porEntorno = data.por_entorno || [];
    const benchmarking = data.benchmarking || [];

    const fechaStr = new Date().toLocaleString('es-BO', { dateStyle: 'medium', timeStyle: 'short' });
    const filtrosActivos = Object.entries(filtros)
        .filter(([, v]) => v && v !== 'TODOS' && v !== 'TODAS')
        .map(([kName, v]) => `${kName.toUpperCase()}: ${v}`)
        .join(' · ') || 'Vista Global (Todos los entornos y facultades)';
    const metaLine = `Generado: ${fechaStr}  |  Normativa: Res. ICU N° 053/2023  |  Filtros: ${filtrosActivos}  |  Grupo #11 SA (INF513)`;

    // =========================================================================
    // HOJA 1: RESUMEN EJECUTIVO (KPIs + FACULTADES + ENTORNOS)
    // =========================================================================
    const ws1 = wb.addWorksheet('Resumen Ejecutivo', { views: [{ showGridLines: true }] });
    styleHeaderBanner(ws1, 'G', 'INFORME EJECUTIVO DE ANALÍTICA ACADÉMICA AVA', 'Resumen de KPIs e Indicadores', metaLine);

    ws1.mergeCells('A5:G5');
    const sec1 = ws1.getCell('A5');
    sec1.value = '1. INDICADORES CLAVE DE DESEMPEÑO (KPIs GLOBALES)';
    sec1.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.blueDark } };
    ws1.getRow(5).height = 22;

    const kpiRows = [
        ['Aulas Auditadas', k.total_aulas ?? 0, 'Total Inscritos', k.total_inscritos ?? 0, 'Carga Media / Aula', `${k.carga_media ?? 0} est.`],
        ['Aprobados (≥51 pts)', `${k.total_aprobados ?? 0} (${k.tasa_aprobacion ?? 0}%)`, 'Reprobados (<51 pts)', `${k.total_reprobados ?? 0} (${k.tasa_reprobacion ?? 0}%)`, '2da Instancia (40-50)', `${k.segunda_instancia ?? 0} (${k.tasa_segunda_inst ?? 0}%)`],
        ['Promedio Global', `${k.promedio_global ?? 0} pts`, 'Promedio Aprobados', `${k.promedio_aprobados ?? 0} pts`, 'Tasa Deserción', `${k.tasa_desercion ?? 0}%`],
        ['Alertas >7 días', k.alertas_7d ?? 0, 'Alertas >14 días', k.alertas_14d ?? 0, 'Alertas >21 días (Crítico)', k.alertas_21d ?? 0],
        ['Semáforo VERDE', k.semaforo_verde ?? 0, 'Semáforo AMARILLO', k.semaforo_amarillo ?? 0, 'Semáforo ROJO', k.semaforo_rojo ?? 0],
    ];

    kpiRows.forEach((vals, idx) => {
        const rowNum = 6 + idx;
        const row = ws1.getRow(rowNum);
        row.height = 22;
        [
            [1, vals[0], true],  [2, vals[1], false],
            [3, vals[2], true],  [4, vals[3], false],
            [5, vals[4], true],  [6, vals[5], false],
        ].forEach(([col, val, isLabel]) => {
            const cell = row.getCell(col);
            cell.value = val;
            cell.border = THIN_BORDER;
            if (isLabel) {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.slateSoft } };
                cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.slateDark } };
                cell.alignment = { vertical: 'middle', horizontal: 'left', indent: 1 };
            } else {
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.white } };
                cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.navy } };
                cell.alignment = { vertical: 'middle', horizontal: 'center' };
                if (idx === 4 && col === 2) styleSemaforoCell(cell, 'VERDE');
                if (idx === 4 && col === 4) styleSemaforoCell(cell, 'AMARILLO');
                if (idx === 4 && col === 6) styleSemaforoCell(cell, 'ROJO');
            }
        });
    });

    // Tabla 2: Consolidado por Facultad
    const facStart = 12;
    ws1.mergeCells(`A${facStart}:G${facStart}`);
    ws1.getCell(`A${facStart}`).value = '2. CONSOLIDADO ACADÉMICO POR FACULTAD';
    ws1.getCell(`A${facStart}`).font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.blueDark } };
    ws1.getRow(facStart).height = 22;

    const facHeader = ws1.getRow(facStart + 1);
    facHeader.values = ['Facultad', 'Aulas', 'Inscritos', 'Aprobados', '% Aprobación', 'Promedio (pts)', 'Deserción (%)'];
    styleTableHeader(facHeader);

    porFacultad.forEach((f, idx) => {
        const r = ws1.getRow(facStart + 2 + idx);
        const pctAp = f.inscritos > 0 ? Number(((f.aprobados * 100) / f.inscritos).toFixed(1)) : 0;
        r.values = [f.facultad, Number(f.aulas), Number(f.inscritos), Number(f.aprobados), pctAp, Number(f.promedio), Number(f.desercion)];
        r.height = 20;
        r.eachCell((cell, colNumber) => {
            cell.border = THIN_BORDER;
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 1 ? COLORS.zebra : COLORS.white } };
            cell.font = { name: 'Calibri', size: 10, bold: colNumber === 1 };
            cell.alignment = { vertical: 'middle', horizontal: colNumber === 1 ? 'left' : 'right' };
            if (colNumber === 5 || colNumber === 7) cell.numFmt = '0.0"%"';
            if (colNumber === 6) cell.numFmt = '0.00';
        });
    });

    if (porFacultad.length > 0) {
        const firstData = facStart + 2;
        const lastData = firstData + porFacultad.length - 1;
        const totRow = ws1.getRow(lastData + 1);
        totRow.height = 22;
        totRow.values = [
            'TOTAL / PROMEDIO GENERAL',
            { formula: `SUM(B${firstData}:B${lastData})` },
            { formula: `SUM(C${firstData}:C${lastData})` },
            { formula: `SUM(D${firstData}:D${lastData})` },
            { formula: `IF(C${lastData + 1}>0, (D${lastData + 1}/C${lastData + 1})*100, 0)` },
            { formula: `AVERAGE(F${firstData}:F${lastData})` },
            { formula: `AVERAGE(G${firstData}:G${lastData})` },
        ];
        totRow.eachCell((cell, colNumber) => {
            cell.border = THIN_BORDER;
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.blueSoft } };
            cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.navy } };
            cell.alignment = { vertical: 'middle', horizontal: colNumber === 1 ? 'left' : 'right' };
            if (colNumber === 5 || colNumber === 7) cell.numFmt = '0.0"%"';
            if (colNumber === 6) cell.numFmt = '0.00';
        });
    }

    // Tabla 3: Consolidado por Entorno Moodle
    const entStart = facStart + porFacultad.length + 5;
    ws1.mergeCells(`A${entStart}:G${entStart}`);
    ws1.getCell(`A${entStart}`).value = '3. CONSOLIDADO POR ENTORNO MOODLE (API / SERVIDORES)';
    ws1.getCell(`A${entStart}`).font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.blueDark } };
    ws1.getRow(entStart).height = 22;

    const entHeader = ws1.getRow(entStart + 1);
    entHeader.values = ['Código', 'Nombre del Entorno', 'Tipo', 'Estado', 'Aulas', 'Inscritos', 'Promedio (pts)'];
    styleTableHeader(entHeader);

    porEntorno.forEach((e, idx) => {
        const r = ws1.getRow(entStart + 2 + idx);
        r.values = [e.codigo, e.nombre, e.tipo, e.estado_conexion, Number(e.aulas), Number(e.inscritos), Number(e.promedio)];
        r.height = 20;
        r.eachCell((cell, colNumber) => {
            cell.border = THIN_BORDER;
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 1 ? COLORS.zebra : COLORS.white } };
            cell.font = { name: 'Calibri', size: 10, bold: colNumber === 1 };
            cell.alignment = { vertical: 'middle', horizontal: colNumber >= 5 ? 'right' : (colNumber === 4 ? 'center' : 'left') };
            if (colNumber === 7) cell.numFmt = '0.00';
        });
    });

    ws1.columns = [
        { width: 24 }, { width: 28 }, { width: 22 }, { width: 18 }, { width: 22 }, { width: 18 }, { width: 16 },
    ];

    // =========================================================================
    // HOJA 2: MATRIZ NOMINAL DE ASIGNATURAS (CON AUTOFILTRO Y SEMÁFOROS)
    // =========================================================================
    const ws2 = wb.addWorksheet('Matriz de Asignaturas', {
        views: [{ state: 'frozen', ySplit: 5, showGridLines: true }],
    });
    styleHeaderBanner(ws2, 'O', 'MATRIZ NOMINAL DE ASIGNATURAS Y RENDIMIENTO ACADÉMICO', `${materias.length} Aulas Auditadas`, metaLine);

    const mHeader = ws2.getRow(5);
    mHeader.values = [
        'Entorno', 'Sigla', 'Grupo', 'Asignatura', 'Facultad', 'Carrera', 'Docente',
        'Inscritos', 'Aprobados', 'Reprobados', '2da Inst.', '% Aprob.', 'Promedio', 'Deserción %', 'Semáforo',
    ];
    styleTableHeader(mHeader);

    materias.forEach((m, idx) => {
        const r = ws2.getRow(6 + idx);
        const insc = Number(m.inscritos || 0);
        const aprob = Number(m.aprobados || 0);
        const pctAp = insc > 0 ? Number(((aprob * 100) / insc).toFixed(1)) : 0;
        r.values = [
            m.entorno_codigo || '',
            m.sigla,
            m.grupo,
            m.materia,
            m.facultad,
            m.carrera,
            m.docente_nombre,
            insc,
            aprob,
            Number(m.reprobados || 0),
            Number(m.segunda_instancia || 0),
            pctAp,
            Number(m.promedio_notas || 0),
            Number(m.tasa_desercion || 0),
            m.semaforo,
        ];
        r.height = 20;
        r.eachCell((cell, colNumber) => {
            cell.border = THIN_BORDER;
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 1 ? COLORS.zebra : COLORS.white } };
            cell.font = { name: 'Calibri', size: 9.5, bold: colNumber === 2 };
            if (colNumber >= 8 && colNumber <= 14) {
                cell.alignment = { vertical: 'middle', horizontal: 'right' };
            } else if (colNumber === 1 || colNumber === 2 || colNumber === 3 || colNumber === 5) {
                cell.alignment = { vertical: 'middle', horizontal: 'center' };
            } else {
                cell.alignment = { vertical: 'middle', horizontal: 'left' };
            }
            if (colNumber === 12 || colNumber === 14) cell.numFmt = '0.0"%"';
            if (colNumber === 13) cell.numFmt = '0.00';
            if (colNumber === 15) styleSemaforoCell(cell, m.semaforo);
        });
    });

    const mLast = 5 + materias.length;
    const mTot = ws2.getRow(mLast + 1);
    mTot.height = 23;
    mTot.values = [
        'TOTAL', `${materias.length} aulas`, '', '', '', '', '',
        { formula: `SUM(H6:H${mLast})` },
        { formula: `SUM(I6:I${mLast})` },
        { formula: `SUM(J6:J${mLast})` },
        { formula: `SUM(K6:K${mLast})` },
        { formula: `IF(H${mLast + 1}>0, (I${mLast + 1}/H${mLast + 1})*100, 0)` },
        { formula: `AVERAGE(M6:M${mLast})` },
        { formula: `AVERAGE(N6:N${mLast})` },
        '',
    ];
    mTot.eachCell((cell, colNumber) => {
        cell.border = THIN_BORDER;
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.blueSoft } };
        cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: COLORS.navy } };
        cell.alignment = { vertical: 'middle', horizontal: colNumber >= 8 ? 'right' : 'center' };
        if (colNumber === 12 || colNumber === 14) cell.numFmt = '0.0"%"';
        if (colNumber === 13) cell.numFmt = '0.00';
    });

    ws2.autoFilter = { from: 'A5', to: `O${mLast}` };
    ws2.columns = [
        { width: 14 }, { width: 10 }, { width: 8 }, { width: 34 }, { width: 12 }, { width: 32 }, { width: 24 },
        { width: 11 }, { width: 11 }, { width: 12 }, { width: 10 }, { width: 11 }, { width: 11 }, { width: 13 }, { width: 13 },
    ];

    // =========================================================================
    // HOJA 3: ALERTAS DE DESERCIÓN Y BENCHMARKING DOCENTE
    // =========================================================================
    const ws3 = wb.addWorksheet('Alertas y Benchmarking', { views: [{ showGridLines: true }] });
    styleHeaderBanner(ws3, 'J', 'ALERTAS TEMPRANAS DE DESERCIÓN Y BENCHMARKING DOCENTE', 'Bloque 4 · Rescate Académico', metaLine);

    ws3.mergeCells('A5:J5');
    ws3.getCell('A5').value = '1. AULAS EN ALERTA CRÍTICA Y SEGUIMIENTO PREVENTIVO (ORDENADAS POR RIESGO)';
    ws3.getCell('A5').font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.redTxt } };
    ws3.getRow(5).height = 22;

    const aHeader = ws3.getRow(6);
    aHeader.values = ['Sigla-Grupo', 'Asignatura', 'Docente', 'Inscritos', 'Alertas >7d', 'Alertas >14d', 'Alertas >21d', 'Deserción %', 'Semáforo', 'Diagnóstico / Recomendación DEDTE'];
    styleTableHeader(aHeader);

    const ordenRiesgo = { ROJO: 1, AMARILLO: 2, VERDE: 3 };
    const alertasList = [...materias].sort((a, b) => (ordenRiesgo[a.semaforo] || 9) - (ordenRiesgo[b.semaforo] || 9) || Number(b.tasa_desercion) - Number(a.tasa_desercion));

    alertasList.forEach((m, idx) => {
        const r = ws3.getRow(7 + idx);
        r.values = [
            `${m.sigla}-${m.grupo}`,
            m.materia,
            m.docente_nombre,
            Number(m.inscritos || 0),
            Number(m.alertas_7d || 0),
            Number(m.alertas_14d || 0),
            Number(m.alertas_21d || 0),
            Number(m.tasa_desercion || 0),
            m.semaforo,
            m.observacion || 'Sin observaciones registradas',
        ];
        r.height = 20;
        r.eachCell((cell, colNumber) => {
            cell.border = THIN_BORDER;
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 1 ? COLORS.zebra : COLORS.white } };
            cell.font = { name: 'Calibri', size: 9.5, bold: colNumber === 1 };
            cell.alignment = { vertical: 'middle', horizontal: colNumber >= 4 && colNumber <= 8 ? 'right' : (colNumber === 1 ? 'center' : 'left') };
            if (colNumber === 8) cell.numFmt = '0.0"%"';
            if (colNumber === 9) styleSemaforoCell(cell, m.semaforo);
        });
    });

    if (benchmarking.length > 0) {
        const bStart = 9 + alertasList.length;
        ws3.mergeCells(`A${bStart}:J${bStart}`);
        ws3.getCell(`A${bStart}`).value = '2. BENCHMARKING DOCENTE ENTRE PARALELOS (MISMA SIGLA, DISTINTO GRUPO)';
        ws3.getCell(`A${bStart}`).font = { name: 'Calibri', size: 11, bold: true, color: { argb: COLORS.blueDark } };
        ws3.getRow(bStart).height = 22;

        const bHeader = ws3.getRow(bStart + 1);
        bHeader.values = ['Sigla', 'Asignatura', 'Paralelo Líder', 'Docente Líder', '% Aprob. Líder', 'Paralelo Comparado', 'Docente Comparado', '% Aprob. Comp.', 'Brecha (%)', 'Acción Sugerida'];
        styleTableHeader(bHeader);

        benchmarking.forEach((b, idx) => {
            const r = ws3.getRow(bStart + 2 + idx);
            r.values = [
                b.sigla, b.materia,
                b.grupo_a.grupo, b.grupo_a.docente, Number(b.grupo_a.aprob_pct),
                b.grupo_b.grupo, b.grupo_b.docente, Number(b.grupo_b.aprob_pct),
                Number(b.brecha),
                Number(b.brecha) >= 15 ? 'Replicar buenas prácticas y tutoría entre paralelos' : 'Brecha controlada dentro del estándar',
            ];
            r.height = 20;
            r.eachCell((cell, colNumber) => {
                cell.border = THIN_BORDER;
                cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: idx % 2 === 1 ? COLORS.zebra : COLORS.white } };
                cell.font = { name: 'Calibri', size: 9.5, bold: colNumber === 1 || colNumber === 9 };
                cell.alignment = { vertical: 'middle', horizontal: (colNumber === 5 || colNumber === 8 || colNumber === 9) ? 'right' : 'left' };
                if (colNumber === 5 || colNumber === 8 || colNumber === 9) cell.numFmt = '0.0"%"';
            });
        });
    }

    ws3.columns = [
        { width: 14 }, { width: 32 }, { width: 22 }, { width: 11 }, { width: 12 }, { width: 13 }, { width: 13 }, { width: 13 }, { width: 13 }, { width: 42 },
    ];

    // =========================================================================
    // HOJA 4: FORMATO OFICIAL RendimientoAcadVirtual (DEDTE)
    // Mismas columnas del reporte del DEDTE: porcentajes sobre inscritos, #REP_0, NPRMAP, NPRMRE y NPRRS0
    // =========================================================================
    const ws4 = wb.addWorksheet('Rendimiento DEDTE', { views: [{ showGridLines: true }] });
    styleHeaderBanner(ws4, 'S', 'REPORTE RENDIMIENTO ACADÉMICO VIRTUAL (FORMATO DEDTE)', 'Columnas del reporte RendimientoAcadVirtual', metaLine);
    const h4 = ws4.getRow(5);
    h4.values = ['CARRERA', 'SIGLA-GR', 'MATERIA', 'DOCENTE', 'NIVEL', 'SEMESTRE', '#INSC', '#S/NOT', '%S/NOT', '#APROB', '%APROB',
        '#REPRO', '%REPRO', '#REP_0', '%REP_0', 'N_PROM', 'NPRMAP', 'NPRMRE', 'NPRRS0'];
    styleTableHeader(h4);
    const pctDe = (n, insc) => (insc > 0 ? Math.round((n * 10000) / insc) / 100 : 0);
    materias.forEach((m, idx) => {
        const insc = Number(m.inscritos || 0);
        const r = ws4.getRow(6 + idx);
        r.values = [
            m.carrera, `${m.sigla}-${m.grupo}`, m.materia, m.docente_nombre, Number(m.nivel || 0), m.gestion,
            insc, Number(m.sin_nota || 0), pctDe(Number(m.sin_nota || 0), insc), Number(m.aprobados || 0), pctDe(Number(m.aprobados || 0), insc),
            Number(m.reprobados || 0), pctDe(Number(m.reprobados || 0), insc), Number(m.rep_cero || 0), pctDe(Number(m.rep_cero || 0), insc),
            Number(m.promedio_notas || 0), Number(m.promedio_aprobados || 0), Number(m.promedio_reprobados || 0), Number(m.promedio_reprob_sin_cero || 0),
        ];
        r.eachCell((cell, colNumber) => {
            cell.border = THIN_BORDER;
            cell.font = { name: 'Calibri', size: 10 };
            if (colNumber >= 7) cell.alignment = { horizontal: 'right' };
            if ([9, 11, 13, 15].includes(colNumber)) cell.numFmt = '0.00"%"';
            if (colNumber >= 16) cell.numFmt = '0.00';
            if (colNumber === 10 || colNumber === 11) cell.font = { name: 'Calibri', size: 10, color: { argb: 'FF2E7D32' }, bold: true };
            if (colNumber === 12 || colNumber === 13 || colNumber === 14) cell.font = { name: 'Calibri', size: 10, color: { argb: 'FFC62828' }, bold: true };
        });
    });
    // Totales ponderados (Σ sobre Σ inscritos), no suma de porcentajes
    const t4 = ws4.getRow(6 + materias.length);
    const suma = (campo) => materias.reduce((acc, m) => acc + Number(m[campo] || 0), 0);
    const tInsc = suma('inscritos');
    t4.values = ['TOTAL', '', '', '', '', '', tInsc, suma('sin_nota'), pctDe(suma('sin_nota'), tInsc), suma('aprobados'), pctDe(suma('aprobados'), tInsc),
        suma('reprobados'), pctDe(suma('reprobados'), tInsc), suma('rep_cero'), pctDe(suma('rep_cero'), tInsc), '', '', '', ''];
    t4.eachCell((cell, colNumber) => {
        cell.border = THIN_BORDER;
        cell.font = { name: 'Calibri', size: 10, bold: true };
        if ([9, 11, 13, 15].includes(colNumber)) cell.numFmt = '0.00"%"';
    });
    ws4.autoFilter = { from: 'A5', to: `S${5 + materias.length}` };
    ws4.columns = [
        { width: 30 }, { width: 12 }, { width: 34 }, { width: 26 }, { width: 7 }, { width: 10 },
        { width: 8 }, { width: 8 }, { width: 9 }, { width: 9 }, { width: 9 }, { width: 9 }, { width: 9 }, { width: 9 }, { width: 9 },
        { width: 9 }, { width: 9 }, { width: 9 }, { width: 9 },
    ];

    // Descargar archivo nativo .xlsx
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const hoy = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `DEDTE_UAGRM_Reporte_Analitica_${hoy}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
}
