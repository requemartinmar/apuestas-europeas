# Comparación DataHub vs Supabase — 2027-01-02

## Alcance y método
Auditoría de solo lectura ejecutada contra los CSV públicos de `datasets/football-datasets` y la base `historical_matches` de Supabase. Se compararon las temporadas que coinciden con la cobertura actual de Supabase: 2024/25, 2025/26 y 2026/27 para E0, SP1, I1 y D1; únicamente 2026/27 para F1. Corte temporal: 2027-01-02 inclusive.

La identidad de equipos usa coincidencia normalizada y los alias exactos disponibles en `equipo_alias`; no se aplican equivalencias aproximadas. No se ejecutó ninguna escritura.

## Resultado de coincidencias

| Métrica | Resultado |
|---|---:|
| Partidos DataHub en el alcance comparado | 3.656 |
| Partidos Supabase en las cinco ligas | 3.658 |
| Partidos coincidentes | 3.656 |
| Solo en DataHub | 0 |
| Solo en Supabase | 2 |
| Duplicados en DataHub / Supabase | 0 / 0 |
| Conflictos de marcador | 0 |

### Coincidencias por competición

| Código | Coincidentes |
|---|---:|
| E0 — Premier League | 940 |
| SP1 — LaLiga | 932 |
| I1 — Serie A | 920 |
| D1 — Bundesliga | 738 |
| F1 — Ligue 1 | 126 |
| **Total** | **3.656** |

### Dos registros de Supabase no presentes en el CSV consultado

- SP1, 2026/27, 2026-12-09: Vallecano 0–5 Ath Bilbao.
- E0, 2026/27, 2027-01-01: Leeds 3–1 Everton.

Estos registros no se deben borrar ni sustituir. La ausencia en el CSV no demuestra que sean incorrectos.

## Comparación de estadísticas de equipo

En los 3.656 partidos coincidentes, DataHub y Supabase coinciden en los valores disponibles de:
- Tiros totales por equipo.
- Tiros a puerta por equipo.
- Córneres por equipo.
- Tarjetas amarillas y rojas por equipo.

Para cada uno de esos diez campos, hay 3.655 registros con valor en ambas fuentes, cero valores diferentes y cero campos que DataHub pueda completar en Supabase. Un partido carece de esas estadísticas en ambas fuentes.

Los marcadores también coinciden en los 3.656 partidos.

## Inventario histórico de DataHub

La auditoría completa del repositorio descargó 170 CSV, con 59.843 filas normalizadas en las cinco ligas y un rango de fechas 1993-07-23 a 2026-12-30. Los 3.656 partidos del alcance reciente ya están cubiertos por Supabase; por tanto, el valor potencial de DataHub está principalmente en temporadas anteriores a 2024/25, no en duplicar los datos recientes.

## Decisión recomendada

1. No importar ni sobrescribir las temporadas 2024/25–2026/27: la comparación no encontró partidos adicionales ni estadísticas nuevas en esas temporadas.
2. Mantener intactos los dos partidos que solo aparecen en Supabase.
3. Antes de importar temporadas antiguas, hacer una auditoría separada de cobertura por temporada/campo, integridad de fechas y consistencia de equipos.
4. Si se decide ampliar el histórico, importar solo temporadas antiguas validadas, con clave única por competición/temporada/fecha/equipos y reporte de conflictos; nunca fusionar por similitud aproximada.
5. DataHub procede de football-data.co.uk; no debe contarse como segunda fuente independiente.

## Seguridad
Auditoría ejecutada en modo lectura. No hubo INSERT, UPDATE, DELETE, migraciones, cambios de esquema ni despliegues. No se ha configurado ni expuesto ninguna clave de servicio en GitHub.
