# Auditoría comparativa de fuentes de fútbol para CANCHA

Fecha: 2027-01-02
Rama: `feat/cancha-ai-model-20270102`

## Resumen ejecutivo

| Fuente | Valor real para CANCHA | Decisión |
|---|---|---|
| Supabase `historical_matches` | Fuente operativa actual, con resultados y estadísticas de equipo de 2024/25 a 2026/27 | Mantener como histórico operativo principal |
| DataHub / football-data.co.uk | Amplía temporadas antiguas; no aporta nuevas estadísticas en las temporadas recientes comparadas | Usar solo para temporadas ausentes, en memoria al exportar |
| StatsBomb Open Data | Eventos detallados, xG de tiro, jugadores, tarjetas, posiciones y algunos 360; cobertura muy irregular y antigua | Mantener como dataset de investigación separado; no mezclar con forma actual |
| FBref | Datos actuales de equipos/jugadores, tiros y match logs disponibles en web; scraper no estable | Fuente candidata de contraste, no dependencia automática ni importación |
| Understat | xG, xGBuildup, xGChain y eventos de tiro según SoccerData; acceso actual no verificado en esta auditoría | No integrar hasta validar disponibilidad y términos |

## Datos propios verificados

Consulta de solo lectura en Supabase el 02-01-2027:

- `historical_matches`: 3.800 filas.
- Rango de fechas: 2024-08-15 a 2027-01-01.
- Competición y temporada se mantienen separadas.
- La tabla no contiene una columna de faltas; las faltas de DataHub se conservan solo en el dataset combinado y no se fuerzan a cero ni se escriben en Supabase.

## DataHub / football-data.co.uk

La comparación previa de 13 CSV recientes (Premier League, LaLiga, Serie A, Bundesliga 2024/25–2026/27 y Ligue 1 2026/27) obtuvo:

- 3.656 partidos de DataHub frente a 3.658 en Supabase.
- 3.656 coincidencias exactas.
- 0 partidos exclusivos de DataHub.
- 2 partidos exclusivos de Supabase.
- 0 conflictos de marcador.
- 3.655 partidos comparables con estadísticas de equipo; todos los valores disponibles de tiros, tiros a puerta, córneres y tarjetas coincidieron.
- Ningún valor de DataHub rellenó una estadística ausente de Supabase en ese conjunto reciente.

Conclusión: no hay valor de duplicar/importar temporadas ya cubiertas. La integración preparada incorpora solo temporadas ausentes: E0/SP1/I1/D1 hasta 2023/24 y F1 hasta 2025/26, exclusivamente en memoria al construir el dataset. DataHub es la misma cadena de origen football-data.co.uk; no es una corroboración independiente.

## StatsBomb Open Data: auditoría ejecutada

Workflow de GitHub Actions completado correctamente:
- Run: https://github.com/requemartinmar/apuestas-europeas/actions/runs/53291452185
- Artefacto agregado: `cancha-statsbomb-audit` (retención de 7 días).
- 45 combinaciones competición-temporada catalogadas.
- 2.187 partidos listados en total.
- Se descargó y comprobó una muestra de eventos y alineaciones por cada combinación: 45/45 ficheros de eventos y 45/45 de alineaciones respondieron correctamente.
- En esas 45 muestras: 1.282 tiros con xG, 1.524 eventos de faltas, 194 eventos de tarjeta y 1.524 jugadores en alineaciones. Son cifras de las muestras, no del conjunto completo.

Cobertura total listada por competición:

| Código | Partidos listados | Temporadas / observación |
|---|---:|---|
| E0 | 418 | 2003/04 (38) y 2015/16 (380) |
| F1 | 435 | 2015/16 (377), 2021/22 (26), 2022/23 (32) |
| D1 | 68 | 2015/16 (34) y 2023/24 (34) |
| SP1 | 867 | 1973/74 a 2020/21, pero la mayoría de temporadas solo tienen 7–38 partidos; 2015/16 tiene 380 |
| I1 | 381 | 1986/87 (1) y 2015/16 (380) |
| CL | 18 | Un partido por temporada catalogada: son finales, no una temporada europea completa |

