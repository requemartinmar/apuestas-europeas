# CANCHA AI — Auditoría inicial de datos (2027-01-02)

## Estado del proyecto
- Proyecto Supabase: `apuestas-europeas` (`ieqwkcznmbvewtavbpbn`), región EU North, PostgreSQL 17, estado ACTIVE_HEALTHY.
- Rama aislada: `feat/cancha-ai-model-20270102`.
- Esta fase es solo auditoría y diseño. No se ha modificado el esquema de Supabase, no se han cambiado políticas, no se ha desplegado producción y no se ha fusionado la rama.
- Fuentes y servicios de pago quedan fuera del diseño. No usar FootyStats ni recuperar surebets.

## Inventario consultado

| Fuente | Filas | Cobertura/uso |
|---|---:|---|
| `historical_matches` | 3.800 | Resultados y estadísticas de equipos |
| `quant_historical_matches` | 2.653 | Histórico adicional de resultados |
| `partidos` | 813 | Calendario y marcadores actuales; 636 con marcador |
| `estadisticas_partido` | 581 | Estadísticas de partidos actuales |
| `open_matchday_player_match_stats` | 38.969 | Estadísticas individuales de jugadores |
| `player_fixture_stats` | 5.118 | Segunda tabla de estadísticas individuales |
| `player_match_stats` | 329 | Cobertura muy limitada (20–21 nov 2026); no usar como histórico principal |
| `cancha_prediction_snapshots` | 264 | Predicciones prepartido; 218 liquidadas y 46 pendientes |

## Histórico de equipos por competición y temporada

Todos los partidos de `historical_matches` consultados tienen marcador. Las columnas de tiros, tiros a puerta, córners y tarjetas tienen datos en 3.709 de los 3.800 partidos.

| Liga | Temporada | Partidos | Tiros/SOT/córners/tarjetas disponibles |
|---|---|---:|---:|
| Champions League (CL) | 2026/27 | 90 | 54 |
| Bundesliga (D1) | 2024/25 | 306 | 305 |
| Bundesliga (D1) | 2025/26 | 306 | 306 |
| Bundesliga (D1) | 2026/27 | 126 | 126 |
| Premier League (E0) | 2024/25 | 380 | 380 |
| Premier League (E0) | 2025/26 | 380 | 380 |
| Premier League (E0) | 2026/27 | 181 | 180 |
| Ligue 1 (F1) | 2026/27 | 126 | 126 |
| Serie A (I1) | 2024/25 | 380 | 380 |
| Serie A (I1) | 2025/26 | 380 | 380 |
| Serie A (I1) | 2026/27 | 160 | 160 |
| LaLiga (SP1) | 2024/25 | 380 | 380 |
| LaLiga (SP1) | 2025/26 | 380 | 380 |
| LaLiga (SP1) | 2026/27 | 173 | 172 |
| Nations League (UNL) | 2026/27 | 52 | 0 |

**Lectura:** LaLiga, Premier League, Bundesliga y Serie A tienen volumen de varias temporadas. Ligue 1 y Champions tienen por ahora solo temporada actual. Nations League dispone de resultados pero no de estadísticas avanzadas en esta tabla. La cobertura se debe medir por mercado y competición; nunca convertir ausencias en ceros.

## Estadísticas de jugadores

`open_matchday_player_match_stats` tiene 38.969 filas, con minutos, tiros, tiros a puerta, faltas y tarjetas no nulos en las filas agregadas por competición/temporada consultadas. Cobertura por ID de competición API:

| competition_id | Temporada | Filas | Partidos | Jugadores distintos |
|---:|---:|---:|---:|---:|
| 2 | 2026 | 3.368 | 108 | 797 |
| 3 | 2026 | 3.404 | 108 | 830 |
| 5 | 2026 | 4.884 | 156 | 1.457 |
| 39 | 2026 | 5.581 | 181 | 478 |
| 61 | 2026 | 3.925 | 126 | 447 |
| 78 | 2026 | 3.937 | 126 | 439 |
| 135 | 2026 | 5.072 | 160 | 515 |
| 140 | 2026 | 5.440 | 172 | 509 |
| 848 | 2026 | 3.358 | 108 | 790 |

Mapa verificado de IDs: 2 Champions League, 3 Europa League, 5 Nations League, 39 Premier League, 61 Ligue 1, 78 Bundesliga, 135 Serie A, 140 LaLiga y 848 Conference League. Los registros individuales se agruparán por jugador, equipo, competición y fecha; nunca se inferirá titularidad ni minutos futuros sin convocatoria/alineación confirmada. La auditoría encontró 0 claves ausentes, 0 duplicados potenciales por (fixture_key, player_id) y 0 nulos en minutos/tiros/SOT/faltas/tarjetas en esta tabla.

