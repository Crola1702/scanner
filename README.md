# Escáner

PWA para escanear documentos con la cámara del móvil. Sin anuncios, sin cuentas, sin servidor y sin dependencias.

- Detección de la hoja en vivo, con disparo automático opcional
- Corrección de perspectiva y recorte ajustable a mano, con lupa
- Filtros: mejorado (elimina sombras), grises, blanco y negro, original
- Documentos de varias páginas: añadir, reordenar, girar, borrar
- Exportación a PDF (ajustado, A4 o carta) o JPG, para compartir o descargar
- Funciona sin conexión una vez cargada

Las fotos se procesan y guardan en el dispositivo (IndexedDB). La política de seguridad de `index.html` impide que la app cargue recursos o envíe peticiones a otros servidores. **No hay copia de seguridad**: si borras los datos del navegador, pierdes los documentos que no hayas exportado.

## Uso

```sh
npm start        # http://localhost:8080
npm test
npm run stamp    # tras cambiar cualquier archivo de la app
```

`npm run stamp` actualiza la versión y la lista de archivos de `sw.js`. Sin ese paso, quienes ya tengan la app instalada no recibirían el cambio; un test avisa si se olvida.

## Publicación

No hay compilación: basta con servir la carpeta en cualquier alojamiento estático (por ejemplo, GitHub Pages). Tiene que ser por **HTTPS**, porque la cámara y la instalación lo exigen. Después, instálala desde el menú del navegador ("Instalar app" o "Añadir a pantalla de inicio").

Requiere un navegador con `OffscreenCanvas` 2D y workers de tipo módulo: Chrome/Edge, Safari 16.4 o Firefox 114, o posteriores.

## Código

| Archivo | Contenido |
| --- | --- |
| `js/vision.js` | Detección de bordes, perspectiva y filtros |
| `js/worker.js`, `js/engine.js` | Procesado en segundo plano y su cliente |
| `js/db.js` | Almacenamiento y edición de páginas |
| `js/pdf.js`, `js/export.js` | Generador de PDF y diálogo de exportación |
| `js/app.js`, `js/camera.js`, `js/crop.js` | Pantallas |
| `sw.js` | Modo sin conexión |
