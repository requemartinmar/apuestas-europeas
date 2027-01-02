# Piloto FBref para CANCHA AI

## Objetivo
Medir si FBref aporta estadísticas adicionales reales a los partidos de CANCHA, sin escribir en Supabase ni mezclar fuentes antes de validarlas.

## Alcance
- Temporada 2026/27 (SoccerData season code 2027).
- Premier League, LaLiga, Ligue 1, Bundesliga y Serie A.
- Match logs de equipo en tres vistas: schedule, shooting y misc.
- Comparación con historical_matches por competición, temporada, fecha y equipos local/visitante. Solo alias existentes y normalización de acentos/puntuación; nunca matching difuso.
- Cobertura de partidos, cobertura de campos y coincidencia de tiros, tiros a puerta y tarjetas.

## Campos candidatos nuevos
Posesión, faltas cometidas/recibidas, fueras de juego, centros, intercepciones, entradas ganadas, asistencia, capitán, formación, formación rival y árbitro. Se mantienen separados y con procedencia FBref.

## Seguridad
- Solo lectura de Supabase mediante REST.
- No INSERT/UPDATE/DELETE, migraciones, cambios de esquema ni deploys.
- No subir CSV de partidos ni caché del scraper; solo informe agregado.
- No descarga estadísticas individuales por jugador ni entrena modelos.
- FBref se obtiene mediante scraping HTML con SoccerData, no una API contractual. La documentación publica read_team_match_stats con schedule, shooting y misc; hay incidencias reportadas de cambios en las tablas de match logs. La integración futura deberá fallar de forma cerrada si baja la cobertura.

## Ejecución
Workflow manual: .github/workflows/cancha-ai-fbref-pilot.yml.
Requiere SUPABASE_SERVICE_ROLE_KEY en GitHub Actions secrets. No pegar la clave en el chat ni en el repositorio.

## Aceptación
No integrar en histórico operativo hasta medir cobertura exacta, concordancia de campos existentes, nulos de campos nuevos, estabilidad en varias ejecuciones y condiciones de uso.
