# Auditoría StatsBomb Open Data para CANCHA

Fecha: 2027-01-02

## Decisión

StatsBomb aporta una fuente cualitativamente distinta de DataHub: eventos de partido, tiros con coordenadas y resultados, pases, conducciones, presiones, acciones defensivas, alineaciones, sustituciones y tarjetas en sus archivos de eventos/lineups. No es una fuente completa de las ligas actuales.

La cobertura masculina relevante que aparece en el catálogo público incluye temporadas históricas selectivas de LaLiga, Premier League, Bundesliga, Ligue 1, Serie A y Champions League. La cobertura no es homogénea entre competiciones ni temporadas. La lista exacta se genera desde `data/competitions.json` en cada auditoría, no se mantiene como una lista manual.

## Cómo usarlo con seguridad

- Usarlo para investigación y un dataset de eventos/jugadores separado, con IDs StatsBomb y trazabilidad de origen.
- No sumar sus partidos antiguos a la forma reciente de equipos ni a las medias actuales de jugadores.
- No mezclar sus muestras con las estadísticas de otras competiciones.
- No asumir que un partido listado tiene todos los eventos, alineaciones o datos 360; verificar cada fichero.
- No hacer matching aproximado de equipos.
- No importar en las tablas operativas existentes. Primero validar coincidencias y calidad en ficheros separados.

## Comparación con Supabase

Ejecutar el workflow manual `CANCHA AI · StatsBomb coverage audit`. Lee `historical_matches` y `equipo_alias` en modo lectura y genera un informe agregado más un CSV de calendario. No requiere escrituras ni cambios de esquema.

La cobertura actual de `historical_matches` en Supabase (auditada el 02-01-2027) va de 2024-08-15 a 2027-01-01. Los conjuntos StatsBomb consultados contienen principalmente temporadas anteriores. Por ello, no se debe esperar que amplíen la cobertura reciente; la auditoría exacta confirmará cualquier solapamiento si cambian los catálogos o el histórico.

## Condiciones de atribución

StatsBomb indica que si se publican, comparten o distribuyen investigaciones, análisis o insights basados en sus datos, debe citarse StatsBomb como fuente y utilizar su logotipo oficial. Revisar las condiciones del repositorio y las condiciones vigentes antes de redistribuir datos o incorporarlos a una aplicación pública.

Fuente: https://github.com/hudl/open-data
