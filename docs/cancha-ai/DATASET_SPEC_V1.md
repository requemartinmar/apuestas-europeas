# CANCHA AI — Especificación del dataset v1

Fecha: 2027-01-02
Estado: dataset de equipos exportado con 59.987 filas; dataset de jugadores añadido al pipeline; entrenamiento real pendiente.

## 1. Unidad de observación

La unidad base es un partido histórico objetivo. Cada fila contiene:
- Identificadores: league_code, season, fecha, hora de inicio si existe, local y visitante.
- cutoff_at: instante de corte de información. En la primera versión, para el histórico de equipos se usa el inicio del día del partido y solo se aceptan partidos previos con match_date < target.match_date. Esta regla conservadora excluye partidos del mismo día para impedir que el orden horario o las zonas horarias introduzcan leakage.
- Variables prepartido (features), calculadas exclusivamente con partidos anteriores de la misma competición.
- Etiquetas (labels) del propio partido: marcador, 1X2, over 1.5/2.5, BTTS y estadísticas finales cuando existan.

No se mezclan competiciones. Los partidos de distintas temporadas de la misma competición sí pueden aportar historial anterior si son cronológicamente previos.

## 2. Fuente primaria y campos

### Equipos
Tabla: historical_matches.
- Claves: league_code, season, match_date, kickoff_time, home_team, away_team.
- Etiquetas de goles: home_goals, away_goals.
- Etiquetas estadísticas: home_shots, away_shots, home_shots_on_target, away_shots_on_target, home_corners, away_corners, home_yellow, away_yellow, home_red, away_red.
- source y captured_at se conservan para trazabilidad, no se usan como variables predictoras.

### Jugadores
Tabla candidata: open_matchday_player_match_stats.
- Claves: competition_id, season, fixture_key, match_date, team_name, side, player_id.
- Variables históricas: minutes_played, is_starter, position, goals, assists, shots_total, shots_on_target, fouls_committed, yellow_cards, red_cards.
- Solo se incorporan filas cuyo partido sea anterior al corte del objetivo. Para predecir mercados de jugador se exigirá además conocer la convocatoria/participación probable antes del kickoff; de lo contrario no se generará sugerencia individual.

## 3. Variables de equipo v1

Para cada lado (local y visitante), calcular por separado:
- Últimos 5, 10 y 12 partidos de la competición.
- Últimos partidos en la misma condición (local en casa / visitante fuera), sin forzar muestra mínima.
- Goles a favor y en contra por partido.
- Tiros, tiros a puerta, córners y tarjetas por partido, cada métrica con su propio denominador de datos no nulos.
- Porcentajes de partidos con over 1.5, over 2.5 y BTTS.
- Días desde el último partido, si las fechas permiten calcularlo.
- Muestra real de cada variable (n_games, n_metric).

Los nulos permanecen nulos. No se convierten en cero. Cuando una muestra es escasa, se conserva el tamaño de muestra y el modelo puede abstenerse.

## 4. Etiquetas v1

- label_home_goals, label_away_goals, label_total_goals.
- label_result: H / D / A.
- label_over_1_5, label_over_2_5, label_btts.
- Para estadísticas: totales y valores por equipo de tiros, tiros a puerta, córners, amarillas y rojas; cada etiqueta puede ser nula si la fuente no la proporciona.

Las etiquetas nunca se copian a las features.

## 5. Reglas anti-leakage

1. La consulta de historial se filtra por misma competición y fecha estrictamente anterior al partido objetivo.
2. Los partidos del mismo día se excluyen de la primera versión, incluso si su hora parece anterior.
3. No se usan captured_at, resultados, estadísticas, eventos ni alineaciones posteriores al corte.
4. Las estadísticas de jugadores de un partido solo pueden influir en predicciones de partidos posteriores.
5. Se excluyen snapshots cuya hora de captura no sea anterior al kickoff.
6. Los datos del partido objetivo solo pueden aparecer como labels.
7. División de entrenamiento/prueba siempre cronológica; nunca aleatoria.

## 6. Reglas de calidad

- El partido debe tener fecha, competición, local, visitante y marcador válido para etiquetas de goles/resultado.
- El marcador debe ser entero y no negativo.
- Un campo estadístico solo se usa cuando está presente y es válido; cada métrica lleva su propio contador de cobertura.
- Deduplicación por competición + temporada + fecha + local + visitante, investigando colisiones antes de descartar registros.
- Nombres de equipos se normalizan mediante alias auditados; no se fusionan equipos por similitud aproximada sin revisión.
- Guardar un manifiesto con fecha de extracción, número de filas, temporadas, competiciones, reglas y versión del código.

## 7. Salidas

Primeras salidas previstas:
- matches_dataset_v1.csv: una fila por partido elegible.
- dataset_manifest.json: trazabilidad y cobertura.
- data_quality_report.json: descartes, nulos, duplicados y métricas disponibles.

Los archivos se generan localmente o como artefactos privados del flujo CI; no se suben al repositorio si contienen datos personales de jugadores innecesarios. Los modelos y reportes agregados sí podrán versionarse.

## 8. Umbrales de elegibilidad iniciales

- Goles/1X2: se puede construir dataset con resultados válidos; el entrenamiento por competición se decide según número de partidos y backtesting.
- Estadísticas de equipo: cada mercado se entrena solo con su cobertura real. La Nations League no es elegible para tiros/córners/tarjetas con el histórico actual.
- Jugadores: fase posterior, tras auditar historial por jugador y disponibilidad prepartido.
- No se fija un umbral de confianza universal antes de calibrar cada competición/mercado.

## 9. Estado
- [x] Definidas las fuentes y campos existentes.
- [x] Definidas las etiquetas de resultados y mercados iniciales.
- [x] Definida la regla temporal conservadora para evitar leakage.
- [x] Implementar exportador reproducible y pruebas unitarias.
- [x] Generar dataset de equipos y revisar el informe agregado; dataset de jugadores pendiente de primera ejecución.
- [ ] Ejecutar backtesting baseline.