La cobertura es muy desigual. Aunque algunas temporadas incluyen prácticamente una liga completa, muchas son muestras parciales y la Champions League está representada por finales. Por eso StatsBomb no es una base válida para construir medias generales por liga o rachas completas.

El workflow se ejecutó sin `SUPABASE_SERVICE_ROLE_KEY`; por tanto, el campo `match_comparison` del artefacto quedó `null` y no se debe describir como una comparación automatizada completada. Aun así, el rango de Supabase empieza el 2024-08-15 y la temporada StatsBomb más reciente de estas competiciones termina el 2024-05-18 (Bundesliga 2023/24): no hay solapamiento temporal con el histórico actual de Supabase. La comparación exacta no cambia la decisión: StatsBomb no añade partidos a las temporadas operativas actuales.

## FBref

La web de FBref muestra datos de la temporada 2026/27 para Premier League y LaLiga, incluyendo calendarios, estadísticas de equipo, tiros y tiros a puerta, además de match logs por equipo. Se hizo una comprobación manual de un partido que sí está en nuestro histórico: Espanyol 1-2 Real Madrid, 2026-08-22. FBref y Supabase coinciden en marcador (1-2), tiros (8-21), tiros a puerta (3-8), córneres (0-8) y tarjetas amarillas/rojas (5-1 / 0-0). La ficha FBref añade, para ese mismo partido, posesión (37%-63%), asistencia (33.304), capitán, sistemas (4-4-2 vs 4-2-3-1), árbitro y métricas como faltas, fueras de juego, centros, intercepciones y entradas ganadas. Es una coincidencia puntual verificada, no una auditoría de toda la temporada.

Pero el camino SoccerData es scraping HTML con Selenium y caché, no una API contractual. La documentación de SoccerData advierte que los cambios en las webs pueden romper los scrapers y que cada usuario debe cumplir los términos del proveedor. También hay incidencias documentadas en 2025 sobre match logs que dejaron de extraerse correctamente para varias ligas. No se debe incorporar como sincronización automática crítica sin un piloto reproducible de temporada completa, límites de petición, caché y control de calidad. La muestra demuestra que puede aportar campos adicionales reales, pero todavía no cuantifica cuántos de los 3.800 partidos tienen esos campos ni qué cobertura de estadísticas individuales de jugador ofrece.

## Understat

SoccerData documenta acceso a xG, xGBuildup, xGChain y tiros con xG para las principales ligas europeas. Sin embargo, la lectura directa de páginas de temporada 2025/26 y 2026/27 en Understat no pudo verificarse durante esta auditoría: la página devolvió el mensaje “We will come back soon”. No se debe construir un flujo que dependa de un endpoint o HTML que no se ha probado de extremo a extremo.

## Próxima integración recomendada

1. Mantener el histórico actual y el exportador DataHub selectivo.
2. No importar StatsBomb en `historical_matches` ni mezclarlo con la forma actual. Si se usa, será en un dataset independiente para investigación de eventos y tiros, con atribución StatsBomb.
3. Preparar un piloto FBref fuera del runtime de producción: descargar una temporada/competición, emparejar fixtures por competición + fecha + local + visitante, y medir qué campos nuevos aporta respecto a Supabase. Solo después decidir si merece un adaptador con caché.
4. Reintentar Understat cuando la web esté disponible y validar una liga completa antes de considerar integración.
5. No entrenar modelos con datos de una fuente nueva hasta comprobar cobertura por partido/campo, duplicados, discrepancias y backtesting cronológico.

## Referencias

- StatsBomb Open Data y estructura de ficheros: https://github.com/hudl/open-data
- SoccerData: https://github.com/probberechts/soccerdata
- Documentación FBref de SoccerData: https://soccerdata.readthedocs.io/en/latest/reference/fbref.html
- Catálogo de fuentes SoccerData: https://soccerdata.readthedocs.io/en/stable/datasources/index.html
- Datos actuales FBref Premier League 2026/27: https://fbref.com/en/comps/9/2026-2027/
- Datos actuales FBref LaLiga 2026/27: https://fbref.com/en/comps/12/2026-2027/
