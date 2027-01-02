# Política de selección de histórico DataHub para CANCHA AI

Fecha: 2027-01-02  
Estado: incorporado al exportador de dataset en rama de desarrollo; pendiente de ejecutar exportación completa y revisar métricas agregadas.

## Qué se aprovecha

- Solo las cinco ligas domésticas publicadas por el repositorio: Premier League (E0), LaLiga (SP1), Serie A (I1), Bundesliga (D1) y Ligue 1 (F1).
- Premier League, LaLiga, Serie A y Bundesliga: temporadas ausentes de Supabase según liga inclusive; desde 2024/25 ya están cubiertas por Supabase.
- Ligue 1: temporadas hasta 2025/26 inclusive; Supabase solo dispone de 2026/27 para esta competición. La temporada 2026/27 de DataHub se excluye por estar ya cubierta.
- Solo partidos con fecha válida, equipos identificados y marcador final válido. Los encuentros futuros, filas sin marcador y filas sin equipos quedan fuera.
- Cada estadística se conserva por separado y solo si la fuente la proporciona: tiros, tiros a puerta, faltas, córneres, amarillas y rojas. Los nulos siguen siendo nulos; nunca se convierten en cero.
- El histórico se usa para ampliar el entrenamiento y las variables de forma previa al partido dentro de la misma competición. No se mezclan ligas.

## Qué se descarta

- Temporadas duplicadas o ya cubiertas por Supabase, según la cobertura específica de cada competición.
- Filas sin marcador final, con fecha inválida o sin equipos.
- El dataset de FIFA World Cup: no corresponde a una de las competiciones domésticas modeladas y tiene otra licencia/fuente.
- Cualquier dato de jugadores, xG, alineaciones o eventos: el repositorio no los proporciona.
- Equivalencias de equipos por similitud aproximada. Solo se usan alias existentes y normalización exacta de acentos/separadores; los nombres que no puedan vincularse permanecen como identidad textual independiente.

## Cómo afecta al modelo

- Los resultados históricos pueden alimentar goles, 1X2, over 1.5, over 2.5 y BTTS.
- Las métricas de tiros, tiros a puerta, faltas, córneres y tarjetas se entrenan únicamente con las filas que tengan esa etiqueta. Cada métrica conserva su propio tamaño de muestra.
- Se incorporan faltas como variable/etiqueta de equipo cuando DataHub las aporta; Supabase no se fuerza a tener ese campo.
- El generador calcula features usando exclusivamente partidos de la misma competición y fechas estrictamente anteriores al partido objetivo. Los partidos del mismo día no alimentan unos a otros.
- No se importan registros a Supabase: DataHub se descarga durante la exportación y se combina en memoria con el histórico Supabase para generar el dataset de entrenamiento. El CSV con filas de partidos se elimina al terminar el workflow; solo se conserva un informe agregado temporal.

## Límites y validación pendiente

DataHub es una distribución del histórico de football-data.co.uk, no una segunda fuente independiente. Aporta profundidad temporal, no corroboración independiente. No se debe asumir que todas las temporadas tienen cobertura estadística uniforme. Antes de entrenar cada mercado hay que revisar la cobertura por competición/temporada/campo y ejecutar backtesting cronológico. No se activa un modelo por el mero hecho de aumentar el número de partidos.

La exportación combinada todavía no se ha ejecutado. Por tanto, aún no hay cifra verificada de filas históricas añadidas, cobertura por temporadas ni mejora predictiva atribuible a esta ampliación.
