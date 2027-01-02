# Auditoría de fuentes externas para CANCHA AI

Fecha: 2027-01-02  
Rama: `feat/cancha-ai-model-20270102`  
Ámbito: investigación y preparación en desarrollo; sin cambios en Supabase ni despliegues.

## Decisiones de fuentes

### Hudl StatsBomb Open Data — candidato prioritario

El repositorio publica catálogo de competiciones/temporadas, partidos, eventos y alineaciones en JSON. En una inspección real de muestras se verificó:
- Eventos de partido con tipo, minuto, equipo y jugador.
- Disparos con ubicación, resultado y `statsbomb_xg`.
- Eventos de faltas cometidas.
- Eventos de disciplina y tarjetas en eventos/alineaciones.
- Alineaciones con jugador, posiciones e intervalos temporales.

Esto permite construir un histórico complementario de xG, tiros, tiros a puerta (con una definición explícita de outcomes), faltas, tarjetas y estadísticas por jugador. No reemplaza a Supabase: su cobertura de competiciones y temporadas es selectiva y desigual.

Se añade un auditor reproducible que:
1. Lee el catálogo y los archivos de partidos de las cinco grandes ligas y Champions League.
2. Resume cobertura por competición-temporada, fechas, equipos y estado.
3. Descarga como máximo una muestra de eventos y alineaciones por temporada para medir qué campos están realmente disponibles.
4. Si existe el secreto de lectura de Supabase, compara partidos por competición, temporada, fecha, local y visitante, usando solo normalización exacta y alias existentes; también compara marcadores.
5. No escribe en Supabase y solo conserva un informe agregado en GitHub Actions.

**Licencia/atribución:** el README de StatsBomb declara que los datos abiertos se comparten para investigación e interés genuino en analítica. Al publicar, compartir o distribuir investigaciones, análisis o conclusiones derivados, pide atribuir a StatsBomb y usar su logotipo. CANCHA AI es un proyecto personal de investigación, pero no se redistribuirán los JSON originales. Revisar de nuevo las condiciones antes de publicar o compartir resultados.

### FBref — descartado para entrenamiento de IA

