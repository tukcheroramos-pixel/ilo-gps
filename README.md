# Ilo GPS

Mapa web para explorar Ilo, buscar direcciones y calcular rutas en auto.

## Ejecutar

Requiere Python 3.10 o superior. No usa paquetes externos de Python. Abre una terminal en esta carpeta y ejecuta:

```sh
python3 server.py
```

Luego visita <http://127.0.0.1:8000>. Se necesita conexión a internet para cargar los mapas y consultar los servicios. La geolocalización del navegador funciona en localhost o en un sitio servido por HTTPS.

## Funciones

- Mapa navegable de Ilo con datos y atribución de OpenStreetMap.
- Capas filtrables de restaurantes, áreas verdes y lugares turísticos registrados en OpenStreetMap.
- Búsqueda de lugares y direcciones en el área de Ilo.
- Rutas en auto con distancia, duración estimada e indicaciones.
- Selección de origen/destino tocando el mapa.
- Ubicación actual del dispositivo, si el usuario concede permiso.

## Servicios y cobertura

El mapa y los datos de lugares dependen de OpenStreetMap y Overpass; la búsqueda usa Nominatim y las rutas se calculan con OSRM. El servidor Python almacena en caché los lugares durante seis horas. Estos servicios públicos pueden aplicar límites y no garantizan disponibilidad. La cobertura depende de los datos cartográficos aportados por la comunidad; no todos los negocios o senderos necesariamente aparecen. Las rutas son estimaciones, no incluyen tráfico en tiempo real y se deben contrastar con las señales viales.