## Predicciones históricas

`cancha_prediction_snapshots` contiene 264 snapshots en cinco competiciones. Los 264 se capturaron antes del kickoff; 218 están en estado SETTLED con `settled_at` y 46 siguen PENDING con `actual_payload` como objeto JSON vacío (`{}`). La muestra JSON confirma que el modelo actual guarda versión, probabilidades, xG, métricas de equipo y muestra de 12 partidos por lado. Para el backtesting hay que comprobar que la liquidación real está completa y que las etiquetas coinciden con el marcador oficial.

## Auditoría de alias de equipos

La tabla `equipo_alias` contiene 78 claves históricas únicas, pero su cobertura exacta frente a los nombres de `historical_matches` es incompleta: Bundesliga 18/23 equipos, Premier League 20/25, Serie A 20/24, LaLiga 20/26; Champions, Ligue 1 y Nations League no tienen coincidencias exactas en esta tabla. El exportador v1 ya consulta `equipo_alias` y agrupa por `equipo_id` dentro de cada competición; cuando no existe alias, usa el nombre normalizado y lo registra como no mapeado en el manifiesto. Así se aprovechan los alias existentes sin inventar equivalencias. La cobertura restante se revisará en el informe generado antes del entrenamiento.

## Diseño del dataset sin leakage

Una fila de entrenamiento representa un partido y se construye con un corte temporal estricto:
- Solo resultados y estadísticas de partidos finalizados antes del kickoff objetivo.
- Ventanas recientes (5/10/12/20 partidos), separadas por localía y visitante.
- Métricas de ataque/defensa, ritmo, descanso, forma y fuerza del rival, siempre calculadas hacia atrás.
- Competición y temporada identificadas; no combinar distribuciones de ligas diferentes.
- Alineaciones y disponibilidad de jugadores solo si la fuente fue capturada antes del kickoff.
- Resultados finales y estadísticas del partido objetivo se usan exclusivamente como etiquetas (*labels*), nunca como características.

## Riesgos y límites detectados
1. El volumen de Ligue 1, Champions y Nations League no permite prometer un modelo complejo independiente con la misma fiabilidad que las cuatro grandes ligas con tres temporadas.
2. La tabla `player_match_stats` es demasiado pequeña y concentrada en dos fechas para ser la fuente principal. `open_matchday_player_match_stats` tiene 38.969 filas de la fuente `open-matchday`, 1.245 partidos y cobertura del 15-08-2026 al 01-01-2027; no presenta claves ausentes ni duplicados potenciales por (fixture_key, player_id), ni nulos en los campos básicos auditados. Aun así, hay que comprobar cobertura por jugador/mercado y la disponibilidad temporal de alineaciones.
3. Los snapshots están capturados antes del kickoff y 218 tienen etiquetas liquidadas, pero la evaluación descriptiva inicial no sustituye al backtesting walk-forward (ver `SNAPSHOT_DIAGNOSTIC_2027-01-02.md`).
4. No hay que mostrar una probabilidad como “confianza alta” solo por un porcentaje elevado. Deben evaluarse Brier score, log loss, calibración, cobertura y tamaño muestral.
5. Los resultados del backtest deben ser cronológicos (entrenamiento en pasado, prueba en futuro); nada de partición aleatoria que mezcle futuro y pasado.

## Próxima fase
1. [x] Auditar claves, duplicados, fuentes, estado y fecha de captura de las tablas de jugadores y snapshots.
2. [x] Definir el contrato de un dataset reproducible de características prepartido + etiquetas (ver `DATASET_SPEC_V1.md`).
3. Implementar exportador y pruebas; generar dataset y revisar informe de calidad.
3. Construir baselines por competición: Poisson para goles, regresión logística/calibración para 1X2 y mercados binarios; después comparar con Gradient Boosting si hay muestra suficiente.
4. Evaluar por temporadas y jornadas futuras simuladas.
5. Entrenar modelos de estadísticas de equipo y jugador solo donde la cobertura lo permita.
6. Programar la actualización después de cada jornada y guardar versiones, métricas y predicciones.
7. Integrar resultados en CANCHA web y Telegram solo tras superar el backtesting.

## Criterios de aceptación
- Cero fuga de información futura.
- Cero datos ausentes convertidos en cero.
- Modelos y métricas separados por competición y mercado.
- Cada predicción guarda versión, hora de cálculo, muestra y explicación de variables.
- No se publica un modelo nuevo si no mejora o no justifica su baseline en validación temporal.