Aunque SoccerData ofrece extractores de FBref con estadísticas de equipo y jugador, los [términos oficiales de Sports Reference](https://static.fbref.com/termsofuse.html) prohíben expresamente usar contenido del sitio para entrenar, ajustar, dar instrucciones o respaldar métodos de machine learning/IA para predecir, clasificar o puntuar. Por tanto, no descargaremos ni incorporaremos datos de FBref al entrenamiento de CANCHA AI. No intentar eludir la restricción mediante SoccerData.

### Understat — no automatizar todavía

[La documentación de Understat en SoccerData](https://soccerdata.readthedocs.io/en/stable/reference/understat.html) describe xG, xA, xGChain/xGBuildup y tiros individuales. Es técnicamente atractivo para goles y jugadores, pero no se ha verificado una autorización suficientemente clara para extracción automatizada y reutilización en entrenamiento. No se conectará a pipelines hasta revisar las condiciones aplicables y confirmar acceso estable. La inspección del código de un scraper no constituye permiso de uso de los datos.

### ClubElo — bloqueado por disponibilidad

La documentación de SoccerData describe ratings históricos por equipo y fecha, una variable potencialmente útil para fuerza relativa. Sin embargo, un [issue del propio proyecto abierto el 23-09-2026](https://github.com/probberechts/soccerdata/issues/977) reporta que el API CSV dejó de funcionar y responde 502/parece requerir autenticación desde septiembre de 2026. No construir una dependencia sobre ese endpoint ni sustituirlo por scraping de páginas sin autorización. Si el acceso oficial vuelve a estar disponible, probar Elo prepartido (último rating anterior al kickoff) en un experimento separado.

### SoccerData — herramienta, no proveedor de datos

[La documentación de SoccerData](https://soccerdata.readthedocs.io/en/stable/datasources/) confirma que es una biblioteca de scrapers y adaptadores; no crea derechos de reutilización sobre los datos de las webs que consulta. Puede servir para investigación local con fuentes cuyo uso esté permitido. No se añadirá como dependencia de producción ni se programará scraping periódico de múltiples webs.

## Resultado de la auditoría StatsBomb (ejecución 2027-01-02)

El workflow descargó el catálogo y los archivos de partidos de seis competiciones:
- 45 combinaciones de competición-temporada.
- 2.187 partidos listados.
- 45 muestras de eventos y alineaciones (una por competición-temporada).
- La ejecución correcta quedó registrada en [GitHub Actions, auditoría StatsBomb](https://github.com/requemartinmar/apuestas-europeas/actions/runs/53290481897). La comparación automática con Supabase no se ejecutó: el secreto `SUPABASE_SERVICE_ROLE_KEY` no estaba configurado en GitHub. No se han escrito datos.

Cobertura por temporadas relevantes:

| Competición | Temporada | Partidos listados | Evaluación |
|---|---:|---:|---|
| Premier League | 2003/04 | 38 | Parcial |
| Premier League | 2015/16 | 380 | Completa |
| LaLiga | 2015/16 | 380 | Completa |
| Serie A | 2015/16 | 380 | Completa |
| Ligue 1 | 2015/16 | 377 | Casi completa; faltan 3 |
| Ligue 1 | 2021/22 | 26 | Parcial |
| Ligue 1 | 2022/23 | 32 | Parcial |
| Bundesliga | 2015/16 | 34 | Parcial |
| Bundesliga | 2023/24 | 34 | Parcial |
| Champions League | 18 temporadas | 1 por temporada | Solo una final por temporada en el catálogo |

LaLiga también contiene temporadas parciales con entre 7 y 38 partidos; no deben tratarse como temporadas completas. Los 2.187 partidos no son 2.187 partidos con una cobertura homogénea: la mayor parte del volumen útil se concentra en cuatro temporadas de 2015/16.

En las 45 muestras se descargaron correctamente los eventos y alineaciones (sin errores de archivo). Se observaron 1.282 disparos y los 1.282 tenían `statsbomb_xg`; además, 1.524 eventos de faltas cometidas y 194 eventos de tarjeta. Las alineaciones incluyen jugadores, intervalos de posición y tarjetas. Son cifras de las 45 muestras, no del conjunto completo de partidos: demuestran riqueza de campos, pero no demuestran cobertura completa de eventos en todos los partidos.

**Decisión:** no añadir aún StatsBomb al entrenamiento principal. Cuatro temporadas con cobertura completa/casi completa pueden servir para un experimento separado de xG y eventos, pero no aportan suficiente continuidad temporal para mejorar de forma fiable los modelos actuales ni para alimentar recomendaciones actuales de jugadores. Las competiciones y temporadas parciales quedan excluidas de un dataset de entrenamiento general. No descargar miles de archivos de eventos hasta demostrar primero que la coincidencia exacta con nuestro histórico y la cobertura real justifican ese coste.

## Criterio de incorporación

- Primero auditar cobertura y coincidencia con el histórico propio.
- No mezclar competiciones.
- Mantener la procedencia y el ID original de StatsBomb.
- No crear equivalencias aproximadas de equipos o jugadores.
- Mantener nulos como nulos y un denominador por estadística.
- Los datos de partido solo serán etiquetas o historial para fechas posteriores; nunca features del mismo partido objetivo.
- Separar partidos StatsBomb que no tengan correspondencia segura con CANCHA para no duplicar muestras ni contaminar el histórico de resultados.
- Aceptar una nueva variable/modelo solo si el backtesting cronológico por competición mejora calibración y métricas frente al baseline.

## Estado

- [x] Inspección real de eventos y alineaciones StatsBomb en muestras de LaLiga, Premier League, Bundesliga, Ligue 1 y Champions League.
- [x] Auditor de cobertura y comparación exacta preparado.
- [x] FBref excluido por restricción explícita de entrenamiento de IA.
- [x] Understat aplazado por derechos/condiciones de reutilización no confirmados.
- [x] ClubElo aplazado por fallo de su API CSV.
- [x] Ejecutar auditoría completa y revisar cobertura por competición-temporada y muestras de eventos/alineaciones.
- [x] Decidir: no incorporar aún al dataset principal; mantener como candidato a experimento aislado para las cuatro temporadas 2015/16 casi/completamente cubiertas.
- [ ] Si se realiza experimento separado, validar alias y coincidencia partido a partido con DataHub/Supabase y comparar backtesting antes de aceptar variables.
